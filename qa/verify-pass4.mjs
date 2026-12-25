import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const OUT = process.env.QA_OUT || "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });

const viewports = [
  { name: "1440", width: 1440, height: 900, touch: false },
  { name: "1280", width: 1280, height: 800, touch: false },
  { name: "390", width: 390, height: 844, touch: true }
];

const STATIONS = [
  { id: "kevin-gates", name: "Kevin Gates", station: "Heavy Bag" },
  { id: "og-boobie-black", name: "OG Boobie Black", station: "Tea & Coffee Counter" },
  { id: "bwa-ron", name: "BWA Ron", station: "Writing Desk & Journal" },
  { id: "john-will", name: "John Will", station: "Audio & Session Desk" }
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
  try {
    await page.waitForFunction(
      (expected) => window.__HOUSE_SCENE__ === expected && document.getElementById("house").dataset.busy !== "1",
      scene,
      { timeout: 45000 }
    );
  } catch (error) {
    const state = await page.evaluate(() => ({
      scene: window.__HOUSE_SCENE__,
      busy: window.__HOUSE_BUSY__,
      ready: window.__HOUSE_READY__,
      error: window.__HOUSE_ERROR__,
      captionHidden: document.getElementById("caption").hidden
    })).catch(() => ({}));
    fail(`Timed out waiting for ${scene}: ${JSON.stringify(state)} (${error.message})`);
  }
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  const stats = lumaStats(file);
  if (stats.mean < 8 || stats.darkRatio > 0.96) fail(`${name} looks like a black frame (${JSON.stringify(stats)})`);
  return { file, ...stats };
}

async function videoState(page) {
  return page.evaluate(() => {
    const videos = ["vidA", "vidB"].map((id) => {
      const el = document.getElementById(id);
      const style = getComputedStyle(el);
      return {
        id,
        opacity: Number(style.opacity),
        src: el.currentSrc || el.src || "",
        readyState: el.readyState,
        paused: el.paused,
        ended: el.ended,
        currentTime: el.currentTime,
        duration: el.duration,
        videoWidth: el.videoWidth,
        videoHeight: el.videoHeight,
        muted: el.muted,
        loop: el.loop,
        playbackRate: el.playbackRate
      };
    });
    const visible = videos.filter((video) => video.opacity > 0.8);
    const plate = document.getElementById("plateBack").currentSrc || document.getElementById("plateBack").src;
    return { videos, visible, plate, scene: window.__HOUSE_SCENE__ };
  });
}

async function assertRitualVideo(page, vp) {
  await page.waitForFunction(() => {
    return ["vidA", "vidB"].some((id) => {
      const el = document.getElementById(id);
      return Number(getComputedStyle(el).opacity) > 0.8
        && el.readyState >= 2
        && el.paused === false
        && el.videoWidth === 1280
        && (el.currentSrc || "").includes("ritual-idle-desktop.mp4");
    });
  }, null, { timeout: 15000 });

  const first = await videoState(page);
  if (!first.plate.includes("ritual-stations-desktop.jpg")) {
    fail(`${vp.name} ritual plate was ${first.plate}`);
  }
  const live = first.visible.find((video) => video.src.includes("ritual-idle-desktop.mp4"));
  if (!live) fail(`${vp.name} ritual video not visible: ${JSON.stringify(first)}`);
  if (live.readyState < 2 || live.paused || live.videoWidth !== 1280) {
    fail(`${vp.name} ritual video not playing: ${JSON.stringify(live)}`);
  }
  if (live.playbackRate <= 0) fail(`${vp.name} ritual video is reversing`);
  if (live.loop) fail(`${vp.name} ritual video used native loop instead of A/B handoff`);

  await page.waitForTimeout(700);
  const second = await videoState(page);
  const live2 = second.visible.find((video) => video.src.includes("ritual-idle-desktop.mp4"));
  if (!live2) fail(`${vp.name} ritual video disappeared`);
  const advanced = live2.currentTime > live.currentTime || (live.currentTime > 5 && live2.currentTime < 1.2);
  if (!advanced) fail(`${vp.name} ritual currentTime did not advance (${live.currentTime} -> ${live2.currentTime})`);
  if (live2.currentTime + 0.05 < live.currentTime && live.currentTime < 5.2) {
    fail(`${vp.name} ritual video played backward (${live.currentTime} -> ${live2.currentTime})`);
  }
  return live2;
}

async function sampleLoop(page, vp) {
  const samples = [];
  const start = Date.now();
  while (Date.now() - start < 7200) {
    const file = path.join(OUT, `tmp_${vp.name}_loop_${Date.now()}.png`);
    await page.screenshot({ path: file, fullPage: false });
    const stats = lumaStats(file);
    samples.push(stats);
    try { fs.unlinkSync(file); } catch (_) {}
    if (stats.mean < 8 || stats.darkRatio > 0.96) {
      fail(`${vp.name} black frame during ritual loop ${JSON.stringify(stats)}`);
    }
    await page.waitForTimeout(280);
  }
  return { samples: samples.length, worst: samples.reduce((m, s) => Math.min(m, s.mean), 999) };
}

