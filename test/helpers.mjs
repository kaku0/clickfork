import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

export const root = fileURLToPath(new URL("../", import.meta.url));

export async function server(handler) {
  const app = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    handler(req, res);
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  return {
    url: "http://127.0.0.1:" + app.address().port,
    async stop() {
      app.closeAllConnections();
      app.close();
      await once(app, "close");
    },
  };
}

export async function workspace(t, parent = tmpdir()) {
  const dir = await mkdtemp(join(parent, "clickfork-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

export async function nodeRun(args, opts = {}) {
  const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
  let stdout = "",
    stderr = "";
  child.stdout.on("data", (data) => (stdout += data));
  child.stderr.on("data", (data) => (stderr += data));
  const [code] = await once(child, "close");
  return { code, stdout, stderr };
}

export async function cli(...args) {
  const result = await nodeRun([join(root, "dist/cli.js"), ...args, "--json"]);
  try {
    return { ...result, data: JSON.parse(result.stdout) };
  } catch {
    throw new Error(JSON.stringify(result).slice(0, 1000));
  }
}

// Keep generated specs under the checkout so they resolve its @playwright/test.
// Both the test code and the Playwright output go into a disposable directory.
export async function runDrafts(specs, url) {
  const dir = await mkdtemp(join(root, "clickfork-test-"));
  try {
    await writeFile(
      join(dir, "playwright.config.mjs"),
      'export default { testDir: ".", outputDir: "./results", respectGitIgnore: false, timeout: 8500, expect: { timeout: 1600 }, workers: 3, reporter: "json" };'
    );
    for (const [i, spec] of specs.entries()) await writeFile(join(dir, i + ".spec.mjs"), spec);
    const env = { ...process.env };
    if (url) env.CLICKFORK_URL = url;
    else delete env.CLICKFORK_URL;
    const result = await nodeRun([join(root, "node_modules/@playwright/test/cli.js"), "test"], {
      cwd: dir,
      env,
    });
    const data = JSON.parse(result.stdout);
    if (data.errors.length || data.stats.expected + data.stats.unexpected !== specs.length)
      throw new Error("Could not run all drafts. " + JSON.stringify(data.errors).slice(0, 1000));
    return data;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
