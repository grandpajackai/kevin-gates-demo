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
  const engine = new CinemaEngine(house);

  const state = {
    manifest: null,
    scene: "tattoo",
    mobile: false,
    busy: false,
    rackOffset: 0,
    crateOffset: 0
  };

  const SCENE_LABELS = {
    tattoo: "The House on the Stomach",
    exterior: "South Baton Rouge",
    hallway: "Hallway",
    "bwa-supply": "BWA Supply",
    "brasi-tapes": "Brasi Tapes",
    "the-ritual": "The Ritual"
  };

  function isMobileViewport() {
    return window.matchMedia("(max-width: 820px), (max-aspect-ratio: 3/4)").matches;
  }

  function pack() {
    return state.mobile ? "mobile" : "desktop";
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

  function setBusy(flag) {
    state.busy = flag;
    house.dataset.busy = flag ? "1" : "0";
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

  function pct(zone) {
    return {
      left: zone.x * 100 + "%",
      top: zone.y * 100 + "%",
      width: zone.w * 100 + "%",
      height: zone.h * 100 + "%"
    };
  }

  function applyBox(el, zone) {
    const box = pct(zone);
    el.style.left = box.left;
    el.style.top = box.top;
    el.style.width = box.width;
    el.style.height = box.height;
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
    if (scene === "the-ritual") setCue("Touch the room");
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
      btn.setAttribute("aria-label", item.fullName);
      btn.innerHTML = `<img src="${item.image}" alt="">`;
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        showMerch(item);
      });
      track.appendChild(btn);
      btn.style.transform = `rotate(${(index % 2 === 0 ? -1.1 : 0.9)}deg)`;
    });
    rack.appendChild(track);
    roomLayer.appendChild(rack);
    bindDrag(rack, track, "rackOffset", state.mobile ? 108 : 148);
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
      h: Math.max(0.16, crateZone.h - (state.mobile ? 0.08 : 0.07))
    });
    const track = document.createElement("div");
    track.className = "crate-track";
    HOUSE_DATA.tapes.forEach((tape) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sleeve";
      btn.dataset.tape = tape.id;
      btn.style.background = tape.spine;
      btn.style.color = tape.ink;
      btn.setAttribute("aria-label", tape.title + ", " + tape.year);
      btn.innerHTML = `<img src="${tape.cover}" alt="">`;
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        showTape(tape);
      });
      track.appendChild(btn);
    });
    crate.appendChild(track);
    roomLayer.appendChild(crate);
    bindDrag(crate, track, "crateOffset", state.mobile ? 86 : 108);
  }

  function showTape(tape) {
    openSheet(`
      <p class="kicker">${tape.kind} · ${tape.year}</p>
      <div class="sheet-product">
        <img src="${tape.cover}" alt="${tape.title} cover">
        <div>
          <h2>${tape.title}</h2>
          <p class="meta">${tape.credit}</p>
          <p>${tape.notes}</p>
        </div>
      </div>
      <div class="sheet-links">
        <a href="${tape.spotify}" target="_blank" rel="noopener noreferrer">Spotify</a>
        <a href="${tape.youtube}" target="_blank" rel="noopener noreferrer">YouTube</a>
      </div>
    `);
  }

  function mountRitual() {
    const zones = zonesFor("the-ritual");
    Object.entries(zones).forEach(([id, zone]) => {
      const copy = HOUSE_DATA.ritual[id];
      if (!copy) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ritual-hotspot";
      btn.dataset.ritual = id;
      btn.setAttribute("aria-label", copy.title);
      applyBox(btn, zone);
      btn.addEventListener("click", () => showRitual(copy));
      hotspotsEl.appendChild(btn);
    });
  }

  function showRitual(copy) {
    openSheet(`
      <p class="kicker">${copy.kicker}</p>
      <h2>${copy.title}</h2>
      <p>${copy.body}</p>
    `);
  }

  function bindDrag(surface, track, key, step) {
    let startX = 0;
    let startOffset = 0;
    let tracking = false;
    let dragging = false;
    let suppressClick = false;
    const maxOffset = () => Math.min(0, surface.clientWidth - track.scrollWidth - 8);

    const apply = () => {
      const min = maxOffset();
      state[key] = Math.max(min, Math.min(0, state[key]));
      track.style.transform = `translateX(${state[key]}px)`;
    };

    surface.addEventListener("pointerdown", (event) => {
      tracking = true;
      dragging = false;
      startX = event.clientX;
      startOffset = state[key];
    });
    surface.addEventListener("pointermove", (event) => {
      if (!tracking) return;
      const dx = event.clientX - startX;
      if (!dragging && Math.abs(dx) < 7) return;
      if (!dragging) {
        dragging = true;
        suppressClick = true;
        try { surface.setPointerCapture(event.pointerId); } catch (_) {}
      }
      state[key] = startOffset + dx;
      apply();
    });
    const end = () => {
      if (!tracking) return;
      tracking = false;
      if (!dragging) return;
      dragging = false;
      const min = maxOffset();
      const snapped = Math.round(state[key] / step) * step;
      state[key] = Math.max(min, Math.min(0, snapped));
      track.style.transition = "transform 280ms ease";
      apply();
      setTimeout(() => {
        track.style.transition = "";
      }, 300);
    };
    surface.addEventListener("pointerup", end);
    surface.addEventListener("pointercancel", end);
    surface.addEventListener("click", (event) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
    }, true);
    requestAnimationFrame(apply);
  }

  async function playOpening() {
    setBusy(true);
    updateChrome();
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
    setBusy(false);
    updateChrome();
  }

  async function enterHallway() {
    if (state.busy || state.scene !== "exterior") return;
    setBusy(true);
    setCue("");
    clearLayers();
    const arrival = clip("cutscene-arrival-to-hub");
    if (arrival) {
      await engine.playCutscene(arrival, plateFor("exterior"));
    } else {
      await engine.dissolveToPlate(plateFor("hallway"));
    }
    await settle("hallway");
    setBusy(false);
    updateChrome();
  }

  async function enterRoom(id) {
    if (state.busy || state.scene !== "hallway") return;
    setBusy(true);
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
    setBusy(false);
    updateChrome();
  }

  async function goTo(scene, { fromHistory = false } = {}) {
    if (state.busy || scene === state.scene) return;
    if (scene === "walkthrough") {
      window.location.href = "walkthrough/index.html";
      return;
    }
    setBusy(true);
    setCue("");
    closeSheet();
    menu.hidden = true;

    if (scene === "hallway" && state.scene === "exterior") {
      setBusy(false);
      await enterHallway();
      return;
    }

    if (["bwa-supply", "brasi-tapes", "the-ritual"].includes(scene) && state.scene === "hallway") {
      setBusy(false);
      await enterRoom(scene);
      return;
    }

    engine.holdLastFrame();
    clearLayers();
    await engine.dissolveToPlate(plateFor(scene === "tattoo" ? "tattoo" : scene));
    await settle(scene, { historyMode: fromHistory ? "none" : "push" });
    setBusy(false);
    updateChrome();
  }

  async function goBack() {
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

    stage.addEventListener("pointerdown", (event) => {
      if (event.target.closest(".rack, .crate, .sheet, .menu, .topbar, .bottombar")) return;
      tracking = true;
      startX = event.clientX;
      startY = event.clientY;
    });

    stage.addEventListener("pointerup", (event) => {
      if (!tracking) return;
      tracking = false;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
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
      if (["bwa-supply", "brasi-tapes", "the-ritual"].includes(state.scene) && dy > 70) {
        goTo("hallway");
      }
    });
  }

  function bindChrome() {
    backBtn.addEventListener("click", () => goBack());
    sheetClose.addEventListener("click", closeSheet);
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
      }
    });
    window.addEventListener("popstate", (event) => {
      const scene = (event.state && event.state.scene) || (location.hash || "#exterior").slice(1);
      if (scene && scene !== state.scene) goTo(scene, { fromHistory: true });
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
      setBusy(true);
      await settle(requested, { historyMode: "replace" });
      setBusy(false);
      updateChrome();
      return;
    }

    await playOpening();
  }

  window.__HOUSE__ = {
    get scene() { return state.scene; },
    get busy() { return state.busy; },
    enterHallway,
    enterRoom,
    goTo,
    goBack
  };

  boot().catch((error) => {
    console.error(error);
    window.__HOUSE_ERROR__ = String(error);
  });
})();
