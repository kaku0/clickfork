// Optional validation with a local copy of the W3C WAI-ARIA Authoring Practices Guide.
// See README for the source revision. No third-party markup or scripts are redistributed.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { launch } from "../dist/browser.js";
import { compare, discover } from "../dist/explore.js";
import { defaults, describePath } from "../dist/model.js";
import { server } from "../test/helpers.mjs";
import { verifyDrafts } from "./drafts.mjs";

const patterns = {
  accordion: { name: "accordion", clicks: 3 },
  disclosure: { name: "disclosure-faq", clicks: 4 },
  tabs: { name: "tabs-automatic", clicks: 4, inert: 1 },
  switch: { name: "switch-button", clicks: 2 },
  radio: { name: "radio", clicks: 6 },
  checkbox: { name: "checkbox", clicks: 4 },
};
const root = process.argv[2];
if (!root) throw new Error("Provide a trusted local aria-practices source directory. See bench/README.md.");
const documents = new Map();
for (const [pattern, { name }] of Object.entries(patterns)) {
  const folder = join(root, "content", "patterns", pattern, "examples");
  const html = await readFile(join(folder, name + ".html"), "utf8");
  const script = html.match(/src="(js\/[\w-]+\.js)"/)?.[1];
  const style = html.match(/href="(css\/[\w-]+\.css)"/)?.[1];
  const start = html.indexOf('<div id="ex1">');
  const end = html.indexOf('<div role="separator" id="ex_end_sep"');
  if (!script || !style || start < 0 || end < start) throw new Error("Unexpected example layout in " + name);
  const css = await readFile(join(folder, style), "utf8");
  const js = await readFile(join(folder, script), "utf8");
  const changed = js.replace(/addEventListener\(\s*['"]click['"]/g, "addEventListener('unused-event'");
  if (changed === js) throw new Error("Expected click listener in " + name);
  const wrap = (source) => `<!doctype html><meta charset="UTF-8"><style>${css}</style>
    <body>${html.slice(start, end)}<script>${source}</script></body>`;
  documents.set("/" + pattern + "/", wrap(js));
  documents.set("/" + pattern + "-changed/", wrap(changed));
}

const app = await server((req, res) => {
  const document = documents.get(req.url);
  if (!document) res.writeHead(404);
  res.end(document ?? "");
});
const browser = await launch();
const settings = { ...defaults, screenshots: false, depth: 1 };
const session = { browser, settings, jobs: 4 };
const table = [];
const reports = [];
try {
  for (const [pattern, { clicks, inert = 0 }] of Object.entries(patterns)) {
    const url = app.url + "/" + pattern;
    const baseline = await discover({ ...session, url: url + "/" });
    const good = await compare({ ...session, baseline, startTime: Date.now(), url: url + "/" });
    const bad = await compare({ ...session, baseline, startTime: Date.now(), url: url + "-changed/" });
    reports.push(bad);
    const comparable = baseline.checks.filter(
      (row) => row.path.length && row.expected.status === "ok" && row.expected.facts.length
    );
    const misses = bad.results.filter(
      (row) => comparable.some((ref) => ref.id === row.id) && row.grade !== "broken"
    );
    const noise = good.counts.broken + good.counts.changed;
    if (
      noise ||
      misses.length ||
      baseline.checks.length - 1 !== clicks ||
      comparable.length !== clicks - inert ||
      good.counts.same !== clicks - inert + 1 ||
      bad.counts.broken !== clicks - inert ||
      good.counts.uncertain !== inert ||
      bad.counts.uncertain !== inert ||
      bad.counts.same !== 1
    ) {
      console.error(
        pattern,
        "false alarms",
        noise,
        "misses",
        misses.map((row) => describePath(row.path))
      );
      process.exitCode = 1;
    }
    const inconclusive = good.results
      .filter((row) => row.grade === "uncertain")
      .map((row) => describePath(row.path));
    if (inconclusive.length) console.log(pattern, "uncertain", inconclusive);
    table.push({
      pattern,
      explored: baseline.checks.length - 1,
      comparable: comparable.length,
      originalFindings: noise,
      brokenOnEdit: bad.counts.broken,
      skipped: baseline.skipped.reduce((n, r) => n + r.count, 0),
    });
  }
  console.table(table);
  await verifyDrafts(reports);
} finally {
  await browser.close();
  await app.stop();
}
