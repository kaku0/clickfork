import { setTimeout as delay } from "node:timers/promises";
import { labelPoint } from "./aim.js";
import { chromium, type Browser, type BrowserContext, type Page, type Request } from "playwright";
import { effects } from "./compare.js";
import { inspect } from "./inspect.js";
import type { Observation, Path, Settings, Snapshot, Trial } from "./model.js";
import { localURL, parseURL, requestPolicy, routeName, sanitize } from "./policy.js";

export async function launch(): Promise<Browser> {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    const message = String(error);
    if (message.includes("Executable doesn't exist")) {
      throw new Error("Chromium is missing. Run npx playwright install chromium --only-shell and try again.");
    }
    throw new Error(`Chromium could not start. ${sanitize(message.split("\n")[0] ?? "")}`);
  }
}

class Signals {
  readonly notes = new Set<string>();
  readonly active = new Set<Request>();
  blocked?: string;
  error?: string;
  note(value: string) {
    if (this.notes.size < 18) this.notes.add(value);
  }
  block(value: string) {
    this.blocked ??= value;
    this.note(value);
  }
}

const relevant = new Set(["document", "script", "fetch", "xhr", "stylesheet"]);
async function guard(context: BrowserContext, page: Page, start: URL, signals: Signals, timeout: number) {
  context.on("page", (child) => {
    signals.block("Opened an extra tab. Only single-tab interactions are supported.");
    void child.close().catch(() => undefined);
  });
  page.on("dialog", (dialog) => {
    signals.block("A browser dialog interrupted the interaction.");
    void dialog.dismiss().catch(() => undefined);
  });
  page.on("download", (download) => {
    signals.block("A download was cancelled.");
    void download.cancel().catch(() => undefined);
  });
  page.on("pageerror", (error) => {
    signals.error ??= sanitize(error.message || "Uncaught script error");
  });
  page.on("response", (response) => {
    if (
      response.status() >= 400 &&
      relevant.has(response.request().resourceType()) &&
      parseURL(response.url())?.origin === start.origin
    ) {
      signals.error ??= sanitize(`HTTP ${response.status()} on ${routeName(response.url(), start)}`);
    }
  });
  page.on("request", (req) => {
    if (relevant.has(req.resourceType()) && parseURL(req.url())?.origin === start.origin)
      signals.active.add(req);
  });
  page.on("requestfinished", (req) => signals.active.delete(req));
  page.on("requestfailed", (req) => signals.active.delete(req));

  await context.routeWebSocket("**/*", (socket) => {
    signals.note("WebSockets disabled");
    void socket.close().catch(() => undefined);
  });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const problem = requestPolicy(request.method(), request.url(), start.origin);
    try {
      if (problem) {
        if (
          request.isNavigationRequest() ||
          problem.startsWith("Blocked") ||
          ["fetch", "xhr", "script"].includes(request.resourceType())
        )
          signals.block(problem);
        else signals.note(problem);
        await route.abort("blockedbyclient");
        return;
      }
      // A continued route can follow redirects outside the interception handler.
      // Fetch one hop so the Location can be checked before the browser follows it.
      const response = await route.fetch({ maxRedirects: 0, timeout });
      const location = response.headers().location;
      if (response.status() >= 300 && response.status() < 400 && location) {
        const next = parseURL(location, request.url());
        if (!next || requestPolicy("GET", next.href, start.origin)) {
          signals.block("Off-origin redirect");
          await route.abort("blockedbyclient");
          return;
        }
      }
      await route.fulfill({ response });
    } catch {
      if (relevant.has(request.resourceType()) && !page.isClosed()) {
        signals.error ??= `Could not load ${routeName(request.url(), start)}`;
      }
      await route.abort().catch(() => undefined);
    }
  });
}

// Wait for both DOM quiet and pending application requests, with a hard bound.
// Pages with an always-ticking clock are still usable. Those observations get a note.
async function settle(page: Page, signals: Signals, options: Settings) {
  const end = Date.now() + options.timeout;
  while (Date.now() < end) {
    const remaining = end - Date.now();
    try {
      const quiet = await page.evaluate(
        ({ ms, budget }) =>
          new Promise<boolean>((resolve) => {
            let timer = 0;
            const observer = new MutationObserver(reset);
            const finish = (settled: boolean) => {
              observer.disconnect();
              window.clearTimeout(timer);
              window.clearTimeout(limit);
              resolve(settled);
            };
            function reset() {
              window.clearTimeout(timer);
              timer = window.setTimeout(() => finish(true), ms);
            }
            const limit = window.setTimeout(() => finish(false), budget);
            observer.observe(document, {
              subtree: true,
              childList: true,
              characterData: true,
              attributes: true,
              attributeFilter: ["hidden", "aria-pressed", "aria-expanded", "aria-selected", "disabled"],
            });
            reset();
          }),
        { ms: options.settle, budget: Math.min(remaining, Math.max(1000, options.settle * 3)) }
      );
      if (!quiet) signals.note("DOM kept changing during observation");
      if (!signals.active.size || signals.blocked || signals.error) return;
    } catch (error) {
      if (page.isClosed() || !String(error).includes("Execution context was destroyed")) throw error;
      await delay(30);
    }
  }
  if (signals.active.size) signals.block("The app still had requests in flight at the timeout.");
}

