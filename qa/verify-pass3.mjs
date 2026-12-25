import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const OUT = "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });

const viewports = [
  { name: "1440", width: 1440, height: 900, touch: false },
  { name: "1280", width: 1280, height: 800, touch: false },
  { name: "390", width: 390, height: 844, touch: true }
];

function fail(message) {
  throw new Error(message);
}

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

async function waitScene(page, scene) {
  await page.waitForFunction(
    (expected) => window.__HOUSE_SCENE__ === expected && document.getElementById("house").dataset.busy !== "1",
    scene,
    { timeout: 45000 }
  );
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  const stats = lumaStats(file);
  if (stats.mean < 8 || stats.darkRatio > 0.96) fail(`${name} looks like a black frame (${JSON.stringify(stats)})`);
  return file;
}

async function assertNoChromeJunk(page, vp) {
  const junk = await page.evaluate(() => {
    const caption = document.getElementById("caption");
    const style = caption ? getComputedStyle(caption) : null;
    return {
      sheet: !!document.getElementById("sheet"),
      bottombar: !!document.querySelector(".bottombar"),
      sidePanel: !!document.querySelector(".sheet, .menu, .dossier, .side-panel"),
      captionBg: style ? style.backgroundColor : "",
      captionBorder: style ? style.borderTopWidth : ""
    };
  });
  if (junk.sheet || junk.bottombar || junk.sidePanel) fail(`${vp} leftover chrome: ${JSON.stringify(junk)}`);
}

async function garmentPoint(page, index) {
  return page.evaluate((i) => {
    const rack = window.__HOUSE__.rack;
    const g = rack.garments[i];
    const mid = g.points[Math.floor(g.points.length / 2)];
    const rect = document.getElementById("merchRack").getBoundingClientRect();
    return { x: rect.left + mid.x, y: rect.top + mid.y, id: g.item.id };
  }, index);
}

