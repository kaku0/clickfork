# Clickfork

**Find the click your last edit broke.** Give Clickfork a working local web app. It discovers short click paths, runs them again after your change, and shows where the results diverge.

The shop below looks identical on page load. Click **Choose edition → Add to bag**. Only one bag fills up.

![Clickfork replays the same two clicks on both builds. The original shows a record in the bag. The edited build stays on the Add to bag button.](docs/demo.gif)

That GIF came straight from Clickfork's **Save** button. Everything runs in a real Chromium browser. No model calls, account, extension or test script.

## Try it in a checkout

Use Node.js 22+ and npm. From this directory, run the following once.

```sh
npm ci
npm run browser:install
npm run demo
```

Open the printed `file://` link or `.clickfork/demo/report.html`. The demo takes roughly 10 seconds on the development machine after setup. It runs two temporary local shop builds, checks for the two planted changes, and stops both servers. Its report still works offline. [Run from another project](docs/guide.md#run-from-another-project) using the checkout or a local npm package.

**Use a disposable local app with test data.** Clickfork makes real clicks. It restricts browser requests and skips obvious risky actions. Even a GET can change data. [Read the boundaries](docs/guide.md#what-gets-clicked) before using it on a project.

## One running app, before and after

1. **Save the working behavior** while your dev server is running.

   ```sh
   node dist/cli.js save localhost:3000
   ```

2. **Make your edit.** Let the app reload on the same port.

3. **Check the saved paths.**

   ```sh
   node dist/cli.js check
   ```

If both builds are running, do it in one command.

```sh
node dist/cli.js diff localhost:3000 localhost:3001
```

`diff` leaves a saved baseline alone. Each comparison writes `report.html`, `report.md` and `report.json` under `.clickfork/`. Set `--out <dir>` to keep separate comparisons. Use the same output directory for subsequent commands.

## From finding to regression test

![The offline Clickfork viewer with two findings, a path player and before and after evidence.](docs/report.png)

Click **Copy for agent** to get the steps, the observed result and a command to verify a fix. Or use a path ID from the terminal.

```sh
# Use the ID printed by your comparison
node dist/cli.js replay 173c3c4a
node dist/cli.js export 173c3c4a --format test > bag.spec.mjs
```

Use `--out .clickfork/demo` with the demo’s IDs. The exported test uses `@playwright/test`. Review its assumptions before adding it to your suite. [Run the generated test against both shop builds](docs/guide.md#run-the-exported-test).

Want a small visual reproduction for an issue? **Save → GIF** exports just that path. **Save → PNG** captures its final comparison. Preview every frame for private data first.

The optional [agent skill](skills/clickfork/SKILL.md) supports a shell-based workflow across coding tools. Its input is a disposable local app. Its output is evidence that can be inspected without the original chat.

## What changes count?

Clickfork compares **the effect of each click within each build**. A new header color or a rearranged toolbar can pass. A missing control, an inert button, a new exception or a changed total becomes a finding. Screenshots provide evidence for you to inspect. Pixels do not decide the verdict.

| Result | Meaning |
| --- | --- |
| Broken | A repeatable failure such as a missing control, an error, or a previously effective click with no visible effect |
| Changed | The result differs, possibly on purpose. Inspect the old and new effects |
| Matched | The recorded effects were observed again |
| Uncertain | Evidence was unstable, blocked, ambiguous or absent |
| Skipped | An earlier failure prevented a meaningful check |

Use repeated `--step` flags for a specific journey. Automatic exploration favors controls that appear or become enabled. It cannot cover arbitrary inputs, authentication, payment flows, canvas apps or every possible sequence. A match does not establish that the whole app works.

**A real bug it caught.** In [an old W3C accordion example](https://github.com/w3c/aria-practices/issues/425), clicking a button's background worked while clicking its title failed. Our first run missed it. [The benchmark shows why, what changed and how to reproduce it.](bench/README.md#can-it-catch-a-real-historical-bug)

[CLI and limitations](docs/guide.md) · [Benchmark](bench/README.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)
