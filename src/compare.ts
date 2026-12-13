import {
  asTarget,
  type Control,
  type Fact,
  type Observation,
  type Snapshot,
  type Target,
  type Verdict,
} from "./model.js";
import { resolveControl } from "./inspect.js";

function signature(t: Target): string {
  return JSON.stringify([t.role, t.name, t.group ?? ""]);
}

export function factKey(fact: Fact): string {
  switch (fact.kind) {
    case "show":
    case "hide":
      return JSON.stringify([fact.kind, signature(fact.target)]);
    case "state":
      return JSON.stringify([fact.kind, signature(fact.target), fact.key, fact.value]);
    default:
      return JSON.stringify([fact.kind, fact.value]);
  }
}

function unique(facts: Fact[]): Fact[] {
  return [...new Map(facts.map((f) => [factKey(f), f])).values()];
}

export function difference(left: Fact[], right: Fact[]): Fact[] {
  const keys = new Set(right.map(factKey));
  return left.filter((f) => !keys.has(factKey(f)));
}

export function describeFact(fact: Fact): string {
  switch (fact.kind) {
    case "route":
      return `Navigates to ${fact.value}`;
    case "show":
      return `Shows ${fact.target.role} “${fact.target.name}”`;
    case "hide":
      return `Hides ${fact.target.role} “${fact.target.name}”`;
    case "state":
      return `“${fact.target.name}” → ${fact.key.replace(/^aria-/, "")} ${fact.value}`;
    case "added":
      return `Shows “${fact.value}”`;
    case "removed":
      return `Removes “${fact.value}”`;
  }
}

function unmatchedControls(controls: Control[], other: Control[]): Control[] {
  const left = new Map<string, number>();
  for (const c of other) left.set(signature(c), (left.get(signature(c)) ?? 0) + 1);
  return controls.filter((c) => {
    const key = signature(c);
    const count = left.get(key) ?? 0;
    if (!count) return true;
    left.set(key, count - 1);
    return false;
  });
}

// Compare the effect of this step within each build. Static copy, DOM order, style and layout
// that persist through the step are not part of the evidence.
export function effects(before: Snapshot, after: Snapshot): Fact[] {
  const facts: Fact[] = [];
  if (before.route !== after.route) facts.push({ kind: "route", value: after.route });
  for (const c of after.controls) {
    const match = resolveControl(before.controls, c);
    if (!("control" in match) || signature(match.control) !== signature(c)) continue;
    const prev = match.control.states;
    for (const key of new Set([...Object.keys(prev), ...Object.keys(c.states)])) {
      if (c.states[key] !== prev[key]) {
        facts.push({ kind: "state", target: asTarget(c), key, value: c.states[key] ?? "absent" });
      }
    }
  }
  for (const c of unmatchedControls(after.controls, before.controls)) {
    if (c.name !== "(unlabelled)") facts.push({ kind: "show", target: asTarget(c) });
  }
  const names = new Set([...before.controls, ...after.controls].map((c) => c.name));
  const prev = new Set(before.lines);
  const next = new Set(after.lines);
  for (const line of next) {
    if (!prev.has(line) && !names.has(line)) facts.push({ kind: "added", value: line });
  }
  // A new document replaces its source wholesale. Counting the old page's
  // disappearing copy would make an unrelated edit change every outgoing link.
  if (before.route.split(/[?#]/)[0] !== after.route.split(/[?#]/)[0]) return unique(facts);
  for (const c of unmatchedControls(before.controls, after.controls)) {
    if (c.name !== "(unlabelled)") facts.push({ kind: "hide", target: asTarget(c) });
  }
  for (const line of prev) {
    if (!next.has(line) && !names.has(line)) facts.push({ kind: "removed", value: line });
  }
  return unique(facts);
}

export function stabilize(first: Observation, second: Observation): Observation {
  const common = new Set(second.facts.map(factKey));
  const facts = first.facts.filter((fact) => common.has(factKey(fact)));
  const filtered = first.facts.length + second.facts.length - 2 * facts.length;
  const notes = [...new Set([...first.notes, ...second.notes])].slice(0, 20);
  if (
    first.status !== second.status ||
    first.at !== second.at ||
    (first.status !== "ok" && first.detail !== second.detail) ||
    (first.status === "ok" && filtered > 0 && !facts.length)
  ) {
    return {
      status: "unstable",
      at: Math.min(first.at, second.at),
      facts: [],
      notes,
      filtered,
      detail: "Two fresh browser sessions produced different outcomes.",
    };
  }
  return { ...first, facts, notes, filtered };
}

export function verdict(expected: Observation, actual: Observation, home = false): Verdict {
  const lost = difference(expected.facts, actual.facts);
  const gained = difference(actual.facts, expected.facts);
  const result = (grade: Verdict["grade"], title: string, reason: string): Verdict => ({
    grade,
    title,
    reason,
    lost,
    gained,
  });

  if (expected.status !== "ok") {
    return result(
      "uncertain",
      "Unclear baseline",
      expected.detail ?? "The original behavior was not verified."
    );
  }
  if (actual.status !== "ok") {
    const messages = {
      missing: ["broken", "Control missing", "No matching control was visible."],
      disabled: ["broken", "Control disabled", "The control is now disabled."],
      unreachable: ["broken", "Cannot click", "Chromium could not interact with the control."],
      unavailable: ["uncertain", "Server unavailable", "The browser could not load the starting page."],
      error: ["broken", "Page error", "The app reported an error."],
      ambiguous: ["uncertain", "Ambiguous control", "Multiple controls matched."],
      blocked: ["uncertain", "Action blocked", "The action hit a safety limit."],
      unstable: ["uncertain", "Inconsistent outcome", "The result varied between attempts."],
    } as const;
    const [grade, title, fallback] = messages[actual.status];
    return result(grade, title, actual.detail ?? fallback);
  }
  if (home && !lost.length && !gained.length)
    return result("same", "Page loaded", "Both pages opened on the same route.");
  if (!home && !expected.facts.length) {
    return result(
      "uncertain",
      "No baseline effect",
      "The original click had no repeatable visible effect to compare."
    );
  }
  if (lost.length && !actual.facts.length) {
    return result(
      "broken",
      "Click stopped working",
      "The original click changed the page. The same click now has no visible effect."
    );
  }
  if (lost.length || gained.length) {
    const route = [...lost, ...gained].some((f) => f.kind === "route");
    return result(
      "changed",
      route ? "Destination changed" : "Outcome changed",
      route
        ? "The resulting route differs. Check that the navigation is intentional."
        : "The click still does something, but its visible result differs. Review the change."
    );
  }
  return result("same", "Same outcome", "The recorded effects were reproduced.");
}
