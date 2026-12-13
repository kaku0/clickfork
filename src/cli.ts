#!/usr/bin/env node
import { parseArgs } from "node:util";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { launch } from "./browser.js";
import { describeFact } from "./compare.js";
import { startDemo } from "./demo.js";
import { compare, discover, exitCode } from "./explore.js";
import {
  defaults,
  describePath,
  settingsSchema,
  type Baseline,
  type Progress,
  type Report,
} from "./model.js";
import { localURL, sanitize } from "./policy.js";
import {
  assertNew,
  exportPath,
  loadBaseline,
  loadReplay,
  machineReport,
  saveBaseline,
  saveReport,
} from "./storage.js";

const help = `clickfork — find the click that changed

  clickfork demo                           Run a real two-build example
  clickfork save <url>                     Explore a working local app
  clickfork check [url]                    Check it after your edit
  clickfork diff <before> <after>          Compare two running builds
  clickfork replay <path-id> [url]         Rerun one path from a report
  clickfork export <path-id>               Print agent prompt or --format test

Try it on a disposable app with test data
  clickfork save localhost:3000
  clickfork check

Capture options for save and diff
  --limit N         Maximum click paths (default 18, max 100)
  --depth N         Clicks per path (default 3, max 5)
  --step LABEL      Follow an exact control label. Repeat for up to 5 clicks.
  --scope CSS       Only interact inside this selector
  --ignore CSS      Exclude a subtree and mask it in screenshots
  --viewport WxH    Browser size (default 1180x800, or mobile for 390x844)
  --replace         Intentionally replace an existing saved baseline

General options
  --out DIR         Output folder (default .clickfork, demo .clickfork/demo)
  --jobs N          Parallel browser sessions (default 4, max 8)
  --settle MS       DOM quiet time (default 180)
  --timeout MS      Per operation timeout (default 4500)
  --no-screenshots  Record effects only
  --strict          Nonzero exit for any skipped or uncertain coverage
  --json            Write machine-readable output to stdout
  --help, -h        Show help
  --version, -v     Print version

Only local HTTP(S) apps are supported. Real clicks and GETs can have side effects.
Exit codes   0 matched or demo succeeded   1 differences   2 incomplete or error`;

function options() {
  const { values, positionals } = parseArgs({
    options: {
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
      json: { type: "boolean" },
      replace: { type: "boolean" },
      strict: { type: "boolean" },
      "no-screenshots": { type: "boolean" },
      out: { type: "string" },
      scope: { type: "string" },
      ignore: { type: "string" },
      step: { type: "string", multiple: true },
      format: { type: "string" },
      limit: { type: "string" },
      depth: { type: "string" },
      settle: { type: "string" },
      timeout: { type: "string" },
      jobs: { type: "string" },
      viewport: { type: "string" },
    },
    allowPositionals: true,
    strict: true,
  });
  return { flags: values, command: positionals[0], args: positionals.slice(1) };
}

function printSummary(report: Report, file: string) {
  const { counts } = report;
  console.log(`\n  Clickfork    ${report.demo ? "Demo · " : ""}${(report.durationMs / 1000).toFixed(1)}s\n`);
  console.log(
    `  ${counts.broken} broken  ·  ${counts.changed} changed  ·  ${counts.same} matched  ·  ${counts.uncertain} uncertain  ·  ${counts.skipped} skipped`
  );
  for (const grade of ["broken", "changed", "uncertain"]) {
    for (const item of report.results.filter((result) => result.grade === grade).slice(0, 5)) {
      console.log(`\n  ${item.id}  ${describePath(item.path)}`);
      console.log(`            ${item.title}${item.repeated ? " · checked twice" : ""}`);
      if (item.lost[0]) console.log(`          − ${describeFact(item.lost[0])}`);
      if (item.gained[0]) console.log(`          + ${describeFact(item.gained[0])}`);
      if (item.actual?.detail || !item.lost.length) console.log(`            ${item.reason}`);
    }
  }
  if (!report.results.some((r) => r.path.length))
    console.log("\n  No click paths recorded. Check --scope and the starting page.");
  if (report.skipped.length)
    console.log("\n  Outside coverage · " + report.skipped.map((s) => `${s.reason} (${s.count})`).join(", "));
  console.log(`\n  Report    ${pathToFileURL(file).href}\n`);
}

function showSaved(baseline: Baseline, out: string, json: boolean, useful: number) {
  const summary = {
    file: join(resolve(out), "baseline.json"),
    paths: baseline.checks.length - 1,
    verified: useful,
    skipped: baseline.skipped,
    url: baseline.url,
  };
  if (json) console.log(JSON.stringify(summary));
  else {
    console.log(`\n  Saved ${useful} repeatable paths out of ${summary.paths} explored.\n  ${summary.file}`);
    console.log(
      `\n  After your edit, run clickfork check${out === ".clickfork" ? "" : " --out " + JSON.stringify(out)}\n`
    );
  }
}

function progressOutput(json: boolean) {
  const enabled = process.stderr.isTTY && !json;
  const progress: Progress = (stage, done, total) => {
    if (enabled)
      process.stderr.write(`\r\x1b[K  ${stage}  ${done} / ${total}${stage === "Exploring" ? " max" : ""}`);
  };
  return {
    progress,
    clear() {
      if (enabled) process.stderr.write("\r\x1b[K");
    },
  };
}

