import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const OUT = process.env.QA_OUT || "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });

const viewports = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 }
];

function lumaStats(file) {
  const png = PNG.sync.read(fs.readFileSync(file));
  let sum = 0;
  let dark = 0;
  const total = png.width * png.height;
  for (let i = 0; i < png.data.length; i += 4) {
    const y = 0.2126 * png.data[i] + 0.7152 * png.data[i + 1] + 0.0722 * png.data[i + 2];
    sum += y;
    if (y < 8) dark += 1;
  }
  return { mean: sum / total, darkRatio: dark / total };
}

async function waitReady(page) {
  await page.waitForFunction(() => window.__HOUSE_READY__ === true && window.__HOUSE_BUSY__ === false, null, { timeout: 30000 });
}

async function waitScene(page, scene) {
  await page.waitForFunction((expected) => window.__HOUSE_SCENE__ === expected && window.__HOUSE_BUSY__ === false, scene, { timeout: 30000 });
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function sampleDuring(page, label, action) {
  const samples = [];
  const timer = setInterval(async () => {
    try {
      const file = path.join(OUT, `tmp_${label}_${Date.now()}.png`);
      await page.screenshot({ path: file, fullPage: false });
      samples.push({ file, ...lumaStats(file) });
    } catch (_) {}
  }, 280);
  await action();
  clearInterval(timer);
  await new Promise((r) => setTimeout(r, 320));
  const black = samples.filter((s) => s.mean < 6 || s.darkRatio > 0.97);
  for (const s of samples) {
    try { fs.unlinkSync(s.file); } catch (_) {}
  }
  return { samples: samples.length, black: black.length, worst: samples.reduce((m, s) => Math.min(m, s.mean), 999) };
}

async function runViewport(browser, vp) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const notFound = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));
  page.on("response", (res) => {
    if (res.status() === 404) notFound.push(res.url());
  });

  const results = { viewport: vp.name, consoleErrors, notFound, scenes: {}, transitions: [] };

  await page.goto(`${BASE}/?scene=exterior`, { waitUntil: "domcontentloaded" });
  await waitReady(page);
  await waitScene(page, "exterior");
  results.scenes.exterior = await shot(page, `${vp.name}_exterior`);

  const enter = await sampleDuring(page, `${vp.name}_enter_hall`, async () => {
    await page.evaluate(() => window.__HOUSE__.enterHallway());
    await waitScene(page, "hallway");
  });
  results.transitions.push({ name: "exterior-to-hallway", ...enter });
  results.scenes.hallway = await shot(page, `${vp.name}_hallway`);

  for (const room of ["bwa-supply", "brasi-tapes", "the-ritual"]) {
    const inbound = await sampleDuring(page, `${vp.name}_enter_${room}`, async () => {
      await page.evaluate((id) => window.__HOUSE__.enterRoom(id), room);
      await waitScene(page, room);
    });
    results.transitions.push({ name: `hallway-to-${room}`, ...inbound });
    results.scenes[room] = await shot(page, `${vp.name}_${room.replace("-", "_")}`);

    if (room === "bwa-supply") {
      await page.click("[data-merch='bwa-wings']");
      await page.waitForSelector("#sheet:not([hidden])");
      await shot(page, `${vp.name}_bwa_supply_detail`);
      await page.click("#sheetClose");
    }
    if (room === "brasi-tapes") {
      await page.click("[data-tape='islah']");
      await page.waitForSelector("#sheet:not([hidden])");
      await shot(page, `${vp.name}_brasi_tapes_detail`);
      await page.click("#sheetClose");
    }
    if (room === "the-ritual") {
      await page.click("[data-ritual='journal']");
      await page.waitForSelector("#sheet:not([hidden])");
      await shot(page, `${vp.name}_ritual_detail`);
      await page.click("#sheetClose");
    }

    const outbound = await sampleDuring(page, `${vp.name}_exit_${room}`, async () => {
      await page.click("#backBtn");
      await waitScene(page, "hallway");
    });
    results.transitions.push({ name: `${room}-to-hallway`, ...outbound });
  }

  await page.keyboard.press("Escape");
  await waitScene(page, "exterior");

  await page.goto(`${BASE}/walkthrough/index.html`, { waitUntil: "networkidle" });
  results.scenes.walkthrough = await shot(page, `${vp.name}_walkthrough`);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await shot(page, `${vp.name}_walkthrough_cta`);

  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__HOUSE_SCENE__ === "exterior" && window.__HOUSE_BUSY__ === false, null, { timeout: 25000 });
  results.scenes.opening_exterior = await shot(page, `${vp.name}_opening_settled`);

  results.consoleErrors = consoleErrors.filter((t) => !/favicon/i.test(t));
  results.notFound = [...new Set(notFound)];
  await context.close();
  return results;
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome"
});

const report = [];
for (const vp of viewports) {
  report.push(await runViewport(browser, vp));
}
await browser.close();

const summaryPath = path.join(OUT, "qa_report.json");
fs.writeFileSync(summaryPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

const failed = report.some((r) =>
  r.consoleErrors.length ||
  r.notFound.length ||
  r.transitions.some((t) => t.black > 0)
);
process.exit(failed ? 1 : 0);
