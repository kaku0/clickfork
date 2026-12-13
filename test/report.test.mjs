import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launch } from "../dist/browser.js";
import { startDemo } from "../dist/demo.js";
import { renderReport } from "../dist/report.js";
import { playwrightTest } from "../dist/export.js";
import { cli, runDrafts, server, workspace } from "./helpers.mjs";

test("the exported test clicks the nested label and verifies a rename on the same DOM hook", async (t) => {
  const dir = await workspace(t);
  const app = await server((req, res) => {
    // Both versions work when the middle of the wide button is clicked.
    // Only the working version also responds to a click on the visible text.
    const condition = req.url === "/before/" ? "" : "if (event.target === this) ";
    const message = "Playing now " + "track details ".repeat(24);
    res.end(`<!doctype html><button id="player" data-testid="transport" style="width:600px;text-align:left"
      onclick="${condition}{ this.textContent='Pause'; document.querySelector('#state').hidden=false }"><span>Play</span></button>
      <p hidden>${message}</p><p id="state" hidden>${message}</p>`);
  });
  t.after(() => app.stop());
  const before = app.url + "/before/";
  const after = app.url + "/after/";
  const comparison = await cli("diff", before, after, "--out", dir, "--step", "Play", "--no-screenshots");
  assert.equal(comparison.code, 1, comparison.stdout);
  const id = comparison.data.results.find((r) => r.grade === "broken").id;
  const spec = await cli("export", id, "--out", dir, "--format", "test");
  assert.equal(spec.code, 0, spec.stdout);
  assert.match(spec.data.content, /evaluate\(labelPoint/);
  assert.match(spec.data.content, /getByText\("Playing now .*exact: false/);
  const ok = await runDrafts([spec.data.content], before);
  assert.equal(ok.stats.expected, 1);
  const bad = await runDrafts([spec.data.content], after);
  assert.equal(bad.stats.unexpected, 1);
  assert.match(bad.suites[0].specs[0].tests[0].results[0].error.message, /Pause/);
});

test("the public demo, offline report and exported tests agree on two regressions", async (t) => {
  const dir = await workspace(t);
  const demo = await cli("demo", "--out", dir, "--settle", "90");
  assert.equal(demo.code, 0, demo.data.error);
  assert.deepEqual(demo.data.counts, { broken: 1, changed: 1, same: 4, uncertain: 0, skipped: 1 });
  const result = demo.data.results.find((row) => row.grade === "broken");
  const browser = await launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true });
  const errors = [];
  const network = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) network.push(r.url());
  });
  page.setDefaultTimeout(4000);
  await page.goto(pathToFileURL(demo.data.file).href);

  await t.test("the report works from disk with no network or companion files", async () => {
    assert.match(await page.locator("h1").textContent(), /Add to bag.*stopped working/);
    assert.equal(await page.locator("#list .route").count(), 7);
    assert.equal(await page.locator(".frames img").count(), 2);
    assert.ok(
      await page.locator("img").evaluateAll((images) => images.every((img) => img.naturalWidth > 200))
    );
    await page.getByText("Findings", { exact: false }).first().click();
    assert.equal(await page.locator("#list .route").count(), 2);
    await page.getByText("Delivery details", { exact: true }).first().click();
    assert.match(await page.locator("#panel").innerText(), /Free delivery/);
    await page.keyboard.press("k");
    assert.match(await page.locator("h1").innerText(), /stopped working/);
    await page.locator('[data-action="overlay"]').click();
    await page.locator("#wipe").fill("28");
    assert.equal(
      await page.locator(".compare").evaluate((el) => el.style.getPropertyValue("--split")),
      "28%"
    );
    await page.locator('[data-action="overlay"]').click();
    await page.locator('[data-action="before"]').first().click();
    assert.equal(await page.locator("dialog[open]").count(), 1);
    await page.keyboard.press("Escape");
    await page.locator('[data-action="play"]').click();
    await page.waitForFunction(() => document.querySelector(".play")?.innerText === "Play path", undefined, {
      timeout: 5000,
    });
    assert.equal(await page.locator(".step[aria-pressed=true]").getAttribute("data-step"), result.id);
    await page.locator('[data-tab="prompt"]').click();
    assert.match(await page.locator("pre").textContent(), /Click the button "Add to bag"/);
    await page.locator('[data-tab="spec"]').click();
    assert.match(await page.locator("pre").textContent(), /@playwright\/test/);
    await page.locator('[data-action="info"]').click();
    assert.match(await page.locator("dialog").innerText(), /Run details/);
    await page.keyboard.press("Escape");
    assert.deepEqual(network, []);
    assert.deepEqual(errors, []);
  });

  await t.test(
    "downloaded GIF and PNG contain only the selected path frames and also work offline",
    async () => {
      await page.locator('[data-action="export"]').click();
      for (const [format, frames] of [
        ["gif", 3],
        ["png", 1],
      ]) {
        await page.locator(`[data-format="${format}"]`).click();
        const link = page.getByRole("link", { name: "Save " + format.toUpperCase() });
        await link.waitFor();
        const downloading = page.waitForEvent("download");
        await link.click();
        const download = await downloading;
        assert.equal(download.suggestedFilename(), `clickfork-${result.id}.${format}`);
        const raw = await readFile(await download.path());
        assert.ok(raw.length > 10_000);
        assert.ok(!raw.includes("127.0.0.1"));
        const decoded = await page.evaluate(
          async ({ bytes, type }) => {
            const reader = new ImageDecoder({
              data: Uint8Array.from(atob(bytes), (s) => s.charCodeAt(0)),
              type,
            });
            await reader.tracks.ready;
            const count = reader.tracks.selectedTrack.frameCount;
            const { image } = await reader.decode({ frameIndex: count - 1 });
            const dimensions = [image.displayWidth, image.displayHeight];
            image.close();
            reader.close();
            return { count, dimensions };
          },
          { bytes: raw.toString("base64"), type: "image/" + format }
        );
        assert.equal(decoded.count, frames);
        assert.equal(decoded.dimensions[0], 1360);
      }
      await page.keyboard.press("Escape");
      assert.deepEqual(network, []);
    }
  );

  await t.test("report navigation and filters fit phone and desktop widths", async () => {
    for (const width of [320, 390, 750, 861, 1024, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      const overflow = await page.evaluate(() =>
        ["body", "main", "#panel"].filter((s) => {
          const el = document.querySelector(s);
          return el.scrollWidth > el.clientWidth + 1;
        })
      );
      assert.deepEqual(overflow, [], "overflow at " + width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-action="rail"]').click();
    await page.locator("#search").fill("delivery");
    assert.equal(await page.locator("#list .route").count(), 1);
    await page.keyboard.press("Enter");
    assert.match(await page.locator("h1").textContent(), /changed/);
    assert.equal(await page.locator("#rail").isVisible(), false);
  });

  await t.test("captured page labels are inert strings, even with HTML-like content", async () => {
    const report = structuredClone(demo.data);
    const hostile = 'A & B </script><b id="literal"> text & “quotes”';
    report.results.find((row) => row.grade === "broken").path.at(-1).name = hostile;
    const safePath = join(dir, "text-only.html");
    await writeFile(safePath, await renderReport(report));
    await page.goto(pathToFileURL(safePath).href);
    assert.equal(await page.locator("#literal").count(), 0);
    assert.equal(await page.locator('[data-action="export"]').count(), 0);
    assert.ok((await page.locator(".steps").textContent()).includes(hostile));
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
  });

  await t.test(
    "generated Playwright specs pass on the starting build and fail on the intended assertions",
    async (t) => {
      const app = await startDemo();
      t.after(() => app.close());
      const report = JSON.parse(await readFile(join(dir, "report.json"), "utf8"));
      const specs = report.results.map((row) => playwrightTest(report, row)).filter(Boolean);
      assert.equal(specs.length, 6);
      const before = await runDrafts(specs, app.before);
      assert.equal(before.stats.expected, 6, JSON.stringify(before.errors));
      assert.equal(before.stats.unexpected, 0);
      const after = await runDrafts(specs, app.after);
      assert.equal(after.stats.expected, 4);
      assert.equal(after.stats.unexpected, 2);
      const failed = after.suites.flatMap((s) => s.specs).filter((spec) => !spec.ok);
      assert.deepEqual(failed.map((spec) => spec.title).sort(), [
        "Choose edition → Add to bag",
        "Delivery details",
      ]);
      for (const spec of failed) assert.match(spec.tests[0].results[0].error.message, /toBeVisible/);
    }
  );
});
