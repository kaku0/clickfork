// Compare the fix for w3c/aria-practices#425 with its parent. The sources are
// read verbatim from local checkouts. See bench/README.md for the two revisions.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { launch } from "../dist/browser.js";
import { compare, discover } from "../dist/explore.js";
import { defaults, describePath } from "../dist/model.js";
import { saveReport } from "../dist/storage.js";
import { server } from "../test/helpers.mjs";
import { verifyDrafts } from "./drafts.mjs";

const [fixed, parent] = process.argv.slice(2);
if (!fixed || !parent) throw new Error("Provide the fixed and parent source trees. See bench/README.md.");
async function example(root) {
  const read = (path) => readFile(join(root, "examples", "accordion", path), "utf8");
  const html = await read("accordion.html");
  const body = html.match(
    /<dl id="accordionGroup" role="presentation" class="Accordion">[\s\S]*?<\/dl>/
  )?.[0];
  if (!body) throw new Error("Unexpected accordion markup in " + root);
  return `<!doctype html><meta charset="utf-8"><style>${await read("css/accordion.css")}</style>
    <body>${body}<script>${await read("js/accordion.js")}</script></body>`;
}
const current = await example(fixed);
const old = await example(parent);
const app = await server((req, res) => {
  if (req.url === "/fixed/") res.end(current);
  else if (req.url === "/parent/") res.end(old);
  else res.writeHead(404).end();
});
const browser = await launch();
try {
  const startTime = Date.now();
  const session = { browser, settings: { ...defaults, depth: 1 }, jobs: 3 };
  const url = app.url + "/fixed/";
  const baseline = await discover({ ...session, url });
  const control = await compare({ ...session, url, baseline, startTime });
  const report = await compare({ ...session, url: app.url + "/parent/", baseline, startTime });
  await saveReport(".clickfork/history", report);
  const rows = report.results
    .filter((r) => r.path.length)
    .map((r) => ({
      path: describePath(r.path),
      fixedAgainstItself: control.results.find((c) => c.id === r.id).grade,
      fixedAgainstParent: r.grade,
    }));
  console.table(rows);
  await verifyDrafts([report]);
  const expected = ["Billing Address", "Shipping Address"];
  if (
    !expected.every((label) =>
      rows.some(
        (r) => r.path === label && r.fixedAgainstItself === "same" && r.fixedAgainstParent === "broken"
      )
    ) ||
    control.counts.broken ||
    control.counts.changed
  )
    process.exitCode = 1;
} finally {
  await browser.close();
  await app.stop();
}
