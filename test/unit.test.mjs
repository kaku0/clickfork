import assert from "node:assert/strict";
import test from "node:test";
import { describeFact, effects, stabilize, verdict } from "../dist/compare.js";
import { exitCode, pathId, pool } from "../dist/explore.js";
import { resolveControl } from "../dist/inspect.js";
import { defaults, settingsSchema } from "../dist/model.js";
import { localURL, requestPolicy, riskyAction, routeName, sanitize } from "../dist/policy.js";
import { parseBaseline } from "../dist/storage.js";

function button(name, extra = {}) {
  return { name, role: "button", index: 0, states: {}, disabled: false, ...extra };
}
const page = (lines, controls = [], route = "/") => ({ lines, controls, route, truncated: false });
const observed = (facts, status = "ok") => ({ facts, status, at: 1, notes: [], filtered: 0 });
const fact = (value) => ({ kind: "added", value });

test("URLs default to HTTP and must be local and credential-free", () => {
  for (const raw of ["localhost:3000", "127.0.0.1:8080/a", "https://[::1]:8080/"]) {
    assert.match(localURL(raw).href, /^https?:\/\//);
  }
  for (const raw of [
    "https://example.test",
    "file:///tmp/x",
    "http://localhost.example.org",
    "https://user:pass@localhost/",
    "https://localhost/?access_token=123",
    "http://0.0.0.0/",
  ]) {
    assert.throws(() => localURL(raw));
  }
});

test("route comparisons drop only a complete base segment and retain paths, query and fragment", () => {
  const base = localURL("localhost:5000/base/");
  assert.equal(routeName(base.href, base), "/");
  assert.equal(routeName(base + "orders?b=1&a=2#lines", base), "/orders?a=2&b=1#lines");
  assert.equal(routeName("http://localhost:5000/basement", base), "/basement");
  assert.ok(!routeName(base + "next?auth=private-value", base).includes("private-value"));
});

test("request policy permits same-origin reads only", () => {
  const origin = "http://localhost:5000";
  for (const method of ["GET", "HEAD"]) assert.equal(requestPolicy(method, origin + "/x", origin), undefined);
  for (const method of ["POST", "PUT", "DELETE", "PATCH"])
    assert.match(requestPolicy(method, origin, origin), /Blocked/);
  assert.match(requestPolicy("GET", "http://localhost:5001", origin), /Off-origin/);
});

test("conservative action labels spare innocuous words", () => {
  for (const name of [
    "Remove item",
    "Sign out",
    "Buy now",
    "Send invite",
    "Log_out",
    "删除",
    "Löschen",
    "Delete",
    "Usuń",
  ]) {
    assert.equal(riskyAction(name), true, name);
  }
  for (const name of ["Show newsletter", "Details", "Switch", "Display preview"])
    assert.equal(riskyAction(name), false);
});

test("sanitize strips common secrets and terminal controls", () => {
  const text = sanitize("a@b.test\n api_key=foobar \x1b[31m \u202e" + "ghp_abc987678999999");
  assert.doesNotMatch(text, /foobar|ghp_|a@b\.test|\x1b|\u202e/);
});

test("new IDs do not invalidate role and name, stable IDs allow renamed buttons", () => {
  const previous = button("More", { domId: "next" });
  const renamed = button("See more", { domId: "next" });
  const reordered = button("More", { domId: "open" });
  assert.equal(resolveControl([renamed], previous).control, renamed);
  assert.equal(resolveControl([renamed, reordered], previous).control, reordered);
  assert.equal(resolveControl([], previous).issue, "missing");
});

test("duplicate labels require reliable disambiguation", () => {
  const cards = ["North", "South"].map((group, index) => button("Details", { group, index }));
  assert.equal(resolveControl(cards, button("Details")).issue, "ambiguous");
  assert.equal(resolveControl(cards, cards[1]).control.index, 1);
  assert.equal(resolveControl(cards, button("Details", { group: "East" })).issue, "missing");
  assert.equal(resolveControl([button("Details", { region: "North" })], cards[1]).issue, "missing");
});

test("step IDs are stable across JSON key order and ignore transient DOM state", () => {
  const a = button("Color", { domId: "blue", index: 100, states: { checked: "true" } });
  assert.equal(pathId([a]), pathId([{ domId: "blue", name: "Color", role: "button" }]));
  assert.notEqual(pathId([a]), pathId([a, a]));
  assert.equal(pathId([]), "home");
});

test("a persistent redesign, reordering and changed wrapper IDs do not change a click result", () => {
  function run(brand, id) {
    const controls = [button("Select", { domId: id }), button("Cancel")];
    return effects(
      page([brand, "Select"], controls),
      page(["Select", "Selected", brand], controls.reverse())
    );
  }
  assert.deepEqual(run("Store", "old"), [fact("Selected")]);
  assert.deepEqual(run("New brand", "new"), run("Store", "old"));
});

test("effects preserve state changes and distinguish text from control labels", () => {
  const disabled = button("Next", { states: { disabled: "true" }, disabled: true });
  const facts = effects(
    page(["Next", "Working"], [disabled]),
    page(["Next", "Back"], [button("Next"), button("Back")], "/#ok")
  );
  assert.deepEqual(
    facts.map((f) => f.kind),
    ["route", "state", "show", "removed"]
  );
  assert.equal(facts[1].value, "absent");
  assert.equal(describeFact(facts[2]), "Shows button “Back”");
});

test("full navigation compares destinations without outgoing page copy", () => {
  const target = page(["FAQ"], [], "/faq");
  assert.deepEqual(effects(page(["Old name"]), target), effects(page(["New name"]), target));
  assert.deepEqual(effects(page(["Old name"]), target), [{ kind: "route", value: "/faq" }, fact("FAQ")]);
});

test("two sessions isolate stable evidence while varying outcomes become uncertain", () => {
  const one = observed([fact("Ready"), fact("A")]);
  const two = observed([fact("Ready"), fact("B")]);
  const stable = stabilize(one, two);
  assert.deepEqual(stable.facts, [fact("Ready")]);
  assert.equal(stable.filtered, 2);
  assert.equal(stabilize(one, observed([])).status, "unstable");
  assert.equal(stabilize(observed([], "missing"), observed([], "ok")).status, "unstable");
});

test("a difference is not automatically a broken interaction", () => {
  const ref = observed([fact("Ready")]);
  assert.equal(verdict(ref, ref).grade, "same");
  assert.equal(verdict(ref, observed([])).grade, "broken");
  assert.equal(verdict(ref, observed([fact("Revised")])).grade, "changed");
  assert.equal(verdict(observed([]), observed([])).grade, "uncertain");
  for (const status of ["missing", "disabled", "unreachable", "error"]) {
    assert.equal(verdict(ref, observed([], status)).grade, "broken");
  }
  for (const status of ["ambiguous", "blocked", "unstable", "unavailable"]) {
    assert.equal(verdict(ref, observed([], status)).grade, "uncertain");
  }
});

test("incomplete or empty coverage cannot report a clean run", () => {
  const report = {
    counts: { broken: 0, changed: 0, uncertain: 0, skipped: 0 },
    results: [{ grade: "same", path: [] }],
    skipped: [],
  };
  assert.equal(exitCode(report), 2);
  report.results.push({ grade: "same", path: [button("View")] });
  assert.equal(exitCode(report), 0);
  report.counts.uncertain = 1;
  assert.equal(exitCode(report, true), 2);
  report.counts.changed = 1;
  assert.equal(exitCode(report), 1);
});

test("bounds validate before launching Chromium", () => {
  assert.deepEqual(settingsSchema.parse(defaults), defaults);
  for (const item of [{ limit: 0 }, { width: 9999 }, { depth: 6 }, { settle: 800, timeout: 800 }]) {
    assert.equal(settingsSchema.safeParse({ ...defaults, ...item }).success, false);
  }
  assert.throws(() => parseBaseline({ schema: "clickfork.baseline/99" }), /Invalid Clickfork/);
});

test("bounded concurrency preserves discovery order", async () => {
  let active = 0;
  let max = 0;
  const output = await pool([10, 4, 17, 1, 3], 2, async (ms) => {
    max = Math.max(max, ++active);
    await new Promise((resolve) => setTimeout(resolve, ms));
    active--;
    return ms;
  });
  assert.equal(max, 2);
  assert.deepEqual(output, [10, 4, 17, 1, 3]);
});
