import type { ElementHandle, Page } from "playwright";
import { roles, type Control, type Settings, type Snapshot, type Target } from "./model.js";
import { riskyAction, routeName, sanitize } from "./policy.js";

// One static light-DOM selection for both observation and clicking.
const selector = [
  "button",
  "a[href]",
  "input:is([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio],[type=image])",
  "summary",
  ...roles.map((role) => `[role="${role}"]`),
].join(",");

type RawControl = Control & { hints: string; inside: boolean };
interface RawSnapshot {
  url: string;
  controls: RawControl[];
  lines: string[];
  truncated: boolean;
}

// This function is serialized into the page. All dependencies must come from its argument or the DOM.
function readDOM(options: { selector: string; scope?: string; ignore?: string; roles: readonly string[] }): {
  raw: RawSnapshot;
  elements: NodeListOf<HTMLElement>;
} {
  const clean = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const excluded = (element: Element) =>
    Boolean(
      element.closest(
        'script,style,noscript,template,textarea,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]'
      ) ||
      (options.ignore && element.closest(options.ignore))
    );
  const hidden = (element: Element) =>
    excluded(element) || Boolean(element.closest('[hidden],[inert],[aria-hidden="true"]'));
  function visible(element: Element): boolean {
    if (hidden(element)) return false;
    const rects = element.getClientRects();
    if (!rects.length || !Array.from(rects).some((rect) => rect.width > 0 && rect.height > 0)) return false;
    return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  // Filter subtrees inside labels too. An ignored price, a decorative switch
  // state or an editable value must not become part of a persistent selector.
  function labelText(root: Element | null, referenced = false): string {
    if (!root || excluded(root)) return "";
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent || !node.textContent?.trim() || excluded(parent)) continue;
      // ARIA explicitly allows hidden text referenced by aria-labelledby.
      if (!referenced && (hidden(parent) || !parent.checkVisibility({ visibilityProperty: true }))) continue;
      parts.push(node.textContent);
    }
    return clean(parts.join(" "));
  }
  function nameOf(element: HTMLElement) {
    const labelled = element
      .getAttribute("aria-labelledby")
      ?.split(/\s+/)
      .map((id) => labelText(document.getElementById(id), true))
      .join(" ");
    const input = element instanceof HTMLInputElement;
    const labels = input
      ? Array.from(element.labels ?? [])
          .map((label) => labelText(label))
          .join(" ")
      : "";
    const value = input && ["button", "submit", "reset"].includes(element.type) ? element.value : "";
    const image = element.querySelector("img");
    return (
      clean(labelled) ||
      clean(element.getAttribute("aria-label")) ||
      clean(labels) ||
      labelText(element) ||
      clean(value) ||
      (image && !hidden(image) ? clean(image.alt) : "") ||
      clean(element.getAttribute("title")) ||
      clean(element.getAttribute("alt"))
    );
  }
  function roleOf(element: HTMLElement): Target["role"] {
    const explicit = element.getAttribute("role");
    if (explicit && options.roles.includes(explicit)) return explicit as Target["role"];
    if (element instanceof HTMLAnchorElement) return "link";
    if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) {
      return element.type;
    }
    return element.tagName === "SUMMARY" ? "summary" : "button";
  }
  function groupOf(element: HTMLElement): string {
    const region = element.parentElement?.closest(
      'article,section,li,tr,dialog,[role="group"],[role="region"],[role="listitem"],[role="dialog"]'
    );
    if (!region) return "";
    const heading = region.querySelector('h1,h2,h3,h4,h5,h6,[role="heading"],th');
    return clean(region.getAttribute("aria-label")) || labelText(heading);
  }

  if (options.scope) document.querySelector(options.scope);
  if (options.ignore) document.querySelector(options.ignore);
  const controls: RawControl[] = [];
  let truncated = false;
  const modal = document.querySelector("dialog:modal");
  const elements = document.querySelectorAll<HTMLElement>(options.selector);
  for (const [index, element] of elements.entries()) {
    if (!(element instanceof HTMLElement) || !visible(element) || (modal && !modal.contains(element)))
      continue;
    if (controls.length >= 180) {
      truncated = true;
      break;
    }
    const name = nameOf(element);
    const nestedLabel =
      name &&
      Array.from(element.children).some(
        (child) => child instanceof HTMLElement && !hidden(child) && clean(child.innerText) === name
      );
    const formControl = element instanceof HTMLInputElement || element instanceof HTMLButtonElement;
    const disabled = element.matches(":disabled") || Boolean(element.closest('[aria-disabled="true"]'));
    const states: Record<string, string> = {};
    for (const key of ["pressed", "expanded", "checked", "selected", "current", "invalid"]) {
      const value = element.getAttribute("aria-" + key);
      if (value !== null) states["aria-" + key] = clean(value);
    }
    if (element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)) {
      states.checked = String(element.checked);
    }
    if (element.tagName === "SUMMARY" && element.parentElement instanceof HTMLDetailsElement) {
      states.open = String(element.parentElement.open);
    }
    if (disabled) states.disabled = "true";
    const anchor = element.closest("a[href]");
    let skip: string | undefined;
    if (!name) skip = "No accessible label";
    else if (
      formControl &&
      (["reset", "image"].includes(element.type) || (element.form && element.type === "submit"))
    )
      skip = "Form submission or reset";
    else if (
      anchor &&
      (anchor.hasAttribute("download") ||
        !["", "_self"].includes((anchor.getAttribute("target") ?? "").toLowerCase()))
    )
      skip = "New tab or download";
    else if (
      anchor instanceof HTMLAnchorElement &&
      (!/^https?:$/.test(anchor.protocol) ||
        anchor.origin !== location.origin ||
        anchor.username ||
        anchor.password)
    )
      skip = "Off-origin link";
    const testId = clean(element.getAttribute("data-testid") ?? element.getAttribute("data-test"));
    const domId = clean(element.id);
    controls.push({
      role: roleOf(element),
      name,
      index,
      states,
      disabled,
      skip,
      nestedLabel: nestedLabel ? true : undefined,
      navigation: Boolean(element.closest('nav,footer,[role="navigation"],[role="contentinfo"]')),
      inside: !options.scope || Boolean(element.closest(options.scope)),
      hints: [
        element.id,
        testId,
        element.title,
        element.innerText,
        element.getAttribute("name"),
        anchor?.getAttribute("href"),
      ]
        .filter(Boolean)
        .join(" ")
        .slice(0, 800),
      testId: testId || undefined,
      domId: domId && !/^:|^«|^_r_|^radix-|^headlessui-/i.test(domId) ? domId : undefined,
      group: groupOf(element) || undefined,
      href: anchor instanceof HTMLAnchorElement ? anchor.href : undefined,
    });
  }

  // Group inline fragments into lines, independent of coordinates, classes and markup wrappers.
  const lines: string[] = [];
  const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
  let container: Element | null = null;
  let line = "";
  const flush = () => {
    const text = clean(line);
    if (text) lines.push(text);
    line = "";
  };
  let visited = 0;
  while (walker.nextNode()) {
    if (++visited > 7000 || lines.length >= 360) {
      truncated = true;
      break;
    }
    const node = walker.currentNode;
    const element = node.parentElement;
    if (!element || !node.textContent?.trim() || hidden(element)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if (!range.getClientRects().length || getComputedStyle(element).visibility !== "visible") continue;
    let block = element;
    while (block.parentElement && ["inline", "contents"].includes(getComputedStyle(block).display)) {
      block = block.parentElement;
    }
    if (block !== container) {
      flush();
      container = block;
    }
    line += " " + node.textContent;
  }
  flush();
  return { raw: { url: location.href, controls, lines, truncated }, elements };
}

