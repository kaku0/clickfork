import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { launch } from "../dist/browser.js";
import { discover, compare } from "../dist/explore.js";
import { defaults, describePath } from "../dist/model.js";
import { server } from "../test/helpers.mjs";

const expected = {
  react: { "View plan → Show seats": "broken", "Renewal date": "changed" },
  vue: { "Filters → Direct flights": "broken", "View gallery (North)": "changed" },
  bootstrap: { "Reading list → Sample chapter": "broken", Assistance: "broken" },
};
const totals = { react: 6, vue: 6, bootstrap: 5 };
const root = fileURLToPath(new URL(".", import.meta.url));
const scripts = {};
for (const name of ["react", "vue"]) {
  const bundle = await build({
    absWorkingDir: root,
    entryPoints: [name + (name === "react" ? ".jsx" : ".js")],
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      __VUE_OPTIONS_API__: "false",
      __VUE_PROD_DEVTOOLS__: "false",
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
    },
    bundle: true,
    minify: true,
    write: false,
  });
  scripts[name] = bundle.outputFiles[0].text;
}
const file = (path) => readFile(new URL(path, import.meta.url), "utf8");
const bootstrap = await file("bootstrap.html");
const js = await file("node_modules/bootstrap/dist/js/bootstrap.bundle.min.js");
const css = await file("node_modules/bootstrap/dist/css/bootstrap.min.css");
const app = await server((req, res) => {
  if (req.url === "/quote") {
    setTimeout(() => res.end("€19/month"), 320);
    return;
  }
  if (req.url === "/bundle.css") {
    res.writeHead(200, { "Content-Type": "text/css" }).end(css);
    return;
  }
  if (req.url === "/bundle.js") {
    res.writeHead(200, { "Content-Type": "text/javascript" }).end(js);
    return;
  }
  const [, name, variant] = req.url.split("/");
  if (!Object.hasOwn(expected, name)) {
    res.writeHead(404).end();
    return;
  }
  const style =
    variant === "original"
      ? ""
      : "<style>button{padding:10px;font-size:16px;border-radius:20px}main{background:#eee}</style>";
  const content =
    name === "bootstrap"
      ? bootstrap
      : `<!doctype html><html><head><meta charset="utf-8">
    <title>Benchmark</title></head><body><div id="app"></div><script>${scripts[name]}</script></body></html>`;
  res.end(content.replace("</head>", style + "</head>"));
});
const browser = await launch();
const settings = { ...defaults, screenshots: false };
const session = { browser, settings, jobs: 4 };
const table = [];
try {
  for (const [name, introduced] of Object.entries(expected)) {
    const base = app.url + "/" + name + "/";
    const baseline = await discover({ ...session, url: base + "original/" });
    for (const variation of ["original", "restyled", "edited"]) {
      const report = await compare({
        ...session,
        baseline,
        startTime: Date.now(),
        url: base + variation + "/",
      });
      const differences = [];
      const targets = variation === "edited" ? introduced : {};
      const count = baseline.checks.length - 1;
      if (count !== totals[name]) differences.push("path count " + count + " expected " + totals[name]);
      for (const result of report.results) {
        const path = describePath(result.path);
        const wanted = targets[path] ?? "same";
        if (result.grade !== wanted)
          differences.push(`${path} is ${result.grade} (expected ${wanted}). ${result.reason}`);
      }
      for (const path of Object.keys(targets)) {
        if (!report.results.some((r) => describePath(r.path) === path)) differences.push("missing " + path);
      }
      table.push({
        name,
        variation,
        paths: count,
        ...report.counts,
        ms: report.durationMs,
        errors: differences.length,
      });
      if (differences.length) {
        console.error(name, variation, differences);
        process.exitCode = 1;
      }
    }
  }
  console.table(table);
} finally {
  await browser.close();
  await app.stop();
}
