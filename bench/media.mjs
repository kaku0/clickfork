// Produce the README capture and local release card from the built-in shop only.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { launch } from "../dist/browser.js";

const project = new URL("../", import.meta.url);
const file = (path) => new URL(path, project);
const font = (await readFile(file("assets/geist-latin.woff2"))).toString("base64");
const icon = await readFile(file("assets/icon.svg"), "utf8");
const browser = await launch();
try {
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 1320, height: 886 },
    reducedMotion: "reduce",
  });
  await page.goto(file(".clickfork/demo/report.html").href);
  await page.evaluate(() => document.fonts.ready);
  const fixture = await page.evaluate(() => {
    const report = JSON.parse(document.getElementById("data").textContent);
    return report.demo && report.entries[0].steps.join("/") === "Choose edition/Add to bag";
  });
  if (!fixture) throw new Error("Run npm run demo first. Only the built-in shop can be used for media.");
  const shots = await page.locator(".shot img").evaluateAll((els) => els.map((el) => el.src));
  if (shots.length !== 2) throw new Error("The demo needs both screenshots.");
  await mkdir(file("docs"), { recursive: true });

  await page.evaluate(() => Promise.all(Array.from(document.images, (image) => image.decode())));
  await writeFile(file("docs/report.png"), await page.screenshot());
  await page.locator('[data-action="export"]').click();
  await page.locator('[data-format="gif"]').click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Save GIF" }).click();
  const clip = await downloading;
  await clip.saveAs(fileURLToPath(file("docs/demo.gif")));
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 512, height: 512 });
  await page.setContent(`<style>body{margin:0}</style>${icon}`);
  await writeFile(file("assets/icon.png"), await page.screenshot({ omitBackground: true }));

  await page.setViewportSize({ width: 1280, height: 640 });
  await page.setContent(`<!doctype html><meta charset="UTF-8"><style>
    @font-face{font-family:Geist;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900}
    *{box-sizing:border-box}body{margin:0;background:#111316;color:white;font:500 22px Geist;padding:24px 64px}
    header,main,figcaption,.identity{display:flex;align-items:center;justify-content:space-between}
    header{margin-bottom:16px}.identity{font-size:33px;letter-spacing:-1.6px;font-weight:720;gap:6px}
    .identity svg{width:53px;height:53px;margin-left:-7px}
    small{color:#c4cad2;font-size:19px;letter-spacing:.1px}small b{color:#ccf774;margin:0 12px}
    h1{font-size:64px;letter-spacing:-3.7px;line-height:1.04;font-weight:640;margin:0 0 20px}
    em{color:#ccf774;font-style:normal}main{gap:26px}
    figure{flex:1;margin:0;border:1px solid #363a40;background:#1f2227;border-radius:16px;overflow:hidden}
    figcaption{font-size:19px;padding:13px 20px;letter-spacing:-.3px}figcaption b{font-weight:540}
    figcaption span{font-size:17px;font-weight:550;color:#80deae}figure+figure span{color:#ff9792}
    img{width:100%;display:block}
  </style>
  <header><div class="identity">${icon}clickfork</div><small>Choose edition <b>→</b> Add to bag</small></header>
  <h1>Find the click your edit <em>broke.</em></h1>
  <main><figure><figcaption><b>Before</b><span>✓ &nbsp;Bag updated</span></figcaption><img src="${shots[0]}"></figure>
  <figure><figcaption><b>After</b><span>× &nbsp;No visible effect</span></figcaption><img src="${shots[1]}"></figure></main>`);
  await page.evaluate(() => document.fonts.ready);
  await writeFile(file("docs/social.png"), await page.screenshot());
} finally {
  await browser.close();
}
