import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { launch, runPath } from "../dist/browser.js";
import { inspect } from "../dist/inspect.js";
import { discover, compare, exitCode } from "../dist/explore.js";
import { defaults, describePath } from "../dist/model.js";
import { server } from "./helpers.mjs";

const settings = { ...defaults, settle: 75, timeout: 1700, screenshots: false, limit: 20 };
const button = (name) => ({ role: "button", name });
const ui = (markup, script = "") =>
  `<!doctype html><meta charset="utf-8"><body>${markup}<script>${script}</script>`;

let app, foreign, browser;
let writes = 0,
  external = 0;
const paths = (opts = {}) => ({ browser, settings: { ...settings, ...opts }, jobs: 4 });
const config = (slug, opts) => ({ ...paths(opts), url: app.url + "/" + slug + "/" });
const probe = (slug, path, opts) => runPath(config(slug, opts), path);

before(async () => {
  browser = await launch();
  foreign = await server((_, res) => {
    external++;
    res.end("unused");
  });
  app = await server((req, res) => {
    if (req.method !== "GET") writes++;
    const path = req.url.split("/")[1];
    switch (path) {
      case "stable":
      case "edited": {
        const edited = path === "edited";
        const buttons = [
          '<button id=product onclick="show()">Product</button>',
          "<button id=check>Select</button>",
          "<button id=about>About</button>",
          '<a href="./faq/">FAQ</a>',
          "<button id=slow>Slow</button>",
          "<button id=enable>Enable</button>",
          "<button id=extra disabled>Extra</button>",
        ];
        if (req.url.endsWith("/faq/")) {
          res.end(ui("<p>FAQ page</p>"));
          return;
        }
        res.end(
          ui(
            `<h1>${edited ? "Rebranded" : "Original"}</h1>
          ${(edited ? buttons.reverse() : buttons).join("")}<div id=area></div>`,
            `
          const area = document.querySelector("#area");
          const show = () => {
            area.innerHTML = '<button id=details>More details</button>';
            document.querySelector("#details").onclick = () => { ${edited ? "" : "area.textContent='Original details'"} };
          };
          document.querySelector("#check").onclick = e => e.target.setAttribute('aria-pressed','true');
          document.querySelector("#about").onclick = () => area.textContent = '${edited ? "Revised" : "Welcome"}';
          document.querySelector("#slow").onclick = () => setTimeout(()=>area.textContent='Loaded', 35);
          document.querySelector("#enable").onclick = () => document.querySelector("#extra").disabled=false;
          document.querySelector("#extra").onclick = () => area.textContent="Done";
        `
          )
        );
        return;
      }
      case "crowded":
        res.end(
          ui(`<nav>${Array.from({ length: 22 }, (_, i) => `<a href="#${i}">Article ${i}</a>`).join("")}</nav>
          <main><button aria-expanded="false" onclick="document.querySelector('section').hidden=false">Details</button>
          <section hidden><button onclick="this.setAttribute('aria-pressed','true')">Pick size</button></section></main>`)
        );
        return;
      case "guards":
        res.end(
          ui(`<button>Delete account</button><form><button>Go</button></form>
          <a download href="/file">PDF</a><a href="${foreign.url}">Elsewhere</a>
          <button onclick="fetch('/write',{method:'POST'})">Local request</button>
          <button onclick="fetch('${foreign.url}')">Remote request</button>
          <a href="/redirect">Redirect</a>
          <button onclick="alert(1)">Dialog</button>
          <button onclick="document.body.innerText='ok'">Details</button>`)
        );
        return;
      case "redirect":
        res.writeHead(302, { location: foreign.url });
        res.end();
        return;
      case "local-redirect":
        res.writeHead(302, { location: "/done/" });
        res.end();
        return;
      case "done":
        res.end(ui("OK"));
        return;
      case "cards":
        res.end(
          ui(`<article><h2>A</h2><button onclick="this.setAttribute('aria-pressed','true')">Details</button></article>
          <article><h2>B</h2><button onclick="this.setAttribute('aria-pressed','true')">Details</button></article>
          <button>Again</button><button>Again</button>`)
        );
        return;
      case "storage":
        res.end(
          ui(
            "<button>Store</button><div></div>",
            `
        document.querySelector('button').onclick=()=>{
          document.querySelector('div').textContent=localStorage.getItem('saved')||'First visit';
          localStorage.setItem('saved','Repeated');
        }`
          )
        );
        return;
      case "states":
        res.end(
          ui(`<button disabled>Disabled</button><button onclick="throw new Error('Oops')">Crash</button>
          <label><input type=checkbox>Featured</label>
          <button hidden>Invisible</button><details><summary>Expand</summary>Panel</details>
          <button style="pointer-events:none">Obstructed</button>`)
        );
        return;
      case "scoped":
        res.end(
          ui(`<button>Outside</button><div id=content><button onclick="document.querySelector('#price').textContent='New'">Change</button>
          <aside><button>Ad</button><b>Private info</b></aside><p id=price>Old</p><input type=password value="sample"></div>`)
        );
        return;
      case "labels":
        res.end(
          ui(`<article><h2>Mode <span class="ignore">Private heading</span></h2>
        <button role="switch" aria-checked="false" onclick="this.setAttribute('aria-checked','true')">
          Lights <span aria-hidden="true">Off</span><i class="ignore">Private price</i>
        </button>
        <span id="secret" class="ignore">Private name</span><button aria-labelledby="secret">Fallback</button>
        <button aria-labelledby="label"></button><span hidden id="label">Invisible label</span>
        <label><input type="checkbox">Featured <span class="ignore">Private badge</span></label>
        <div contenteditable>Private value <button>Private action</button></div></article>`)
        );
        return;
      case "variable":
        res.end(
          ui(`<button onclick="document.querySelector('p').textContent=Math.random()">Random</button><p></p>`)
        );
        return;
      case "empty":
        res.end(ui("<h1>Empty</h1>"));
        return;
      case "failure":
        res.writeHead(503).end("Not ready");
        return;
      default:
        res.end(ui("Not found"));
        return;
    }
  });
});

