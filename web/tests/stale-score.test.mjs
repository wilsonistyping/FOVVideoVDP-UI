// Drives the built page in an installed Chrome or Edge: `npm run build && npm test`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startWeb } from "./web-server.mjs";

const BROWSER = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((path) => path && existsSync(path));
const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

/** Answers each comparison after a second with its own score: 1.01, 1.02 and so on. */
async function startSlowWorker(t) {
  let runs = 0;
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      if (request.url !== "/compare") return response.end("{}");
      runs += 1;
      const result = {
        jod: 1 + runs / 100,
        width: 1280,
        height: 850,
        map: { dataUrl: PIXEL, width: 1, height: 1, peak: 1, exponent: 0.35 },
        gaze: null,
        device: "cpu",
        elapsedMs: 1,
      };
      setTimeout(() => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify(result));
      }, 1000);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

/** Opens a page and returns a function that runs code in it. */
async function openPage(t, url) {
  const profile = await mkdtemp(join(tmpdir(), "fvvdp-test-"));
  const browser = spawn(
    BROWSER,
    ["--headless=new", "--remote-debugging-port=0", "--no-first-run", `--user-data-dir=${profile}`, "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const exited = once(browser, "exit");
  let send;
  t.after(async () => {
    if (send) send("Browser.close").catch(() => {});
    else browser.kill();
    await exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  const port = await new Promise((resolve, reject) => {
    let output = "";
    browser.stderr.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);
      if (match) resolve(match[1]);
    });
    exited.then(() => reject(new Error(`browser exited:\n${output}`)));
  });
  let target;
  while (!target) {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = targets.find((entry) => entry.type === "page");
    if (!target) await new Promise((r) => setTimeout(r, 50));
  }

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, "open");
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  });
  let lastId = 0;
  send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++lastId;
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const { result, error } = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    assert.ok(!error && !result.exceptionDetails, JSON.stringify(error ?? result));
    return result.result.value;
  };

  // The load event marks the end of navigation, when code can run in the page.
  const loaded = new Promise((resolve) => {
    socket.addEventListener("message", ({ data }) => {
      if (JSON.parse(data).method === "Page.loadEventFired") resolve();
    });
  });
  await send("Page.enable");
  await send("Page.navigate", { url });
  await loaded;
  return evaluate;
}

const HELPERS = `
  window.wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.compareButton = () => [...document.querySelectorAll("button")]
    .find((b) => b.textContent.trim() === "Compare");
  window.until = async (check) => {
    for (let n = 0; n < 200; n += 1) {
      if (check()) return true;
      await wait(50);
    }
    return false;
  };
`;

test(
  "a score is dropped when the test image changes during its run",
  { timeout: 60_000, skip: !BROWSER && "no Chrome or Edge found" },
  async (t) => {
    const webUrl = await startWeb(t, await startSlowWorker(t), {});
    const evaluate = await openPage(t, webUrl);
    await evaluate(HELPERS);
    assert.ok(await evaluate("until(() => compareButton()?.disabled === false)"));

    // Compare is pressed before the page has made the copy for the new quality.
    await evaluate(`(async () => {
      const slider = document.getElementById("degrade-quality");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(slider, "0");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(20);
      compareButton().click();
      await wait(2500);
    })()`);
    assert.equal(await evaluate('document.body.innerText.includes("1.01")'), false);

    assert.ok(await evaluate("until(() => compareButton()?.disabled === false)"));
    await evaluate("compareButton().click()");
    assert.ok(
      await evaluate('until(() => /1\\.0[12]/.test(document.body.innerText))'),
      "the next run shows its score",
    );
  },
);
