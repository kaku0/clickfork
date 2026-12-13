# Contributing to Clickfork

**Reproduce the behavior on a tiny local page first.** A self-contained example helps more than a full recording of a private app.

1. Use Node.js 22+ and install the locked development dependencies with `npm ci`.
2. Install headless Chromium with `npm run browser:install`.
3. Run `npm test`. The suite takes about a minute on the development machine. It uses loopback servers and temporary browser profiles. `npm run test:unit` covers the pure comparison and policy logic.
4. For changes to discovery, compare the [framework fixtures](bench/README.md). For viewer changes, check mobile layout, keyboard focus and the offline report.
5. Run `npm run check` and `npm run format:check`. The build bundles the offline viewer using esbuild. The gifenc license is embedded in the resulting script.

## Where a change belongs

| File | Responsibility |
| --- | --- |
| `src/inspect.ts` and `src/policy.ts` | Extract bounded observations and decide which interactions to skip |
| `src/browser.ts` and `src/explore.ts` | Isolate paths, schedule discovery and repeat suspicious results |
| `src/compare.ts` and `src/model.ts` | Define evidence, verdicts and versioned data contracts |
| `src/report.ts`, `src/view.ts`, `src/card.ts` and `assets/view.css` | Embed a self-contained offline viewer and generate visual reproductions |
| `src/cli.ts`, `src/storage.ts` and `src/export.ts` | CLI, local files, prompts and Playwright test drafts |

Keep the default run free of model calls and telemetry. A new heuristic should come with an example it catches and a similar case it leaves alone. If behavior is unclear, surface uncertainty. A test failure caused by the fixture or a locator is not evidence that the actual app regressed.

## Reporting problems

Include the CLI and Chromium versions, the expected behavior and a minimal safe reproduction. Tell us if the same version compared against itself also fails. Avoid private URLs, screenshots, secrets, customer records and raw report files in public discussions.