async function captionBox(page) {
  return page.evaluate(() => {
    const caption = document.getElementById("caption");
    const back = document.getElementById("backLink");
    const menu = document.getElementById("menuBtn");
    const style = getComputedStyle(caption);
    const rect = caption.getBoundingClientRect();
    const backRect = back.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const overlap = (a, b) => !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
    return {
      hidden: caption.hidden,
      title: document.getElementById("captionTitle").textContent,
      eyebrow: document.getElementById("captionEyebrow").textContent,
      secondary: document.getElementById("captionSecondary").textContent,
      bg: style.backgroundColor,
      border: style.borderTopWidth,
      blur: style.backdropFilter || style.webkitBackdropFilter || "none",
      font: getComputedStyle(document.getElementById("captionTitle")).fontFamily,
      eyebrowColor: getComputedStyle(document.getElementById("captionEyebrow")).color,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      clipped: rect.left < 0 || rect.top < 0 || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1,
      overlapsBack: overlap(rect, backRect),
      overlapsMenu: overlap(rect, menuRect)
    };
  });
}

async function clickStation(page, vp, id) {
  if (vp.touch) {
    await page.evaluate((stationId) => {
      const index = [...document.querySelectorAll("[data-circle]")].findIndex((el) => el.dataset.circle === stationId);
      window.__HOUSE__.selectPerson(index);
    }, id);
    await page.waitForTimeout(180);
  }
  const box = await page.$eval(`[data-circle="${id}"]`, (el) => {
    const r = el.getBoundingClientRect();
    const left = Math.max(8, r.left);
    const right = Math.min(window.innerWidth - 8, r.right);
    const top = Math.max(56, r.top);
    const bottom = Math.min(window.innerHeight - 72, r.bottom);
    return {
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      width: right - left,
      height: bottom - top
    };
  });
  if (box.width < 12 || box.height < 12) fail(`${vp.name} ${id} has no usable hit area`);
  if (vp.touch) await page.touchscreen.tap(box.x, box.y);
  else await page.mouse.click(box.x, box.y);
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
  const failed = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("response", (res) => {
    if (res.status() >= 400) failed.push(`${res.status()} ${res.url()}`);
  });
  page.on("requestfailed", (req) => {
    const reason = (req.failure() && req.failure().errorText) || "";
    if (/ERR_ABORTED/i.test(reason) && /\.(mp4|png|jpg|webp|json)(\?|$)/i.test(req.url())) return;
    failed.push(`failed ${req.url()} ${reason}`);
  });

  const checks = [];
  const mark = (name) => checks.push(name);

  await page.goto(`${BASE}/?scene=hallway`, { waitUntil: "domcontentloaded" });
  await waitScene(page, "hallway");
  await shot(page, `${vp.name}_hallway`);
  mark("hallway");

  await page.evaluate(() => window.__HOUSE__.goTo("the-ritual"));
  await waitScene(page, "the-ritual");
  await page.waitForTimeout(350);
  const hint = await page.evaluate(() => document.getElementById("hint").textContent);
  const expectedHint = vp.touch ? "Drag and tap a station" : "Click a station to step in";
  if (hint !== expectedHint) fail(`${vp.name} ritual hint was "${hint}"`);
  mark("ritual-hint");

  const people = await page.$$eval("[data-circle]", (els) => els.map((el) => el.dataset.circle));
  if (people.join(",") !== "kevin-gates,og-boobie-black,bwa-ron,john-will") {
    fail(`${vp.name} ritual stations were ${people.join(",")}`);
  }
  mark("ritual-hotspots");

  await assertRitualVideo(page, vp);
  mark("ritual-video-playing");
  const livingName = vp.name === "1440" ? "1440_ritual_living" : `${vp.name}_ritual_living`;
  await shot(page, livingName);
  const loop = await sampleLoop(page, vp);
  mark("ritual-loop-no-black");
  await assertRitualVideo(page, vp);
  mark("ritual-video-still-playing");

  if (!vp.touch) {
    const hoverBox = await page.$eval('[data-circle="kevin-gates"]', (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + Math.min(80, r.height * 0.28) };
    });
    await page.mouse.move(hoverBox.x, hoverBox.y);
    await page.waitForFunction(() => !document.getElementById("caption").hidden);
    const hovered = await captionBox(page);
    if (hovered.title !== "Kevin Gates") fail(`${vp.name} hover caption was ${hovered.title}`);
    mark("ritual-hover");
  }

  for (const station of STATIONS) {
    await clickStation(page, vp, station.id);
    await page.waitForFunction(() => !document.getElementById("caption").hidden);
    const cap = await captionBox(page);
    if (cap.hidden || cap.title !== station.name) fail(`${vp.name} ${station.id} caption title ${cap.title}`);
    if (!cap.secondary.includes(station.station)) fail(`${vp.name} ${station.id} missing station title`);
    if (!cap.secondary || cap.secondary.length < 24) fail(`${vp.name} ${station.id} missing story`);
    if (cap.bg && cap.bg !== "rgba(0, 0, 0, 0)" && cap.bg !== "transparent") {
      fail(`${vp.name} caption has a background ${cap.bg}`);
    }
    if (cap.border && cap.border !== "0px") fail(`${vp.name} caption has a border ${cap.border}`);
    if (cap.blur && cap.blur !== "none") fail(`${vp.name} caption has blur ${cap.blur}`);
    if (!/Cormorant Garamond/i.test(cap.font)) fail(`${vp.name} caption font ${cap.font}`);
    if (cap.eyebrowColor !== "rgb(221, 192, 145)") fail(`${vp.name} eyebrow color ${cap.eyebrowColor}`);
    if (cap.clipped) fail(`${vp.name} ${station.id} caption clipped ${JSON.stringify(cap.rect)}`);
    if (cap.overlapsBack || cap.overlapsMenu) fail(`${vp.name} ${station.id} caption overlaps controls`);
    const shotName = vp.name === "1440" && station.id === "kevin-gates"
      ? "1440_ritual_kevin"
      : vp.name === "1440" && station.id === "og-boobie-black"
        ? "1440_ritual_boobie"
        : `${vp.name}_ritual_${station.id}`;
    await shot(page, shotName);
    mark(`ritual-click-${station.id}`);
  }

  await page.click("#backLink");
  const afterCaptionBack = await page.evaluate(() => ({
    scene: window.__HOUSE_SCENE__,
    captionHidden: document.getElementById("caption").hidden
  }));
  if (afterCaptionBack.scene === "the-ritual" && afterCaptionBack.captionHidden) {
    await page.click("#backLink");
  }
  await waitScene(page, "hallway");
  mark("ritual-back");

  await page.evaluate(() => window.__HOUSE__.goTo("bwa-supply"));
  await waitScene(page, "bwa-supply");
  await page.waitForFunction(() => window.__RACK_STATE__ && window.__RACK_STATE__.count === 8, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  await shot(page, `${vp.name}_bwa_idle`);
  const inspectAt = await garmentPoint(page, 1);
  await page.mouse.click(inspectAt.x, inspectAt.y);
  await page.waitForFunction(() => window.__RACK_STATE__ && window.__RACK_STATE__.inspectIndex >= 0);
  await page.waitForTimeout(360);
  const inspected = await page.evaluate(() => ({
    hidden: document.getElementById("caption").hidden,
    title: document.getElementById("captionTitle").textContent
  }));
  if (inspected.hidden || !inspected.title) fail(`${vp.name} BWA inspect missing caption`);
  await shot(page, `${vp.name}_bwa_inspected`);
  await page.evaluate(() => window.__HOUSE__.goBack());
  await page.waitForFunction(() => window.__RACK_STATE__ && window.__RACK_STATE__.inspectIndex < 0);
  mark("bwa-supply");

  await page.evaluate(() => window.__HOUSE__.goTo("hallway"));
  await waitScene(page, "hallway");
  await page.evaluate(() => window.__HOUSE__.goTo("brasi-tapes"));
  await waitScene(page, "brasi-tapes");
  await page.waitForFunction(() => window.__CRATE_STATE__);
  await page.waitForTimeout(280);
  const idleCrate = await page.evaluate(() => ({
    covers: document.querySelectorAll(".shop-cover").length,
    edge: !!document.querySelector("img.shop-edge")
  }));
  const expected = vp.touch ? 3 : 5;
  if (idleCrate.covers !== expected) fail(`${vp.name} crate seated ${idleCrate.covers} covers`);
  if (!idleCrate.edge) fail(`${vp.name} crate lip missing`);
  await shot(page, `${vp.name}_tapes_idle`);
  const first = await page.$eval(".shop-cover", (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x, first.y - 48, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__CRATE_STATE__ && window.__CRATE_STATE__.liftT > 0.95, null, { timeout: 4000 });
  await shot(page, `${vp.name}_tapes_open`);
  mark("brasi-tapes");

  await page.evaluate(() => window.__HOUSE__.goTo("hallway"));
  await waitScene(page, "hallway");
  await shot(page, `${vp.name}_hallway_after_rooms`);
  const hallwayLive = await videoState(page);
  if (!hallwayLive.plate.includes("hallway-hub")) fail(`${vp.name} hallway plate missing after rooms`);
  mark("hallway-return");

  const filteredErrors = errors.filter((text) => !/favicon/i.test(text));
  const filteredFailed = [...new Set(failed)].filter((text) => !/favicon/i.test(text));
  if (filteredErrors.length) fail(`${vp.name} console/page errors: ${filteredErrors.join(" | ")}`);
  if (filteredFailed.length) fail(`${vp.name} failed requests: ${filteredFailed.join(" | ")}`);
  mark("no-console-or-network-errors");

  await context.close();
  return { viewport: vp.name, checks: checks.length, names: checks, loop, people };
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome"
});
const results = [];
try {
  for (const vp of viewports) results.push(await runViewport(browser, vp));
  fs.writeFileSync(path.join(OUT, "verify-pass4.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