async function runViewport(browser, vp) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    hasTouch: vp.touch,
    isMobile: vp.touch
  });
  const page = await context.newPage();
  const errors = [];
  const notFound = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("response", (res) => {
    if (res.status() === 404) notFound.push(res.url());
  });

  await page.goto(`${BASE}/?scene=hallway`, { waitUntil: "domcontentloaded" });
  await waitScene(page, "hallway");
  await shot(page, `${vp.name}_hallway`);
  await assertNoChromeJunk(page, vp.name);

  await page.evaluate(() => window.__HOUSE__.goTo("the-ritual"));
  await waitScene(page, "the-ritual");
  await page.waitForTimeout(400);
  const people = await page.$$eval("[data-circle]", (els) => els.map((el) => el.dataset.circle));
  if (people.join(",") !== "og-boobie-black,kevin-gates,bwa-ron,john-will") {
    fail(`${vp.name} ritual people were ${people.join(",")}`);
  }
  await shot(page, `${vp.name}_ritual_idle`);

  for (const id of people) {
    const box = await page.$eval(`[data-circle="${id}"]`, (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + Math.min(r.height * 0.28, 80), w: r.width, h: r.height };
    });
    if (vp.touch) {
      await page.evaluate((personId) => {
        const index = HOUSE_DATA.circle.findIndex((p) => p.id === personId);
        window.__HOUSE__.selectPerson(index);
      }, id);
    } else {
      await page.mouse.click(box.x, box.y);
    }
    await page.waitForFunction(() => !document.getElementById("caption").hidden);
    const cap = await page.evaluate(() => ({
      title: document.getElementById("captionTitle").textContent,
      href: document.querySelector("#caption a")?.href || "",
      hidden: document.getElementById("caption").hidden,
      bg: getComputedStyle(document.getElementById("caption")).backgroundColor
    }));
    if (cap.hidden || !cap.title) fail(`${vp.name} ${id} caption missing`);
    if (!/instagram.com/.test(cap.href)) fail(`${vp.name} ${id} Instagram missing`);
    if (cap.bg && cap.bg !== "rgba(0, 0, 0, 0)" && cap.bg !== "transparent") {
      fail(`${vp.name} caption has a background ${cap.bg}`);
    }
    await shot(page, `${vp.name}_ritual_${id}`);
  }

  await page.evaluate(() => window.__HOUSE__.goTo("bwa-supply"));
  await waitScene(page, "bwa-supply");
  await page.waitForFunction(() => window.__RACK_STATE__ && window.__RACK_STATE__.count === 8);
  await page.waitForTimeout(500);
  await shot(page, `${vp.name}_bwa_idle`);

  const start = await garmentPoint(page, 2);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 70, start.y + 4, { steps: 12 });
  await page.waitForTimeout(180);
  await shot(page, `${vp.name}_bwa_mid_slide`);
  const sliding = await page.evaluate(() => window.__RACK_STATE__);
  if (sliding.slideIndex < 0) fail(`${vp.name} rack did not enter slide`);
  await page.mouse.up();
  await page.waitForTimeout(280);

  const inspectAt = await garmentPoint(page, 1);
  await page.mouse.click(inspectAt.x, inspectAt.y);
  await page.waitForFunction(() => window.__RACK_STATE__ && window.__RACK_STATE__.inspectIndex >= 0);
  await page.waitForTimeout(420);
  const inspected = await page.evaluate(() => ({
    state: window.__RACK_STATE__,
    caption: document.getElementById("captionTitle").textContent,
    hidden: document.getElementById("caption").hidden
  }));
  if (inspected.hidden || !inspected.caption) fail(`${vp.name} inspected garment missing caption`);
  await shot(page, `${vp.name}_bwa_inspected`);

  await page.click("#viewAllBtn");
  await page.waitForSelector("#collectionDrawer:not([hidden])");
  const cards = await page.$$eval(".collection-card", (els) => els.length);
  if (cards !== 8) fail(`${vp.name} collection drawer has ${cards} cards`);
  await shot(page, `${vp.name}_bwa_drawer`);
  await page.click("#drawerClose");

  await page.evaluate(() => window.__HOUSE__.goTo("brasi-tapes"));
  await waitScene(page, "brasi-tapes");
  await page.waitForFunction(() => window.__CRATE_STATE__);
  await page.waitForTimeout(300);
  const idleCrate = await page.evaluate(() => ({
    covers: document.querySelectorAll(".shop-cover").length,
    bins: document.querySelectorAll(".shop-bin").length,
    edge: !!document.querySelector("img.shop-edge"),
    z: getComputedStyle(document.querySelector("img.shop-edge")).zIndex
  }));
  const expected = vp.touch ? 3 : 5;
  if (idleCrate.covers !== expected) fail(`${vp.name} crate seated ${idleCrate.covers} covers`);
  if (!idleCrate.edge || idleCrate.z !== "30") fail(`${vp.name} crate lip missing`);
  await shot(page, `${vp.name}_tapes_idle`);

  const first = await page.$eval(".shop-cover", (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x, first.y - 48, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(180);
  await shot(page, `${vp.name}_tapes_mid_lift`);
  await page.waitForFunction(() => window.__CRATE_STATE__ && window.__CRATE_STATE__.liftT > 0.95, null, { timeout: 4000 });
  await shot(page, `${vp.name}_tapes_open`);

  const second = await page.evaluate(() => {
    const covers = [...document.querySelectorAll(".shop-cover")];
    const other = covers.find((el) => Number(el.dataset.slot) !== window.__CRATE_STATE__.liftIndex) || covers[1];
    const r = other.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + Math.min(40, r.height / 2), slot: Number(other.dataset.slot) };
  });
  await page.mouse.click(second.x, second.y);
  await page.waitForTimeout(160);
  await shot(page, `${vp.name}_tapes_handoff`);
  await page.waitForFunction(() => window.__CRATE_STATE__ && window.__CRATE_STATE__.liftT > 0.95, null, { timeout: 4000 });

  await page.evaluate(() => window.__HOUSE__.goTo("hallway"));
  await waitScene(page, "hallway");
  await shot(page, `${vp.name}_hallway_after_rooms`);

  if (errors.length) fail(`${vp.name} console/page errors: ${errors.join(" | ")}`);
  if (notFound.length) fail(`${vp.name} 404s: ${notFound.join(" | ")}`);

  await context.close();
  return { viewport: vp.name, people, covers: idleCrate.covers };
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome"
});
const results = [];
try {
  for (const vp of viewports) results.push(await runViewport(browser, vp));
  fs.writeFileSync(path.join(OUT, "verify-pass3.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
