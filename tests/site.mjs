import { chromium } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || undefined,
});
try {
  const page = await browser.newPage();
  const requests = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("file:")) requests.push(r.url());
  });
  await page.goto(pathToFileURL(resolve("site/index.html")).href);
  for (const width of [1366, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      "Page overflows at " + width,
    );
    await page.getByRole("button", { name: /Try a sample/ }).click();
    await page.getByRole("heading", { name: "Team inbox" }).waitFor();
    await page.getByRole("button", { name: /Back to sample/ }).click();
  }
  assert.equal(
    await page
      .getByRole("link", { name: "Deploy to Cloudflare" })
      .getAttribute("href"),
    "https://deploy.workers.cloudflare.com/?url=https://github.com/formnyx/formnyx",
  );
  assert.deepEqual(requests, []);
  console.log("Five widths, deployment target and local-only demo passed.");
  if (process.argv.includes("--cover")) {
    await page.setViewportSize({ width: 1200, height: 630 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.addStyleTag({
      content:
        ".hero{padding:43px 0 95px}.intro p{font-size:18px} .card{padding:24px 32px 18px}",
    });
    await page.screenshot({ path: "site/assets/social.png" });
  }
} finally {
  await browser.close();
}
