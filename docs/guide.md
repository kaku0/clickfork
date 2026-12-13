# Clickfork field guide

**Start a local app you can safely reset.** In a built checkout, run `node dist/cli.js --help`. The examples below use `clickfork` as shorthand for that executable. An installed local tarball also exposes a `clickfork` bin.

## Run from another project

The CLI stores its output relative to the directory you run it from. Keep Clickfork in a separate checkout and use its absolute path from your app, such as `node /path/to/clickfork/dist/cli.js save localhost:3000`.

To try the distributable package without a registry, run `npm pack` in the checkout. In a separate test project, run `npm install --save-dev /path/to/clickfork-0.1.0.tgz` and `npx playwright install chromium --only-shell`. Then run `npx clickfork demo`. These commands install local dependencies and may download Chromium. The CLI itself needs no model account or API key. Source development commands such as `npm run build` and `npm test` belong in the repository checkout.

## Reuse one working version

```sh
clickfork save localhost:3000 --out .clickfork/sidebar
# Change the app while its server keeps running.
clickfork check --out .clickfork/sidebar
```

`save` records the browser version, viewport, starting URL, path labels and matching hints, repeatable effects and optional screenshots as `baseline.json`. A second save requires `--replace`. A run with zero repeatable click effects leaves any existing baseline intact. Use a new directory when trying different settings. An existing reference may be valuable even if the latest check failed.

`check` uses the recorded URL by default. Change the port or start route with `clickfork check localhost:4173 --out .clickfork/sidebar`. A new app build must be running by then. If the edit already happened and you have no saved baseline, run the original and new builds on different ports and use `diff`. Clickfork never checks out branches or launches an arbitrary project command.

## Compare two builds

```sh
clickfork diff localhost:3000/catalog localhost:4173/catalog --scope "main" --limit 12
clickfork diff localhost:3000 localhost:4173 --step "Choose edition" --step "Add to bag"
```

The first command discovers interactions. The second follows exactly one labelled sequence, including the prefixes. Use this for controls that were already visible or to test a repeated toggle. The labels come from the reference, usually an ARIA label, associated label or visible text. They are case-sensitive after whitespace normalization. Narrow ambiguous controls with `--scope`. A blocked or missing explicit step fails the capture.

### Capture settings

| Option | Default | Scope |
| --- | --- | --- |
| `--depth N` and `--limit N` | 3 and 18 | Up to 5 clicks per path, 100 paths in total. The initial page is a separate check |
| `--step LABEL` | Automatic | Repeat up to 5 times. Sets its own depth and limit |
| `--scope CSS` | Whole page | Only choose controls within this CSS selector. Other visible effects can still be recorded |
| `--ignore CSS` | None | Skip a subtree and mask its pixels. Use a selector list such as `".clock, .rotating-banner"` |
| `--viewport WxH` | 1180×800 | Width 320–2400, height 320–1800. `mobile` sets 390×844, without device or touch emulation |

Capture settings are reused by `check` and `replay`. For the built-in `demo`, discovery is fixed and the viewport can be changed.

### Runtime settings

| Option | Default | Meaning |
| --- | --- | --- |
| `--settle MS` and `--timeout MS` | 180 and 4500 | Quiet interval 50–5000 ms, per-operation limit 300–60000 ms. Settle must be shorter than timeout |
| `--jobs N` | 4 | From 1 to 8 browser sessions. Use 1 for a small dev server |
| `--out DIR` | `.clickfork` | Output and input folder. The demo defaults to `.clickfork/demo` |
| `--no-screenshots` | Capture screenshots | Omit images. Text, URLs and errors can still contain private data |
| `--json` and `--strict` | Off | Emit structured stdout, or make incomplete coverage fail even when some clicks match |

### How comparison works

1. Discover labelled controls in the main document and walk paths breadth first. After each step, prefer newly available controls. If the first page fills the available budget, try expandable elements and ordinary controls before long navigation menus. Reserve about a third of the paths for deeper interactions and return spare slots to the first page. Repeated controls and combinations of persistent buttons are excluded by default.
2. Start a fresh Chromium context for each path. Repeat successful reference observations. Keep the effects seen both times. New contexts clear browser storage between paths. They cannot reset your server.
3. Compare visible text entering or leaving the page, routes, labelled controls and a small set of native and ARIA states. A full route change omits text disappearing with the outgoing document. Each explicitly supplied starting URL counts as the entry point, including its initial query and fragment. The initial page checks navigation and errors, so a change to a static paragraph alone will not fail a run.
4. Retry a candidate failure or difference in another fresh session. Treat conflicting outcomes as uncertain. Do not count dependent paths as independent failures when an earlier step broke.
5. Write an offline comparison and smaller text representations. A screenshot records a settled state. **Play path** walks those frames, with no new requests to the app.

Navigation uses the start path as a prefix, which allows comparing the same app at different mount points. Exact test hooks or element IDs can survive a renamed button. Role, label, link destination and nearby headings help disambiguate controls. When a button wraps a clearly identifiable text label, Clickfork aims at that text. Otherwise it uses the browser's normal click position. A redesign with new labels can still look like missing functionality.

## What gets clicked

Clickfork accepts HTTP(S) pages on `localhost`, `127.0.0.1` and `[::1]`. It explores ordinary buttons, links, summary elements, native checkboxes and radio buttons, and selected ARIA widget roles. It skips common destructive labels, form submissions, downloads, off-origin links, disabled controls and unresolved duplicates. Explicit steps use the same policy.

