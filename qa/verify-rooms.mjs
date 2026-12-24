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
  return file;
}

function pixelDiff(aPath, bPath) {
  const a = PNG.sync.read(fs.readFileSync(aPath));
  const b = PNG.sync.read(fs.readFileSync(bPath));
  if (a.width !== b.width || a.height !== b.height) return 1;
  let changed = 0;
  const total = a.width * a.height;
  for (let i = 0; i < a.data.length; i += 4) {
    const dr = Math.abs(a.data[i] - b.data[i]);
    const dg = Math.abs(a.data[i + 1] - b.data[i + 1]);
    const db = Math.abs(a.data[i + 2] - b.data[i + 2]);
    if (dr + dg + db > 28) changed += 1;
  }
  return changed / total;
}

async function mediaState(page) {
  return page.evaluate(() => {
    const plate = document.getElementById("plateBack").currentSrc || document.getElementById("plateBack").src;
    const videos = ["vidA", "vidB"].map((id) => {
      const el = document.getElementById(id);
      const style = getComputedStyle(el);
      return {
        id,
        opacity: Number(style.opacity),
        pointerEvents: style.pointerEvents,
        src: el.currentSrc || ""
      };
    });
    return {
      scene: window.__HOUSE_SCENE__,
      plate,
      videos,
      active: window.__HOUSE_ACTIVE__,
      ritual: [...document.querySelectorAll("[data-ritual]")].map((el) => el.dataset.ritual),
      sheetHidden: document.getElementById("sheet").hidden
    };
  });
}

async function visibleVideoCoveringRoom(page, roomPlatePart) {
  const media = await mediaState(page);
  if (!media.plate.includes(roomPlatePart)) {
    fail(`Expected plate ${roomPlatePart}, got ${media.plate}`);
  }
  const hallwayCover = media.videos.find((video) => video.opacity > 0.2 && video.src.includes("hallway"));
  if (hallwayCover) fail(`Hallway video still covering room: ${JSON.stringify(hallwayCover)}`);
  const swallowing = media.videos.find((video) => video.opacity > 0.2 && video.pointerEvents !== "none");
  if (swallowing) fail(`Visible video can swallow room input: ${JSON.stringify(swallowing)}`);
  return media;
}

async function visiblePoint(page, selector) {
  return page.$eval(selector, (el) => {
    const r = el.getBoundingClientRect();
    const left = Math.max(8, r.left);
    const right = Math.min(window.innerWidth - 8, r.right);
    const top = Math.max(56, r.top);
    const bottom = Math.min(window.innerHeight - 72, r.bottom);
    if (right - left < 12 || bottom - top < 12) {
      throw new Error(`No usable hit area for ${el.dataset.ritual || el.dataset.merch || el.dataset.tape || selector}`);
    }
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
    const hit = document.elementFromPoint(x, y);
    const host = hit && hit.closest("[data-merch], [data-tape], [data-ritual], [data-door], [data-circle]");
    return {
      x,
      y,
      width: right - left,
      height: bottom - top,
      hit: host
        ? host.dataset.merch || host.dataset.tape || host.dataset.ritual || host.dataset.door || host.dataset.circle
        : hit && (hit.id || hit.className)
    };
  });
}

async function tapOrClick(page, vp, point) {
  if (vp.touch) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
}

async function swipe(page, x1, y1, x2, y2) {
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 16 });
  await page.mouse.up();
  await page.waitForTimeout(380);
}

async function enterFromHallway(page, room) {
  if ((await page.evaluate(() => window.__HOUSE_SCENE__)) !== "hallway") {
    await page.evaluate(() => window.__HOUSE__.goTo("hallway"));
    await waitScene(page, "hallway");
  }
  const door = await visiblePoint(page, `[data-door="${room}"]`);
  await page.mouse.click(door.x, door.y);
  await waitScene(page, room);
}

