import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const NEXT_BIN = createRequire(import.meta.url).resolve("next/dist/bin/next");
const START_TIMEOUT_MS = 30_000;

/** Starts the built app with empty counters and returns its address. */
export async function startWeb(t, workerUrl, platformEnv) {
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
