# Can Clickfork tell a restyle from a regression?

Run this controlled experiment locally from the repository root. Start with the [main setup](../README.md#try-it-in-a-checkout).

```sh
npm ci --prefix bench --ignore-scripts
npm run benchmark
```

The extra packages in this directory stay out of Clickfork's runtime dependencies. The benchmark bundles real React and Vue components, uses the Bootstrap distribution and serves everything on a temporary loopback port. It exits nonzero for unexpected path counts, missing expected paths or an unexpected grade.

## Measured result

Local run on 13 December 2026 with Node 24.23.0, Playwright 1.66.0 and headless Chromium 160.0.8195.19. Four workers, desktop viewport, default timing and no screenshots. Initial page loads are excluded from the click totals below. The console table includes them in the matched column.

| App | Click paths per build | Self-comparison findings | Restyled findings | Edited findings |
| --- | ---: | ---: | ---: | --- |
| [React 19.3.1](react.jsx) | 6 | 0 | 0 | Lost seat details and a changed renewal date |
| [Vue 3.5.47](vue.js) | 6 | 0 | 0 | Disabled flight filter and a changed gallery |
| [Bootstrap 5.3.9](bootstrap.html) | 5 | 0 | 0 | Missing chapter and a new JavaScript exception |

**51 click-path comparisons, six planted differences and 45 expected matches. All 51 agreed with the fixture expectations.** The three apps use different interaction patterns. React waits for an asynchronous quote and a delayed receipt. Vue reorders cards with duplicate button text. Bootstrap exercises a collapsible section and a modal.

The first run gave two false alarms. The edited and restyled React pages took 420 ms to display a receipt, compared with 30 ms in the original. The engine now waits a little longer on an apparently empty observation. The final result is measured on the same fixtures used for that improvement. These are small, purpose-built cases. They are useful regression tests and give no accuracy guarantee on unfamiliar applications.

## An independent set of controls

The [W3C Authoring Practices Guide examples](https://github.com/w3c/aria-practices/tree/58ad8278dcda846ba4c47781a0886cab6392ddad/content/patterns) provide a second check. On 13 December 2026 I ran the example markup with each example's own JavaScript and CSS on a loopback server. I compared each example with itself and with an in-memory copy where the click listeners listen for an unused event instead.

| Pattern | Clicks tried | Repeatable effects | Self-comparison findings | Disabled effects caught |
| --- | ---: | ---: | ---: | ---: |
| Accordion | 3 | 3 | 0 | 3 |
| FAQ disclosure | 4 | 4 | 0 | 4 |
| Automatic tabs | 4 | 3 | 0 | 3 |
| Button switches | 2 | 2 | 0 | 2 |
| Radio buttons | 6 | 6 | 0 | 6 |
| Checkboxes | 4 | 4 | 0 | 4 |

**22 of 22 repeatable effects were flagged when disabled.** The already selected tab had no initial click effect. Clickfork marked that path uncertain in both comparisons. These are isolated one-click controls with deliberately removed handlers. Their results say little about full sites, subtle changes or accessibility compliance.

The script also runs the exported Playwright test for every identified failure. **All 22 passed on their respective originals and all 22 failed on an assertion after the edit.** Earlier drafts required an exact match for a shortened paragraph, so some failed on the working controls. The exporter now uses a partial match for strings at the capture limit. These fixtures informed that fix.

To reproduce, build the CLI and point the script at a trusted local copy of [the pinned source revision](https://github.com/w3c/aria-practices/commit/58ad8278dcda846ba4c47781a0886cab6392ddad). The script reads only the six relevant example pages and their linked styles and scripts. It leaves the source files untouched. No checkout or external download is performed by Clickfork.

```sh
npm run build
node bench/apg.mjs /path/to/aria-practices
```

## Can it catch a real historical bug?

In [w3c/aria-practices #425](https://github.com/w3c/aria-practices/issues/425), clicking on the text inside an accordion button could do nothing. Clicking on the rest of the button worked. I used [the 14 September 2017 fix](https://github.com/w3c/aria-practices/commit/74887d99109586f6627b60df803d750ba4e777e6) as the working reference and compared it with its first parent, reversing the fix. Each case used the original accordion markup, script and stylesheet from that revision, isolated from the documentation page.

The initial trial **missed both failures**. Chromium's default center click landed far from the left-aligned text. Clickfork now tries the visible text of a nested label. This adjustment is also included in the exported test. The next comparison found the failure on **Billing Address** and **Shipping Address**, each twice in independent sessions. Both actions matched on a self-comparison of the fixed build. **Personal Information** started open with no repeatable click effect on the fixed build and remained uncertain.

Both exported tests passed on the fix and failed on expansion state on the parent. Initially, the same address field label inside a hidden panel caused Playwright's strict locator check to fail on the working version. The text assertions now check for the presence or absence of visible instances.

This is a regression case used during development. A test of this example cannot establish a detection rate on unseen bugs. The click strategy covers one point per control and can still miss failures limited to other pixels.

To reproduce, use two trusted local source trees containing `examples/accordion` at the fix and its first parent. After building Clickfork, run the following command and open `.clickfork/history/report.html`.

```sh
node bench/history.mjs /path/to/fixed-tree /path/to/parent-tree
```

## Reproduce the report checks

Run `npm run demo` first. The following commands use the actual saved demo in a browser with networking turned off.

* `npm --prefix bench run a11y` runs axe-core against the default view, image export, overlay, test panel, run details and two mobile states. Automated scans only cover some accessibility issues.
* `npm --prefix bench run media` rebuilds the README recording, preview card and project icon from the included example. It expects the two-click shop scenario and both screenshots.

The main `npm test` suite also verifies that all six generated Playwright tests pass against the original shop and exactly the two expected tests fail against the edited shop. There is no model, external app or API key in these runs.
