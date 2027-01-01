/* WebGL2 cloth-mesh wooden-hanger rack for BWA Supply. */
(function (global) {
  const DT = 1 / 120;
  const REST_YAW = -0.69;
  const COLS = 11;
  const ROWS = 15;
  const SLIDE_PX = 15;
  const PULL_PX = 18;
  const TAP_MOUSE = 7;
  const TAP_TOUCH = 12;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smootherstep(t) {
    t = clamp(t, 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh) || "shader compile failed");
    }
    return sh;
  }

  function program(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || "program link failed");
    }
    return p;
  }

  const VS = `#version 300 es
    in vec2 aPos;
    in vec2 aUv;
    uniform vec2 uView;
    out vec2 vUv;
    void main() {
      vec2 clip = vec2((aPos.x / uView.x) * 2.0 - 1.0, 1.0 - (aPos.y / uView.y) * 2.0);
      gl_Position = vec4(clip, 0.0, 1.0);
      vUv = aUv;
    }
  `;

  const FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uTex;
    uniform float uBack;
    uniform vec3 uBackColor;
    uniform float uDim;
    uniform float uWarm;
    out vec4 outColor;
    void main() {
      vec4 tex = texture(uTex, vUv);
      if (tex.a < 0.04) discard;
      vec3 rgb = tex.rgb;
      if (uBack > 0.5) {
        float luma = dot(rgb, vec3(0.299, 0.587, 0.114));
        float hanger = step(0.18, vUv.y) * 0.0 + (1.0 - step(0.20, vUv.y));
        vec3 cloth = uBackColor * (0.55 + luma * 0.55);
        rgb = mix(cloth, rgb, hanger);
      }
      rgb *= vec3(1.06, 0.98, 0.88) * uWarm;
      rgb *= uDim;
      outColor = vec4(rgb, tex.a);
    }
  `;

  const INSPECT_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uTex;
    uniform float uBack;
    uniform vec3 uBackColor;
    uniform float uDim;
    uniform float uWarm;
    uniform vec2 uTilt;
    uniform float uTime;
    out vec4 outColor;
    void main() {
      vec4 tex = texture(uTex, vUv);
      if (tex.a < 0.04) discard;
      vec3 rgb = tex.rgb;
      if (uBack > 0.5) {
        float luma = dot(rgb, vec3(0.299, 0.587, 0.114));
        float hanger = 1.0 - step(0.20, vUv.y);
        vec3 cloth = uBackColor * (0.55 + luma * 0.55);
        rgb = mix(cloth, rgb, hanger);
      }
      // Warm overhead parlor key light matching the Louisiana manor sconce & window light
      vec2 keyPos = vec2(0.48 + uTilt.x * 0.22, 0.08 + uTilt.y * 0.10);
      float distKey = length((vUv - keyPos) * vec2(0.85, 1.18));
      float keyLight = 0.84 + 0.32 * exp(-distKey * distKey * 1.9);

      // Cylindrical torso/sleeve volume & subtle cloth-drape shading
      float cx = (vUv.x - 0.5) * 2.0;
      float drapeWave = sin(vUv.x * 19.0 + uTilt.x * 2.8 + uTime * 0.9) * 0.028 * smoothstep(0.18, 0.85, vUv.y);
      float cylNormal = sqrt(max(0.08, 1.0 - cx * cx * 0.52));
      float lightDirX = clamp(cx * (0.18 + uTilt.x * 0.55), -0.35, 0.35);

      // Grazing warm rim highlight along shoulders and sleeves
      float edgeDist = abs(cx);
      float rim = pow(clamp((edgeDist - 0.48) / 0.52, 0.0, 1.0), 2.1) * (1.0 - vUv.y * 0.45) * 0.22;

      // Subtle anisotropic cotton/fleece specular sheen
      float specPos = 0.46 + uTilt.x * 0.36;
      float spec = exp(-pow((vUv.x - specPos) * 3.8, 2.0)) * exp(-pow((vUv.y - 0.30) * 2.9, 2.0)) * 0.10;

      // Soft bottom hem ambient occlusion
      float hemAO = 1.0 - smoothstep(0.76, 1.0, vUv.y) * 0.13;

      vec3 warmKey = vec3(1.05, 0.98, 0.89) * uWarm;
      vec3 rimTint = vec3(1.08, 0.94, 0.74);
      vec3 lit = rgb * warmKey * (keyLight * (0.86 + 0.18 * cylNormal + drapeWave - lightDirX * 0.18)) * hemAO * uDim;
      lit += rimTint * rim * (0.35 + dot(rgb, vec3(0.33))) + vec3(1.0, 0.96, 0.90) * spec;

      outColor = vec4(clamp(lit, 0.0, 1.0), tex.a);
    }
  `;

  const SHADOW_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uTex;
    uniform float uAlpha;
    out vec4 outColor;
    void main() {
      float a = texture(uTex, vUv).a;
      if (a < 0.04) discard;
      outColor = vec4(0.015, 0.01, 0.006, a * uAlpha);
    }
  `;

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("image failed: " + src));
      img.src = src;
    });
  }

  function makeTexture(gl, img) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    return tex;
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  class ClothGarment {
    constructor(item, index, slot) {
      this.item = item;
      this.index = index;
      this.slot = index;
      this.hookX = slot[0];
      this.hookY = slot[1];
      this.height = slot[2];
      this.targetHookX = slot[0];
      this.yaw = REST_YAW;
      this.targetYaw = REST_YAW;
      this.inspect = 0;
      this.targetInspect = 0;
      this.lift = 0;
      this.twist = 0;
      this.vx = 0;
      this.phase = index * 1.73;
      this.swing = 0;
      this.swingVel = 0;
      this.prevHookX = slot[0];
      this.points = [];
      this.prev = [];
      for (let r = 0; r < ROWS; r += 1) {
        for (let c = 0; c < COLS; c += 1) {
          this.points.push({ x: 0, y: 0, z: 0 });
          this.prev.push({ x: 0, y: 0, z: 0 });
        }
      }
    }
  }

  class BwaRack {
    constructor() {
      this.mounted = false;
    }

    async mount(root, options) {
      this.unmount();
      this.root = root;
      this.geometry = options.geometry;
      this.items = options.garments;
      this.onSelect = options.onSelect || function () {};
      this.onClear = options.onClear || function () {};
      this.mobile = !!options.mobile;
      this.viewW = 1;
      this.viewH = 1;
      this.accum = 0;
      this.last = performance.now();
      this.running = true;
      this.inspectIndex = -1;
      this.slideIndex = -1;
      this.carry = null;
      this.pointer = null;
      this.hinted = false;

      this.wrap = document.createElement("div");
      this.wrap.className = "rack-hit";
      this.wrap.id = "merchRack";
      this.canvas = document.createElement("canvas");
      this.canvas.className = "rack-canvas";
      this.front = document.createElement("canvas");
      this.front.className = "rack-canvas-front";
      this.marker = document.createElement("div");
      this.marker.className = "rack-marker";
      this.marker.hidden = true;
      this.wrap.appendChild(this.canvas);
      this.wrap.appendChild(this.front);
      this.wrap.appendChild(this.marker);
      root.appendChild(this.wrap);

      this.gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
      this.glFront = this.front.getContext("webgl2", { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
      if (!this.gl || !this.glFront) throw new Error("WebGL2 unavailable");

      this.prog = program(this.gl, VS, FS);
      this.progFront = program(this.glFront, VS, INSPECT_FS);
      this.shadowProgFront = program(this.glFront, VS, SHADOW_FS);
      this.hoverTiltX = 0;
      this.hoverTiltY = 0;
      this.targetTiltX = 0;
      this.targetTiltY = 0;
      this.buffers = this.makeBuffers(this.gl);
      this.buffersFront = this.makeBuffers(this.glFront);

      const images = await Promise.all(this.items.map((item) => loadImage(item.image)));
      this.textures = images.map((img) => makeTexture(this.gl, img));
      this.texturesFront = images.map((img) => makeTexture(this.glFront, img));

      this.garments = this.items.map((item, i) => new ClothGarment(item, i, this.geometry.slots[i]));
      this.order = this.garments.map((_, i) => i);
      this.resize();
      this.seedCloth();
      this.bind();
      this.mounted = true;
      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);
      this.publish();
    }

    makeBuffers(gl) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const pos = gl.createBuffer();
      const uv = gl.createBuffer();
      const idx = gl.createBuffer();
      const uvs = [];
      const indices = [];
      for (let r = 0; r < ROWS; r += 1) {
        for (let c = 0; c < COLS; c += 1) {
          uvs.push(c / (COLS - 1), r / (ROWS - 1));
        }
      }
      for (let r = 0; r < ROWS - 1; r += 1) {
        for (let c = 0; c < COLS - 1; c += 1) {
          const i = r * COLS + c;
          indices.push(i, i + 1, i + COLS, i + 1, i + COLS + 1, i + COLS);
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, uv);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
      return { vao, pos, uv, idx, count: indices.length };
    }

    unmount() {
      this.running = false;
      this.mounted = false;
      document.getElementById("house").classList.remove("is-inspecting");
      if (this.wrap && this.wrap.parentNode) this.wrap.parentNode.removeChild(this.wrap);
      this.wrap = null;
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("pointermove", this._onMove);
      window.removeEventListener("pointerup", this._onUp);
      window.removeEventListener("pointercancel", this._onUp);
    }

    plateMap() {
      const view = this.root.getBoundingClientRect();
      const plateW = this.geometry.width;
      const plateH = this.geometry.height;
      if (this.mobile && this.geometry.mobileCrop) {
        const crop = this.geometry.mobileCrop;
        const scale = Math.max(view.width / crop.width, view.height / plateH);
        const width = crop.width * scale;
        const height = plateH * scale;
        return {
          scale,
          left: (view.width - width) / 2 - crop.left * scale,
          top: (view.height - height) / 2,
          view
        };
      }
      const scale = Math.max(view.width / plateW, view.height / plateH);
      const width = plateW * scale;
      const height = plateH * scale;
      return {
        scale,
        left: (view.width - width) / 2,
        top: (view.height - height) / 2,
        view
      };
    }

    toScreen(x, y) {
      const map = this.plateMap();
      return { x: map.left + x * map.scale, y: map.top + y * map.scale, scale: map.scale };
    }

    toPlate(sx, sy) {
      const map = this.plateMap();
      return { x: (sx - map.left) / map.scale, y: (sy - map.top) / map.scale };
    }

    resize() {
      const view = this.root.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.viewW = view.width;
      this.viewH = view.height;
      [this.canvas, this.front].forEach((canvas) => {
        canvas.width = Math.max(1, Math.round(view.width * dpr));
        canvas.height = Math.max(1, Math.round(view.height * dpr));
      });
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this.glFront.viewport(0, 0, this.front.width, this.front.height);
    }

    seedCloth() {
      this.garments.forEach((g) => this.layoutRest(g, true));
    }

    restPoint(g, c, r) {
      const u = c / (COLS - 1);
      const v = r / (ROWS - 1);
      const width = g.height * 0.58;
      const inspect = smootherstep(g.inspect);
      const yaw = lerp(g.yaw, g.twist, inspect);
      const localX = (u - 0.5) * width;
      const localY = v * g.height;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      // Wooden hanger and shoulders stay rigid. Fabric below the shoulders sways,
      // matching the Benny boutique cloth: ambient drift plus swing from rail motion.
      const f = smootherstep((v - 0.17) / 0.83);
      const sleeve = (u < 0.18 || u > 0.82) ? 1.15 : 1;
      const t = this.time || 0;
      const ambient = Math.sin(t * 1.25 + (g.phase || 0) - v * 1.8) * 0.0045
        + Math.sin(t * 0.73 + (g.phase || 0) * 1.3 + u * 3) * 0.0025;
      const ox = f * f * ((g.swing || 0) * sleeve + ambient) * width;
      const oz = f * Math.sin(t * 1.1 + (g.phase || 0) + u * 4) * 0.006 * width;
      let x = g.hookX + localX * cos + ox;
      let y = g.hookY + localY - g.lift * 18 - Math.abs(ox) * 0.025 * f;
      const z = localX * sin + oz;
      const swing = (g.swing || 0) * 0.22 * (1 - inspect);
      if (swing) {
        const dx = x - g.hookX;
        const dy = y - g.hookY;
        x = g.hookX + dx * Math.cos(swing) + dy * Math.sin(swing);
        y = g.hookY + dy * Math.cos(swing) - dx * Math.sin(swing);
      }
      const screen = this.toScreen(x, y);
      const hookScreen = this.toScreen(g.hookX, g.hookY);
      // Hero size matches the Benny boutique inspect: 72% of the view height on
      // wide screens, 62% on phones and portrait tablets.
      const portrait = this.mobile || this.viewH > this.viewW;
      const inspectH = this.viewH * (portrait ? 0.48 : 0.72);
      const inspectScale = inspectH / (g.height * this.plateMap().scale);
      const cx = this.viewW * (portrait ? 0.5 : 0.54);
      const cy = this.viewH * (portrait ? 0.10 : 0.12);
      return {
        x: lerp(screen.x, cx + (screen.x - hookScreen.x) * inspectScale, inspect),
        y: lerp(screen.y, cy + (screen.y - hookScreen.y) * inspectScale, inspect),
        z
      };
    }

    layoutRest(g, snap) {
      for (let r = 0; r < ROWS; r += 1) {
        for (let c = 0; c < COLS; c += 1) {
          const i = r * COLS + c;
          const p = this.restPoint(g, c, r);
          if (snap) {
            g.points[i].x = p.x;
            g.points[i].y = p.y;
            g.points[i].z = p.z;
            g.prev[i].x = p.x;
            g.prev[i].y = p.y;
            g.prev[i].z = p.z;
          }
        }
      }
    }

    bind() {
      this._onResize = () => this.resize();
      this._onMove = (event) => this.onMove(event);
      this._onUp = (event) => this.onUp(event);
      window.addEventListener("resize", this._onResize);
      this.wrap.addEventListener("pointerdown", (event) => this.onDown(event));
      window.addEventListener("pointermove", this._onMove);
      window.addEventListener("pointerup", this._onUp);
      window.addEventListener("pointercancel", this._onUp);
    }

    hitGarment(sx, sy) {
      let best = -1;
      let bestZ = -Infinity;
      this.garments.forEach((g, index) => {
        if (this.inspectIndex >= 0 && index !== this.inspectIndex) return;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        g.points.forEach((p) => {
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x);
          maxY = Math.max(maxY, p.y);
        });
        if (sx >= minX - 4 && sx <= maxX + 4 && sy >= minY - 8 && sy <= maxY + 4) {
          const cx = (minX + maxX) / 2;
          const cy = (minY + maxY) / 2;
          const dist = Math.hypot(sx - cx, sy - cy);
          const z = 1000 - dist + index * 0.01;
          if (z >= bestZ) {
            bestZ = z;
            best = index;
          }
        }
      });
      return best;
    }

    onDown(event) {
      if (event.button && event.button !== 0) return;
      const rect = this.wrap.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const index = this.inspectIndex >= 0 ? this.inspectIndex : this.hitGarment(sx, sy);
      this.pointer = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        sx,
        sy,
        index,
        mode: null,
        touch: event.pointerType === "touch",
        start: performance.now()
      };
      this.wrap.setPointerCapture?.(event.pointerId);
    }

    onMove(event) {
      if (!this.pointer || event.pointerId !== this.pointer.id) return;
      const dx = event.clientX - this.pointer.x;
      const dy = event.clientY - this.pointer.y;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);
      if (!this.pointer.mode) {
        if (this.inspectIndex >= 0) {
          this.pointer.mode = "twist";
        } else if (adx >= SLIDE_PX && adx > ady * 1.2 && this.pointer.index >= 0) {
          this.pointer.mode = "slide";
          this.beginSlide(this.pointer.index);
        } else if ((dy >= PULL_PX || ady >= 16) && ady > adx && this.pointer.index >= 0) {
          this.pointer.mode = "inspect";
          this.inspect(this.pointer.index);
        }
      }
      if (this.pointer.mode === "slide" && this.slideIndex >= 0) {
        const plate = this.toPlate(event.clientX - this.wrap.getBoundingClientRect().left, event.clientY - this.wrap.getBoundingClientRect().top);
        const g = this.garments[this.slideIndex];
        g.hookX = plate.x;
        g.lift = 1.6;
        this.updateMarker(plate.x);
        this.separateNeighbors(this.slideIndex);
      }
      if (this.pointer.mode === "twist" && this.inspectIndex >= 0) {
        const g = this.garments[this.inspectIndex];
        g.twist = clamp(dx / 180, -0.64, 0.64);
        if (dy < -28) this.pointer.returning = true;
      }
    }

    onUp(event) {
      if (!this.pointer || (event.pointerId != null && event.pointerId !== this.pointer.id)) return;
      const dx = event.clientX - this.pointer.x;
      const dy = event.clientY - this.pointer.y;
      const dist = Math.hypot(dx, dy);
      const tapLimit = this.pointer.touch ? TAP_TOUCH : TAP_MOUSE;
      const index = this.pointer.index;
      const mode = this.pointer.mode;
      this.pointer = null;
      this.marker.hidden = true;

      if (!mode && dist < tapLimit && index >= 0) {
        this.inspect(index);
        return;
      }
      if (mode === "slide" && this.slideIndex >= 0) {
        this.finishSlide();
        return;
      }
      if (mode === "inspect" && this.inspectIndex >= 0) {
        return;
      }
      if (mode === "twist" && this.inspectIndex >= 0) {
        const g = this.garments[this.inspectIndex];
        if (dy < -36) {
          const plate = this.toPlate(event.clientX - this.wrap.getBoundingClientRect().left, 0);
          const target = this.nearestSlot(plate.x);
          this.returnGarment(target);
        } else {
          g.twist *= 0.2;
        }
      }
    }

    nearestSlot(x) {
      let best = 0;
      let bestD = Infinity;
      this.geometry.slots.forEach((slot, i) => {
        const d = Math.abs(slot[0] - x);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      return best;
    }

    updateMarker(x) {
      const slot = this.nearestSlot(x);
      const hook = this.geometry.slots[slot];
      const screen = this.toScreen(hook[0], hook[1]);
      this.marker.hidden = false;
      this.marker.style.left = screen.x + "px";
      this.marker.style.top = screen.y + "px";
      this.marker.dataset.slot = String(slot);
    }

    beginSlide(index) {
      this.slideIndex = index;
      this.garments[index].lift = 1;
      this.publish();
    }

    separateNeighbors(index) {
      const dragged = this.garments[index];
      this.garments.forEach((g, i) => {
        if (i === index) return;
        const slot = this.geometry.slots[g.slot];
        const delta = g.hookX - dragged.hookX;
        const minSep = 78;
        const dir = Math.sign(delta || (g.slot > dragged.slot ? 1 : -1));
        if (Math.abs(g.hookX - dragged.hookX) < minSep || Math.abs(slot[0] - dragged.hookX) < minSep) {
          g.targetHookX = slot[0] + dir * (minSep - Math.min(minSep, Math.abs(slot[0] - dragged.hookX))) * 0.92;
        } else {
          g.targetHookX = slot[0];
        }
      });
    }

    finishSlide() {
      const index = this.slideIndex;
      const g = this.garments[index];
      const target = this.nearestSlot(g.hookX);
      this.reseat(index, target);
      this.slideIndex = -1;
      this.garments.forEach((item) => {
        item.lift = 0;
        item.targetHookX = this.geometry.slots[item.slot][0];
      });
    }

    reseat(index, targetSlot) {
      const moving = this.garments[index];
      const from = moving.slot;
      if (targetSlot === from) {
        moving.hookX = this.geometry.slots[from][0];
        moving.lift = 0;
        this.publish();
        return;
      }
      const occupant = this.garments.find((g) => g.slot === targetSlot && g !== moving);
      moving.slot = targetSlot;
      if (occupant) occupant.slot = from;
      this.garments.forEach((g) => {
        const slot = this.geometry.slots[g.slot];
        g.targetHookX = slot[0];
        g.hookY = slot[1];
        g.height = slot[2];
        g.lift = 0;
      });
      this.order = this.garments
        .map((g, i) => ({ i, slot: g.slot }))
        .sort((a, b) => a.slot - b.slot)
        .map((entry) => entry.i);
      this.publish();
    }

    inspect(index) {
      this.inspectIndex = index;
      this.garments.forEach((g, i) => {
        g.targetInspect = i === index ? 1 : 0;
        g.targetYaw = i === index ? 0 : REST_YAW;
        g.twist = 0;
      });
      this.canvas.style.filter = "blur(7px) brightness(0.55) saturate(0.8)";
      document.getElementById("house").classList.add("is-inspecting");
      this.onSelect(this.items[index], index);
      this.publish();
    }

    returnGarment(targetSlot) {
      if (this.inspectIndex < 0) return;
      const index = this.inspectIndex;
      this.inspectIndex = -1;
      this.canvas.style.filter = "";
      document.getElementById("house").classList.remove("is-inspecting");
      this.garments.forEach((g) => {
        g.targetInspect = 0;
        g.targetYaw = REST_YAW;
        g.twist = 0;
      });
      this.openInsertion(targetSlot);
      this.reseat(index, targetSlot == null ? this.garments[index].slot : targetSlot);
      this.onClear();
      this.publish();
    }

    openInsertion(slot) {
      this.garments.forEach((g) => {
        if (g.slot === slot) return;
        const dir = g.slot < slot ? -1 : 1;
        g.targetHookX = this.geometry.slots[g.slot][0] + dir * 10;
      });
      setTimeout(() => {
        this.garments.forEach((g) => {
          g.targetHookX = this.geometry.slots[g.slot][0];
        });
      }, 280);
    }

    stepPhysics() {
      this.time = (this.time || 0) + DT;
      this.hoverTiltX = lerp(this.hoverTiltX || 0, this.inspectIndex >= 0 ? (this.targetTiltX || 0) : 0, 0.08);
      this.hoverTiltY = lerp(this.hoverTiltY || 0, this.inspectIndex >= 0 ? (this.targetTiltY || 0) : 0, 0.08);
      this.garments.forEach((g, index) => {
        const slot = this.geometry.slots[g.slot];
        if (this.slideIndex !== index) {
          const spring = (g.targetHookX - g.hookX) * 18;
          g.vx += spring * DT;
          g.vx *= 0.86;
          g.hookX += g.vx * DT * 60;
        }
        g.hookY = lerp(g.hookY, slot[1] - g.lift * 10, 0.18);
        g.yaw = lerp(g.yaw, g.targetYaw, 0.12);
        g.inspect = lerp(g.inspect, g.targetInspect, 0.12);

        const hookDelta = g.hookX - (g.prevHookX == null ? g.hookX : g.prevHookX);
        g.prevHookX = g.hookX;
        g.swingVel = (g.swingVel || 0) - hookDelta * 0.045;
        g.swingVel += (-(g.swing || 0) * 32 - (g.swingVel || 0) * 5.2) * DT;
        g.swing = clamp((g.swing || 0) + g.swingVel * DT, -0.10, 0.10);

        if (this.slideIndex >= 0 && this.slideIndex !== index) {
          this.separateNeighbors(this.slideIndex);
        }

        for (let r = 0; r < ROWS; r += 1) {
          for (let c = 0; c < COLS; c += 1) {
            const i = r * COLS + c;
            const rest = this.restPoint(g, c, r);
            const p = g.points[i];
            const prev = g.prev[i];
            const pinned = r === 0 && Math.abs(c - (COLS - 1) / 2) < 1.1;
            if (pinned) {
              p.x = rest.x;
              p.y = rest.y;
              p.z = rest.z;
              prev.x = p.x;
              prev.y = p.y;
              prev.z = p.z;
              continue;
            }
            const vx = (p.x - prev.x) * 0.92;
            const vy = (p.y - prev.y) * 0.92;
            prev.x = p.x;
            prev.y = p.y;
            const sleeve = c === 0 || c === COLS - 1 || c === 1 || c === COLS - 2;
            const depth = r / (ROWS - 1);
            const gauss = Math.exp(-depth * depth * 1.8);
            const follow = sleeve ? 0.08 + gauss * 0.06 : 0.16 + gauss * 0.1;
            p.x += vx + (rest.x - p.x) * follow;
            p.y += vy + (rest.y - p.y) * follow + 0.04;
            p.z = lerp(p.z, rest.z, follow);
            if (sleeve) {
              p.x += (rest.x - p.x) * 0.02;
            }
          }
        }
      });
    }

    drawMesh(gl, prog, buffers, textures, g, dim) {
      gl.useProgram(prog);
      gl.bindVertexArray(buffers.vao);
      const positions = [];
      g.points.forEach((p) => positions.push(p.x, p.y));
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers.pos);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.DYNAMIC_DRAW);
      const aPos = gl.getAttribLocation(prog, "aPos");
      const aUv = gl.getAttribLocation(prog, "aUv");
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers.uv);
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.idx);
      gl.uniform2f(gl.getUniformLocation(prog, "uView"), this.viewW, this.viewH);
      gl.uniform1f(gl.getUniformLocation(prog, "uDim"), dim);
      gl.uniform1f(gl.getUniformLocation(prog, "uWarm"), 1.0);
      const uTiltLoc = gl.getUniformLocation(prog, "uTilt");
      if (uTiltLoc) gl.uniform2f(uTiltLoc, (this.hoverTiltX || 0) + (g.twist || 0) * 0.8, this.hoverTiltY || 0);
      const uTimeLoc = gl.getUniformLocation(prog, "uTime");
      if (uTimeLoc) gl.uniform1f(uTimeLoc, this.time || 0);
      const facing = Math.cos(lerp(g.yaw, g.twist, g.inspect));
      gl.uniform1f(gl.getUniformLocation(prog, "uBack"), facing < 0 ? 1 : 0);
      const rgb = hexToRgb(g.item.back || "#222222");
      gl.uniform3f(gl.getUniformLocation(prog, "uBackColor"), rgb[0], rgb[1], rgb[2]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures[g.index]);
      gl.uniform1i(gl.getUniformLocation(prog, "uTex"), 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawElements(gl.TRIANGLES, buffers.count, gl.UNSIGNED_SHORT, 0);
    }

    drawShadow(gl, prog, buffers, textures, g) {
      const saved = g.points.map((p) => ({ x: p.x, y: p.y }));
      g.points.forEach((p) => {
        p.x += 7;
        p.y += 10;
      });
      this.drawMesh(gl, prog, buffers, textures, g, 0.18);
      g.points.forEach((p, i) => {
        p.x = saved[i].x;
        p.y = saved[i].y;
      });
    }

    render() {
      const gl = this.gl;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.glFront.clearColor(0, 0, 0, 0);
      this.glFront.clear(this.glFront.COLOR_BUFFER_BIT);

      const drawOrder = this.garments
        .map((g, i) => ({ g, i }))
        .sort((a, b) => a.g.slot - b.g.slot);

      drawOrder.forEach(({ g }) => {
        if (this.inspectIndex === g.index) return;
        const dim = this.inspectIndex >= 0 ? 0.72 : 1;
        this.drawShadow(gl, this.prog, this.buffers, this.textures, g);
        this.drawMesh(gl, this.prog, this.buffers, this.textures, g, dim);
      });

      if (this.inspectIndex >= 0) {
        const g = this.garments[this.inspectIndex];
        const saved = g.points.map((p) => ({ x: p.x, y: p.y }));
        const sway = Math.sin((this.time || 0) * 1.15) * 0.032 + (this.hoverTiltX || 0) * 0.14;
        const cx = g.points[Math.floor(COLS / 2)].x;
        // Apply subtle 3D parallax & cloth breathing to inspected garment
        g.points.forEach((p, idx) => {
          const r = Math.floor(idx / COLS);
          const c = idx % COLS;
          const u = c / (COLS - 1);
          const v = r / (ROWS - 1);
          const dx = p.x - cx;
          const drape = Math.sin((this.time || 0) * 1.3 + u * 4.2 + v * 2.0) * 1.6 * v;
          p.x = cx + dx * Math.cos(sway) + drape;
          p.y = p.y + dx * Math.sin(sway) * 0.10 + (this.hoverTiltY || 0) * 4.0 * v;
        });
        const sx = 12 - (this.hoverTiltX || 0) * 6;
        const sy = 18 - (this.hoverTiltY || 0) * 4;
        const drawSoftShadow = (ox, oy, alpha) => {
          const glf = this.glFront;
          const shProg = this.shadowProgFront;
          glf.useProgram(shProg);
          glf.bindVertexArray(this.buffersFront.vao);
          const pos = [];
          g.points.forEach((p) => pos.push(p.x + ox, p.y + oy));
          glf.bindBuffer(glf.ARRAY_BUFFER, this.buffersFront.pos);
          glf.bufferData(glf.ARRAY_BUFFER, new Float32Array(pos), glf.DYNAMIC_DRAW);
          const aPos = glf.getAttribLocation(shProg, "aPos");
          const aUv = glf.getAttribLocation(shProg, "aUv");
          glf.enableVertexAttribArray(aPos);
          glf.vertexAttribPointer(aPos, 2, glf.FLOAT, false, 0, 0);
          glf.bindBuffer(glf.ARRAY_BUFFER, this.buffersFront.uv);
          glf.enableVertexAttribArray(aUv);
          glf.vertexAttribPointer(aUv, 2, glf.FLOAT, false, 0, 0);
          glf.bindBuffer(glf.ELEMENT_ARRAY_BUFFER, this.buffersFront.idx);
          glf.uniform2f(glf.getUniformLocation(shProg, "uView"), this.viewW, this.viewH);
          glf.uniform1f(glf.getUniformLocation(shProg, "uAlpha"), alpha);
          glf.activeTexture(glf.TEXTURE0);
          glf.bindTexture(glf.TEXTURE_2D, this.texturesFront[g.index]);
          glf.uniform1i(glf.getUniformLocation(shProg, "uTex"), 0);
          glf.enable(glf.BLEND);
          glf.blendFunc(glf.SRC_ALPHA, glf.ONE_MINUS_SRC_ALPHA);
          glf.drawElements(glf.TRIANGLES, this.buffersFront.count, glf.UNSIGNED_SHORT, 0);
        };
        drawSoftShadow(sx * 1.4, sy * 1.4, 0.14);
        drawSoftShadow(sx, sy, 0.22);
        drawSoftShadow(sx * 0.5, sy * 0.5, 0.16);
        this.drawMesh(this.glFront, this.progFront, this.buffersFront, this.texturesFront, g, 1);
        g.points.forEach((p, i) => {
          p.x = saved[i].x;
          p.y = saved[i].y;
        });
      }
    }

    loop(now) {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.accum += dt;
      while (this.accum >= DT) {
        this.stepPhysics();
        this.accum -= DT;
      }
      this.render();
      requestAnimationFrame(this.loop);
    }

    publish() {
      const active = this.inspectIndex >= 0 ? this.items[this.inspectIndex] : null;
      window.__RACK_STATE__ = {
        inspectIndex: this.inspectIndex,
        slideIndex: this.slideIndex,
        inspectId: active ? active.id : null,
        slots: this.garments.map((g) => g.slot),
        hooks: this.garments.map((g) => g.hookX),
        count: this.garments.length
      };
    }

    getState() {
      this.publish();
      return window.__RACK_STATE__;
    }
  }

  global.BwaRack = BwaRack;
})(window);
