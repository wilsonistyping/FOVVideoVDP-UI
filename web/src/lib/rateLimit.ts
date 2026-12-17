const HOUR_MS = 60 * 60 * 1000;
const VISITOR_LIMIT = { max: 30, windowMs: HOUR_MS };
// Bounds the hosting bill when traffic comes from many addresses.
const SITE_LIMIT = { max: 300, windowMs: 24 * HOUR_MS };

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

/** Counts one comparison, or returns why it is refused. */
export function takeComparison(visitorId: string): RateLimitRejection | null {
  const now = Date.now();

  for (const [id, window] of visitorWindows) {
    if (window.resetAt <= now) visitorWindows.delete(id);
  }
  if (siteWindow.resetAt <= now) {
    siteWindow = { count: 0, resetAt: now + SITE_LIMIT.windowMs };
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
  if (siteWindow.count >= SITE_LIMIT.max) {
    const waitMs = siteWindow.resetAt - now;
    return {
      message: `The site's daily comparison limit is used up. Try again in ${formatWait(waitMs)}.`,
      retryAfterSeconds: Math.ceil(waitMs / 1000),
    };
  }

  visitor.count += 1;
  visitorWindows.set(visitorId, visitor);
  siteWindow.count += 1;
  return null;
}