after(async () => {
  await browser?.close();
  await app?.stop();
  await foreign?.stop();
});

test("exploration finds nested and newly enabled paths, tolerates restyling and detects two changes", async () => {
  const baseline = await discover(config("stable"));
  const recorded = baseline.checks.map((check) => describePath(check.path));
  assert.ok(recorded.includes("Product → More details"), recorded.join());
  assert.ok(recorded.includes("Enable → Extra"));
  assert.equal(recorded.filter((path) => path.includes("→")).length, 2);
  const report = await compare({ ...config("edited"), baseline, startTime: Date.now() });
  const result = (label) => report.results.find((r) => describePath(r.path) === label);
  assert.equal(result("Product → More details").grade, "broken");
  assert.equal(result("Product → More details").repeated, true);
  assert.equal(result("About").grade, "changed");
  for (const name of ["Select", "Slow", "FAQ", "Enable → Extra"])
    assert.equal(result(name).grade, "same", name);
  assert.equal(report.counts.broken, 1);
  assert.equal(report.counts.changed, 1);
  assert.equal(report.counts.uncertain, 0);
});

test("path budget works without a terminal progress callback", async () => {
  const base = await discover(config("stable", { limit: 1 }));
  assert.equal(base.checks.length, 2);
  assert.ok(base.skipped.some((row) => row.reason === "Path limit"));
});

test("a crowded navigation bar leaves room for a nested click and spare slots return to the page", async () => {
  const base = await discover(config("crowded", { limit: 2 }));
  assert.deepEqual(
    base.checks.slice(1).map((row) => describePath(row.path)),
    ["Details", "Details → Pick size"]
  );
  assert.equal(base.skipped.find((row) => row.reason === "Path limit").count, 22);
  const backfill = await discover(config("crowded", { limit: 4, scope: "nav" }));
  assert.equal(backfill.checks.length, 5);
  assert.ok(backfill.checks.slice(1).every((row) => row.path.length === 1 && row.path[0].role === "link"));
  const shallow = await discover(config("crowded", { limit: 2, depth: 1 }));
  assert.deepEqual(
    shallow.checks.slice(1).map((row) => describePath(row.path)),
    ["Details", "Article 0"]
  );
});

test("browser sessions do not share local storage", async () => {
  for (let i = 0; i < 2; i++) {
    const { observation } = await probe("storage", [button("Store")]);
    assert.deepEqual(observation.facts, [{ kind: "added", value: "First visit" }]);
  }
});

test("guard blocks writes, off-origin requests and redirects, dialogs, downloads and form submits", async () => {
  const samples = ["Delete account", "Go", "Local request", "Remote request", "Dialog"].map(button);
  for (const name of ["PDF", "Elsewhere", "Redirect"]) samples.push({ name, role: "link" });
  for (const target of samples) {
    const { observation } = await probe("guards", [target]);
    assert.equal(observation.status, "blocked", `${target.name} ${JSON.stringify(observation)}`);
  }
  assert.equal(writes, 0);
  assert.equal(external, 0);
  const result = await probe("local-redirect", []);
  assert.equal(result.observation.status, "ok");
  assert.equal(result.snapshot.route, "/done/");
});

