import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cli, server, workspace } from "./helpers.mjs";

const fast = ["--settle", "60", "--timeout", "1500"];

test("bad input fails early and predictably for JSON consumers", async () => {
  for (const command of [
    ["save", "https://example.test/"],
    ["diff", "localhost:3333"],
    ["check", "--depth", "1"],
    ["save", "localhost:3000", "--jobs", "0"],
    ["check", "--unexpected"],
    ["replay", "../invalid"],
    ["save", "localhost:3000", "--viewport", "1234"],
    ["save", "localhost:3000", "--limit", "0"],
  ]) {
    const { code, data } = await cli(...command);
    assert.equal(code, 2);
    assert.ok(data.error);
  }
});

test("save, check, replay and fix on a single URL retain the original expectation", async (t) => {
  const dir = await workspace(t);
  let broken = false;
  const app = await server((_, response) =>
    response.end(`<!doctype html>
    <button id="say">Say hello</button><div></div>
    <script>${broken ? "" : "document.querySelector('button').onclick=()=>document.querySelector('div').textContent='Hello'"} </script>`)
  );
  t.after(() => app.stop());
  const run = (...args) => cli(...args, "--out", dir);
  const saved = await run("save", app.url, ...fast);
  assert.equal(saved.code, 0, saved.stdout);
  assert.equal(saved.data.verified, 1);
  assert.equal(await readFile(join(dir, ".gitignore"), "utf8"), "*\n");
  const baseline = await readFile(saved.data.file, "utf8");
  assert.ok(JSON.parse(baseline).checks[0].image);

  const accidental = await run("save", app.url);
  assert.equal(accidental.code, 2);
  assert.match(accidental.data.error, /--replace/);

  broken = true;
  const unusable = await run("save", app.url, "--replace", ...fast);
  assert.equal(unusable.code, 2);
  assert.match(unusable.data.error, /Nothing was saved/);
  assert.equal(await readFile(saved.data.file, "utf8"), baseline);
  const check = await run("check");
  assert.equal(check.code, 1, check.stdout);
  assert.equal(check.data.counts.broken, 1);
  assert.ok(!check.stdout.includes("image"));
  assert.match(await readFile(check.data.file, "utf8"), /data:image/);
  const id = check.data.results.find((r) => r.grade === "broken").id;
  const report = await readFile(join(dir, "report.json"), "utf8");
  assert.equal(JSON.parse(report).results[1].id, id);
  const prompt = await run("export", id);
  assert.match(prompt.data.content, /Say hello/);
  const spec = await run("export", id, "--format", "test");
  assert.match(spec.data.content, /expect.*getByText\("Hello"/);
  assert.equal((await run("export", "not-a-path")).code, 2);

  const bad = await run("replay", id);
  assert.equal(bad.code, 1);
  assert.equal(bad.data.results.length, 1);
  assert.equal(bad.data.file, join(dir, "replays", id, "report.html"));
  broken = false;
  const fixed = await run("replay", id, app.url);
  assert.equal(fixed.code, 0, fixed.stdout);
  assert.equal(fixed.data.counts.same, 1);
  assert.equal(await readFile(join(dir, "report.json"), "utf8"), report);
  const passed = await run("check", "--no-screenshots");
  assert.equal(passed.code, 0);
  assert.doesNotMatch(await readFile(passed.data.file, "utf8"), /\/9j\/4A[A-Za-z0-9/]{30}/);
  assert.equal(await readFile(saved.data.file, "utf8"), baseline);
});

test("diff reports changed copy, skips sensitive actions, supports mobile and text-only output", async (t) => {
  const dir = await workspace(t);
  const app = await server((req, res) =>
    res.end(`<html><body>
    <button onclick="this.nextElementSibling.textContent='${req.url === "/new/" ? "€9" : "€0"}'">Cost</button><p></p>
    <button>Delete</button></body></html>`)
  );
  t.after(() => app.stop());
  const run = (...args) =>
    cli(
      "diff",
      app.url + "/old/",
      ...args,
      ...fast,
      "--out",
      dir,
      "--viewport",
      "mobile",
      "--no-screenshots"
    );
  const changed = await run(app.url + "/new/");
  assert.equal(changed.code, 1, changed.stdout);
  assert.equal(changed.data.settings.width, 390);
  assert.equal(changed.data.counts.changed, 1);
  assert.equal(changed.data.skipped[0].reason, "Potential side effect");
  assert.doesNotMatch(await readFile(changed.data.file, "utf8"), /\/9j\/4A[A-Za-z0-9/]{30}/);
  const original = await run(app.url + "/old/");
  assert.equal(original.code, 0, original.stdout);
  const strict = await run(app.url + "/old/", "--strict");
  assert.equal(strict.code, 2);
  assert.ok(!(await readdir(dir)).includes("baseline.json"));
});

test("malformed baseline cannot direct a check", async (t) => {
  const dir = await workspace(t);
  await writeFile(join(dir, "baseline.json"), "{bad");
  const failed = await cli("check", "--out", dir);
  assert.equal(failed.code, 2);
  assert.match(failed.data.error, /Malformed JSON/);
});

test("named steps check a sequence of persistent buttons and keep the normal action policy", async (t) => {
  const dir = await workspace(t);
  const app = await server((req, res) =>
    res.end(`<html><body>
    <button id="a" onclick="this.setAttribute('aria-pressed','true')">Option</button>
    <button onclick="if(document.querySelector('#a').hasAttribute('aria-pressed'))document.querySelector('p').textContent='${req.url === "/old/" ? "10 USD" : "12 USD"}'">Price</button>
    <button>Delete</button><p></p></body></html>`)
  );
  t.after(() => app.stop());
  const run = (...args) =>
    cli("diff", app.url + "/old/", app.url + "/new/", ...args, ...fast, "--out", dir, "--no-screenshots");
  const report = await run("--step", "Option", "--step", "Price");
  assert.equal(report.code, 1, report.stdout);
  assert.equal(report.data.counts.changed, 1);
  assert.deepEqual(
    report.data.results.at(-1).path.map((c) => c.name),
    ["Option", "Price"]
  );
  assert.match((await run("--step", "Delete")).data.error, /Potential side effect/);
  assert.match((await run("--step", "Missing")).data.error, /not visible/);
});
