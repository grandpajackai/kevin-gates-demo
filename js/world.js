(function () {
  const ASSET_VER = "10";
  const house = document.getElementById("house");
  const stage = document.getElementById("stage");
  const hotspotsEl = document.getElementById("hotspots");
  const roomLayer = document.getElementById("roomLayer");
  const backLink = document.getElementById("backLink");
  const hint = document.getElementById("hint");
  const menuBtn = document.getElementById("menuBtn");
  const roomMenu = document.getElementById("roomMenu");
  const menuClose = document.getElementById("menuClose");
  const caption = document.getElementById("caption");
  const captionEyebrow = document.getElementById("captionEyebrow");
  const captionTitle = document.getElementById("captionTitle");
  const captionSecondary = document.getElementById("captionSecondary");
  const captionLinks = document.getElementById("captionLinks");
  const viewAllBtn = document.getElementById("viewAllBtn");
  const drawer = document.getElementById("collectionDrawer");
  const drawerClose = document.getElementById("drawerClose");
  const collectionGrid = document.getElementById("collectionGrid");
  const engine = new CinemaEngine(house);

  const state = {
    manifest: null,
    rackGeometry: null,
    crateGeometry: null,
    ritualHotspots: null,
    scene: "tattoo",
    mobile: false,
    busy: false,
    merchIndex: 0,
    tapeIndex: 0,
    circleIndex: 1,
    muted: true,
    navToken: 0,
    hintDone: false,
    ritualPan: 0,
    hallAnchor: null,
    hallDragged: false
  };

  const rack = new BwaRack();
  const crate = new BrasiCrate();

  function isMobileViewport() {
    return window.matchMedia("(max-width: 820px), (max-aspect-ratio: 3/4)").matches;
  }

  function isTouchLike() {
    return state.mobile || window.matchMedia("(pointer: coarse)").matches;
  }

  function pack() {
    return state.mobile ? "mobile" : "desktop";
  }

  function mediaSize() {
    if (state.scene === "the-ritual") {
      if (state.mobile) {
        if (state.ritualHotspots && state.ritualHotspots.wideOnMobile) return { w: 1280, h: 720 };
        return {
          w: (state.ritualHotspots && state.ritualHotspots.mobileWidth) || 720,
          h: (state.ritualHotspots && state.ritualHotspots.mobileHeight) || 1280
        };
      }
      return {
        w: (state.ritualHotspots && state.ritualHotspots.width) || 1280,
        h: (state.ritualHotspots && state.ritualHotspots.height) || 720
      };
    }
    if (["bwa-supply", "brasi-tapes"].includes(state.scene)) {
      return { w: 1280, h: 720 };
    }
    return state.mobile ? { w: 720, h: 1280 } : { w: 1280, h: 720 };
  }

  function defaultHallAnchor(view) {
    // Must match the hallway object-position rules in world.css.
    const aspect = view.width / Math.max(1, view.height);
    if (!state.mobile && view.width >= 821 && aspect >= 4 / 3) return 0.82;
    if (state.mobile && view.width <= 680) return 0.64;
    return 0.5;
  }

  function hallwayMetrics() {
    const view = stage.getBoundingClientRect();
    const media = state.mobile ? { w: 720, h: 1280 } : { w: 1280, h: 720 };
    const scale = Math.max(view.width / media.w, view.height / media.h);
    const width = media.w * scale;
    const height = media.h * scale;
    return { view, width, height, scale, overflow: Math.max(0, width - view.width) };
  }

  function hallAnchor() {
    const view = stage.getBoundingClientRect();
    if (state.hallAnchor == null) state.hallAnchor = defaultHallAnchor(view);
    return Math.max(0, Math.min(1, state.hallAnchor));
  }

  function coverRect() {
    const view = stage.getBoundingClientRect();
    const media = mediaSize();
    const scale = Math.max(view.width / media.w, view.height / media.h);
    const width = media.w * scale;
    const height = media.h * scale;
    let anchorX = 0.5;
    if (state.scene === "hallway") anchorX = hallAnchor();
    return {
      left: (view.width - width) * anchorX,
      top: (view.height - height) / 2,
      width,
      height,
      scale
    };
  }

  function mediaEls() {
    return [
      document.getElementById("plateBack"),
      document.getElementById("plateFront"),
      document.getElementById("vidA"),
      document.getElementById("vidB")
    ];
  }

  function applyHallFraming() {
    const els = mediaEls();
    if (state.scene !== "hallway") {
      els.forEach((el) => { if (el) el.style.objectPosition = ""; });
      house.classList.remove("hallway-pan");
      return;
    }
    const anchor = hallAnchor();
    const pct = (anchor * 100).toFixed(3) + "% 50%";
    els.forEach((el) => { if (el) el.style.objectPosition = pct; });
    const m = hallwayMetrics();
    house.classList.toggle("hallway-pan", m.overflow > 8);
  }

  function placeHallwayHotspots() {
    if (state.scene !== "hallway") return;
    const doors = doorwayMap();
    hotspotsEl.querySelectorAll("[data-door]").forEach((btn) => {
      const zone = doors[btn.dataset.door];
      if (zone) applyBox(btn, zone);
    });
  }

  function plateFor(scene) {
    if (scene === "bwa-supply") return "assets/bwa-rack-room.jpg";
    if (scene === "brasi-tapes") return "assets/brasi-crate-room.jpg";
    if (scene === "the-ritual") {
      if (state.mobile && state.ritualHotspots && state.ritualHotspots.mobilePlate) {
        return state.ritualHotspots.mobilePlate;
      }
      return (state.ritualHotspots && state.ritualHotspots.plate) || "assets/ritual-stations-desktop.jpg";
    }
    const key = scene === "hallway"
      ? "hallway-hub"
      : scene === "exterior"
        ? "exterior-arrival"
        : "tattoo-opening";
    return `assets/${pack()}/plates/${key}.png?v=${ASSET_VER}`;
  }

  function idleFor(scene) {
    if (scene === "hallway") return `assets/${pack()}/clips/idle-hallway-hub.mp4?v=${ASSET_VER}`;
    if (scene === "the-ritual") {
      if (state.mobile && state.ritualHotspots && state.ritualHotspots.mobileVideo) {
        return state.ritualHotspots.mobileVideo;
      }
      return (state.ritualHotspots && state.ritualHotspots.video) || "assets/desktop/clips/ritual-idle-desktop.mp4";
    }
    return null;
  }

  function clip(name) {
    if (state.mobile) {
      const mobilePath = `assets/mobile/clips/${name}.mp4`;
      if (name === "cutscene-arrival-to-hub") return `${mobilePath}?v=${ASSET_VER}`;
      if (name === "idle-hallway-hub") return `${mobilePath}?v=${ASSET_VER}`;
      return null;
    }
    return `assets/desktop/clips/${name}.mp4?v=${ASSET_VER}`;
  }

  function preloadNextFor(scene) {
    const idleRun = window.requestIdleCallback || ((fn) => setTimeout(fn, 180));
    idleRun(() => {
      if (scene === "tattoo" || scene === "exterior") {
        engine.preloadImage(plateFor("exterior"));
        engine.preloadImage(plateFor("hallway"));
        const arrival = clip("cutscene-arrival-to-hub");
        if (arrival) engine.preload(arrival);
        engine.preload(idleFor("hallway"));
      } else if (scene === "hallway") {
        engine.preloadImage("assets/bwa-rack-room.jpg");
        engine.preloadImage("assets/brasi-crate-room.jpg");
        engine.preloadImage(plateFor("the-ritual"));
        if (!state.mobile) {
          engine.preload(clip("cutscene-hub-to-bwa-supply"));
          engine.preload(clip("cutscene-hub-to-brasi-tapes"));
          engine.preload(clip("cutscene-hub-to-the-ritual"));
        }
        engine.preload(idleFor("the-ritual"));
        HOUSE_DATA.merch.forEach((item) => engine.preloadImage(item.image));
        HOUSE_DATA.tapes.slice(0, 6).forEach((t) => engine.preloadImage(t.cover));
      } else if (["bwa-supply", "brasi-tapes", "the-ritual"].includes(scene)) {
        engine.preloadImage(plateFor("hallway"));
        engine.preload(idleFor("hallway"));
      }
    });
  }

  function doorwayMap() {
    const scenes = state.manifest.scenes["hallway-hub"].doorway_hotspots;
    return state.mobile ? scenes.mobile : scenes.desktop;
  }

  function setBusy(flag) {
    state.busy = flag;
    house.dataset.busy = flag ? "1" : "0";
    window.__HOUSE_BUSY__ = flag;
  }

  function setHint(text) {
    if (state.hintDone || !text) {
      hint.hidden = true;
      hint.textContent = "";
      return;
    }
    hint.hidden = false;
    hint.classList.remove("is-fading");
    hint.textContent = text;
  }

  function fadeHint() {
    if (state.hintDone) return;
    state.hintDone = true;
    hint.classList.add("is-fading");
    setTimeout(() => {
      hint.hidden = true;
    }, 720);
  }

  function hideCaption() {
    caption.hidden = true;
    captionEyebrow.textContent = "";
    captionTitle.textContent = "";
    captionSecondary.textContent = "";
    captionLinks.innerHTML = "";
    updateBackLabel();
  }

  function showCaption({ eyebrow, title, secondary, links }) {
    caption.hidden = false;
    caption.style.animation = "none";
    void caption.offsetWidth;
    caption.style.animation = "";
    captionEyebrow.textContent = eyebrow || "";
    captionTitle.textContent = title || "";
    captionSecondary.textContent = secondary || "";
    captionLinks.innerHTML = (links || [])
      .map((link) => link.action
        ? `<button type="button" class="linkish" data-action="${link.action}">${link.label}</button>`
        : `<a href="${link.href}" target="_blank" rel="noopener noreferrer">${link.label}</a>`)
      .join("");
    captionLinks.querySelectorAll("[data-action]").forEach((btn) => {
      btn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (btn.dataset.action === "return-rack" && rack.inspectIndex >= 0) {
          rack.returnGarment(rack.garments[rack.inspectIndex].slot);
          updateBackLabel();
        }
      });
    });
    updateBackLabel();
  }

  function publishActive() {
    const merch = HOUSE_DATA.merch[state.merchIndex];
    const tape = HOUSE_DATA.tapes[state.tapeIndex];
    const person = HOUSE_DATA.circle[state.circleIndex];
    house.dataset.activeMerch = merch ? merch.id : "";
    house.dataset.activeTape = tape ? tape.id : "";
    house.dataset.activeCircle = person ? person.id : "";
    window.__HOUSE_ACTIVE__ = {
      merchId: merch ? merch.id : null,
      merchIndex: state.merchIndex,
      tapeId: tape ? tape.id : null,
      tapeIndex: state.tapeIndex,
      circleId: person ? person.id : null,
      circleIndex: state.circleIndex
    };
  }

  function updateBackLabel() {
    const inRoom = ["bwa-supply", "brasi-tapes", "the-ritual"].includes(state.scene);
    if (state.scene === "bwa-supply" && rack.inspectIndex >= 0) {
      backLink.textContent = "← Rack";
      backLink.setAttribute("href", "#bwa-supply");
    } else if (state.scene === "brasi-tapes" && crate.liftIndex >= 0) {
      backLink.textContent = "← Crate";
      backLink.setAttribute("href", "#brasi-tapes");
    } else if (inRoom) {
      backLink.textContent = "← Hallway";
      backLink.setAttribute("href", "#hallway");
    } else if (state.scene === "hallway") {
      backLink.textContent = "← Exterior";
      backLink.setAttribute("href", "#exterior");
    } else {
      backLink.textContent = "← Intro";
      backLink.setAttribute("href", "#tattoo");
    }
  }

  function updateChrome() {
    house.dataset.scene = state.scene;
    if (state.scene !== "hallway") {
      state.hallAnchor = null;
      applyHallFraming();
    }
    const inRoom = ["bwa-supply", "brasi-tapes", "the-ritual"].includes(state.scene);
    backLink.hidden = !(inRoom || state.scene === "hallway" || state.scene === "exterior");
    updateBackLabel();
    viewAllBtn.hidden = state.scene !== "bwa-supply";
    house.classList.toggle("ritual-wide", state.scene === "the-ritual" && state.mobile && Boolean(state.ritualHotspots && state.ritualHotspots.wideOnMobile));
    window.__HOUSE_SCENE__ = state.scene;
    window.__HOUSE_BUSY__ = state.busy;
    publishActive();
  }

  function clearLayers() {
    hotspotsEl.innerHTML = "";
    roomLayer.innerHTML = "";
    roomLayer.classList.remove("is-fading-in");
    rack.unmount();
    crate.unmount();
    hideCaption();
    closeDrawer();
    house.style.removeProperty("--ritual-pan");
    resetRitualMedia();
  }

  function closeDrawer() {
    drawer.hidden = true;
  }

  function openDrawer() {
    collectionGrid.innerHTML = HOUSE_DATA.merch.map((item, index) => `
      <button type="button" class="collection-card" data-merch="${item.id}" data-index="${index}">
        <img src="${item.image}" alt="">
        <span>${item.name}</span>
      </button>
    `).join("");
    drawer.hidden = false;
  }

  function clampBoxToStage(x, y, w, h) {
    const view = stage.getBoundingClientRect();
    // A doorway that is entirely off to one side must stay off-stage.
    // Pulling it inward would park it on top of a different door.
    if (state.scene === "hallway" && (x + w <= 1 || x >= view.width - 1)) {
      return { left: x, top: y, width: w, height: h };
    }
    const left = Math.max(0, Math.min(view.width - 44, x));
    const top = Math.max(0, Math.min(view.height - 44, y));
    const right = Math.max(left + 44, Math.min(view.width, x + w));
    const bottom = Math.max(top + 44, Math.min(view.height, y + h));
    return { left, top, width: right - left, height: bottom - top };
  }

  function applyBox(el, zone) {
    const rect = coverRect();
    const clamped = clampBoxToStage(
      rect.left + zone.x * rect.width,
      rect.top + zone.y * rect.height,
      Math.max(44, zone.w * rect.width),
      Math.max(44, zone.h * rect.height)
    );
    el.style.left = clamped.left + "px";
    el.style.top = clamped.top + "px";
    el.style.width = clamped.width + "px";
    el.style.height = clamped.height + "px";
  }

  async function revealSupplyMatched() {
    const plate = plateFor("bwa-supply");
    await engine.preloadImage(plate);
    await engine.setPlateBehindVideo(plate).catch(() => {});
    roomLayer.classList.add("is-held");
    try {
      await mountSupply();
    } catch (err) {
      roomLayer.classList.remove("is-held");
      throw err;
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    engine.holdLastFrame();
    engine._hideVideos();
    state.scene = "bwa-supply";
    updateChrome();
    // Drop the hold with transitions off so the already-painted rack appears
    // in the same frame as the room plate, instead of fading in afterward.
    roomLayer.classList.add("no-fade");
    roomLayer.classList.remove("is-held");
    void roomLayer.offsetWidth;
    requestAnimationFrame(() => roomLayer.classList.remove("no-fade"));
    setRoomHint("bwa-supply");
    history.pushState({ scene: "bwa-supply" }, "", "#bwa-supply");
    window.__HOUSE_READY__ = true;
    publishActive();
    preloadNextFor("bwa-supply");
  }

  async function settle(scene, { historyMode = "push", smooth = true, alreadyMounted = false, fadeMs = 420 } = {}) {
    state.scene = scene;
    updateChrome();
    if (!alreadyMounted) clearLayers();
    const plate = plateFor(scene);
    const idle = idleFor(scene);

    if (idle) {
      try {
        await engine.playIdle(idle, plate, { fadeMs: smooth ? fadeMs : 120 });
      } catch (_) {
        await engine.dissolveToPlate(plate, smooth ? fadeMs : 0);
      }
      if (scene === "the-ritual") {
        const live = [engine.vidA, engine.vidB].some((video) => (
          Number(video.style.opacity) > 0.8 && video.readyState >= 2 && !video.paused
        ));
        if (!live) {
          await engine.dissolveToPlate(plate, smooth ? fadeMs : 0);
        }
      }
    } else if (smooth) {
      await engine.dissolveToPlate(plate, fadeMs);
    } else {
      engine.holdLastFrame();
      engine._hideVideos();
      engine.showPlateImmediate(plate);
    }

    if (!alreadyMounted) {
      await mountSceneUI(scene);
    } else {
      // Reveal pre-mounted room layer smoothly if still hidden
      roomLayer.classList.remove("is-fading-in");
      setRoomHint(scene);
      publishActive();
    }

    if (historyMode === "push") history.pushState({ scene }, "", "#" + scene);
    else if (historyMode === "replace") history.replaceState({ scene }, "", "#" + scene);
    window.__HOUSE_READY__ = true;
    preloadNextFor(scene);
  }

  function setRoomHint(scene) {
    if (scene === "exterior") setHint("Open the door");
    if (scene === "hallway") setHint("Walk a doorway");
    if (scene === "bwa-supply") setHint("Slide to rearrange · pull to inspect");
    if (scene === "brasi-tapes") setHint("Pull a sleeve · drag to dig");
    if (scene === "the-ritual") {
      setHint(isTouchLike()
        ? (state.ritualHotspots && state.ritualHotspots.wideOnMobile ? "Drag and tap a station" : "Tap a station to step in")
        : "Click a station to step in");
    }
    if (scene === "tattoo") setHint("The house on the stomach");
  }

  async function mountSceneUI(scene) {
    if (scene === "exterior") mountExterior();
    if (scene === "hallway") mountHallway();
    if (scene === "bwa-supply") await mountSupply();
    if (scene === "brasi-tapes") mountTapes();
    if (scene === "the-ritual") mountRitual();
    setRoomHint(scene);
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
    if (state.hallAnchor == null) state.hallAnchor = defaultHallAnchor(stage.getBoundingClientRect());
    applyHallFraming();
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

  async function mountSupply() {
    await rack.mount(roomLayer, {
      geometry: state.rackGeometry,
      garments: HOUSE_DATA.merch,
      mobile: state.mobile,
      onSelect: (item, index) => {
        state.merchIndex = index;
        fadeHint();
        showCaption({
          eyebrow: "BWA Supply",
          title: item.name,
          secondary: item.color + " · " + item.note,
          links: [
            { href: item.shop || "https://kevingatesmerch.com/shop", label: "Shop" },
            { action: "return-rack", label: "Return to rack" }
          ]
        });
        publishActive();
      },
      onClear: () => hideCaption()
    });
  }

  function mountTapes() {
    crate.mount(roomLayer, {
      geometry: state.crateGeometry,
      tapes: HOUSE_DATA.tapes,
      mobile: state.mobile,
      onSelect: (tape) => {
        state.tapeIndex = HOUSE_DATA.tapes.findIndex((item) => item.id === tape.id);
        fadeHint();
        showCaption({
          eyebrow: tape.kind + " · " + tape.year,
          title: tape.title,
          secondary: tape.credit + " · " + tape.notes,
          links: [
            { href: tape.spotify, label: "Spotify" },
            { href: tape.youtube, label: "YouTube" }
          ]
        });
        publishActive();
      },
      onClear: () => hideCaption()
    });
  }

  function ritualMediaEls() {
    return [
      document.getElementById("plateBack"),
      document.getElementById("plateFront"),
      document.getElementById("vidA"),
      document.getElementById("vidB")
    ];
  }

  function resetRitualMedia() {
    ritualMediaEls().forEach((el) => {
      if (!el) return;
      el.style.width = "";
      el.style.height = "";
    });
  }

  function ritualLayout() {
    const view = stage.getBoundingClientRect();
    if (state.mobile && state.ritualHotspots.wideOnMobile) {
      const height = view.height;
      const width = height * (1280 / 720);
      const minPan = Math.min(0, view.width - width);
      state.ritualPan = Math.max(minPan, Math.min(0, state.ritualPan));
      return { width, height, left: state.ritualPan, top: 0, scale: height / 720 };
    }
    const rect = coverRect();
    return { width: rect.width, height: rect.height, left: rect.left, top: rect.top, scale: rect.scale };
  }

  function applyRitualPan() {
    const layout = ritualLayout();
    house.style.setProperty("--ritual-pan", layout.left + "px");
    const wide = state.mobile && state.ritualHotspots && state.ritualHotspots.wideOnMobile;
    ritualMediaEls().forEach((el) => {
      if (!el) return;
      if (wide) {
        el.style.width = layout.width + "px";
        el.style.height = layout.height + "px";
      } else {
        el.style.width = "";
        el.style.height = "";
      }
    });
    const useMobileCoords = state.mobile && !(state.ritualHotspots && state.ritualHotspots.wideOnMobile);
    stage.scrollLeft = 0;
    stage.scrollTop = 0;
    document.querySelectorAll("[data-circle]").forEach((btn) => {
      const person = state.ritualHotspots.people.find((p) => p.id === btn.dataset.circle);
      if (!person) return;
      const box = (useMobileCoords && person.mobile && person.mobile.bbox) ? person.mobile.bbox : person.bbox;
      const rawLeft = layout.left + box.x * layout.width;
      const rawTop = layout.top + box.y * layout.height;
      const rawW = box.w * layout.width;
      const rawH = box.h * layout.height;
      const pos = wide ? { left: rawLeft, top: rawTop, width: rawW, height: rawH } : clampBoxToStage(rawLeft, rawTop, rawW, rawH);
      btn.style.left = pos.left + "px";
      btn.style.top = pos.top + "px";
      btn.style.width = pos.width + "px";
      btn.style.height = pos.height + "px";
    });
  }

  function centerPerson(person) {
    if (!(state.mobile && state.ritualHotspots.wideOnMobile)) return;
    const view = stage.getBoundingClientRect();
    const layout = ritualLayout();
    const headX = layout.width * person.head.x;
    state.ritualPan = view.width / 2 - headX;
    applyRitualPan();
  }

  function stationCaption(hotspot) {
    return {
      eyebrow: hotspot.eyebrow || hotspot.station,
      title: hotspot.name,
      secondary: [hotspot.station, hotspot.story].filter(Boolean).join(" · "),
      links: hotspot.instagram
        ? [{ href: hotspot.instagram, label: "Instagram" }]
        : []
    };
  }

  function mountRitual() {
    const people = state.ritualHotspots.people;
    people.forEach((hotspot, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ritual-person";
      btn.dataset.circle = hotspot.id;
      btn.dataset.station = hotspot.id;
      btn.dataset.index = String(index);
      btn.setAttribute("aria-label", hotspot.name + ", " + hotspot.station);
      btn.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "touch" || state.mobile) return;
        previewStation(index);
      });
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        selectPerson(index);
      });
      hotspotsEl.appendChild(btn);
    });
    if (state.mobile && state.ritualHotspots && state.ritualHotspots.wideOnMobile) {
      const focusId = state.ritualHotspots.defaultFocus || "kevin-gates";
      const focus = people.find((p) => p.id === focusId) || people[0];
      const view = stage.getBoundingClientRect();
      const width = view.height * (1280 / 720);
      state.ritualPan = view.width / 2 - width * focus.head.x;
    } else {
      state.ritualPan = 0;
    }
    applyRitualPan();
    bindRitualPan();
  }

  let ritualPanBound = false;
  function bindRitualPan() {
    if (ritualPanBound) return;
    ritualPanBound = true;
    let startX = 0;
    let startPan = 0;
    let tracking = false;
    stage.addEventListener("pointerdown", function onDown(event) {
      if (!state.mobile || state.scene !== "the-ritual") return;
      if (event.target.closest(".ritual-person, .back-link, .bwa-mono, .caption, .room-menu")) return;
      tracking = true;
      startX = event.clientX;
      startPan = state.ritualPan;
    });
    window.addEventListener("pointermove", function onMove(event) {
      if (!tracking || state.scene !== "the-ritual") return;
      state.ritualPan = startPan + (event.clientX - startX);
      applyRitualPan();
      fadeHint();
    });
    window.addEventListener("pointerup", function onUp() {
      tracking = false;
    });
  }

  function previewStation(index) {
    const hotspot = state.ritualHotspots.people[index];
    if (!hotspot) return;
    state.hintDone = true;
    hint.hidden = true;
    showCaption(stationCaption(hotspot));
  }

  function selectPerson(index) {
    const hotspot = state.ritualHotspots.people[index];
    if (!hotspot) return;
    const circleIndex = HOUSE_DATA.circle.findIndex((item) => item.id === hotspot.id);
    state.circleIndex = circleIndex >= 0 ? circleIndex : index;
    state.hintDone = true;
    hint.hidden = true;
    centerPerson(hotspot);
    showCaption(stationCaption(hotspot));
    publishActive();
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
      setHint("The house on the stomach");
      const tattooClip = clip("cutscene-tattoo-to-exterior");
      if (tattooClip) {
        await engine.preload(tattooClip);
        await engine.playCutscene(tattooClip, { holdPlate: plateFor("tattoo") });
      } else {
        await new Promise((resolve) => setTimeout(resolve, 1400));
      }
      await settle("exterior", { historyMode: "replace", smooth: true });
    });
  }

  async function enterHallway() {
    if (state.busy || state.scene !== "exterior") return;
    await withNav(async () => {
      setHint("");
      clearLayers();
      const arrival = clip("cutscene-arrival-to-hub");
      if (arrival) {
        await engine.playCutscene(arrival, { holdPlate: plateFor("exterior") });
      }
      await settle("hallway", { smooth: true });
    });
  }

  async function enterRoom(id) {
    if (state.busy || state.scene !== "hallway") return;
    await withNav(async () => {
      setHint("");
      clearLayers();
      const cutName = {
        "bwa-supply": "cutscene-hub-to-bwa-supply",
        "brasi-tapes": "cutscene-hub-to-brasi-tapes",
        "the-ritual": "cutscene-hub-to-the-ritual"
      }[id];
      const src = clip(cutName);

      if (src && id === "the-ritual") {
        // Walk down the hallway past THE RITUAL plaque and dissolve into the live Pass 6 Ritual room at the doorway
        // (never showing the old Pass 1 empty gym at the end of the original clip).
        await engine.playCutscene(src, {
          holdPlate: plateFor("hallway"),
          stopAtSec: 1.68
        });
        await settle(id, { smooth: true, fadeMs: 560 });
        return;
      }

      if (src && id === "bwa-supply") {
        // The BWA walk-in passes the open BWA Supply doorway on the left, then
        // continues toward the BRASI TAPES door before turning back into BWA.
        // Stop while the open BWA doorway is still the door in view, and dissolve
        // into the BWA Supply rack room from there.
        let preMounted = false;
        let mountPromise = null;
        await engine.playCutscene(src, {
          holdPlate: plateFor("hallway"),
          stopAtSec: 0.78,
          nearEndLeadSec: 0.28,
          onNearEnd: () => {
            if (preMounted) return;
            preMounted = true;
            roomLayer.classList.add("is-fading-in");
            engine.setPlateBehindVideo(plateFor(id)).catch(() => {});
            mountPromise = mountSupply().then(() => {
              requestAnimationFrame(() => {
                roomLayer.classList.remove("is-fading-in");
              });
            });
          }
        });
        if (mountPromise) await mountPromise;
        await settle(id, { smooth: true, alreadyMounted: preMounted, fadeMs: 520 });
        return;
      }

      if (src && id === "brasi-tapes") {
        // Pre-mount rack/crate silently before the final frames of the walk-in clip and fade in smoothly: zero pop-in!
        let preMounted = false;
        let mountPromise = null;
        await engine.playCutscene(src, {
          holdPlate: plateFor("hallway"),
          nearEndLeadSec: 0.55,
          onNearEnd: () => {
            if (preMounted) return;
            preMounted = true;
            roomLayer.classList.add("is-fading-in");
            engine.setPlateBehindVideo(plateFor(id)).catch(() => {});
            mountPromise = (id === "bwa-supply" ? mountSupply() : Promise.resolve(mountTapes())).then(() => {
              // Trigger fade-in over the final frames of the walk-in clip
              requestAnimationFrame(() => {
                roomLayer.classList.remove("is-fading-in");
              });
            });
          }
        });
        if (mountPromise) await mountPromise;
        await settle(id, { smooth: true, alreadyMounted: preMounted, fadeMs: 420 });
        return;
      }

      if (state.mobile && id === "bwa-supply") {
        // Phones and tablets have no BWA walk-in clip. A crossfade left the
        // hallway (and the BRASI TAPES door) ghosted over the rack room while
        // the garments were still unmounted. Hold the hallway fully opaque,
        // decode the rack plate underneath and mount the garments hidden, then
        // swap in one frame: no black frame and no double image.
        await revealSupplyMatched();
        return;
      }

      // Mobile / fallback smooth crossfade directly to destination room
      await settle(id, { smooth: true, fadeMs: 420 });
    });
  }

  async function goTo(scene, { fromHistory = false } = {}) {
    if (scene === "walkthrough") {
      window.location.href = "walkthrough/index.html";
      return;
    }
    if (state.busy) return;
    if (scene === state.scene) return;
    hideCaption();
    if (roomMenu.open) roomMenu.close();

    if (scene === "hallway" && state.scene === "exterior") {
      await enterHallway();
      return;
    }
    if (["bwa-supply", "brasi-tapes", "the-ritual"].includes(scene) && state.scene === "hallway") {
      await enterRoom(scene);
      return;
    }

    await withNav(async () => {
      setHint("");
      clearLayers();
      await settle(scene, { historyMode: fromHistory ? "none" : "push", smooth: true, fadeMs: 380 });
    });
  }

  async function goBack() {
    if (!drawer.hidden) {
      closeDrawer();
      return;
    }
    if (state.scene === "bwa-supply" && rack.inspectIndex >= 0) {
      rack.returnGarment(rack.garments[rack.inspectIndex].slot);
      updateBackLabel();
      return;
    }
    if (state.scene === "brasi-tapes" && crate.liftIndex >= 0) {
      crate.close();
      updateBackLabel();
      return;
    }
    if (!caption.hidden && state.scene === "the-ritual") {
      hideCaption();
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
    if (state.scene === "exterior") await goTo("tattoo");
  }


  function bindHallPan() {
    let startX = 0;
    let startAnchor = 0.5;
    let tracking = false;
    let moved = false;
    stage.addEventListener("pointerdown", (event) => {
      if (state.scene !== "hallway" || state.busy) return;
      if (event.target.closest(".back-link, .bwa-mono, .caption, .room-menu, .view-all")) return;
      const m = hallwayMetrics();
      if (m.overflow <= 8) return;
      tracking = true;
      moved = false;
      startX = event.clientX;
      startAnchor = hallAnchor();
    });
    window.addEventListener("pointermove", (event) => {
      if (!tracking || state.scene !== "hallway") return;
      const dx = event.clientX - startX;
      if (!moved && Math.abs(dx) < 8) return;
      moved = true;
      state.hallDragged = true;
      const m = hallwayMetrics();
      if (m.overflow <= 1) return;
      state.hallAnchor = Math.max(0, Math.min(1, startAnchor - dx / m.overflow));
      applyHallFraming();
      placeHallwayHotspots();
      fadeHint();
    });
    window.addEventListener("pointerup", () => {
      tracking = false;
      if (moved) {
        setTimeout(() => { state.hallDragged = false; }, 0);
      }
    });
    window.addEventListener("pointercancel", () => { tracking = false; state.hallDragged = false; });
    hotspotsEl.addEventListener("click", (event) => {
      if (!state.hallDragged) return;
      event.preventDefault();
      event.stopPropagation();
      state.hallDragged = false;
    }, true);
  }

  function bindChrome() {
    backLink.addEventListener("click", (event) => {
      event.preventDefault();
      goBack();
    });
    menuBtn.addEventListener("click", () => roomMenu.showModal());
    menuClose.addEventListener("click", () => roomMenu.close());
    roomMenu.addEventListener("click", (event) => {
      const go = event.target.dataset && event.target.dataset.go;
      if (go) {
        roomMenu.close();
        goTo(go);
      }
    });
    viewAllBtn.addEventListener("click", () => openDrawer());
    drawerClose.addEventListener("click", closeDrawer);
    collectionGrid.addEventListener("click", (event) => {
      const card = event.target.closest("[data-index]");
      if (!card) return;
      closeDrawer();
      rack.inspect(Number(card.dataset.index));
    });
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (roomMenu.open) roomMenu.close();
        else goBack();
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
        const nextPlate = plateFor(state.scene === "tattoo" ? "tattoo" : state.scene);
        const nextIdle = idleFor(state.scene);
        if (nextIdle) engine.playIdle(nextIdle, nextPlate);
        else engine.dissolveToPlate(nextPlate, 200);
      }
      if (state.scene === "hallway") state.hallAnchor = null;
      if (["exterior", "hallway", "bwa-supply", "brasi-tapes", "the-ritual"].includes(state.scene)) {
        clearLayers();
        mountSceneUI(state.scene);
      }
    });
    stage.addEventListener("pointerdown", () => fadeHint(), { once: false });
  }

  async function boot() {
    state.mobile = isMobileViewport();
    const [manifest, rackGeometry, crateGeometry, ritualHotspots] = await Promise.all([
      fetch("assets/asset-manifest.json").then((r) => r.json()),
      fetch("assets/bwa-rack-geometry.json").then((r) => r.json()),
      fetch("assets/crate-geometry.json").then((r) => r.json()),
      fetch("assets/ritual-hotspots.json").then((r) => r.json())
    ]);
    state.manifest = manifest;
    state.rackGeometry = rackGeometry;
    state.crateGeometry = crateGeometry;
    state.ritualHotspots = ritualHotspots;
    bindChrome();
    bindHallPan();

    const params = new URLSearchParams(location.search);
    const requested = params.get("scene") || (location.hash ? location.hash.slice(1) : "");
    const valid = ["tattoo", "exterior", "hallway", "bwa-supply", "brasi-tapes", "the-ritual"];

    engine.showPlateImmediate(plateFor("tattoo"));
    [
      plateFor("tattoo"),
      plateFor("exterior"),
      plateFor("hallway"),
      "assets/bwa-rack-room.jpg",
      "assets/brasi-crate-room.jpg",
      plateFor("the-ritual")
    ].forEach((src) => engine.preloadImage(src));

    if (requested && valid.includes(requested) && requested !== "tattoo") {
      await withNav(async () => {
        await settle(requested, { historyMode: "replace", smooth: false });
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
    rack,
    crate,
    selectPerson
  };

  boot().catch((error) => {
    console.error(error);
    window.__HOUSE_ERROR__ = String(error);
  });
})();
