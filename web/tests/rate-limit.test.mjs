// Runs against a production build: `npm run build && npm test`.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import { test } from "node:test";
import { startWeb } from "./web-server.mjs";

const HOURLY_LIMIT = 30;
const VISITOR_A = "203.0.113.10";
const VISITOR_B = "203.0.113.20";
const TEST_OPTIONS = { timeout: 120_000 };

function imagePair() {
  const body = new FormData();
  body.append("reference", new Blob(["a"], { type: "image/png" }), "a.png");
  body.append("test", new Blob(["b"], { type: "image/png" }), "b.png");
  return body;
}

/** Stands in for the scoring worker and counts the comparisons that reach it. */
async function startWorker(t) {
  const worker = { url: "", comparisons: 0 };
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      if (request.url === "/compare") worker.comparisons += 1;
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

async function startApp(t, platformEnv = {}) {
  const worker = await startWorker(t);
  const webUrl = await startWeb(t, worker.url, platformEnv);

  async function compare(headers) {
    const response = await fetch(`${webUrl}/api/compare`, {
      method: "POST",
      headers,
      body: imagePair(),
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
    request.on("end", () => {
      if (request.url === "/compare") held.push(response);
      else response.end("{}");
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const webUrl = await startWeb(t, `http://127.0.0.1:${server.address().port}`, {});

  function compare(visitor, { stream = false, signal } = {}) {
    return fetch(`${webUrl}/api/compare`, {
      method: "POST",
      headers: {
        "X-Real-IP": visitor,
        ...(stream && { Accept: "application/x-ndjson" }),
      },
      body: imagePair(),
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

test("only scored comparisons use up the site's day", TEST_OPTIONS, async (t) => {
  const DAILY_LIMIT = 300;
  let readable = false;
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      if (request.url === "/compare" && !readable) response.statusCode = 422;
      response.end("{}");
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const webUrl = await startWeb(t, `http://127.0.0.1:${server.address().port}`, {});
  let visitors = 0;
  async function send(body) {
    visitors += 1;
    const response = await fetch(`${webUrl}/api/compare`, {
      method: "POST",
      headers: { "X-Real-IP": `visitor-${visitors}` },
      body,
    });
    await response.arrayBuffer();
    return response.status;
  }

  for (let n = 0; n <= DAILY_LIMIT; n += 1) assert.equal(await send(new FormData()), 400);
  for (let n = 0; n <= DAILY_LIMIT; n += 1) assert.equal(await send(imagePair()), 422);
  readable = true;
  for (let n = 0; n < DAILY_LIMIT; n += 1) assert.equal(await send(imagePair()), 200);
  assert.equal(await send(imagePair()), 429);
});

test("a stalled upload ends and frees its slot", TEST_OPTIONS, async (t) => {
  const worker = await startWorker(t);
  const webUrl = await startWeb(t, worker.url, {});
  const stalled = [1, 2, 3].map(() => {
    const upload = httpRequest(`${webUrl}/api/compare`, {
      method: "POST",
      headers: {
        "X-Real-IP": VISITOR_A,
        "Content-Type": "multipart/form-data; boundary=b",
        "Content-Length": "1000",
      },
    });
    upload.on("error", () => {});
    upload.write("--b\r\n");
    t.after(() => upload.destroy());
    return once(upload, "response");
  });
  const compare = () =>
    fetch(`${webUrl}/api/compare`, {
      method: "POST",
      headers: { "X-Real-IP": VISITOR_A },
      body: imagePair(),
    });
  await new Promise((r) => setTimeout(r, 1_000));
  assert.equal((await compare()).status, 429, "all three slots are held");

  for (const [response] of await Promise.all(stalled)) assert.equal(response.statusCode, 408);
  assert.equal((await compare()).status, 200);
});

test("a comparison is sent once when the worker drops it", TEST_OPTIONS, async (t) => {
  let sent = 0;
  const server = createServer((request, response) => {
    if (request.url !== "/compare") return response.end("{}");
    sent += 1;
    request.resume();
    request.on("end", () => request.socket.destroy());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const webUrl = await startWeb(t, `http://127.0.0.1:${server.address().port}`, {});
  const response = await fetch(`${webUrl}/api/compare`, {
    method: "POST",
    body: imagePair(),
    signal: AbortSignal.timeout(10_000),
  });

  assert.equal(response.status, 502);
  assert.equal(sent, 1);
});

test("a comparison waits for a sleeping worker to boot", TEST_OPTIONS, async (t) => {
  const sleeping = createServer();
  sleeping.listen(0, "127.0.0.1");
  await once(sleeping, "listening");
  const { port } = sleeping.address();
  sleeping.close();
  await once(sleeping, "close");

  let sent = 0;
  // Drops its first connections, then answers.
  let drops = 2;
  const server = createServer((request, response) => {
    if (drops > 0) {
      drops -= 1;
      return request.socket.destroy();
    }
    if (request.url === "/compare") sent += 1;
    request.resume();
    request.on("end", () => response.end(JSON.stringify({ jod: 10 })));
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const webUrl = await startWeb(t, `http://127.0.0.1:${port}`, {});
  const pending = fetch(`${webUrl}/api/compare`, { method: "POST", body: imagePair() });
  await new Promise((r) => setTimeout(r, 1_500));
  server.listen(port, "127.0.0.1");

  assert.deepEqual(await (await pending).json(), { jod: 10 });
  assert.equal(sent, 1);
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
