import { readFile } from "node:fs/promises";
import { launch } from "../dist/browser.js";

const source = await readFile(new URL("node_modules/axe-core/axe.min.js", import.meta.url), "utf8");
const browser = await launch();
try {
  const page = await browser.newPage({ offline: true });
  await page.goto(new URL("../.clickfork/demo/report.html", import.meta.url).href);
  await page.evaluate(source);
  const review = async (name) => {
    const issues = await page.evaluate(async () => {
      const result = await window.axe.run();
      return result.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.length,
        example: v.nodes[0].target.join(","),
        message: v.nodes[0].failureSummary.slice(0, 200),
      }));
    });
    console.log(name, issues.length ? JSON.stringify(issues) : "no automated violations");
    if (issues.length) process.exitCode = 1;
  };
  await review("Default view");
  await page.locator('[data-action="export"]').click();
  await page.locator(".card a").waitFor();
  await review("Image export");
  await page.keyboard.press("Escape");
  await page.locator('[data-action="overlay"]').click();
  await review("Overlay");
  await page.locator('[data-tab="spec"]').click();
  await review("Test code");
  await page.locator('[data-action="info"]').click();
  await review("Run details");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await review("Mobile");
  await page.locator('[data-action="rail"]').click();
  await review("Mobile navigation");
} finally {
  await browser.close();
}
