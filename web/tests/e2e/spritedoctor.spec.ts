import { expect, test } from "@playwright/test";

test("loads sample, cleans, scores, exports locally with zero uploads", async ({ page }) => {
  const startTime = Date.now();
  const outboundRequests: string[] = [];

  page.on("request", (req) => {
    const url = req.url();
    const method = req.method();
    if (!url.startsWith("http://127.0.0.1:4173/") && !url.startsWith("blob:") && !url.startsWith("data:")) {
      outboundRequests.push(`${method} ${url}`);
    }
    if (method !== "GET") {
      outboundRequests.push(`${method} ${url}`);
    }
  });

  await page.goto("/");
  await page.getByTestId("try-sample-btn").click();

  // Wait for sample sheet to process and health score to appear
  const scoreLocator = page.getByTestId("health-score-value");
  await expect(scoreLocator).toBeVisible({ timeout: 20_000 });
  const initialScore = Number(await scoreLocator.textContent());
  expect(initialScore).toBeGreaterThan(0);

  // Build all exports in the Web Worker
  await page.getByTestId("build-exports-btn").click();
  await expect(page.getByTestId("download-sheet-png")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("download-frames-zip")).toBeVisible();
  await expect(page.getByTestId("download-animated-gif")).toBeVisible();
  await expect(page.getByTestId("download-aseprite-json")).toBeVisible();
  await expect(page.getByTestId("download-share-gif")).toBeVisible();

  // Verify actual browser download works for Cleaned PNG Sheet
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("download-sheet-png").click(),
  ]);
  expect(download.suggestedFilename()).toBe("spritedoctor-sheet.png");

  // Verify error message on invalid file upload
  await page.locator('input[type="file"]').setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a png"),
  });
  await expect(page.getByTestId("error-alert")).toContainText("PNG");

  const elapsedMs = Date.now() - startTime;
  expect(elapsedMs).toBeLessThan(60_000);
  expect(outboundRequests).toEqual([]);
});
