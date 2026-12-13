import { createHash } from "node:crypto";
import { runPath, type SessionOptions } from "./browser.js";
import { stabilize, verdict } from "./compare.js";
import { resolveControl } from "./inspect.js";
import {
  asTarget,
  baselineSchema,
  describePath,
  grades,
  type Baseline,
  type Check,
  type Control,
  type Grade,
  type Path,
  type Progress,
  type Report,
  type Result,
  type Skip,
  type Snapshot,
} from "./model.js";
import { localURL } from "./policy.js";

export function pathId(path: Path): string {
  if (!path.length) return "home";
  return createHash("sha256")
    .update(JSON.stringify(path.map(asTarget)))
    .digest("hex")
    .slice(0, 8);
}

export async function pool<T, R>(items: T[], jobs: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const values = new Array<R>(items.length);
  let index = 0;
  let stopped = false;
  async function worker() {
    while (!stopped && index < items.length) {
      const current = index++;
      try {
        values[current] = await work(items[current] as T);
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, worker));
  return values;
}

class Exclusions {
  private entries = new Map<string, Set<string>>();
  add(reason: string, label: string) {
    if (!this.entries.has(reason)) this.entries.set(reason, new Set());
    this.entries.get(reason)!.add(label);
  }
  list(): Skip[] {
    return [...this.entries].map(([reason, examples]) => ({
      reason,
      count: examples.size,
      examples: [...examples].slice(0, 3).map((value) => value.slice(0, 480)),
    }));
  }
}

function unavailable(c: Control, controls: Control[]): string | undefined {
  if (c.skip) return c.skip;
  if (c.disabled) return "Disabled";
  const resolution = resolveControl(
    controls.filter((item) => item.skip !== "Outside scope"),
    c
  );
  if (!("control" in resolution) || resolution.control.index !== c.index) return "Ambiguous controls";
}

interface Exploration extends SessionOptions {
  jobs: number;
  progress?: Progress;
}

interface Frontier {
  path: Path;
  parent?: Snapshot;
  priority?: number;
}

function priority(control: Control) {
  const disclosure = control.states["aria-expanded"] === "false" || control.role === "summary";
  return (control.navigation ? 4 : 0) + (control.role === "link" ? 2 : 0) - (disclosure ? 1 : 0);
}

export async function discover(options: Exploration): Promise<Baseline> {
  const { browser, url, settings, progress, jobs } = options;
  const checks: Check[] = [];
  const skipped = new Exclusions();
  let queue: Frontier[] = [{ path: [] }];
  const deferred: Frontier[] = [];
  let done = 0;

  // Breadth first, one independent browser context per path. A path is extended only by a
  // control it reveals or enables. This avoids a Cartesian product of persistent chrome.
  while (queue.length) {
    const current = queue;
    queue = [];
    const probes = await pool(current, jobs, async ({ path, parent }) => {
      const trial = await runPath(options, path);
      if (!path.length && trial.observation.status !== "ok") {
        throw new Error(
          `Could not record the starting page. ${trial.observation.detail ?? trial.observation.status}`
        );
      }
      // Never re-run a blocked action solely to verify its failure.
      const expected =
        trial.observation.status === "ok"
          ? stabilize(trial.observation, (await runPath(options, path, false)).observation)
          : trial.observation;
      if (path.length) {
        done++;
        progress?.("Exploring", done, settings.limit);
      }
      return {
        check: { id: pathId(path), path, expected, image: trial.image },
        snapshot: trial.snapshot,
        parent,
      };
    });
    for (const { check, parent, snapshot } of probes) {
      checks.push(check);
      const { path, expected } = check;
      if (settings.steps && (!snapshot || expected.status !== "ok")) {
        throw new Error(`Could not record ${describePath(path)}. ${expected.detail ?? expected.status}`);
      }
      if (!snapshot || expected.status !== "ok") continue;
      if (settings.steps) {
        const label = settings.steps[path.length];
        if (!label) continue;
        const candidates = snapshot.controls.filter((c) => c.name === label && c.skip !== "Outside scope");
        const target = candidates[0];
        if (!target)
          throw new Error(
            `Step ${path.length + 1} “${label}” is not visible. Check its exact label and --scope.`
          );
        if (candidates.length > 1) throw new Error(`“${label}” is ambiguous. Narrow --scope.`);
        const reason = unavailable(target, candidates);
        if (reason) throw new Error(`Cannot click “${label}”. ${reason}.`);
        queue.push({ path: [...path, asTarget(target)], parent: snapshot });
        continue;
      }
      for (const control of snapshot.controls) {
        const previous = parent && resolveControl(parent.controls, control);
        if (
          previous &&
          "control" in previous &&
          !previous.control.disabled &&
          !previous.control.skip &&
          previous.control.name === control.name
        )
          continue;

        const next = [...path, asTarget(control)];
        const label = describePath(next);
        const reason = unavailable(control, snapshot.controls);
        if (reason) {
          skipped.add(reason, label);
          continue;
        }
        if (
          path.some((t) => t.name === control.name && t.role === control.role && t.group === control.group)
        ) {
          skipped.add("Repeated control", label);
          continue;
        }
        if (next.length > settings.depth) {
          skipped.add("Depth limit", label);
          continue;
        }
        if (done >= settings.limit) {
          skipped.add("Path limit", label);
          continue;
        }
        queue.push({ path: next, parent: snapshot, priority: priority(control) });
      }
    }
    if (settings.steps) continue;
    const remaining = settings.limit - done;
    if (queue.length >= remaining) {
      queue.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
      // Avoid spending every slot on a long first page. Give revealed controls
      // a third of the budget and backfill unused slots from the original page.
      if (!done && settings.depth > 1 && remaining > 1) {
        deferred.push(...queue.splice(Math.floor((remaining * 2) / 3)));
      }
    }
    if (!queue.length) queue.push(...deferred.splice(0));
    for (const extra of queue.splice(remaining)) skipped.add("Path limit", describePath(extra.path));
  }
  return baselineSchema.parse({
    schema: "clickfork.baseline/1",
    url: localURL(url).href,
    settings,
    chromium: browser.version(),
    created: new Date().toISOString(),
    checks,
    skipped: skipped.list(),
  });
}

function skippedResult(check: Check, reason: string): Result {
  return {
    ...check,
    grade: "skipped",
    title: "Not replayed",
    reason,
    lost: [],
    gained: [],
    repeated: false,
  };
}

async function compareCheck(options: SessionOptions, check: Check): Promise<Result> {
  if (check.expected.status !== "ok") {
    return {
      ...check,
      ...verdict(check.expected, check.expected),
      repeated: false,
    };
  }
  const first = await runPath(options, check.path);
  let actual = first.observation;
  const home = !check.path.length;
  let decision = verdict(check.expected, actual, home);
  let repeated = false;
  if (["changed", "broken"].includes(decision.grade)) {
    const second = await runPath(options, check.path, false);
    repeated = true;
    actual = stabilize(first.observation, second.observation);
    decision = verdict(check.expected, actual, home);
  }
  return { ...check, ...decision, actual, repeated, afterImage: first.image };
}

interface Comparison extends Exploration {
  baseline: Baseline;
  startTime: number;
  demo?: boolean;
  only?: string;
}

export async function compare(options: Comparison): Promise<Report> {
  const { baseline, browser, jobs, startTime, progress, settings, only } = options;
  const after = localURL(options.url).href;
  const results: Result[] = [];
  const checks = baseline.checks.filter((check) => !only || check.id === only);
  if (!checks.length) throw new Error(`No recorded path has ID ${only}.`);
  const parents = new Map<string, Result>();
  let done = 0;
  for (const depth of [...new Set(checks.map((check) => check.path.length))].sort((a, b) => a - b)) {
    const level = checks.filter((check) => check.path.length === depth);
    const group = await pool(level, jobs, async (check) => {
      const parent = parents.get(pathId(check.path.slice(0, -1)));
      const blocked =
        parent && (parent.grade === "skipped" || parent.grade === "broken" || parent.actual?.status !== "ok");
      const result = blocked
        ? skippedResult(check, `Earlier step “${describePath(parent.path)}” did not complete as expected.`)
        : await compareCheck(options, check);
      done++;
      progress?.("Replaying", done, checks.length);
      return result;
    });
    results.push(...group);
    for (const result of group) parents.set(result.id, result);
  }

  const counts = Object.fromEntries(
    grades.map((grade) => [grade, results.filter((result) => result.grade === grade).length])
  ) as Record<Grade, number>;
  return {
    schema: "clickfork.report/1",
    before: baseline.url,
    after,
    created: new Date().toISOString(),
    recorded: baseline.created,
    chromium: browser.version(),
    settings,
    results: settings.screenshots ? results : results.map(({ image: _left, afterImage: _right, ...r }) => r),
    counts,
    skipped: only ? [] : baseline.skipped,
    durationMs: Date.now() - startTime,
    demo: options.demo ?? false,
  };
}

export function exitCode(report: Report, strict = false): number {
  const { counts } = report;
  if (counts.broken || counts.changed) return 1;
  if (!report.results.some((r) => r.path.length && r.grade === "same")) return 2;
  if (strict && (counts.uncertain || counts.skipped || report.skipped.length)) return 2;
  return 0;
}
