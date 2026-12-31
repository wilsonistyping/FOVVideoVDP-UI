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

test("an oversized upload is refused before it is all read", TEST_OPTIONS, async (t) => {
  const worker = await startWorker(t);
  const webUrl = await startWeb(t, worker.url, {});
  const megabyte = new Uint8Array(1024 * 1024);
  let sent = 0;
  // A stream has no Content-Length, so the server has to count.
  const body = new ReadableStream({
    pull(controller) {
      if (sent === 0) {
        controller.enqueue(
          new TextEncoder().encode(
            '--b\r\nContent-Disposition: form-data; name="reference"; filename="a.png"\r\n\r\n',
          ),
        );
      }
      sent += 1;
      if (sent > 60) controller.close();
      else controller.enqueue(megabyte);
    },
  });
  const response = await fetch(`${webUrl}/api/compare`, {
    method: "POST",
    headers: { "Content-Type": "multipart/form-data; boundary=b" },
    body,
    duplex: "half",
  });

  assert.equal(response.status, 413);
  assert.equal(worker.comparisons, 0);
});

test("running comparisons are capped and free their slot", TEST_OPTIONS, async (t) => {
  // Holds every comparison open until the test lets it finish.
  const held = [];
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => held.push(response));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const webUrl = await startWeb(t, `http://127.0.0.1:${server.address().port}`, {});

  function compare(visitor, { stream = false, signal } = {}) {
    const body = new FormData();
    body.append("reference", new Blob(["a"], { type: "image/png" }), "a.png");
    body.append("test", new Blob(["b"], { type: "image/png" }), "b.png");
    return fetch(`${webUrl}/api/compare`, {
      method: "POST",
      headers: {
        "X-Real-IP": visitor,
        ...(stream && { Accept: "application/x-ndjson" }),
      },
      body,
      signal,
    });
  }
  async function untilHeld(count) {
    while (held.length < count) await new Promise((r) => setTimeout(r, 20));
  }
  async function untilAccepted(visitor, count) {
    for (;;) {
      const attempt = compare(visitor);
      const refused = await Promise.race([
        attempt.then((r) => r.status === 429),
        untilHeld(count).then(() => false),
      ]);
      if (!refused) return attempt;
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  const abort = new AbortController();
  const plain = compare(VISITOR_A);
  const streamed = await compare(VISITOR_A, { stream: true });
  const canceled = await compare(VISITOR_A, { stream: true, signal: abort.signal });
  await untilHeld(3);
  assert.equal((await compare(VISITOR_A)).status, 429, "fourth for one visitor");

  const others = Array.from({ length: 5 }, (_, n) => compare(`198.51.100.${n}`));
  await untilHeld(8);
  assert.equal((await compare(VISITOR_B)).status, 429, "ninth for the site");

  abort.abort();
  await canceled.text().catch(() => {});
  const afterCancel = untilAccepted(VISITOR_B, 9);
  await untilHeld(9);

  for (const response of held) {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ jod: 10 }));
  }
  assert.equal((await plain).status, 200);
  assert.match(await streamed.text(), /"type":"result"/);
  for (const response of await Promise.all(others)) assert.equal(response.status, 200);
  await afterCancel;

  // All eight slots are free again, including the streamed ones.
  const again = [1, 2, 3].map(() => compare(VISITOR_A));
  await untilHeld(12);
  for (const response of held.slice(9)) response.end("{}");
  for (const response of await Promise.all(again)) assert.equal(response.status, 200);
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
