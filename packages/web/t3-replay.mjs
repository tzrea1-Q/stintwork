import { chromium } from "@playwright/test";
const [out, state, scenario, w = "1440", h = "900", wait = "40000"] = process.argv.slice(2);
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: +w, height: +h }, storageState: state });
const page = await context.newPage();
page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 160)); });
await page.goto("http://localhost:6233/", { waitUntil: "domcontentloaded", timeout: 180000 });
await page.waitForFunction(() => !!window.t3dev, null, { timeout: 180000 }).catch(() => console.log("no t3dev"));
await page.screenshot({ path: `${out}/${scenario}-0.png` });
console.log((await page.locator("body").innerText()).slice(0, 600));
const r = await page.evaluate((s) => window.t3dev?.replay?.(s), scenario).catch((e) => "ERR " + e.message);
console.log("replay ->", JSON.stringify(r)?.slice(0, 300));
for (let i = 1; i <= 6; i++) {
  await page.waitForTimeout(+wait / 6);
  await page.screenshot({ path: `${out}/${scenario}-${i}.png` });
}
console.log(page.url());
await context.storageState({ path: state });
await browser.close();