async function main(): Promise<number> {
  const { flags, command, args } = options();
  if (flags.version) {
    console.log(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version);
    return 0;
  }
  if (flags.help || !command) {
    console.log(help);
    return 0;
  }
  const shapes: Record<string, number[]> = {
    save: [1],
    check: [0, 1],
    diff: [2],
    demo: [0],
    replay: [1, 2],
    export: [1],
  };
  if (!Object.hasOwn(shapes, command) || !shapes[command]!.includes(args.length)) {
    throw new Error("Invalid command or arguments. Run clickfork --help for usage.");
  }
  const demo = command === "demo";
  const replay = command === "replay";
  const check = command === "check";
  const save = command === "save";
  if (flags.replace && !save) throw new Error("--replace applies only to save.");
  const only = replay ? args[0] : undefined;
  if (replay && (!only || !/^[0-9a-f]{8}$/.test(only)))
    throw new Error("Use an eight-character path ID from a report.");
  if (flags.format && command !== "export") throw new Error("--format applies only to export.");
  if (
    (check || replay) &&
    [flags.step, flags.scope, flags.ignore, flags.depth, flags.limit, flags.viewport].some(
      (x) => x !== undefined
    )
  ) {
    throw new Error("Capture options come from your baseline. Use save or diff to change them.");
  }
  if (
    demo &&
    [flags.step, flags.scope, flags.ignore, flags.depth, flags.limit].some((x) => x !== undefined)
  ) {
    throw new Error("The demo uses fixed discovery settings. Use diff with your own app to customize them.");
  }
  const jobs = Number(flags.jobs ?? 4);
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 8)
    throw new Error("--jobs must be an integer from 1 to 8.");
  const out = flags.out ?? (demo ? join(".clickfork", "demo") : ".clickfork");
  if (!out.trim()) throw new Error("--out needs a directory.");
  if (command === "export") {
    const format = flags.format ?? "prompt";
    if (format !== "prompt" && format !== "test") throw new Error("Use --format prompt or --format test.");
    const content = await exportPath(out, args[0]!, format);
    if (flags.json) console.log(JSON.stringify({ id: args[0], format, content }));
    else process.stdout.write(content);
    return 0;
  }
  if (flags.step && (flags.depth !== undefined || flags.limit !== undefined)) {
    throw new Error("--step sets depth and limit from the named sequence.");
  }
  if (save && !flags.replace) await assertNew(out);
  const prior = replay ? await loadReplay(out) : undefined;
  let baseline = check ? await loadBaseline(out) : prior?.baseline;
  if (only && !baseline?.checks.some((c) => c.id === only))
    throw new Error(`Path ${only} is not in this report.`);
  const base = baseline?.settings ?? defaults;
  const dimensions = flags.viewport === "mobile" ? "390x844" : flags.viewport;
  if (dimensions !== undefined && !/^\d+x\d+$/i.test(dimensions))
    throw new Error("Use --viewport 1180x800 or --viewport mobile.");
  const [width, height] = dimensions?.split(/x/i).map(Number) ?? [base.width, base.height];
  const parsed = settingsSchema.safeParse({
    ...base,
    width,
    height,
    scope: flags.scope ?? base.scope,
    ignore: flags.ignore ?? base.ignore,
    steps: flags.step ?? base.steps,
    depth: Number(flags.step?.length ?? flags.depth ?? base.depth),
    limit: Number(flags.step?.length ?? flags.limit ?? base.limit),
    settle: Number(flags.settle ?? base.settle),
    timeout: Number(flags.timeout ?? base.timeout),
    screenshots: !flags["no-screenshots"] && base.screenshots,
  });
  if (!parsed.success) {
    const bad = parsed.error.issues[0]!;
    throw new Error(`Invalid ${bad.path.join(".") || "settings"}. ${bad.message}`);
  }
  const settings = parsed.data;
  const startTime = Date.now();
  const ui = progressOutput(!!flags.json);
  const example = demo || (prior?.demo && !args[1]) ? await startDemo() : undefined;
  try {
    const before = example?.before ?? baseline?.url ?? localURL(args[0]!).href;
    const target = example?.after ?? (check ? (args[0] ?? before) : (args[1] ?? prior?.after ?? before));
    const after = localURL(target).href;
    const browser = await launch();
    try {
      const session = { browser, jobs, settings, progress: ui.progress };
      baseline ??= await discover({ ...session, url: before });
      if (save) {
        const verified = baseline.checks.filter(
          (row) => row.path.length && row.expected.status === "ok" && row.expected.facts.length
        ).length;
        if (!verified) {
          throw new Error(
            "No repeatable click effect. Nothing was saved. Check the URL, scope and settle time."
          );
        }
        await saveBaseline(out, baseline, !!flags.replace);
        ui.clear();
        showSaved(baseline, out, !!flags.json, verified);
        return flags.strict && (baseline.skipped.length || verified !== baseline.checks.length - 1) ? 2 : 0;
      }
      const report = await compare({ ...session, url: after, baseline, only, startTime, demo: !!example });
      const dir = only ? join(out, "replays", only) : out;
      const file = resolve(dir, "report.html");
      await saveReport(dir, report);
      ui.clear();
      if (flags.json) console.log(JSON.stringify({ ...machineReport(report), file }));
      else printSummary(report, file);
      if (demo) {
        const bag = report.results.find((r) => r.path.at(-1)?.name === "Add to bag");
        const shipping = report.results.find((r) => r.path.at(-1)?.name === "Delivery details");
        return bag?.grade === "broken" && shipping?.grade === "changed" ? 0 : 2;
      }
      return exitCode(report, flags.strict);
    } finally {
      await browser.close();
    }
  } finally {
    example?.close();
    ui.clear();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  const message = sanitize(error instanceof Error ? error.message : String(error), 480);
  if (process.argv.includes("--json")) console.log(JSON.stringify({ error: message }));
  else console.error(`clickfork: ${message}`);
  process.exitCode = 2;
}
