/* Paired double-buffered cinema engine (Pass 8).
   - Incoming video always fades IN on top (z-index 5) while outgoing stays at opacity 1 (z-index 4): zero black frames or midpoint bleed-through.
   - Plates decode underneath before outgoing video dissolves out.
   - Persistent video/image preloader keeps next-reachable clips warm so doors open immediately.
   - Forward-only idle loops; generation epoch cancels stale transitions. */

(function (global) {
  const FADE_MS = 420;

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  class CinemaEngine {
    constructor(root) {
      this.root = root;
      this.plateBack = root.querySelector("#plateBack");
      this.plateFront = root.querySelector("#plateFront");
      this.vidA = root.querySelector("#vidA");
      this.vidB = root.querySelector("#vidB");
      this.active = this.vidA;
      this.standby = this.vidB;
      this.busy = false;
      this.idleSrc = null;
      this.idleToken = 0;
      this.epoch = 0;
      this.currentPlate = "";
      this._queue = Promise.resolve();
      this._preloadedVideos = new Map();
      this._preloadedImages = new Set();
      this._bindVideo(this.vidA);
      this._bindVideo(this.vidB);
    }

    _enqueue(work) {
      const run = this._queue.then(work, work);
      this._queue = run.catch(() => {});
      return run;
    }

    _bindVideo(video) {
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute("muted", "");
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.preload = "auto";
      video.controls = false;
      video.disablePictureInPicture = true;
    }

    _alive(epoch) {
      return epoch === this.epoch;
    }

    _hasVisibleVideo() {
      return [this.vidA, this.vidB].some((v) => Number(v.style.opacity) > 0.05);
    }

    preloadImage(src) {
      if (!src || this._preloadedImages.has(src)) return Promise.resolve();
      this._preloadedImages.add(src);
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve();
        img.onerror = () => resolve();
        img.src = src;
      });
    }

    async preload(src) {
      if (!src) return;
      if (this._preloadedVideos.has(src)) return;
      this._preloadedVideos.set(src, true);
      try {
        await fetch(src, { cache: "force-cache" }).then((r) => r.arrayBuffer());
      } catch (_) {
        /* Best-effort preload; playback will retry if needed. */
      }
    }

    async setPlate(src, fadeMs = FADE_MS) {
      if (!src) return;
      const epoch = this.epoch;
      if (src === this.currentPlate && Number(this.plateBack.style.opacity || 1) >= 0.99) {
        this.plateFront.style.transition = "none";
        this.plateFront.style.opacity = "0";
        return;
      }
      await this._loadImage(this.plateFront, src);
      if (!this._alive(epoch)) return;
      this.plateFront.style.transition = `opacity ${fadeMs}ms ease`;
      this.plateFront.style.opacity = "1";
      await wait(fadeMs);
      if (!this._alive(epoch)) return;
      this.plateBack.src = src;
      this.plateBack.style.opacity = "1";
      this.plateFront.style.transition = "none";
      this.plateFront.style.opacity = "0";
      this.currentPlate = src;
    }

    async setPlateBehindVideo(src) {
      if (!src) return;
      await this._loadImage(this.plateBack, src);
      this.plateBack.style.opacity = "1";
      this.plateFront.style.transition = "none";
      this.plateFront.style.opacity = "0";
      this.currentPlate = src;
    }

    showPlateImmediate(src) {
      if (!src) return;
      this.plateBack.src = src;
      this.plateBack.style.opacity = "1";
      this.plateFront.style.transition = "none";
      this.plateFront.style.opacity = "0";
      this.currentPlate = src;
    }

    _loadImage(img, src) {
      return new Promise((resolve, reject) => {
        if (img.getAttribute("src") === src && img.complete && img.naturalWidth) {
          resolve();
          return;
        }
        const onLoad = () => {
          img.removeEventListener("load", onLoad);
          img.removeEventListener("error", onErr);
          if (typeof img.decode === "function") {
            img.decode().then(resolve, resolve);
          } else {
            resolve();
          }
        };
        const onErr = () => {
          img.removeEventListener("load", onLoad);
          img.removeEventListener("error", onErr);
          reject(new Error("plate failed: " + src));
        };
        img.addEventListener("load", onLoad);
        img.addEventListener("error", onErr);
        img.src = src;
      });
    }

    _waitForReady(video, timeoutMs) {
      return new Promise((resolve, reject) => {
        if (video.readyState >= 2 && video.videoWidth > 0) {
          resolve();
          return;
        }
        const timer = setTimeout(() => {
          cleanup();
          if (video.readyState >= 2) resolve();
          else reject(new Error("video timeout: " + video.src));
        }, timeoutMs);
        const onReady = () => {
          if (video.readyState >= 2 && video.videoWidth > 0) {
            cleanup();
            resolve();
          }
        };
        const onError = () => {
          cleanup();
          reject(new Error("video error: " + video.src));
        };
        const cleanup = () => {
          clearTimeout(timer);
          video.removeEventListener("loadeddata", onReady);
          video.removeEventListener("canplay", onReady);
          video.removeEventListener("error", onError);
        };
        video.addEventListener("loadeddata", onReady);
        video.addEventListener("canplay", onReady);
        video.addEventListener("error", onError);
      });
    }

    _waitForPaintedFrame(video, timeoutMs = 4000) {
      return new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const timer = setTimeout(finish, timeoutMs);
        const done = () => {
          clearTimeout(timer);
          finish();
        };
        if (typeof video.requestVideoFrameCallback === "function") {
          video.requestVideoFrameCallback(() => done());
          return;
        }
        if (video.readyState >= 2) {
          requestAnimationFrame(() => requestAnimationFrame(() => done()));
          return;
        }
        video.addEventListener("loadeddata", () => requestAnimationFrame(() => done()), { once: true });
      });
    }

    async _arm(video, src) {
      return this._enqueue(() => this._armNow(video, src));
    }

    async _armNow(video, src) {
      video.pause();
      video.loop = false;
      this._bindVideo(video);
      if (video.getAttribute("src") !== src) {
        video.src = src;
        video.load();
        await this._waitForReady(video, 12000);
      } else if (video.readyState < 2) {
        video.load();
        await this._waitForReady(video, 12000);
      }
      try {
        video.currentTime = 0;
      } catch (_) {}
      if (video.readyState < 2 || video.videoWidth === 0) {
        await this._waitForReady(video, 12000);
      }
    }

    /* Layer next ON TOP (is-entering, z-index 5) while prev stays at opacity 1 (is-active, z-index 4).
       Zero midpoint transparency dip or background bleed-through. */
    async _crossfadeTo(next, prev, epoch, fadeMs = FADE_MS) {
      if (!this._alive(epoch)) return false;
      next.classList.remove("is-active");
      next.classList.add("is-entering");
      next.style.transition = "none";
      next.style.opacity = "0";
      if (prev && prev !== next && Number(prev.style.opacity) > 0.05) {
        prev.classList.remove("is-entering");
        prev.classList.add("is-active");
        prev.style.transition = "none";
        prev.style.opacity = "1";
      }
      // Force reflow so opacity 0 is committed before transition starts
      void next.offsetWidth;
      next.style.transition = `opacity ${fadeMs}ms ease`;
      next.style.opacity = "1";
      await wait(fadeMs + 16);
      if (!this._alive(epoch)) {
        next.classList.remove("is-entering");
        return false;
      }
      next.classList.remove("is-entering");
      next.classList.add("is-active");
      if (prev && prev !== next) {
        prev.style.transition = "none";
        prev.style.opacity = "0";
        prev.classList.remove("is-active", "is-entering");
        prev.pause();
      }
      this.active = next;
      this.standby = prev && prev !== next ? prev : (next === this.vidA ? this.vidB : this.vidA);
      return true;
    }

    async playCutscene(src, optionsOrPlate) {
      const opts = typeof optionsOrPlate === "string"
        ? { holdPlate: optionsOrPlate }
        : (optionsOrPlate || {});
      this.stopIdle();
      const epoch = ++this.epoch;
      if (opts.holdPlate && !this._hasVisibleVideo()) {
        await this.setPlateBehindVideo(opts.holdPlate).catch(() => this.showPlateImmediate(opts.holdPlate));
      }
      const prev = this.active;
      const next = this.standby === prev ? (prev === this.vidA ? this.vidB : this.vidA) : this.standby;
      await this._arm(next, src);
      if (!this._alive(epoch)) return;
      next.loop = false;
      next.autoplay = false;
      next.style.transition = "none";
      next.style.opacity = "0";
      const playPromise = next.play();
      await this._waitForPaintedFrame(next);
      if (!this._alive(epoch)) return;
      const enterFade = opts.enterFadeMs != null ? opts.enterFadeMs : 280;
      await this._crossfadeTo(next, prev, epoch, enterFade);
      try {
        await Promise.race([playPromise, wait(1600)]);
      } catch (_) {
        await next.play().catch(() => {});
      }
      if (!this._alive(epoch)) return;
      if (next.paused && !next.ended) await next.play().catch(() => {});
      await this._waitForCutsceneEnd(next, epoch, opts);
      next.pause();
    }

    _waitForCutsceneEnd(video, epoch, opts = {}) {
      return new Promise((resolve) => {
        if (video.ended) {
          resolve();
          return;
        }
        const rawDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 8;
        const targetEnd = opts.stopAtSec ? Math.min(rawDur, opts.stopAtSec) : rawDur;
        const leadSec = opts.nearEndLeadSec || 0.45;
        let nearFired = false;
        let settled = false;

        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          clearInterval(poll);
          video.removeEventListener("ended", onEnd);
          resolve();
        };

        const checkProgress = () => {
          if (!this._alive(epoch)) {
            finish();
            return;
          }
          const t = video.currentTime || 0;
          if (!nearFired && typeof opts.onNearEnd === "function" && t >= Math.max(0, targetEnd - leadSec)) {
            nearFired = true;
            opts.onNearEnd();
          }
          if (opts.stopAtSec && t >= opts.stopAtSec) {
            finish();
          }
        };

        const onEnd = () => {
          if (!nearFired && typeof opts.onNearEnd === "function") {
            nearFired = true;
            opts.onNearEnd();
          }
          finish();
        };

        const timeoutMs = Math.max(2800, targetEnd * 1000 + 1800);
        const timer = setTimeout(onEnd, timeoutMs);
        const poll = setInterval(checkProgress, 40);
        video.addEventListener("ended", onEnd);
      });
    }

    async playIdle(src, plate, { fadeMs = FADE_MS } = {}) {
      this.stopIdle();
      const epoch = ++this.epoch;
      if (!src) {
        await this.dissolveToPlate(plate, fadeMs);
        return;
      }
      if (plate) {
        // Keep current visual painted while decoding fallback plate behind videos
        this.setPlateBehindVideo(plate).catch(() => {});
      }
      const token = ++this.idleToken;
      this.idleSrc = src;
      const visible = Number(this.active.style.opacity) > 0.05 ? this.active : this.standby;
      const next = visible === this.vidA ? this.vidB : this.vidA;
      const prev = visible;
      try {
        await this._arm(next, src);
        if (!this._alive(epoch) || token !== this.idleToken) return;
        next.style.transition = "none";
        next.style.opacity = "0";
        this._bindVideo(next);
        next.autoplay = true;
        next.loop = true;
        next.setAttribute("autoplay", "");
        next.setAttribute("loop", "");
        await next.play();
        await this._waitForPaintedFrame(next);
        if (!this._alive(epoch) || token !== this.idleToken) return;
        await this._crossfadeTo(next, prev, epoch, fadeMs);
      } catch (_) {
        if (!this._alive(epoch) || token !== this.idleToken) return;
        this.stopIdle();
        await this.dissolveToPlate(plate, fadeMs);
      }
    }

    stopIdle() {
      this.idleToken += 1;
      this.idleSrc = null;
    }

    holdLastFrame() {
      this.stopIdle();
      this.epoch += 1;
      if (this.active) this.active.pause();
      if (this.standby) this.standby.pause();
    }

    _hideVideos(bumpEpoch = true) {
      if (bumpEpoch) this.epoch += 1;
      [this.vidA, this.vidB].forEach((video) => {
        video.pause();
        video.style.transition = "none";
        video.style.opacity = "0";
        video.classList.remove("is-active", "is-entering");
      });
    }

    /* Decode destination plate underneath, then smoothly dissolve outgoing video away (or crossfade plateFront over plateBack).
       Zero black frames, zero old-plate flash. */
    async dissolveToPlate(src, fadeMs = FADE_MS) {
      this.stopIdle();
      const epoch = ++this.epoch;
      if (!src) return;
      const hasVid = this._hasVisibleVideo();
      if (hasVid) {
        await this.setPlateBehindVideo(src).catch(() => this.showPlateImmediate(src));
        if (!this._alive(epoch)) return;
        [this.vidA, this.vidB].forEach((v) => {
          if (Number(v.style.opacity) > 0.05) {
            v.style.transition = `opacity ${fadeMs}ms ease`;
            v.style.opacity = "0";
          }
        });
        await wait(fadeMs + 16);
        if (!this._alive(epoch)) return;
        this._hideVideos(false);
      } else {
        await this.setPlate(src, fadeMs).catch(() => this.showPlateImmediate(src));
        if (!this._alive(epoch)) return;
        this._hideVideos(false);
      }
    }
  }

  global.CinemaEngine = CinemaEngine;
})(window);
