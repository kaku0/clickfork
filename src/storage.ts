import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { handoff, markdown, playwrightTest } from "./export.js";
import { verdict } from "./compare.js";
import { baselineSchema, observationSchema, type Baseline, type Report } from "./model.js";
import { localURL } from "./policy.js";
import { renderReport } from "./report.js";

const maxFileSize = 192 * 1024 * 1024;

function isCode(error: unknown, code: string) {
  return error instanceof Error && "code" in error && error.code === code;
}

async function ensureOutput(dir: string) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // Only ignore a directory we own. Never add ignore rules to an existing project.
  if (!(await readdir(dir)).length) {
    await writeFile(join(dir, ".gitignore"), "*\n", { flag: "wx" }).catch((error) => {
      if (!isCode(error, "EEXIST")) throw error;
    });
  }
}

async function atomicWrite(file: string, value: string) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, value, { mode: 0o600, flag: "wx" });
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

function existsError(file: string) {
  return new Error(
    `${file} already exists. Use --replace for an intentional new baseline or pick another --out directory.`
  );
}

export async function assertNew(dir: string) {
  const file = join(dir, "baseline.json");
  try {
    await stat(file);
  } catch (error) {
    if (isCode(error, "ENOENT")) return;
    throw error;
  }
  throw existsError(file);
}

export async function saveBaseline(dir: string, baseline: Baseline, replace: boolean) {
  await ensureOutput(dir);
  const file = join(dir, "baseline.json");
  const content = JSON.stringify(baseline) + "\n";
  if (Buffer.byteLength(content) > maxFileSize)
    throw new Error("Baseline exceeds 192 MiB. Reduce --limit or use --no-screenshots.");
  if (replace) await atomicWrite(file, content);
  else {
    try {
      await writeFile(file, content, { flag: "wx", mode: 0o600 });
    } catch (error) {
      if (isCode(error, "EEXIST")) throw existsError(file);
      throw error;
    }
  }
}

async function readJSON(file: string): Promise<unknown> {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > maxFileSize)
      throw new Error(`Expected a regular file under 192 MiB at ${file}.`);
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (isCode(error, "ENOENT")) throw new Error(`No ${file}. Check --out and run the previous step first.`);
    if (error instanceof SyntaxError) throw new Error(`Malformed JSON in ${file}.`);
    throw error;
  }
}

export function parseBaseline(value: unknown): Baseline {
  const parsed = baselineSchema.safeParse(value);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.join(".") || "schema";
    throw new Error(`Invalid Clickfork baseline (${path}). Create a fresh one with save.`);
  }
  localURL(parsed.data.url);
  return parsed.data;
}

export async function loadBaseline(dir: string): Promise<Baseline> {
  return parseBaseline(await readJSON(join(dir, "baseline.json")));
}

// JSON and stdout deliberately omit images. Replaying a finding needs only the semantic baseline.
export function machineReport(report: Report) {
  return {
    ...report,
    results: report.results.map(({ image: _before, afterImage: _after, ...item }) => item),
  };
}

export async function loadReplay(dir: string) {
  const data = (await readJSON(join(dir, "report.json"))) as Partial<Report> | null;
  if (data?.schema !== "clickfork.report/1" || !Array.isArray(data.results)) {
    throw new Error("Invalid Clickfork report. Run diff or check again.");
  }
  const baseline = parseBaseline({
    schema: "clickfork.baseline/1",
    settings: data.settings,
    created: data.recorded,
    chromium: data.chromium,
    url: data.before,
    checks: data.results,
    skipped: [],
  });
  const after = localURL(typeof data.after === "string" ? data.after : "").href;
  return { baseline, after, demo: data.demo === true, results: data.results };
}

export async function exportPath(dir: string, id: string, format: "prompt" | "test") {
  const prior = await loadReplay(dir);
  const check = prior.baseline.checks.find((row) => row.id === id);
  const item = prior.results.find((row) => row.id === id);
  if (!check || !item) throw new Error(`Path ${id} is not in this report.`);
  const output = observationSchema.safeParse(item.actual);
  if (!output.success) throw new Error("This path has no replay evidence. Pick a verified path.");
  const actual = output.data;
  const result = { ...check, ...verdict(check.expected, actual), actual, repeated: item.repeated === true };
  const context = { after: prior.after, settings: prior.baseline.settings, demo: prior.demo };
  if (format === "prompt") return handoff(context, result) + "\n";
  const test = playwrightTest(context, result);
  if (!test) throw new Error("This path has no repeatable assertion to export.");
  return test;
}

export async function saveReport(dir: string, report: Report) {
  await ensureOutput(dir);
  const html = await renderReport(report);
  await atomicWrite(join(dir, "report.html"), html);
  await atomicWrite(join(dir, "report.md"), markdown(report));
  await atomicWrite(join(dir, "report.json"), JSON.stringify(machineReport(report), null, 2) + "\n");
}
