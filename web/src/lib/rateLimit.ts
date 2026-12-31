const HOUR_MS = 60 * 60 * 1000;
const VISITOR_LIMIT = { max: 30, windowMs: HOUR_MS };
// Bounds the hosting bill when traffic comes from many addresses.
const SITE_LIMIT = { max: 300, windowMs: 24 * HOUR_MS };

// Each running comparison holds its uploads in memory until the worker answers.
const MAX_RUNNING_PER_VISITOR = 3;
const MAX_RUNNING = 8;

interface Window {
  count: number;
  resetAt: number;
}

// Counts live in memory, so they assume a single web replica and reset on deploy.
const visitorWindows = new Map<string, Window>();
let siteWindow: Window = { count: 0, resetAt: 0 };

export interface RateLimitRejection {
  message: string;
  retryAfterSeconds: number;
}

function formatWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

/** Counts one try by a visitor, or returns why it is refused. */
export function takeTry(visitorId: string): RateLimitRejection | null {
  const now = Date.now();

  for (const [id, window] of visitorWindows) {
    if (window.resetAt <= now) visitorWindows.delete(id);
  }

  const visitor = visitorWindows.get(visitorId) ?? {
    count: 0,
    resetAt: now + VISITOR_LIMIT.windowMs,
  };
  if (visitor.count >= VISITOR_LIMIT.max) {
    const waitMs = visitor.resetAt - now;
    return {
      message: `Limit of ${VISITOR_LIMIT.max} comparisons per hour reached. Try again in ${formatWait(waitMs)}.`,
      retryAfterSeconds: Math.ceil(waitMs / 1000),
    };
  }
  const siteRejection = siteLimitReached();
  if (siteRejection) return siteRejection;

  visitor.count += 1;
  visitorWindows.set(visitorId, visitor);
  return null;
}

function siteLimitReached(): RateLimitRejection | null {
  const now = Date.now();
  if (siteWindow.resetAt <= now) {
    siteWindow = { count: 0, resetAt: now + SITE_LIMIT.windowMs };
  }
  if (siteWindow.count < SITE_LIMIT.max) return null;
  const waitMs = siteWindow.resetAt - now;
  return {
    message: `The site's daily comparison limit is used up. Try again in ${formatWait(waitMs)}.`,
    retryAfterSeconds: Math.ceil(waitMs / 1000),
  };
}

/**
 * Counts one comparison toward the site's day, or returns why it is refused.
 * Call `refund` if the worker never scores it, so bad uploads can't use up the day.
 */
export function takeSiteRun(): RateLimitRejection | { refund: () => void } {
  const rejection = siteLimitReached();
  if (rejection) return rejection;
  const window = siteWindow;
  window.count += 1;
  return {
    refund: () => {
      window.count -= 1;
    },
  };
}

const runningByVisitor = new Map<string, number>();
let running = 0;

/** Reserves room for one comparison and returns its release, or null when full. */
export function reserveSlot(visitorId: string): (() => void) | null {
  const mine = runningByVisitor.get(visitorId) ?? 0;
  if (mine >= MAX_RUNNING_PER_VISITOR || running >= MAX_RUNNING) return null;
  runningByVisitor.set(visitorId, mine + 1);
  running += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    running -= 1;
    const left = (runningByVisitor.get(visitorId) ?? 1) - 1;
    if (left > 0) runningByVisitor.set(visitorId, left);
    else runningByVisitor.delete(visitorId);
  };
}
