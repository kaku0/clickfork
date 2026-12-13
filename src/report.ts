import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describeFact, factKey } from "./compare.js";
import { handoff, playwrightTest } from "./export.js";
import { describePath, grades, type Fact, type Grade, type Report } from "./model.js";

export interface Entry {
  id: string;
  steps: string[];
  prefixes: string[];
  title: string;
  reason: string;
  grade: Grade;
  left: { text: string; different: boolean; kind: Fact["kind"] }[];
  right: { text: string; different: boolean; kind: Fact["kind"] }[];
  notes: string[];
  before?: string;
  after?: string;
  prompt: string;
  spec?: string;
  repeated: boolean;
}

export type View = Omit<Report, "results"> & { entries: Entry[] };

function rows(facts: Fact[], changes: Fact[]) {
  const keys = new Set(changes.map(factKey));
  return facts
    .map((f) => ({ text: describeFact(f), different: keys.has(factKey(f)), kind: f.kind }))
    .sort((a, b) => Number(b.different) - Number(a.different));
}

export function prepare(report: Report): View {
  const { results, ...metadata } = report;
  const bySequence = new Map(results.map((r) => [JSON.stringify(r.path), r.id]));
  const entries = results.map((result) => {
    const { expected, actual } = result;
    const notes = new Set([...(expected.notes ?? []), ...(actual?.notes ?? [])]);
    if (expected.filtered || actual?.filtered) notes.add("Variable observations were filtered on repeat.");
    const prefixes: string[] = [];
    for (let length = 0; length < result.path.length; length++) {
      const prefix = bySequence.get(JSON.stringify(result.path.slice(0, length)));
      if (prefix) prefixes.push(prefix);
    }
    return {
      id: result.id,
      title: result.title,
      reason: result.reason,
      grade: result.grade,
      steps: result.path.map((step) => describePath([step])),
      prefixes: [...prefixes, result.id],
      left: rows(expected.facts, result.lost),
      right: rows(actual?.facts ?? [], result.gained),
      notes: [...notes],
      repeated: result.repeated,
      before: result.image,
      after: result.afterImage,
      prompt: handoff(report, result),
      spec: playwrightTest(report, result),
    };
  });
  entries.sort((a, b) => grades.indexOf(a.grade) - grades.indexOf(b.grade));
  return { ...metadata, entries };
}

function asset(name: string) {
  return readFile(new URL("../assets/" + name, import.meta.url));
}

export async function renderReport(report: Report): Promise<string> {
  const [css, font, license] = await Promise.all([
    asset("view.css"),
    asset("geist-latin.woff2"),
    asset("LICENSE-Geist"),
  ]);
  // User-controlled strings stay inside inert JSON. Neither script tags nor HTML entities
  // from page text can escape the data block. The viewer's executable script is hash-pinned.
  const data = JSON.stringify(prepare(report)).replace(/</g, "\\u003c");
  const script = (await readFile(new URL("./view.js", import.meta.url), "utf8")).replace(/\r\n?/g, "\n");
  const hash = createHash("sha256").update(script).digest("base64");
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Clickfork · Browser report</title>
<style>/* ${license.toString()} */
@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font.toString("base64")}) format("woff2");font-weight:100 900;font-display:swap}
${css.toString()}</style>
</head><body>
<noscript>Open report.md for a text summary or enable JavaScript in this local file.</noscript>
<div id="app"></div>
<script id="data" type="application/json">${data}</script>
<script>${script}</script>
</body></html>`;
}
