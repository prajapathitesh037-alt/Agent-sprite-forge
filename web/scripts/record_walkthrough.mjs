import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(process.cwd(), "..");
const WEB_MEDIA = path.resolve(process.cwd(), "public", "media");
const REPO_ASSETS = path.resolve(ROOT, "assets");

fs.mkdirSync(WEB_MEDIA, { recursive: true });
fs.mkdirSync(REPO_ASSETS, { recursive: true });

const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : undefined,
  headless: true,
});

const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
await page.goto("http://127.0.0.1:4173", { waitUntil: "networkidle" });

// Capture real UI states from the live local SpriteDoctor app
const shots = [];
shots.push({
  label: "1. Drop a messy AI sprite sheet or pick a sample",
  b64: (await page.screenshot({ type: "png" })).toString("base64"),
  holdMs: 1400,
});

await page.getByTestId("try-sample-btn").click();
await page.getByTestId("health-score-value").waitFor({ state: "visible" });
await page.waitForTimeout(450);
shots.push({
  label: "2. Auto-slice, flood-fill backdrop & align feet in whole pixels",
  b64: (await page.screenshot({ type: "png" })).toString("base64"),
  holdMs: 1800,
});

const fixBtns = page.getByRole("button", { name: "Fix" });
if ((await fixBtns.count()) > 0) {
  await fixBtns.first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  shots.push({
    label: "3. Inspect 0-100 Sprite Health Score & one-click Fix",
    b64: (await page.screenshot({ type: "png" })).toString("base64"),
    holdMs: 1500,
  });
  await fixBtns.first().click();
  await page.waitForTimeout(350);
}

const buildBtn = page.getByTestId("build-exports-btn");
await buildBtn.scrollIntoViewIfNeeded();
await buildBtn.click();
await page.getByTestId("download-sheet-png").waitFor({ state: "visible" });
await page.waitForTimeout(300);
shots.push({
  label: "4. Export PNG sheet, ZIP, GIF, Aseprite JSON & Share Card",
  b64: (await page.screenshot({ type: "png" })).toString("base64"),
  holdMs: 2000,
});

// Encode captured frames into a smooth WebM video using browser MediaRecorder
const recPage = await browser.newPage({ viewport: { width: 1280, height: 760 } });
const webmBase64 = await recPage.evaluate(async (slides) => {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 760;
  const ctx = canvas.getContext("2d");
  const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
    ? "video/webm;codecs=vp9"
    : "video/webm";
  const stream = canvas.captureStream(15);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const loaded = await Promise.all(
    slides.map(
      (s) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve({ img, label: s.label, holdMs: s.holdMs });
          img.src = "data:image/png;base64," + s.b64;
        }),
    ),
  );

  recorder.start(100);
  for (const slide of loaded) {
    const ticks = Math.max(4, Math.round(slide.holdMs / 80));
    for (let t = 0; t < ticks; t++) {
      ctx.drawImage(slide.img, 0, 0, 1280, 760);
      ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
      ctx.fillRect(0, 712, 1280, 48);
      ctx.fillStyle = "#38bdf8";
      ctx.font = "bold 20px system-ui, sans-serif";
      ctx.fillText(slide.label, 24, 743);
      await new Promise((r) => setTimeout(r, 80));
    }
  }
  recorder.stop();
  await new Promise((resolve) => {
    recorder.onstop = resolve;
  });

  const blob = new Blob(chunks, { type: mimeType });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
  return btoa(bin);
}, shots);

await browser.close();

const bytes = Buffer.from(webmBase64, "base64");
const destWeb = path.join(WEB_MEDIA, "spritedoctor-walkthrough.webm");
const destAssets = path.join(REPO_ASSETS, "spritedoctor-walkthrough.webm");
fs.writeFileSync(destWeb, bytes);
fs.writeFileSync(destAssets, bytes);

console.log(`Saved walkthrough video (${bytes.length} bytes) to ${destWeb}`);