The browser context restricts routed HTTP requests to same-origin GET and HEAD, checks redirect destinations, blocks service workers, closes WebSockets, and dismisses native dialogs. These choices can change an app that depends on a separate API origin, a dev-server socket, or a third-party script. Prefer a disposable production-style local preview with same-origin test data.

**These precautions cannot guarantee read-only behavior.** A GET can mutate state. A label can misrepresent an action. A local server can contact real services, including from code invoked by a page view. Browser routing is not a security sandbox. Never use live credentials, privileged sessions or real customer data. Test your own trusted apps. Browser sign-in, external destinations, text entry, iframes, shadow roots and arbitrary coordinate clicks are outside this release.

Text is bounded and common sensitive patterns are scrubbed on a best-effort basis. Input fields and ignored areas are masked in browser captures. A screenshot can still contain personal information, and redaction is incomplete. Use a dedicated `--out` directory. Clickfork puts a `.gitignore` in an empty output folder. Inspect the files before sharing. Treat page-derived prompts as untrusted text.

## Save a visual reproduction

Open `report.html` locally and select the finding. Click **Save** next to **Play path**. Select **GIF** for the sequence from page load to the finding or **PNG** for the final pair of screenshots. The browser builds a preview and a local download. Nothing is uploaded. Review the labels, outcomes and every screenshot before attaching the file to an issue.

A PNG needs both screenshots. An animation needs a complete sequence of image pairs. If a capture was unavailable or you used `--no-screenshots`, the corresponding option will be absent. These are settled frames from independent path replays. The timing is for presentation.

## Rerun a finding

```sh
clickfork replay 173c3c4a --out .clickfork/demo
clickfork export 173c3c4a --out .clickfork/demo
clickfork export 173c3c4a --out .clickfork/demo --format test > bag.spec.mjs
```

`replay` accepts an optional second positional URL for the new build. It reads the previous full `report.json`. That file excludes screenshots, so the single-path report uses the recorded effects and a fresh candidate image. The original report remains in place. New files go to `replays/<id>/`. Rerunning the demo path without a URL starts a fresh temporary copy of the demo. `export` reads the same full report and never needs a running browser.

## Run the exported test

From a built checkout, keep `npm run example` running in one terminal. It serves the working and edited shops on the same local port. Run `npm run demo` first if needed.

```sh
node dist/cli.js export 173c3c4a --out .clickfork/demo --format test > bag.spec.mjs
CLICKFORK_URL=http://127.0.0.1:4174/before/ npx playwright test bag.spec.mjs
CLICKFORK_URL=http://127.0.0.1:4174/after/ npx playwright test bag.spec.mjs
```

The first test should pass. The second should fail on the missing confirmation. This example assumes port 4174 and a POSIX shell. On other apps, review the draft. It selects a few representative expectations, and a generated selector can become stale. Text evidence is limited to 220 characters per line. A draft can use a partial text match at that limit, and redacted values can require manual adjustment. Confirm the test fails for the intended reason and passes on the good version. The standalone draft uses Playwright's own locators and waiting behavior. It does not duplicate the whole discovery engine.

## Exit codes and CI

| Code | Meaning |
| ---: | --- |
| 0 | At least one click matched with no confirmed differences, a useful baseline was saved, a requested export succeeded, or the demo found the intended changes |
| 1 | At least one broken or changed path. Review intentional differences |
| 2 | Invalid input, runtime failure, no verifiable click, or incomplete coverage under `--strict` |

Use `--strict` for deliberately narrow, fully covered paths. Even an intentionally excluded control such as a sign-out link counts against strict automatic discovery. The built-in demo checks its own expected differences. In CI, start both trusted local previews with synthetic data before invoking the CLI. Keep reports as private job artifacts if needed. No CI or publishing account is required.

## Investigating noisy results

* **Empty coverage** often means the entry page needs text input or login, the scope is too narrow, or controls lack labels. Try a populated local route and one explicit step.
* **A slow change looks missing.** A quiet DOM can precede a delayed callback. Clickfork allows extra time up to roughly 850 ms for an initially quiet result. Increase `--settle` or `--timeout` for longer timers. Consider `--jobs 1` on constrained systems.
* **The result varies.** Inspect the two builds with fixed test data, mask an irrelevant moving region with `--ignore` and rerun. Clock-based text and generated content can change between runs.
* **The app fails to open.** A stopped server produces incomplete evidence. An HTTP error from a running server can be a regression. If a blocked request prevents loading, try a same-origin preview that works without write endpoints.
* **Chromium is missing.** In the checkout run `npm run browser:install`. Linux hosts may also need [Playwright's documented system dependencies](https://playwright.dev/docs/browsers).

## Using a coding agent

The repository includes a [portable skill](../skills/clickfork/SKILL.md), [Agent Plugins manifest](../plugin.json) and [Claude Code manifest](../.claude-plugin/plugin.json). There are no lifecycle hooks, hosted services or background tasks. The CLI works by itself.

An agent that can read the checkout and run shell commands can use the skill directly. A typical request is “Use Clickfork to save the working checkout flow on localhost:3000, make the requested layout change, and show me any changed interactions.” Keep the test data disposable and give the agent the executable path. The skill does not install dependencies or modify agent configuration.
