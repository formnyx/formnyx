import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const axe = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

export async function audit(page, screen) {
  // Responsive layouts can restart entrance animations after each resize.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.effect.getTiming().iterations === 1)
        .map((a) => a.finished),
    );
  });
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
      resultTypes: ["violations"],
    });
    return violations.map(({ id, nodes }) => [
      id,
      nodes.length,
      nodes
        .slice(0, 4)
        .map((node) => [node.target.join(" "), node.failureSummary]),
    ]);
  });
  if (violations.length) {
    console.error("Accessibility", screen, JSON.stringify(violations));
    process.exitCode = 1;
  } else console.log("Accessibility passed", screen);
}
