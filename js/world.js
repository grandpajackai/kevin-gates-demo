(function () {
  const house = document.getElementById("house");
  const stage = document.getElementById("stage");
  const hotspotsEl = document.getElementById("hotspots");
  const roomLayer = document.getElementById("roomLayer");
  const backBtn = document.getElementById("backBtn");
  const placeLabel = document.getElementById("placeLabel");
  const cue = document.getElementById("cue");
  const menuBtn = document.getElementById("menuBtn");
  const menu = document.getElementById("bwaMenu");
  const sheet = document.getElementById("sheet");
  const sheetBody = document.getElementById("sheetBody");
  const sheetClose = document.getElementById("sheetClose");
  const muteBtn = document.getElementById("muteBtn");
  const engine = new CinemaEngine(house);

  const state = {
    manifest: null,
    scene: "tattoo",
    mobile: false,
    busy: false,
    rackOffset: 0,
    crateOffset: 0,
    merchIndex: 0,
    tapeIndex: 0,
    ritualIndex: 0,
    circleIndex: 0,
    circleOffset: 0,
    muted: false,
    navToken: 0,
    suppressRoomClick: false
  };

  const SCENE_LABELS = {
    tattoo: "The House on the Stomach",
    exterior: "South Baton Rouge",
    hallway: "Hallway",
    "bwa-supply": "BWA Supply",
    "brasi-tapes": "Brasi Tapes",
    "the-ritual": "The Ritual"
  };

  const RITUAL_ORDER = ["heavy-bag", "yoga-mat", "coffee-mug", "journal", "studio-mic"];

  let audioCtx = null;

  function isMobileViewport() {
    return window.matchMedia("(max-width: 820px), (max-aspect-ratio: 3/4)").matches;
  }

  function pack() {
    return state.mobile ? "mobile" : "desktop";
  }

  function mediaSize() {
    return state.mobile ? { w: 720, h: 1280 } : { w: 1280, h: 720 };
  }

  function coverRect() {
    const view = stage.getBoundingClientRect();
    const media = mediaSize();
    const scale = Math.max(view.width / media.w, view.height / media.h);
    const width = media.w * scale;
    const height = media.h * scale;
    return {
      left: (view.width - width) / 2,
      top: (view.height - height) / 2,
      width,
      height
    };
  }

  function plateFor(scene) {
    const key = scene === "bwa-supply" || scene === "brasi-tapes" || scene === "the-ritual"
      ? "room-" + scene
      : scene === "hallway"
        ? "hallway-hub"
        : scene === "exterior"
          ? "exterior-arrival"
          : "tattoo-opening";
    return `assets/${pack()}/plates/${key}.png`;
  }

  function idleFor(scene) {
    if (scene === "hallway") return `assets/${pack()}/clips/idle-hallway-hub.mp4`;
    if (!state.mobile && scene === "bwa-supply") return "assets/desktop/clips/idle-bwa-supply.mp4";
    if (!state.mobile && scene === "brasi-tapes") return "assets/desktop/clips/idle-brasi-tapes.mp4";
    if (!state.mobile && scene === "the-ritual") return "assets/desktop/clips/idle-the-ritual.mp4";
    return null;
  }

  function clip(name) {
    if (state.mobile) {
      const mobilePath = `assets/mobile/clips/${name}.mp4`;
      if (name === "cutscene-arrival-to-hub" || name === "idle-hallway-hub") return mobilePath;
      return null;
    }
    return `assets/desktop/clips/${name}.mp4`;
  }

  function doorwayMap() {
    const scenes = state.manifest.scenes["hallway-hub"].doorway_hotspots;
    return state.mobile ? scenes.mobile : scenes.desktop;
  }

  function zonesFor(scene) {
    const key = "room-" + scene;
    const zones = state.manifest.scenes[key] && state.manifest.scenes[key].interactive_zones;
    if (!zones) return {};
    return state.mobile ? zones.mobile : zones.desktop;
  }

  function ritualKey(id) {
    return String(id || "").replaceAll("_", "-");
  }

  function setBusy(flag) {
    state.busy = flag;
    house.dataset.busy = flag ? "1" : "0";
    window.__HOUSE_BUSY__ = flag;
  }

  function setCue(text) {
    if (!text) {
      cue.hidden = true;
      cue.textContent = "";
      return;
    }
    cue.hidden = false;
    cue.textContent = text;
  }

  function publishActive() {
    const merch = HOUSE_DATA.merch[state.merchIndex];
    const tape = HOUSE_DATA.tapes[state.tapeIndex];
    const ritualId = RITUAL_ORDER[state.ritualIndex];
    const person = HOUSE_DATA.circle[state.circleIndex];
    house.dataset.activeMerch = merch ? merch.id : "";
    house.dataset.activeTape = tape ? tape.id : "";
    house.dataset.activeRitual = ritualId || "";
    house.dataset.activeCircle = person ? person.id : "";
    house.dataset.merchIndex = String(state.merchIndex);
    house.dataset.tapeIndex = String(state.tapeIndex);
    house.dataset.ritualIndex = String(state.ritualIndex);
    house.dataset.circleIndex = String(state.circleIndex);
    window.__HOUSE_ACTIVE__ = {
      merchId: merch ? merch.id : null,
      merchIndex: state.merchIndex,
      tapeId: tape ? tape.id : null,
      tapeIndex: state.tapeIndex,
      ritualId: ritualId || null,
      ritualIndex: state.ritualIndex,
      circleId: person ? person.id : null,
      circleIndex: state.circleIndex,
      rackOffset: state.rackOffset,
      crateOffset: state.crateOffset,
      circleOffset: state.circleOffset
    };
  }

  function updateChrome() {
    house.dataset.scene = state.scene;
    placeLabel.textContent = SCENE_LABELS[state.scene] || "The House";
    const inRoom = ["bwa-supply", "brasi-tapes", "the-ritual"].includes(state.scene);
    backBtn.hidden = !(inRoom || state.scene === "hallway" || state.scene === "exterior");
    if (state.scene === "hallway") backBtn.textContent = "Back Outside";
    else if (state.scene === "exterior") backBtn.textContent = "The Tattoo";
    else backBtn.textContent = "Back to Hallway";
    document.querySelectorAll(".bottombar a[data-go]").forEach((link) => {
      if (link.dataset.go === state.scene) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    window.__HOUSE_SCENE__ = state.scene;
    window.__HOUSE_BUSY__ = state.busy;
    publishActive();
  }

  function clearLayers() {
    hotspotsEl.innerHTML = "";
    roomLayer.innerHTML = "";
    closeSheet();
  }

  function closeSheet() {
    sheet.hidden = true;
    sheetBody.innerHTML = "";
  }

  function openSheet(html) {
    sheetBody.innerHTML = html;
    sheet.hidden = false;
  }

  function applyBox(el, zone) {
    const rect = coverRect();
    const view = stage.getBoundingClientRect();
    const minHit = 44;
    const padX = 6;
    const padTop = 52;
    const padBottom = 68;
    let left = rect.left + zone.x * rect.width;
    let top = rect.top + zone.y * rect.height;
    let width = Math.max(minHit, zone.w * rect.width);
    let height = Math.max(minHit, zone.h * rect.height);
    const maxRight = view.width - padX;
    const maxBottom = view.height - padBottom;

    if (left + width < padX + minHit) {
      left = padX;
      width = minHit;
    } else if (left < padX) {
      width = Math.max(minHit, width - (padX - left));
      left = padX;
    }
    if (left > maxRight - minHit) left = maxRight - minHit;
    if (left + width > maxRight) width = Math.max(minHit, maxRight - left);
    if (left < padX) left = padX;

    if (top + height < padTop + minHit) {
      top = padTop;
      height = minHit;
    } else if (top < padTop) {
      height = Math.max(minHit, height - (padTop - top));
      top = padTop;
    }
    if (top > maxBottom - minHit) top = maxBottom - minHit;
    if (top + height > maxBottom) height = Math.max(minHit, maxBottom - top);
    if (top < padTop) top = padTop;

    el.style.left = left + "px";
    el.style.top = top + "px";
    el.style.width = width + "px";
    el.style.height = height + "px";
  }

  function ensureAudio() {
    if (state.muted) return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playTone(kind) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    if (kind === "tape") {
      osc.type = "square";
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.08);
      filter.frequency.value = 900;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    } else if (kind === "step") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(240, now);
      filter.frequency.value = 700;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.03, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(320, now);
      filter.frequency.value = 1200;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.028, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    }
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  async function settle(scene, { historyMode = "push" } = {}) {
    state.scene = scene;
    updateChrome();
    clearLayers();
    const plate = plateFor(scene);
    const idle = idleFor(scene);
    if (idle) await engine.playIdle(idle, plate);
    else {
      engine.holdLastFrame();
      await engine.dissolveToPlate(plate);
    }
    mountSceneUI(scene);
    if (historyMode === "push") {
      history.pushState({ scene }, "", "#" + scene);
    } else if (historyMode === "replace") {
      history.replaceState({ scene }, "", "#" + scene);
    }
    window.__HOUSE_READY__ = true;
  }

  function mountSceneUI(scene) {
    if (scene === "exterior") mountExterior();
    if (scene === "hallway") mountHallway();
    if (scene === "bwa-supply") mountSupply();
    if (scene === "brasi-tapes") mountTapes();
    if (scene === "the-ritual") mountRitual();
    if (scene === "tattoo") setCue("The house on the stomach");
    if (scene === "exterior") setCue("Drag up or open the door");
    if (scene === "hallway") setCue("Walk a doorway");
    if (scene === "bwa-supply") setCue("Drag the rack");
    if (scene === "brasi-tapes") setCue("Dig the crate");
    if (scene === "the-ritual") setCue("Touch the room or the table");
    publishActive();
  }

  function mountExterior() {
    const door = document.createElement("button");
    door.type = "button";
    door.className = "hotspot";
    door.setAttribute("aria-label", "Open the front door");
    door.dataset.door = "front";
    if (state.mobile) applyBox(door, { x: 0.4, y: 0.34, w: 0.22, h: 0.16 });
    else applyBox(door, { x: 0.47, y: 0.4, w: 0.14, h: 0.22 });
    door.addEventListener("click", () => enterHallway());
    hotspotsEl.appendChild(door);
  }

  function mountHallway() {
    const doors = doorwayMap();
    Object.entries(doors).forEach(([id, zone]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "hotspot";
      btn.dataset.door = id;
      btn.setAttribute("aria-label", "Enter " + zone.label);
      applyBox(btn, zone);
      btn.addEventListener("click", () => enterRoom(id));
      hotspotsEl.appendChild(btn);
    });
  }

  function mountPager(kind, label) {
    const pager = document.createElement("div");
    pager.className = "room-pager";
    pager.innerHTML = `
      <button type="button" class="hairline-btn" data-step="-1" aria-label="Previous ${label}">Prev</button>
      <p class="room-now" id="roomNow">${label}</p>
      <button type="button" class="hairline-btn" data-step="1" aria-label="Next ${label}">Next</button>
    `;
    pager.addEventListener("click", (event) => {
      const step = event.target.dataset && event.target.dataset.step;
      if (!step) return;
      if (kind === "merch") stepMerch(Number(step), true);
      if (kind === "tape") stepTape(Number(step), true);
      if (kind === "ritual") stepRitual(Number(step), true);
    });
    roomLayer.appendChild(pager);
    return pager.querySelector("#roomNow");
  }

  function mountSupply() {
    const rail = zonesFor("bwa-supply").garment_rail;
    if (!rail) return;
    const rack = document.createElement("div");
    rack.className = "rack";
    rack.id = "merchRack";
    applyBox(rack, rail);
    const track = document.createElement("div");
    track.className = "rack-track";
    if (rail.rail_bar_y != null) {
      const hang = Math.max(0, (rail.rail_bar_y - rail.y) / rail.h);
      track.style.paddingTop = hang * 100 + "%";
    }
    HOUSE_DATA.merch.forEach((item, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "garment";
      btn.dataset.merch = item.id;
      btn.dataset.index = String(index);
      btn.setAttribute("aria-label", item.fullName);
      btn.innerHTML = `<img src="${item.image}" alt="" draggable="false">`;
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        selectMerch(index, true);
      });
      track.appendChild(btn);
    });
    rack.appendChild(track);
    roomLayer.appendChild(rack);
    const now = mountPager("merch", "Garment");
    bindDrag(rack, track, "rackOffset", merchStep(), (index) => {
      state.merchIndex = Math.max(0, Math.min(HOUSE_DATA.merch.length - 1, index));
      paintMerch();
    });
    paintMerch();
    if (now) now.textContent = HOUSE_DATA.merch[state.merchIndex].name;
  }

  function merchStep() {
    return state.mobile ? 108 : 156;
  }

  function paintMerch() {
    document.querySelectorAll("[data-merch]").forEach((btn) => {
      const on = Number(btn.dataset.index) === state.merchIndex;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-current", on ? "true" : "false");
    });
    const now = document.getElementById("roomNow");
    if (now && HOUSE_DATA.merch[state.merchIndex]) now.textContent = HOUSE_DATA.merch[state.merchIndex].name;
    publishActive();
  }

  function selectMerch(index, open) {
    state.merchIndex = Math.max(0, Math.min(HOUSE_DATA.merch.length - 1, index));
    snapTrack("#merchRack", ".rack-track", "rackOffset", merchStep(), state.merchIndex);
    paintMerch();
    playTone("step");
    if (open) showMerch(HOUSE_DATA.merch[state.merchIndex]);
  }

  function stepMerch(delta, open) {
    selectMerch(state.merchIndex + delta, open);
  }

  function showMerch(item) {
    openSheet(`
      <p class="kicker">BWA Supply</p>
      <div class="sheet-product">
        <img src="${item.image}" alt="${item.fullName}">
        <div>
          <h2>${item.name}</h2>
          <p class="meta">${item.fullName} · ${item.price}</p>
          <p>${item.note}</p>
        </div>
      </div>
      <div class="sheet-links">
        <a href="${item.href}" target="_blank" rel="noopener noreferrer">Open the shop listing</a>
        <a href="https://kevingatesmerch.com/" target="_blank" rel="noopener noreferrer">Full vault</a>
      </div>
    `);
  }

  function mountTapes() {
    const crateZone = zonesFor("brasi-tapes").crate_foreground;
    if (!crateZone) return;
    const crate = document.createElement("div");
    crate.className = "crate";
    crate.id = "tapeCrate";
    applyBox(crate, {
      x: crateZone.x,
      y: crateZone.y,
      w: crateZone.w,
      h: Math.max(0.18, crateZone.h - (state.mobile ? 0.06 : 0.05))
    });
    const track = document.createElement("div");
    track.className = "crate-track";
    HOUSE_DATA.tapes.forEach((tape, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sleeve";
      btn.dataset.tape = tape.id;
      btn.dataset.index = String(index);
      btn.style.background = tape.spine;
      btn.style.color = tape.ink;
      btn.setAttribute("aria-label", tape.title + ", " + tape.year);
      btn.innerHTML = tape.cover
        ? `<img src="${tape.cover}" alt="" draggable="false">`
        : `<span class="sleeve-type">${tape.title}</span>`;
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        selectTape(index, true);
      });
      track.appendChild(btn);
    });
    crate.appendChild(track);
    roomLayer.appendChild(crate);
    const now = mountPager("tape", "Tape");
    bindDrag(crate, track, "crateOffset", tapeStep(), (index) => {
      state.tapeIndex = Math.max(0, Math.min(HOUSE_DATA.tapes.length - 1, index));
      paintTapes();
    });
    paintTapes();
    if (now) now.textContent = HOUSE_DATA.tapes[state.tapeIndex].title;
  }

  function tapeStep() {
    return state.mobile ? 94 : 116;
  }

  function paintTapes() {
    document.querySelectorAll("[data-tape]").forEach((btn) => {
      const on = Number(btn.dataset.index) === state.tapeIndex;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-current", on ? "true" : "false");
    });
    const now = document.getElementById("roomNow");
    if (now && HOUSE_DATA.tapes[state.tapeIndex]) now.textContent = HOUSE_DATA.tapes[state.tapeIndex].title;
    publishActive();
  }

  function selectTape(index, open) {
    state.tapeIndex = Math.max(0, Math.min(HOUSE_DATA.tapes.length - 1, index));
    snapTrack("#tapeCrate", ".crate-track", "crateOffset", tapeStep(), state.tapeIndex);
    paintTapes();
    playTone("tape");
    if (open) showTape(HOUSE_DATA.tapes[state.tapeIndex]);
  }

  function stepTape(delta, open) {
    selectTape(state.tapeIndex + delta, open);
  }

  function circleById(id) {
    return HOUSE_DATA.circle.find((person) => person.id === id);
  }

  function circleLinks(ids) {
    return (ids || [])
      .map((id) => circleById(id))
      .filter(Boolean)
      .map((person) => `<a href="${person.instagram}" target="_blank" rel="noopener noreferrer">${person.name}</a>`)
      .join("");
  }

  function showTape(tape) {
    const art = tape.cover
      ? `<img src="${tape.cover}" alt="${tape.title} cover">`
      : `<div class="sleeve-type sleeve-type-sheet">${tape.title}</div>`;
    const credits = circleLinks(tape.circle);
    openSheet(`
      <p class="kicker">${tape.kind} · ${tape.year}</p>
      <div class="sheet-product">
        ${art}
        <div>
          <h2>${tape.title}</h2>
          <p class="meta">${tape.credit}</p>
          <p>${tape.notes}</p>
        </div>
      </div>
      <div class="sheet-links">
        <a href="${tape.spotify}" target="_blank" rel="noopener noreferrer">Spotify</a>
        <a href="${tape.youtube}" target="_blank" rel="noopener noreferrer">YouTube</a>
        ${credits}
      </div>
    `);
  }

  function mountRitual() {
    const zones = zonesFor("the-ritual");
    RITUAL_ORDER.forEach((id, index) => {
      const zone = zones[id] || zones[id.replaceAll("-", "_")];
      const copy = HOUSE_DATA.ritual[id];
      if (!zone || !copy) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ritual-hotspot";
      btn.dataset.ritual = id;
      btn.dataset.index = String(index);
      btn.setAttribute("aria-label", copy.title);
      applyBox(btn, zone);
      btn.addEventListener("click", (event) => {
        if (state.suppressRoomClick) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        selectRitual(index, true);
      });
      hotspotsEl.appendChild(btn);
    });
    mountPager("ritual", "Chapter");
    mountCircle();
    paintRitual();
  }

  function circleStep() {
    return state.mobile ? 118 : 148;
  }

  function mountCircle() {
    const rail = document.createElement("div");
    rail.className = "circle-rail";
    rail.id = "circleRail";
    applyBox(rail, state.mobile
      ? { x: 0.05, y: 0.868, w: 0.90, h: 0.055 }
      : { x: 0.66, y: 0.84, w: 0.30, h: 0.10 });
    const track = document.createElement("div");
    track.className = "circle-track";
    HOUSE_DATA.circle.forEach((person, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "circle-name";
      btn.dataset.circle = person.id;
      btn.dataset.index = String(index);
      btn.setAttribute("aria-label", person.name + ", " + person.role);
      btn.textContent = state.mobile ? person.mobileName || person.shortName : person.shortName;
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        if (state.suppressRoomClick) return;
        selectCircle(index, true);
      });
      track.appendChild(btn);
    });
    rail.appendChild(track);
    roomLayer.appendChild(rail);
    bindSwipeStep(rail, (delta) => stepCircle(delta, true));
    paintCircle();
  }

  function bindSwipeStep(surface, onStep) {
    let startX = 0;
    let startY = 0;
    let tracking = false;
    let dragging = false;
    let pointerId = null;

    const onMove = (event) => {
      if (!tracking || (pointerId != null && event.pointerId !== pointerId)) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!dragging && Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      dragging = true;
      state.suppressRoomClick = true;
    };

    const end = (event) => {
      if (!tracking || (pointerId != null && event.pointerId !== pointerId)) return;
      tracking = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      pointerId = null;
      if (!dragging) return;
      dragging = false;
      setTimeout(() => {
        state.suppressRoomClick = false;
      }, 40);
      if (dy > 70 && Math.abs(dy) > Math.abs(dx)) {
        goTo("hallway");
        return;
      }
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy)) {
        onStep(dx < 0 ? 1 : -1);
      }
    };

    surface.addEventListener("pointerdown", (event) => {
      if (event.button && event.button !== 0) return;
      tracking = true;
      dragging = false;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    });
    surface.addEventListener("click", (event) => {
      if (!state.suppressRoomClick) return;
      event.preventDefault();
      event.stopPropagation();
    }, true);
  }

  function paintCircle() {
    document.querySelectorAll("[data-circle]").forEach((btn) => {
      const on = Number(btn.dataset.index) === state.circleIndex;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-current", on ? "true" : "false");
    });
    publishActive();
  }

  function selectCircle(index, open) {
    state.circleIndex = Math.max(0, Math.min(HOUSE_DATA.circle.length - 1, index));
    snapTrack("#circleRail", ".circle-track", "circleOffset", circleStep(), state.circleIndex);
    paintCircle();
    playTone("ritual");
    if (open) showCircle(HOUSE_DATA.circle[state.circleIndex]);
  }

  function stepCircle(delta, open) {
    const len = HOUSE_DATA.circle.length;
    const next = (state.circleIndex + delta + len * 8) % len;
    selectCircle(next, open);
  }

  function showCircle(person) {
    openSheet(`
      <p class="kicker">${person.kicker}</p>
      <h2>${person.name}</h2>
      <p class="meta">${person.role}</p>
      <p>${person.body}</p>
      <div class="sheet-links">
        <a href="${person.instagram}" target="_blank" rel="noopener noreferrer">Instagram ${person.handle}</a>
      </div>
    `);
  }

  function paintRitual() {
    document.querySelectorAll("[data-ritual]").forEach((btn) => {
      const on = Number(btn.dataset.index) === state.ritualIndex;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-current", on ? "true" : "false");
    });
    const now = document.getElementById("roomNow");
    const copy = HOUSE_DATA.ritual[RITUAL_ORDER[state.ritualIndex]];
    if (now && copy) now.textContent = copy.title;
    publishActive();
  }

  function selectRitual(index, open) {
    state.ritualIndex = Math.max(0, Math.min(RITUAL_ORDER.length - 1, index));
    paintRitual();
    playTone("ritual");
    if (open) showRitual(HOUSE_DATA.ritual[RITUAL_ORDER[state.ritualIndex]]);
  }

  function stepRitual(delta, open) {
    selectRitual(state.ritualIndex + delta, open);
  }

  function showRitual(copy) {
    openSheet(`
      <p class="kicker">${copy.kicker}</p>
      <h2>${copy.title}</h2>
      <p>${copy.body}</p>
    `);
  }

  function snapTrack(surfaceSel, trackSel, key, step, index) {
    const surface = document.querySelector(surfaceSel);
    const track = document.querySelector(trackSel);
    if (!surface || !track) return;
    const min = Math.min(0, surface.clientWidth - track.scrollWidth - 8);
    state[key] = Math.max(min, Math.min(0, -index * step));
    track.style.transition = "transform 280ms ease";
    track.style.transform = `translateX(${state[key]}px)`;
    setTimeout(() => {
      track.style.transition = "";
    }, 300);
  }

  function bindDrag(surface, track, key, step, onIndex) {
    let startX = 0;
    let startY = 0;
    let startOffset = 0;
    let tracking = false;
    let dragging = false;
    let suppressClick = false;
    let pointerId = null;
    let axis = null;
    const maxOffset = () => Math.min(0, surface.clientWidth - track.scrollWidth - 8);

    const apply = () => {
      const min = maxOffset();
      state[key] = Math.max(min, Math.min(0, state[key]));
      track.style.transform = `translateX(${state[key]}px)`;
    };

    const onMove = (event) => {
      if (!tracking || (pointerId != null && event.pointerId !== pointerId)) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!dragging && Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      dragging = true;
      suppressClick = true;
      state.suppressRoomClick = true;
      if (!axis) axis = Math.abs(dy) > Math.abs(dx) ? "y" : "x";
      if (axis === "y") return;
      state[key] = startOffset + dx;
      apply();
    };

    const end = (event) => {
      if (!tracking || (pointerId != null && event.pointerId !== pointerId)) return;
      tracking = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!dragging) {
        pointerId = null;
        axis = null;
        return;
      }
      dragging = false;
      pointerId = null;
      const usedAxis = axis;
      axis = null;
      if (usedAxis === "y" && dy > 70 && Math.abs(dy) > Math.abs(dx)) {
        state[key] = startOffset;
        apply();
        setTimeout(() => {
          suppressClick = false;
          state.suppressRoomClick = false;
        }, 40);
        goTo("hallway");
        return;
      }
      const min = maxOffset();
      const snapped = Math.round(state[key] / step) * step;
      state[key] = Math.max(min, Math.min(0, snapped));
      const index = Math.max(0, Math.round(-state[key] / step));
      track.style.transition = "transform 280ms ease";
      apply();
      onIndex(index);
      playTone(key === "crateOffset" ? "tape" : "step");
      setTimeout(() => {
        track.style.transition = "";
        suppressClick = false;
        state.suppressRoomClick = false;
      }, 40);
    };

    surface.addEventListener("pointerdown", (event) => {
      if (event.button && event.button !== 0) return;
      tracking = true;
      dragging = false;
      axis = null;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      startOffset = state[key];
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    });
    surface.addEventListener("click", (event) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
    }, true);
    requestAnimationFrame(apply);
  }

  async function withNav(work) {
    const token = ++state.navToken;
    setBusy(true);
    updateChrome();
    try {
      await work(token);
    } catch (error) {
      console.error(error);
    } finally {
      if (token === state.navToken) {
        setBusy(false);
        updateChrome();
      }
    }
  }

  async function playOpening() {
    await withNav(async () => {
      engine.showPlateImmediate(plateFor("tattoo"));
      setCue("The house on the stomach");
      const tattooClip = clip("cutscene-tattoo-to-exterior");
      if (tattooClip) {
        await engine.preload(tattooClip);
        await engine.playCutscene(tattooClip, plateFor("tattoo"));
      } else {
        await new Promise((resolve) => setTimeout(resolve, 1400));
        await engine.dissolveToPlate(plateFor("exterior"));
      }
      await settle("exterior", { historyMode: "replace" });
    });
  }

  async function enterHallway() {
    if (state.busy || state.scene !== "exterior") return;
    await withNav(async () => {
      setCue("");
      clearLayers();
      const arrival = clip("cutscene-arrival-to-hub");
      if (arrival) {
        await engine.playCutscene(arrival, plateFor("exterior"));
      } else {
        await engine.dissolveToPlate(plateFor("hallway"));
      }
      await settle("hallway");
    });
  }

  async function enterRoom(id) {
    if (state.busy || state.scene !== "hallway") return;
    await withNav(async () => {
      setCue("");
      clearLayers();
      const cutName = {
        "bwa-supply": "cutscene-hub-to-bwa-supply",
        "brasi-tapes": "cutscene-hub-to-brasi-tapes",
        "the-ritual": "cutscene-hub-to-the-ritual"
      }[id];
      const src = clip(cutName);
      if (src) await engine.playCutscene(src, plateFor("hallway"));
      else await engine.dissolveToPlate(plateFor(id));
      await settle(id);
    });
  }

  async function goTo(scene, { fromHistory = false } = {}) {
    if (scene === "walkthrough") {
      window.location.href = "walkthrough/index.html";
      return;
    }
    if (state.busy) return;
    if (scene === state.scene) return;
    closeSheet();
    menu.hidden = true;

    if (scene === "hallway" && state.scene === "exterior") {
      await enterHallway();
      return;
    }

    if (["bwa-supply", "brasi-tapes", "the-ritual"].includes(scene) && state.scene === "hallway") {
      await enterRoom(scene);
      return;
    }

    await withNav(async () => {
      setCue("");
      engine.holdLastFrame();
      engine._hideVideos();
      clearLayers();
      await engine.dissolveToPlate(plateFor(scene === "tattoo" ? "tattoo" : scene));
      await settle(scene, { historyMode: fromHistory ? "none" : "push" });
    });
  }

  async function goBack() {
    if (!sheet.hidden) {
      closeSheet();
      return;
    }
    if (state.busy) return;
    if (["bwa-supply", "brasi-tapes", "the-ritual"].includes(state.scene)) {
      await goTo("hallway");
      return;
    }
    if (state.scene === "hallway") {
      await goTo("exterior");
      return;
    }
    if (state.scene === "exterior") {
      await goTo("tattoo");
    }
  }

  function bindGestures() {
    let startX = 0;
    let startY = 0;
    let tracking = false;
    let pointerId = null;
    let dragged = false;

    const onMove = (event) => {
      if (!tracking || (pointerId != null && event.pointerId !== pointerId)) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        dragged = true;
        state.suppressRoomClick = true;
      }
    };

    const onUp = (event) => {
      if (!tracking || (pointerId != null && event.pointerId !== pointerId)) return;
      tracking = false;
      pointerId = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      const didDrag = dragged;
      dragged = false;
      if (didDrag) {
        setTimeout(() => {
          state.suppressRoomClick = false;
        }, 50);
      }
      if (Math.abs(dy) < 56 && Math.abs(dx) < 56) return;

      if (state.scene === "exterior" && dy < -56) {
        enterHallway();
        return;
      }
      if (state.scene === "hallway") {
        if (dy > 70) {
          goTo("exterior");
          return;
        }
        if (dx < -70) enterRoom("the-ritual");
        else if (dx > 70) enterRoom("bwa-supply");
        else if (dy < -70) enterRoom("brasi-tapes");
        return;
      }
      if (state.scene === "the-ritual" && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy)) {
        stepRitual(dx < 0 ? 1 : -1, false);
        return;
      }
      if (["bwa-supply", "brasi-tapes"].includes(state.scene) && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy)) {
        if (state.scene === "bwa-supply") stepMerch(dx < 0 ? 1 : -1, false);
        else stepTape(dx < 0 ? 1 : -1, false);
        return;
      }
      if (["bwa-supply", "brasi-tapes", "the-ritual"].includes(state.scene) && dy > 70) {
        goTo("hallway");
      }
    };

    stage.addEventListener("pointerdown", (event) => {
      if (event.target.closest(".rack, .crate, .circle-rail, .sheet, .menu, .topbar, .bottombar, .room-pager")) return;
      tracking = true;
      dragged = false;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });
  }

  function bindChrome() {
    backBtn.addEventListener("click", () => goBack());
    sheetClose.addEventListener("click", closeSheet);
    muteBtn.addEventListener("click", () => {
      state.muted = !state.muted;
      muteBtn.textContent = state.muted ? "Sound off" : "Sound on";
      muteBtn.setAttribute("aria-pressed", state.muted ? "true" : "false");
    });
    menuBtn.addEventListener("click", () => {
      const open = menu.hidden;
      menu.hidden = !open;
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    menu.addEventListener("click", (event) => {
      const go = event.target.dataset && event.target.dataset.go;
      if (go) {
        menu.hidden = true;
        goTo(go);
      }
    });
    document.querySelectorAll("[data-go]").forEach((el) => {
      if (el.closest(".menu")) return;
      el.addEventListener("click", (event) => {
        event.preventDefault();
        goTo(el.dataset.go);
      });
    });
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (!sheet.hidden) closeSheet();
        else if (!menu.hidden) menu.hidden = true;
        else goBack();
        return;
      }
      if (!sheet.hidden) return;
      if (event.key === "ArrowRight") {
        if (state.scene === "bwa-supply") stepMerch(1, false);
        if (state.scene === "brasi-tapes") stepTape(1, false);
        if (state.scene === "the-ritual") stepRitual(1, false);
      }
      if (event.key === "ArrowLeft") {
        if (state.scene === "bwa-supply") stepMerch(-1, false);
        if (state.scene === "brasi-tapes") stepTape(-1, false);
        if (state.scene === "the-ritual") stepRitual(-1, false);
      }
      if (event.key === "Enter") {
        if (state.scene === "bwa-supply") selectMerch(state.merchIndex, true);
        if (state.scene === "brasi-tapes") selectTape(state.tapeIndex, true);
        if (state.scene === "the-ritual") selectRitual(state.ritualIndex, true);
      }
    });
    window.addEventListener("popstate", (event) => {
      const scene = (event.state && event.state.scene) || (location.hash || "#exterior").slice(1);
      if (scene && scene !== state.scene) goTo(scene, { fromHistory: true });
    });
    window.addEventListener("resize", () => {
      const nextMobile = isMobileViewport();
      const packChanged = nextMobile !== state.mobile;
      state.mobile = nextMobile;
      if (state.busy) return;
      if (packChanged) {
        engine.showPlateImmediate(plateFor(state.scene === "tattoo" ? "tattoo" : state.scene));
      }
      if (["exterior", "hallway", "bwa-supply", "brasi-tapes", "the-ritual"].includes(state.scene)) {
        clearLayers();
        mountSceneUI(state.scene);
      }
    });
  }

  async function boot() {
    state.mobile = isMobileViewport();
    const response = await fetch("assets/asset-manifest.json");
    state.manifest = await response.json();
    bindChrome();
    bindGestures();

    const params = new URLSearchParams(location.search);
    const requested = params.get("scene") || (location.hash ? location.hash.slice(1) : "");
    const valid = ["tattoo", "exterior", "hallway", "bwa-supply", "brasi-tapes", "the-ritual"];

    engine.showPlateImmediate(plateFor("tattoo"));
    [
      plateFor("tattoo"),
      plateFor("exterior"),
      plateFor("hallway"),
      plateFor("bwa-supply"),
      plateFor("brasi-tapes"),
      plateFor("the-ritual")
    ].forEach((src) => {
      const img = new Image();
      img.src = src;
    });

    if (requested && valid.includes(requested) && requested !== "tattoo") {
      await withNav(async () => {
        await settle(requested, { historyMode: "replace" });
      });
      return;
    }

    await playOpening();
  }

  window.__HOUSE__ = {
    get scene() { return state.scene; },
    get busy() { return state.busy; },
    get active() { return window.__HOUSE_ACTIVE__; },
    enterHallway,
    enterRoom,
    goTo,
    goBack,
    stepMerch,
    stepTape,
    stepRitual,
    stepCircle
  };

  boot().catch((error) => {
    console.error(error);
    window.__HOUSE_ERROR__ = String(error);
  });
})();
