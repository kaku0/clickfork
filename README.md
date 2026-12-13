<p align="center">
  <img src="assets/readme/banner.webp" width="100%" alt="Clickfork — Find the click your edit broke.">
</p>

<p align="center">
  <a href="#quick-start"><img src="assets/readme/node.svg" alt="Node.js 22 or newer"></a>
  <a href="docs/guide.md#how-comparison-works"><img src="assets/readme/browser.svg" alt="Powered by Playwright"></a>
  <a href="skills/clickfork/SKILL.md"><img src="assets/readme/skill.svg" alt="Agent Skills"></a>
  <a href="LICENSE"><img src="assets/readme/license.svg" alt="MIT License"></a>
</p>

<p align="center">
  <strong>Clickfork replays the same clicks before and after a code change.</strong><br>
  It runs your local app in Chromium and flags buttons, menus and links that stopped working.<br>
  No test scripts to write. No API keys.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="docs/guide.md">CLI guide</a> &nbsp;·&nbsp;
  <a href="bench/README.md">Benchmarks</a>
</p>

<picture>
  <source media="(max-width: 580px)" srcset="assets/readme/shop-mobile.gif">
  <img src="assets/readme/shop.gif" width="100%" alt="Clickfork clicks Choose edition and Add to bag in both versions of a record shop. The original adds one record. The edited bag stays empty.">
</picture>

<p align="center">
  Both shops look identical until you click <strong>Add to bag</strong>. Only the original adds the record.
</p>

## Quick start

With [Node.js 22+](https://nodejs.org/) and npm installed, run the included shop demo.

```sh
git clone https://github.com/kaku0/clickfork.git
cd clickfork
npm ci
npm run browser:install
npm run demo
```

Open the printed `file://` link or `.clickfork/demo/report.html`. The demo takes about 10 seconds after setup and leaves you with an offline report.

| Result | What the demo found |
| --- | --- |
| 🟢 Matched | **Choose edition** showed the same options in both builds. |
| 🔴 Broken | **Add to bag** added a record before the edit and did nothing afterward. |
| 🟠 Changed | **Delivery details** went from free shipping to $9. |

Clickfork checks differences twice. A new price might be intentional. A button that stopped responding deserves a closer look.

## Check your app

> [!IMPORTANT]
> Use a disposable local build with test data. Clickfork makes real clicks. Even a GET request can change data. [See which actions it skips](docs/guide.md#what-gets-clicked).

Keep your dev server running. From the Clickfork checkout, **save the working version** before you or your coding agent make a change.

```sh
node dist/cli.js save localhost:3000
```

Once the edited app reloads, **check the same paths**.

```sh
node dist/cli.js check
```

Clickfork discovers short paths through labelled controls, including buttons that appear after a click. It compares what each click does to the text, controls and URL. You can move a button or change its color without failing a check.

<details>
<summary><strong>Already running two builds?</strong></summary>

Compare two local URLs in one command. This leaves your saved baseline intact.

```sh
node dist/cli.js diff localhost:3000 localhost:3001
```

</details>

<details>
<summary><strong>Want to check one specific flow?</strong></summary>

Use the exact labels from the working build. Each `--step` adds one click.

```sh
node dist/cli.js diff localhost:3000 localhost:3001 \
  --step "Choose edition" --step "Add to bag"
```

For more control, try [scoping, mobile viewports and ignored regions](docs/guide.md#capture-settings).

</details>

## Turn a failure into a fix

![Clickfork's offline report shows Add to bag stopped working, compares the two builds side by side and lists the missing confirmation.](docs/report.png)

| You want to… | In the report |
| --- | --- |
| Reproduce the bug | Select a finding and press **Play path** to watch the recorded steps. |
| Ask a coding agent to fix it | **Copy for agent** gives it the exact clicks, expected outcome and a command to verify the fix. |
| Keep the bug from coming back | Open **Playwright test** to copy a draft regression test. Review it against both builds. |
| Show a teammate | **Save** a [GIF of the path](docs/demo.gif) or a PNG of the final comparison. Check for private data before sharing. |

<details>
<summary><strong>Replay a finding or export a test from the terminal</strong></summary>

Try the broken button from the demo. The replay starts a fresh copy of the shop and exits with code `1` when it reproduces the failure.

```sh
node dist/cli.js replay 173c3c4a --out .clickfork/demo
node dist/cli.js export 173c3c4a --out .clickfork/demo --format test > bag.spec.mjs
```

For your own app, use the path ID and output directory from your comparison. [Run the exported test](docs/guide.md#run-the-exported-test) or [read the exit codes](docs/guide.md#exit-codes-and-ci).

</details>

### With a coding agent

Give your agent the [Clickfork skill](skills/clickfork/SKILL.md) and [the path to the CLI](docs/guide.md#using-a-coding-agent). Try a request like this.

> Before you change the layout, save the working shop on localhost:3000 with Clickfork. After the edit, replay the saved paths. Show me any changed interactions and rerun the failing path after you fix it.

## What it can miss

A match covers the paths Clickfork actually ran. Unstable or blocked actions are **uncertain**. If an earlier step breaks, dependent steps are **skipped**. Automatic discovery cannot cover sign-in, arbitrary text input, canvas interactions or every click sequence.

One early version missed [a real accordion bug](https://github.com/w3c/aria-practices/issues/425). Clicking the button background worked, but clicking its title failed. Clickfork now aims at the visible label when it can identify one. [See the reproduction and benchmark results](bench/README.md#can-it-catch-a-real-historical-bug).

---

<p align="center">
  <a href="docs/guide.md#run-from-another-project">Use in another project</a> &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md">Contributing</a> &nbsp;·&nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp;·&nbsp;
  <a href="LICENSE">MIT license</a>
</p>