test("duplicates with distinct headings can be explored, unresolved duplicates are left alone", async () => {
  const base = await discover(config("cards"));
  assert.deepEqual(
    base.checks.map((row) => describePath(row.path)),
    ["Open page", "Details (A)", "Details (B)"]
  );
  assert.ok(base.skipped.some((s) => s.reason === "Ambiguous controls"));
});

test("real Chromium distinguishes disabled, missing, obstructed and erroring controls", async () => {
  for (const [name, status] of [
    ["Disabled", "disabled"],
    ["Invisible", "missing"],
    ["Crash", "error"],
    ["Obstructed", "unreachable"],
  ]) {
    const result = await probe("states", [button(name)], { timeout: 600 });
    assert.equal(result.observation.status, status);
  }
});

test("native details and checkbox expose state even without a label change", async () => {
  for (const [role, name, key] of [
    ["summary", "Expand", "open"],
    ["checkbox", "Featured", "checked"],
  ]) {
    const result = await probe("states", [{ role, name }]);
    assert.equal(result.observation.status, "ok");
    assert.ok(
      result.observation.facts.some((f) => f.kind === "state" && f.key === key && f.value === "true")
    );
  }
});

test("scope and masks exclude interactions and ignored content; invalid selectors are reported", async () => {
  const result = await probe("scoped", [], { scope: "#content", ignore: "aside", screenshots: true });
  assert.equal(result.observation.status, "ok");
  assert.ok(result.image?.startsWith("/9j/"), result.observation.notes.join());
  assert.ok(!result.snapshot.lines.includes("Private info"));
  assert.equal(result.snapshot.controls.find((c) => c.name === "Outside").skip, "Outside scope");
  assert.ok(!result.snapshot.controls.some((c) => c.name === "Ad"));
  await assert.rejects(probe("scoped", [], { ignore: "not[" }), /Invalid CSS/);
});

test("nested masks apply to headings, linked names and labels, while hidden ARIA labels still work", async () => {
  const result = await probe("labels", [{ role: "switch", name: "Lights" }], { ignore: ".ignore" });
  assert.equal(result.observation.status, "ok");
  assert.doesNotMatch(JSON.stringify(result), /Private/);
  assert.deepEqual(
    result.snapshot.controls.map((c) => c.name),
    ["Lights", "Fallback", "Invisible label", "Featured"]
  );
  assert.equal(result.snapshot.controls[0].region, "Mode");
  assert.equal(result.observation.facts[0].key, "aria-checked");
});

test("a control inserted after inspection cannot hijack a click by taking its index", async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.setContent(`<button onclick="this.textContent='Done'">Ready</button>`);
  const inspected = await inspect(page, new URL(app.url), settings, button("Ready"));
  await page.evaluate(() => document.body.insertAdjacentHTML("afterbegin", "<button>New</button>"));
  await inspected.button.click();
  assert.deepEqual(await page.locator("button").allTextContents(), ["New", "Done"]);
  await inspected.button.dispose();
});

test("a random-only effect is uncertain and cannot become a regression", async () => {
  const baseline = await discover(config("variable"));
  assert.equal(baseline.checks[1].expected.status, "unstable");
  const report = await compare({ ...config("variable"), baseline, startTime: Date.now() });
  assert.equal(report.counts.uncertain, 1);
  assert.equal(report.counts.broken, 0);
});

test("the starting URL is relative to each build, but a change made by a click remains visible", async () => {
  const start = { ...config("storage"), url: app.url + "/storage/?variant=old#one" };
  const baseline = await discover(start);
  const report = await compare({
    ...start,
    url: app.url + "/storage/?variant=new#two",
    baseline,
    startTime: Date.now(),
  });
  assert.equal(report.counts.same, 2);
  assert.equal(exitCode(report), 0);
});

test("a stopped preview server leaves the comparison incomplete and HTTP errors still fail it", async () => {
  const baseline = await discover(config("storage"));
  const closed = await server((_, res) => res.end("unused"));
  await closed.stop();
  const unavailable = await compare({
    ...config("storage"),
    url: closed.url,
    baseline,
    startTime: Date.now(),
  });
  assert.equal(unavailable.results[0].actual.status, "unavailable");
  assert.equal(unavailable.counts.broken, 0);
  assert.equal(unavailable.counts.skipped, 1);
  assert.equal(exitCode(unavailable), 2);
  const serverError = await compare({ ...config("failure"), baseline, startTime: Date.now() });
  assert.equal(serverError.counts.broken, 1);
  assert.equal(exitCode(serverError), 1);
});

test("broken entry page fails capture; empty app produces no click evidence", async () => {
  await assert.rejects(discover(config("failure")), /HTTP 503/);
  const baseline = await discover(config("empty"));
  assert.equal(baseline.checks.length, 1);
});