function snapshotFrom(raw: RawSnapshot, start: URL): Snapshot {
  const controls: Control[] = raw.controls.map(({ hints, inside, ...item }) => {
    const c: Control = {
      ...item,
      name: sanitize(item.name) || "(unlabelled)",
      testId: item.testId ? sanitize(item.testId) : undefined,
      domId: item.domId ? sanitize(item.domId) : undefined,
      group: item.group ? sanitize(item.group) : undefined,
      href: item.href ? routeName(item.href, start) : undefined,
      states: Object.fromEntries(Object.entries(item.states).map(([k, v]) => [k, sanitize(v)])),
    };
    if (!inside) c.skip = "Outside scope";
    else if (riskyAction(item.name, hints)) c.skip = "Potential side effect";
    if (!item.name || !sanitize(item.name)) c.skip = "No accessible label";
    return c;
  });
  // Group context is used only when needed. A renamed section shouldn't break unique controls.
  for (const c of controls) {
    if (controls.filter((other) => other.role === c.role && other.name === c.name).length === 1) {
      c.region = c.group;
      delete c.group;
    }
  }
  return {
    route: routeName(raw.url, start),
    controls,
    lines: raw.lines.map((line) => sanitize(line)).filter(Boolean),
    truncated: raw.truncated,
  };
}

export type Resolution = { control: Control } | { issue: "missing" | "ambiguous" };

type Inspection = {
  snapshot: Snapshot;
  resolution?: Resolution;
  button?: ElementHandle<HTMLElement>;
};

export async function inspect(
  page: Page,
  start: URL,
  settings: Settings,
  step?: Target
): Promise<Inspection> {
  const args = { selector, scope: settings.scope, ignore: settings.ignore, roles };
  // Keep the original NodeList in Chromium until the policy and label checks
  // finish. A fresh query by index could select a different node after a redraw.
  const captured = await page.evaluateHandle(readDOM, args);
  try {
    const snapshot = snapshotFrom(await captured.evaluate((data) => data.raw), start);
    if (!step) return { snapshot };
    const resolution = resolveControl(
      snapshot.controls.filter((c) => c.skip !== "Outside scope"),
      step
    );
    if (!("control" in resolution) || resolution.control.disabled || resolution.control.skip) {
      return { snapshot, resolution };
    }
    const button = await captured.evaluateHandle(
      (data, index) => data.elements[index]!,
      resolution.control.index
    );
    return { snapshot, resolution, button };
  } finally {
    await captured.dispose().catch(() => undefined);
  }
}

export function resolveControl(controls: Control[], target: Target): Resolution {
  const role = controls.filter((c) => c.role === target.role);
  // Respect exact test hooks, but tolerate a markup rewrite that drops them.
  for (const key of ["testId", "domId"] as const) {
    if (!target[key]) continue;
    const matches = role.filter((c) => c[key] === target[key]);
    if (matches.length === 1 && matches[0]) {
      const match = matches[0];
      if (match.name === target.name || !role.some((c) => c.name === target.name)) return { control: match };
    }
  }
  const named = role.filter((c) => c.name === target.name);
  if (!named.length) return { issue: "missing" };
  if (target.group) {
    const grouped = named.filter((c) => (c.group ?? c.region) === target.group);
    if (grouped.length === 1 && grouped[0]) return { control: grouped[0] };
    return { issue: grouped.length ? "ambiguous" : "missing" };
  }
  if (named.length === 1 && named[0]) return { control: named[0] };
  if (target.href) {
    const linked = named.filter((c) => c.href === target.href);
    if (linked.length === 1 && linked[0]) return { control: linked[0] };
  }
  return { issue: "ambiguous" };
}
