/* Perspective wooden vinyl crate lift for Brasi Tapes. */
(function (global) {
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smootherstep(t) {
    t = clamp(t, 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
  }
  function dualSmootherstep(t) {
    return smootherstep(smootherstep(t));
  }

  function adj(m) {
    return [
      m[4] * m[8] - m[5] * m[7],
      m[2] * m[7] - m[1] * m[8],
      m[1] * m[5] - m[2] * m[4],
      m[5] * m[6] - m[3] * m[8],
      m[0] * m[8] - m[2] * m[6],
      m[2] * m[3] - m[0] * m[5],
      m[3] * m[7] - m[4] * m[6],
      m[1] * m[6] - m[0] * m[7],
      m[0] * m[4] - m[1] * m[3]
    ];
  }

  function multmm(a, b) {
    const c = [];
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        let sum = 0;
        for (let k = 0; k < 3; k += 1) sum += a[3 * i + k] * b[3 * k + j];
        c[3 * i + j] = sum;
      }
    }
    return c;
  }

  function multmv(m, v) {
    return [
      m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
      m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
      m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
    ];
  }

  function basisToPoints(x1, y1, x2, y2, x3, y3, x4, y4) {
    const m = [x1, x2, x3, y1, y2, y3, 1, 1, 1];
    const v = multmv(adj(m), [x4, y4, 1]);
    return multmm(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]);
  }

  function general2DProjection(w, h, corners) {
    const s = basisToPoints(0, 0, w, 0, 0, h, w, h);
    const d = basisToPoints(
      corners[0][0], corners[0][1],
      corners[1][0], corners[1][1],
      corners[3][0], corners[3][1],
      corners[2][0], corners[2][1]
    );
    const t = multmm(d, adj(s));
    for (let i = 0; i < 9; i += 1) t[i] /= t[8];
    return [
      t[0], t[3], 0, t[6],
      t[1], t[4], 0, t[7],
      0, 0, 1, 0,
      t[2], t[5], 0, t[8]
    ];
  }

  function matrix3d(m) {
    return "matrix3d(" + m.map((n) => Number(n.toFixed(6))).join(",") + ")";
  }

  class BrasiCrate {
    constructor() {
      this.mounted = false;
    }

    mount(root, options) {
      this.unmount();
      this.root = root;
      this.geometry = options.geometry;
      this.tapes = options.tapes;
      this.mobile = !!options.mobile;
      this.onSelect = options.onSelect || function () {};
      this.onClear = options.onClear || function () {};
      this.offset = 0;
      this.liftIndex = -1;
      this.liftT = 0;
      this.liftTarget = 0;
      this.handoffFrom = -1;
      this.pointer = null;
      this.running = true;

      this.stage = document.createElement("div");
      this.stage.className = "crate-stage";
      this.stage.id = "tapeCrate";
      root.appendChild(this.stage);

      this.slotCount = this.mobile ? 3 : 5;
      this.slotEls = [];
      for (let i = 0; i < this.slotCount; i += 1) {
        const slot = document.createElement("div");
        slot.className = "shop-slot";
        slot.dataset.slot = String(i);
        const bin = document.createElement("div");
        bin.className = "shop-bin";
        const cover = document.createElement("button");
        cover.type = "button";
        cover.className = "shop-cover";
        const img = document.createElement("img");
        img.alt = "";
        img.draggable = false;
        cover.appendChild(img);
        slot.appendChild(bin);
        slot.appendChild(cover);
        this.stage.appendChild(slot);
        this.slotEls.push({ slot, bin, cover, img });
      }

      this.edge = document.createElement("img");
      this.edge.className = "shop-edge";
      this.edge.src = this.geometry.plate;
      this.edge.alt = "";
      this.edge.style.clipPath = this.geometry.frontLipClipPath;
      this.stage.appendChild(this.edge);

      this.bind();
      this.resize();
      this.mounted = true;
      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);
      this.publish();
    }

    unmount() {
      this.running = false;
      this.mounted = false;
      if (this.stage && this.stage.parentNode) this.stage.parentNode.removeChild(this.stage);
      this.stage = null;
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("pointermove", this._onMove);
      window.removeEventListener("pointerup", this._onUp);
      window.removeEventListener("pointercancel", this._onUp);
    }

    plateMap() {
      const view = this.root.getBoundingClientRect();
      const plateW = this.geometry.width;
      const plateH = this.geometry.height;
      const scale = Math.max(view.width / plateW, view.height / plateH);
      return {
        scale,
        left: (view.width - plateW * scale) / 2,
        top: (view.height - plateH * scale) / 2,
        view
      };
    }

    slotCorners(slotIndex) {
      const map = this.plateMap();
      if (this.mobile) {
        const source = this.geometry.desktopSlotCorners[this.geometry.mobileSlotIndices[slotIndex]];
        const xs = source.map((pt) => pt[0]);
        const ys = source.map((pt) => pt[1]);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const gap = 8;
        const slotW = (map.view.width - gap * 4) / 3;
        const slotH = Math.max(148, slotW * 1.18);
        const left = gap + slotIndex * (slotW + gap);
        const lipY = map.top + 614 * map.scale;
        const top = lipY - slotH + 22;
        return source.map(([x, y]) => [
          left + ((x - minX) / (maxX - minX)) * slotW,
          top + ((y - minY) / (maxY - minY)) * slotH
        ]);
      }
      return this.geometry.desktopSlotCorners[slotIndex].map(([x, y]) => [
        map.left + x * map.scale,
        map.top + y * map.scale
      ]);
    }

    tapeAt(slotIndex) {
      const len = this.tapes.length;
      const idx = ((this.offset + slotIndex) % len + len) % len;
      return this.tapes[idx];
    }

    resize() {
      if (!this.stage) return;
      const map = this.plateMap();
      this.edge.style.left = map.left + "px";
      this.edge.style.top = map.top + "px";
      this.edge.style.width = this.geometry.width * map.scale + "px";
      this.edge.style.height = this.geometry.height * map.scale + "px";
      this.paintSlots();
    }

    coverSize() {
      return Math.min(this.root.clientWidth, this.root.clientHeight) * (this.mobile ? 0.62 : 0.42);
    }

    openPose() {
      const size = this.coverSize();
      const view = this.root.getBoundingClientRect();
      const left = (view.width - size) / 2;
      const top = (view.height - size) / 2 - 12;
      return [
        [left, top],
        [left + size, top],
        [left + size, top + size],
        [left, top + size]
      ];
    }

    mixCorners(a, b, t) {
      return a.map((pt, i) => [lerp(pt[0], b[i][0], t), lerp(pt[1], b[i][1], t)]);
    }

    applyQuad(el, corners, size) {
      const m = general2DProjection(size, size, corners);
      el.style.width = size + "px";
      el.style.height = size + "px";
      el.style.transform = matrix3d(m);
    }

    paintSlots() {
      const size = 240;
      this.slotEls.forEach((entry, slotIndex) => {
        const tape = this.tapeAt(slotIndex);
        entry.img.src = tape.cover;
        entry.cover.dataset.tape = tape.id;
        entry.cover.dataset.slot = String(slotIndex);
        entry.cover.setAttribute("aria-label", tape.title + ", " + tape.year);
        const rest = this.slotCorners(slotIndex);
        let corners = rest;
        let z = 10 + slotIndex;
        const lifted = this.liftIndex === slotIndex;
        const handing = this.handoffFrom === slotIndex;
        if (lifted || handing) {
          const openT = dualSmootherstep(this.liftT);
          corners = lifted
            ? this.mixCorners(rest, this.openPose(), openT)
            : this.mixCorners(this.openPose(), rest, openT);
          z = 40;
          entry.cover.classList.toggle("is-lifted", this.liftT > 0.08 && this.liftT < 0.98);
          entry.cover.classList.toggle("is-open", lifted && this.liftT >= 0.98);
        } else {
          entry.cover.classList.remove("is-lifted", "is-open");
        }
        this.applyQuad(entry.slot, corners, size);
        entry.bin.style.width = "100%";
        entry.bin.style.height = "100%";
        entry.cover.style.width = "100%";
        entry.cover.style.height = "100%";
        entry.slot.style.zIndex = String(z);
        entry.cover.style.zIndex = String(z + 1);
      });
    }

    bind() {
      this._onResize = () => this.resize();
      this._onMove = (event) => this.onMove(event);
      this._onUp = (event) => this.onUp(event);
      window.addEventListener("resize", this._onResize);
      this.stage.addEventListener("pointerdown", (event) => this.onDown(event));
      window.addEventListener("pointermove", this._onMove);
      window.addEventListener("pointerup", this._onUp);
      window.addEventListener("pointercancel", this._onUp);
    }

    slotFromEvent(event) {
      const cover = event.target.closest(".shop-cover");
      if (!cover) return -1;
      return Number(cover.dataset.slot);
    }

    onDown(event) {
      if (event.button && event.button !== 0) return;
      this.pointer = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        slot: this.slotFromEvent(event),
        mode: null
      };
    }

    onMove(event) {
      if (!this.pointer || event.pointerId !== this.pointer.id) return;
      const dx = event.clientX - this.pointer.x;
      const dy = event.clientY - this.pointer.y;
      if (!this.pointer.mode) {
        if (dy < -34 && Math.abs(dy) > Math.abs(dx) && this.pointer.slot >= 0) {
          this.pointer.mode = "lift";
          this.lift(this.pointer.slot);
        } else if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
          this.pointer.mode = "browse";
        }
      }
    }

    onUp(event) {
      if (!this.pointer || (event.pointerId != null && event.pointerId !== this.pointer.id)) return;
      const dx = event.clientX - this.pointer.x;
      const dy = event.clientY - this.pointer.y;
      const slot = this.pointer.slot;
      const mode = this.pointer.mode;
      this.pointer = null;
      if (mode === "browse" || (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) && this.liftIndex < 0)) {
        this.browse(dx < 0 ? 1 : -1);
        return;
      }
      if (!mode && slot >= 0 && Math.hypot(dx, dy) < 10) {
        this.lift(slot);
      }
    }

    lift(slotIndex) {
      if (this.liftIndex === slotIndex && this.liftTarget === 1) return;
      if (this.liftIndex >= 0 && this.liftIndex !== slotIndex) {
        this.handoffFrom = this.liftIndex;
        this.liftT = 0;
      } else if (this.liftIndex < 0) {
        this.liftT = 0;
      }
      this.liftIndex = slotIndex;
      this.liftTarget = 1;
      const tape = this.tapeAt(slotIndex);
      this.onSelect(tape, slotIndex);
      this.publish();
    }

    close() {
      if (this.liftIndex < 0) return;
      this.liftTarget = 0;
      this.onClear();
    }

    browse(delta) {
      if (this.liftIndex >= 0) this.close();
      this.offset = (this.offset + delta + this.tapes.length * 8) % this.tapes.length;
      this.paintSlots();
      this.publish();
    }

    loop() {
      if (!this.running) return;
      if (this.liftIndex >= 0 || this.handoffFrom >= 0) {
        const speed = 0.045;
        if (this.liftT < this.liftTarget) this.liftT = Math.min(this.liftTarget, this.liftT + speed);
        if (this.liftT > this.liftTarget) this.liftT = Math.max(this.liftTarget, this.liftT - speed);
        if (this.liftTarget === 0 && this.liftT <= 0.001) {
          this.liftIndex = -1;
          this.handoffFrom = -1;
          this.liftT = 0;
        }
        if (this.liftTarget === 1 && this.liftT >= 0.999) {
          this.handoffFrom = -1;
          this.liftT = 1;
        }
        this.paintSlots();
        this.publish();
      }
      requestAnimationFrame(this.loop);
    }

    publish() {
      const tape = this.liftIndex >= 0 ? this.tapeAt(this.liftIndex) : this.tapeAt(0);
      window.__CRATE_STATE__ = {
        offset: this.offset,
        liftIndex: this.liftIndex,
        liftT: this.liftT,
        handoffFrom: this.handoffFrom,
        tapeId: tape ? tape.id : null,
        visible: this.slotEls ? this.slotEls.map((_, i) => this.tapeAt(i).id) : []
      };
    }

    getState() {
      this.publish();
      return window.__CRATE_STATE__;
    }
  }

  global.BrasiCrate = BrasiCrate;
})(window);