async function screenshot(page: Page, settings: Settings, signals: Signals): Promise<string | undefined> {
  if (!settings.screenshots || page.isClosed()) return;
  const mask = [
    page.locator(
      'input:not([type=button],[type=submit],[type=radio],[type=checkbox]),textarea,[contenteditable]:not([contenteditable="false"])'
    ),
  ];
  if (settings.ignore) mask.push(page.locator("css:light=" + settings.ignore));
  try {
    const image = await page.screenshot({
      type: "jpeg",
      quality: 78,
      animations: "disabled",
      caret: "hide",
      mask,
      maskColor: "#737783",
      timeout: settings.timeout,
    });
    return image.toString("base64");
  } catch {
    signals.note("Screenshot unavailable");
    return;
  }
}

export interface SessionOptions {
  browser: Browser;
  url: string;
  settings: Settings;
}

export async function runPath(
  { browser, url, settings }: SessionOptions,
  path: Path,
  capture = true
): Promise<Trial> {
  const start = localURL(url);
  const context = await browser.newContext({
    viewport: { width: settings.width, height: settings.height },
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: "reduce",
    colorScheme: "light",
    acceptDownloads: false,
    serviceWorkers: "block",
  });
  context.setDefaultTimeout(settings.timeout);
  const signals = new Signals();
  const page = await context.newPage();
  let at = 0;
  let previous: Snapshot | undefined;
  let current: Snapshot | undefined;
  let expired = false;
  const watchdog = setTimeout(
    () => {
      expired = true;
      void context.close().catch(() => undefined);
    },
    (path.length + 2) * (settings.timeout * 2 + 1000)
  );

  async function finish(status: Observation["status"], detail?: string): Promise<Trial> {
    const facts =
      current && status === "ok"
        ? previous
          ? effects(previous, current)
          : [
              {
                kind: "route" as const,
                value: current.route === routeName(start.href, start) ? "/" : current.route,
              },
            ]
        : [];
    if (facts.length > 120 || current?.truncated || previous?.truncated) {
      signals.note("Large page. Some evidence was truncated.");
    }
    const image = capture ? await screenshot(page, settings, signals) : undefined;
    const observation: Observation = {
      status,
      at,
      facts: facts.slice(0, 120),
      notes: [...signals.notes],
      filtered: 0,
      ...(detail && { detail: sanitize(detail, 480) }),
    };
    return { observation, snapshot: current, image };
  }

  try {
    await guard(context, page, start, signals, settings.timeout);
    await page.goto(start.href, { waitUntil: "domcontentloaded" });
    for (;;) {
      // Quiet is not complete. A debounced handler may be waiting on a timer
      // with no mutation or pending request. Spend the extra time only when
      // there is no evidence yet, including an initially empty app shell.
      const grace = Date.now() + Math.min(850, settings.timeout);
      let inspection: Awaited<ReturnType<typeof inspect>>;
      for (;;) {
        await settle(page, signals, settings);
        inspection = await inspect(page, start, settings, path[at]);
        current = inspection.snapshot;
        if (signals.blocked || signals.error || Date.now() >= grace) break;
        const found = inspection.resolution;
        if (found) {
          if ("control" in found && !found.control.disabled) break;
        } else if (previous ? effects(previous, current).length : current.controls.length) break;
      }
      if (signals.blocked) return await finish("blocked", signals.blocked);
      if (signals.error) return await finish("error", signals.error);
      if (current.route === "[outside the app]") return await finish("blocked", "Navigation left the app.");
      const { resolution: result, button } = inspection;
      if (!result) return await finish("ok");

      at++;
      if ("issue" in result) return await finish(result.issue);
      const { control } = result;
      if (control.skip) return await finish("blocked", control.skip);
      if (control.disabled) return await finish("disabled");

      if (!button) return await finish("unstable", "The page changed while resolving the control.");
      previous = current;
      try {
        const position = control.nestedLabel ? await button.evaluate(labelPoint, control.name) : undefined;
        await button.click({ timeout: settings.timeout, position });
      } catch {
        if (signals.blocked) return await finish("blocked", signals.blocked);
        if (signals.error) return await finish("error", signals.error);
        return await finish("unreachable", "The target moved, detached or was obstructed.");
      } finally {
        await button.dispose().catch(() => undefined);
      }
    }
  } catch (error) {
    const message = String(error);
    if (message.includes("not a valid selector") || message.includes("is not a valid selector")) {
      throw new Error("Invalid CSS in --scope or --ignore. Use a standard CSS selector.");
    }
    if (!browser.isConnected()) throw new Error("Chromium closed unexpectedly.");
    if (expired) return await finish("unstable", "The browser exceeded the time budget for this path.");
    if (signals.blocked) return await finish("blocked", signals.blocked);
    if (
      !current &&
      !at &&
      (signals.error?.startsWith("Could not load") || message.includes("ERR_") || message.includes("Timeout"))
    ) {
      return await finish(
        "unavailable",
        "Starting page unavailable. Check that the local server is running at the requested URL."
      );
    }
    if (signals.error) return await finish("error", signals.error);
    if (message.includes("ERR_") || message.includes("Timeout") || page.isClosed()) {
      return await finish("error", "Page did not load. Check the URL, server and timeout.");
    }
    throw error;
  } finally {
    clearTimeout(watchdog);
    await context.close().catch(() => undefined);
  }
}