async function closeSheet(page) {
  if (!(await page.evaluate(() => document.getElementById("sheet").hidden))) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(120);
  }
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

  // BWA SUPPLY
  await enterFromHallway(page, "bwa-supply");
  await visibleVideoCoveringRoom(page, "room-bwa-supply");
  await shot(page, `${vp.name}_bwa_idle`);
  const merchPoint = await visiblePoint(page, '[data-merch="khaza-signature"]');
  if (merchPoint.hit !== "khaza-signature") fail(`${vp.name} BWA hit test missed khaza-signature: ${merchPoint.hit}`);
  const merchClickBefore = await shot(page, `${vp.name}_bwa_before_click`);
  await tapOrClick(page, vp, merchPoint);
  await page.waitForSelector("#sheet:not([hidden])", { timeout: 4000 });
  const merchClicked = await page.evaluate(() => ({
    id: window.__HOUSE_ACTIVE__.merchId,
    dataset: document.getElementById("house").dataset.activeMerch,
    sheet: document.getElementById("sheetBody").innerText,
    hidden: document.getElementById("sheet").hidden
  }));
  if (merchClicked.id !== "khaza-signature" || merchClicked.dataset !== "khaza-signature") {
    fail(`${vp.name} BWA click did not activate khaza-signature`);
  }
  if (merchClicked.hidden || !/Khaza/i.test(merchClicked.sheet)) fail(`${vp.name} BWA click did not open garment detail`);
  const merchClickAfter = await shot(page, `${vp.name}_bwa_click`);
  const merchClickDiff = pixelDiff(merchClickBefore, merchClickAfter);
  if (merchClickDiff < 0.01) fail(`${vp.name} BWA click screenshot did not change visually (${merchClickDiff})`);
  await closeSheet(page);

  const rack = await page.$eval("#merchRack", (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const beforeSwipeId = await page.evaluate(() => window.__HOUSE_ACTIVE__.merchId);
  const beforeSwipeShot = await shot(page, `${vp.name}_bwa_before_swipe`);
  await swipe(page, rack.x + rack.w * 0.78, rack.y + rack.h * 0.38, rack.x + rack.w * 0.22, rack.y + rack.h * 0.38);
  const afterSwipe = await page.evaluate(() => window.__HOUSE_ACTIVE__);
  const afterSwipeShot = await shot(page, `${vp.name}_bwa_after_swipe`);
  if (afterSwipe.merchId === beforeSwipeId) fail(`${vp.name} BWA swipe did not change active garment`);
  const bwaDiff = pixelDiff(beforeSwipeShot, afterSwipeShot);
  if (bwaDiff < 0.004) fail(`${vp.name} BWA swipe screenshot did not change visually (${bwaDiff})`);

  const visibleAfterSwipe = await page.evaluate(() => {
    const rackBox = document.getElementById("merchRack").getBoundingClientRect();
    return [...document.querySelectorAll("[data-merch]")].map((el) => {
      const r = el.getBoundingClientRect();
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      return {
        id: el.dataset.merch,
        cx,
        cy,
        visible: cx > rackBox.left + 10 && cx < rackBox.right - 10 && cx > 8 && cx < innerWidth - 8
      };
    }).find((item) => item.visible);
  });
  await tapOrClick(page, vp, { x: visibleAfterSwipe.cx, y: visibleAfterSwipe.cy });
  await page.waitForSelector("#sheet:not([hidden])", { timeout: 4000 });
  await closeSheet(page);

  await page.click("#backBtn");
  await waitScene(page, "hallway");

  // BRASI TAPES
  await enterFromHallway(page, "brasi-tapes");
  await visibleVideoCoveringRoom(page, "room-brasi-tapes");
  await shot(page, `${vp.name}_tapes_idle`);
  const tapePoint = await visiblePoint(page, '[data-tape="islah"]');
  if (tapePoint.hit !== "islah") fail(`${vp.name} tape hit test missed islah: ${tapePoint.hit}`);
  const tapeClickBefore = await shot(page, `${vp.name}_tapes_before_click`);
  await tapOrClick(page, vp, tapePoint);
  await page.waitForSelector("#sheet:not([hidden])", { timeout: 4000 });
  const tapeClicked = await page.evaluate(() => ({
    id: window.__HOUSE_ACTIVE__.tapeId,
    dataset: document.getElementById("house").dataset.activeTape,
    sheet: document.getElementById("sheetBody").innerText,
    hidden: document.getElementById("sheet").hidden
  }));
  if (tapeClicked.id !== "islah" || tapeClicked.dataset !== "islah") fail(`${vp.name} tape click did not activate islah`);
  if (tapeClicked.hidden || !/Islah/i.test(tapeClicked.sheet)) fail(`${vp.name} tape click did not open detail`);
  const tapeClickAfter = await shot(page, `${vp.name}_tapes_click`);
  const tapeClickDiff = pixelDiff(tapeClickBefore, tapeClickAfter);
  if (tapeClickDiff < 0.01) fail(`${vp.name} tape click screenshot did not change visually (${tapeClickDiff})`);
  await closeSheet(page);

  const crate = await page.$eval("#tapeCrate", (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const tapeBefore = await page.evaluate(() => window.__HOUSE_ACTIVE__.tapeId);
  const tapeBeforeShot = await shot(page, `${vp.name}_tapes_before_swipe`);
  await swipe(page, crate.x + crate.w * 0.78, crate.y + crate.h * 0.45, crate.x + crate.w * 0.22, crate.y + crate.h * 0.45);
  const tapeAfter = await page.evaluate(() => window.__HOUSE_ACTIVE__);
  const tapeAfterShot = await shot(page, `${vp.name}_tapes_after_swipe`);
  if (tapeAfter.tapeId === tapeBefore) fail(`${vp.name} crate swipe did not change active tape`);
  const tapeDiff = pixelDiff(tapeBeforeShot, tapeAfterShot);
  if (tapeDiff < 0.003) fail(`${vp.name} crate swipe screenshot did not change visually (${tapeDiff})`);

  await page.click("#backBtn");
  await waitScene(page, "hallway");

  // THE RITUAL
  await enterFromHallway(page, "the-ritual");
  await visibleVideoCoveringRoom(page, "room-the-ritual");
  const ritualIds = await page.$$eval("[data-ritual]", (els) => els.map((el) => el.dataset.ritual));
  if (ritualIds.length !== 5) fail(`${vp.name} ritual mounted ${ritualIds.length} hotspots: ${ritualIds.join(",")}`);
  await shot(page, `${vp.name}_ritual_idle`);

  const bagPoint = await visiblePoint(page, '[data-ritual="heavy-bag"]');
  if (bagPoint.hit !== "heavy-bag") fail(`${vp.name} ritual hit test missed heavy-bag: ${bagPoint.hit}`);
  const ritualClickBefore = await shot(page, `${vp.name}_ritual_before_click`);
  await tapOrClick(page, vp, bagPoint);
  await page.waitForSelector("#sheet:not([hidden])", { timeout: 4000 });
  const ritualClicked = await page.evaluate(() => ({
    id: window.__HOUSE_ACTIVE__.ritualId,
    dataset: document.getElementById("house").dataset.activeRitual,
    sheet: document.getElementById("sheetBody").innerText,
    hidden: document.getElementById("sheet").hidden
  }));
  if (ritualClicked.id !== "heavy-bag" || ritualClicked.dataset !== "heavy-bag") {
    fail(`${vp.name} ritual click did not activate heavy-bag`);
  }
  if (ritualClicked.hidden || !/Twice a day/i.test(ritualClicked.sheet)) fail(`${vp.name} ritual click did not open chapter`);
  const ritualClickAfter = await shot(page, `${vp.name}_ritual_click`);
  const ritualClickDiff = pixelDiff(ritualClickBefore, ritualClickAfter);
  if (ritualClickDiff < 0.01) fail(`${vp.name} ritual click screenshot did not change visually (${ritualClickDiff})`);
  await closeSheet(page);

  const micPoint = await visiblePoint(page, '[data-ritual="studio-mic"]');
  if (micPoint.hit !== "studio-mic") fail(`${vp.name} studio-mic is not hittable: ${JSON.stringify(micPoint)}`);
  if (micPoint.width < 28) fail(`${vp.name} studio-mic hit width too small: ${micPoint.width}`);
  await tapOrClick(page, vp, micPoint);
  await page.waitForSelector("#sheet:not([hidden])", { timeout: 4000 });
  const micClicked = await page.evaluate(() => window.__HOUSE_ACTIVE__.ritualId);
  if (micClicked !== "studio-mic") fail(`${vp.name} studio-mic click did not activate studio-mic`);
  await closeSheet(page);

  await page.evaluate(() => window.__HOUSE__.stepRitual(-5, false));
  await page.evaluate(() => window.__HOUSE__.stepRitual(1, false));
  const ritualBefore = await page.evaluate(() => window.__HOUSE_ACTIVE__.ritualId);
  if (ritualBefore !== "yoga-mat") fail(`${vp.name} ritual did not reset to yoga-mat before swipe`);
  const ritualBeforeShot = await shot(page, `${vp.name}_ritual_before_swipe`);
  const matSwipe = await visiblePoint(page, '[data-ritual="yoga-mat"]');
  await swipe(page, Math.min(vp.width - 28, matSwipe.x + 36), matSwipe.y, Math.max(24, matSwipe.x - vp.width * 0.34), matSwipe.y);
  const ritualAfter = await page.evaluate(() => window.__HOUSE_ACTIVE__);
  const ritualAfterShot = await shot(page, `${vp.name}_ritual_after_swipe`);
  if (ritualAfter.ritualId === ritualBefore) fail(`${vp.name} ritual swipe on hotspot did not change active chapter`);
  if (!(await page.evaluate(() => document.getElementById("sheet").hidden))) {
    fail(`${vp.name} ritual swipe opened a chapter sheet instead of navigating`);
  }
  const ritualDiff = pixelDiff(ritualBeforeShot, ritualAfterShot);
  if (ritualDiff < 0.0015) fail(`${vp.name} ritual swipe screenshot did not change visually (${ritualDiff})`);

  const circleIds = await page.$$eval("[data-circle]", (els) => els.map((el) => el.dataset.circle));
  if (circleIds.join(",") !== "kevin-gates,og-boobie-black,bwa-ron,john-will") {
    fail(`${vp.name} ritual circle mounted ${circleIds.join(",")}`);
  }
  await shot(page, `${vp.name}_ritual_circle`);

  const profiles = [
    {
      id: "og-boobie-black",
      href: "https://www.instagram.com/ogboobieblack_bwa",
      text: /Magnolia|Thugged Out|Boobie Trapp/i
    },
    {
      id: "bwa-ron",
      href: "https://www.instagram.com/bwa.ron",
      text: /decks|Make It Alright|younger brother/i
    },
    {
      id: "john-will",
      href: "https://www.instagram.com/iamjohnwill",
      text: /thirteen years[\s\S]*best friend[\s\S]*closest confidant[\s\S]*manager[\s\S]*Bread Winners' Association/i
    }
  ];

  async function revealCircle(id) {
    for (let i = 0; i < 5; i += 1) {
      const point = await visiblePoint(page, `[data-circle="${id}"]`).catch(() => null);
      if (point && point.hit === id && point.width >= 28) return point;
      const rail = await page.$eval("#circleRail", (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      });
      await swipe(page, rail.x + rail.w * 0.78, rail.y + rail.h * 0.55, rail.x + rail.w * 0.22, rail.y + rail.h * 0.55);
      await closeSheet(page);
    }
    fail(`${vp.name} could not reveal circle profile ${id}`);
  }

  for (const profile of profiles) {
    const point = await revealCircle(profile.id);
    const before = await shot(page, `${vp.name}_circle_${profile.id}_before_click`);
    await tapOrClick(page, vp, point);
    await page.waitForSelector("#sheet:not([hidden])", { timeout: 4000 });
    const opened = await page.evaluate(() => ({
      id: window.__HOUSE_ACTIVE__.circleId,
      dataset: document.getElementById("house").dataset.activeCircle,
      sheet: document.getElementById("sheetBody").innerText,
      href: document.querySelector("#sheetBody a[href*='instagram.com']")?.href || "",
      target: document.querySelector("#sheetBody a[href*='instagram.com']")?.target || "",
      rel: document.querySelector("#sheetBody a[href*='instagram.com']")?.rel || "",
      hidden: document.getElementById("sheet").hidden
    }));
    if (opened.id !== profile.id || opened.dataset !== profile.id) {
      fail(`${vp.name} click did not activate ${profile.id}`);
    }
    if (opened.hidden || !profile.text.test(opened.sheet)) {
      fail(`${vp.name} click did not open ${profile.id} dossier`);
    }
    if (opened.href !== profile.href) fail(`${vp.name} ${profile.id} Instagram href was ${opened.href}`);
    if (opened.target !== "_blank" || !/noopener/.test(opened.rel) || !/noreferrer/.test(opened.rel)) {
      fail(`${vp.name} ${profile.id} Instagram link missing target/rel`);
    }
    const after = await shot(page, `${vp.name}_circle_${profile.id}_click`);
    if (pixelDiff(before, after) < 0.01) fail(`${vp.name} ${profile.id} click screenshot did not change`);
    await closeSheet(page);
  }

  await page.evaluate(() => {
    const current = Number(document.getElementById("house").dataset.circleIndex || 0);
    window.__HOUSE__.stepCircle(-current, false);
  });
  await closeSheet(page);
  const circleStart = await page.evaluate(() => window.__HOUSE_ACTIVE__.circleId);
  if (circleStart !== "kevin-gates") fail(`${vp.name} circle swipe did not reset to Kevin Gates`);
  const circleBeforeShot = await shot(page, `${vp.name}_circle_before_swipe`);
  const openedBySwipe = new Set();
  let circleAfterShot = "";
  for (let i = 0; i < 3; i += 1) {
    const rail = await page.$eval("#circleRail", (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    await swipe(page, rail.x + rail.w * 0.78, rail.y + rail.h * 0.55, rail.x + rail.w * 0.18, rail.y + rail.h * 0.55);
    const swiped = await page.evaluate(() => ({
      id: window.__HOUSE_ACTIVE__.circleId,
      hidden: document.getElementById("sheet").hidden,
      sheet: document.getElementById("sheetBody").innerText,
      href: document.querySelector("#sheetBody a[href*='instagram.com']")?.href || ""
    }));
    if (swiped.hidden) fail(`${vp.name} circle swipe did not open a dossier`);
    openedBySwipe.add(swiped.id);
    const expected = profiles.find((profile) => profile.id === swiped.id);
    if (!expected) fail(`${vp.name} circle swipe opened unexpected profile ${swiped.id}`);
    if (swiped.href !== expected.href) fail(`${vp.name} swipe ${expected.id} Instagram href was ${swiped.href}`);
    if (!expected.text.test(swiped.sheet)) fail(`${vp.name} swipe did not open ${expected.id} dossier`);
    circleAfterShot = await shot(page, `${vp.name}_circle_${expected.id}_swipe`);
    if (i < 2) await closeSheet(page);
  }
  for (const profile of profiles) {
    if (!openedBySwipe.has(profile.id)) fail(`${vp.name} circle swipe never opened ${profile.id}`);
  }
  await shot(page, `${vp.name}_circle_after_swipe`);
  const circleDiff = pixelDiff(circleBeforeShot, circleAfterShot);
  if (circleDiff < 0.01) fail(`${vp.name} circle swipe screenshot did not change visually (${circleDiff})`);
  await closeSheet(page);

  await page.evaluate(() => window.__HOUSE__.goTo("brasi-tapes"));
  await waitScene(page, "brasi-tapes");
  await page.evaluate(() => {
    const index = HOUSE_DATA.tapes.findIndex((tape) => tape.id === "luca-brasi-2");
    window.__HOUSE__.stepTape(index - Number(document.getElementById("house").dataset.tapeIndex || 0), true);
  });
  await page.waitForSelector("#sheet:not([hidden])", { timeout: 4000 });
  const lb2 = await page.evaluate(() => ({
    sheet: document.getElementById("sheetBody").innerText,
    hrefs: [...document.querySelectorAll("#sheetBody a")].map((a) => a.href)
  }));
  if (!/Thugged Out|Boobie/i.test(lb2.sheet)) fail(`${vp.name} Luca Brasi 2 sheet missing Boobie credit`);
  if (!lb2.hrefs.includes("https://www.instagram.com/ogboobieblack_bwa")) {
    fail(`${vp.name} Luca Brasi 2 sheet missing Boobie Instagram`);
  }
  await shot(page, `${vp.name}_luca_brasi_2`);
  await closeSheet(page);
  await page.evaluate(() => {
    const index = HOUSE_DATA.tapes.findIndex((tape) => tape.id === "make-it-alright");
    window.__HOUSE__.stepTape(index - Number(document.getElementById("house").dataset.tapeIndex || 0), true);
  });
  await page.waitForSelector("#sheet:not([hidden])", { timeout: 4000 });
  const drop = await page.evaluate(() => ({
    sheet: document.getElementById("sheetBody").innerText,
    hrefs: [...document.querySelectorAll("#sheetBody a")].map((a) => a.href)
  }));
  if (!/BWA Ron/i.test(drop.sheet) || !/John Will/i.test(drop.sheet)) {
    fail(`${vp.name} Make It Alright sheet missing Ron or John Will credit`);
  }
  if (!drop.hrefs.includes("https://www.instagram.com/bwa.ron") || !drop.hrefs.includes("https://www.instagram.com/iamjohnwill")) {
    fail(`${vp.name} Make It Alright sheet missing Ron or John Will Instagram`);
  }
  if (!/thirteen years/i.test(drop.sheet) || !/best friend/i.test(drop.sheet) || !/manager/i.test(drop.sheet)) {
    fail(`${vp.name} Make It Alright sheet missing John Will loyalty credit`);
  }
  await shot(page, `${vp.name}_make_it_alright`);
  await closeSheet(page);
  await page.evaluate(() => window.__HOUSE__.goTo("the-ritual"));
  await waitScene(page, "the-ritual");

  await swipe(page, vp.width * 0.5, vp.height * 0.36, vp.width * 0.5, vp.height * 0.72);
  await waitScene(page, "hallway");
  await shot(page, `${vp.name}_hallway_after_rooms`);

  if (errors.length) fail(`${vp.name} console/page errors: ${errors.join(" | ")}`);
  if (notFound.length) fail(`${vp.name} 404s: ${notFound.join(" | ")}`);

  await context.close();
  return {
    viewport: vp.name,
    merchClickDiff,
    bwaDiff,
    tapeClickDiff,
    tapeDiff,
    ritualClickDiff,
    ritualDiff,
    ritualIds,
    micHitWidth: micPoint.width,
    circleDiff
  };
}

const browser = await chromium.launch({ headless: true, executablePath: "/usr/local/bin/google-chrome" });
const results = [];
try {
  for (const vp of viewports) {
    results.push(await runViewport(browser, vp));
  }
  fs.writeFileSync(path.join(OUT, "verify-rooms.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
