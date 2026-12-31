// Runs against a production build: `npm run build && npm test`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const HOURLY_LIMIT = 30;
const VISITOR_A = "203.0.113.10";
const VISITOR_B = "203.0.113.20";
const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const NEXT_BIN = createRequire(import.meta.url).resolve("next/dist/bin/next");
const START_TIMEOUT_MS = 30_000;
const TEST_OPTIONS = { timeout: 120_000 };

/** Stands in for the scoring worker and counts the comparisons that reach it. */
async function startWorker(t) {
  const worker = { url: "", comparisons: 0 };
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      worker.comparisons += 1;
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ jod: 10 }));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  worker.url = `http://127.0.0.1:${server.address().port}`;
  return worker;
}

/** Starts the built app with empty counters and returns its address. */
async function startWeb(t, workerUrl, platformEnv) {
  const child = spawn(
    process.execPath,
    [NEXT_BIN, "start", "-H", "127.0.0.1", "-p", "0"],
    {
      cwd: WEB_DIR,
      env: {
        ...process.env,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
        // Empty values also stop Next.js from filling these in from .env files.
        K_SERVICE: "",
        WORKER_AUTH_TOKEN: "",
        ...platformEnv,
        WORKER_URL: workerUrl,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  });

  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(
      () => reject(new Error(`next start gave no address:\n${output}`)),
      START_TIMEOUT_MS,
    );
    function read(chunk) {
      output += chunk;
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+(?=\s)/);
      if (!address) return;
      clearTimeout(timer);
      resolve(address[0]);
    }
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      reject(new Error(`next start exited with ${code}:\n${output}`));
    });
  });
}

async function startApp(t, platformEnv = {}) {
  const worker = await startWorker(t);
  const webUrl = await startWeb(t, worker.url, platformEnv);

  async function compare(headers) {
    const body = new FormData();
    body.append("reference", new Blob(["a"], { type: "image/png" }), "a.png");
    body.append("test", new Blob(["b"], { type: "image/png" }), "b.png");
    const response = await fetch(`${webUrl}/api/compare`, {
      method: "POST",
      headers,
      body,
    });
    return { response, payload: await response.json() };
  }

  async function assertAllowed(headers, label) {
    const before = worker.comparisons;
    const { response, payload } = await compare(headers);
    assert.equal(response.status, 200, `${label}: ${JSON.stringify(payload)}`);
    assert.deepEqual(payload, { jod: 10 }, label);
    assert.equal(worker.comparisons, before + 1, `${label} reaches the worker`);
  }

  async function assertLimited(headers, label) {
    const before = worker.comparisons;
    const { response, payload } = await compare(headers);
    assert.equal(response.status, 429, `${label}: ${JSON.stringify(payload)}`);
    assert.match(payload.error, /^Limit of 30 comparisons per hour reached\./);
    const retryAfter = Number(response.headers.get("retry-after"));
    assert.ok(retryAfter > 0 && retryAfter <= 3600, `Retry-After ${retryAfter}`);
    assert.equal(worker.comparisons, before, `${label} stays off the worker`);
  }

  /** Allows exactly the hourly limit, then refuses the next comparison. */
  async function assertHourlyLimit(headersFor) {
    for (let n = 1; n <= HOURLY_LIMIT; n += 1) {
      await assertAllowed(headersFor(n), `comparison ${n}`);
    }
    const next = HOURLY_LIMIT + 1;
    await assertLimited(headersFor(next), `comparison ${next}`);
  }

  return { assertAllowed, assertLimited, assertHourlyLimit };
}

test("Railway counts by X-Real-IP", TEST_OPTIONS, async (t) => {
  const app = await startApp(t);

  await app.assertHourlyLimit((n) => ({
    "X-Real-IP": VISITOR_A,
    "X-Forwarded-For": `198.51.100.${n}`,
  }));
  await app.assertAllowed({ "X-Real-IP": VISITOR_B }, "another visitor");
  await app.assertLimited({ "X-Real-IP": VISITOR_A }, "the first visitor again");
});

test("Cloud Run counts by the last X-Forwarded-For entry", TEST_OPTIONS, async (t) => {
  const app = await startApp(t, { K_SERVICE: "web" });

  await app.assertHourlyLimit((n) => ({
    "X-Forwarded-For": `198.51.100.${n}, ${VISITOR_A}`,
    "X-Real-IP": `192.0.2.${n}`,
  }));
  await app.assertAllowed(
    { "X-Forwarded-For": `${VISITOR_A}, ${VISITOR_B}` },
    "another visitor",
  );
  await app.assertLimited(
    { "X-Forwarded-For": VISITOR_A },
    "the first visitor again",
  );
});

test("Cloud Run still limits when the visitor address is missing", TEST_OPTIONS, async (t) => {
  const app = await startApp(t, { K_SERVICE: "web" });

  await t.test("no X-Forwarded-For", () =>
    app.assertHourlyLimit((n) => ({ "X-Real-IP": `192.0.2.${n}` })),
  );
  await t.test("blank last entry", () =>
    app.assertHourlyLimit((n) => ({ "X-Forwarded-For": `198.51.100.${n}, ` })),
  );
  await app.assertAllowed(
    { "X-Forwarded-For": VISITOR_A },
    "a visitor with an address",
  );
});

test("local mode has no hourly limit", TEST_OPTIONS, async (t) => {
  const app = await startApp(t);

  for (let n = 1; n <= HOURLY_LIMIT + 1; n += 1) {
    await app.assertAllowed({}, `comparison ${n}`);
  }
});

test("a page from an older deploy is told to reload", TEST_OPTIONS, async (t) => {
  const worker = await startWorker(t);
  const webUrl = await startWeb(t, worker.url, {});
  const response = await fetch(`${webUrl}/api/compare`, {
    method: "POST",
    headers: { Accept: "application/x-ndjson", "X-Build-Id": "older" },
    body: new FormData(),
  });

  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /Reload the page/);
  assert.equal(worker.comparisons, 0);
});
