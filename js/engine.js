/* Paired double-buffered cinema engine.
   The outgoing frame stays painted until the incoming clip has a decoded first frame.
   Idle loops hand off across A/B buffers and always play forward.
   A generation epoch cancels in-flight fades so a hallway reel can never cover a room. */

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
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.preload = "auto";
      video.controls = false;
      video.disablePictureInPicture = true;
    }

    _alive(epoch) {
      return epoch === this.epoch;
    }

    async setPlate(src) {
      if (!src) return;
      if (src === this.currentPlate) {
        this.plateBack.src = src;
        this.plateBack.style.opacity = "1";
        this.plateFront.style.opacity = "0";
        return;
      }
      await this._loadImage(this.plateFront, src);
      this.plateFront.style.transition = `opacity ${FADE_MS}ms ease`;
      this.plateFront.style.opacity = "1";
      await wait(FADE_MS);
      this.plateBack.src = src;
      this.plateBack.style.opacity = "1";
      this.plateFront.style.transition = "none";
      this.plateFront.style.opacity = "0";
      this.currentPlate = src;
    }

    showPlateImmediate(src) {
      this.plateBack.src = src;
      this.plateBack.style.opacity = "1";
      this.plateFront.style.opacity = "0";
      this.currentPlate = src;
    }

    _loadImage(img, src) {
      return new Promise((resolve, reject) => {
        if (img.getAttribute("src") === src && img.complete && img.naturalWidth) {
          resolve();
          return;
        }
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("plate failed: " + src));
        img.src = src;
      });
    }

    async preload(src) {
      if (!src) return;
      const probe = document.createElement("video");
      probe.muted = true;
      probe.preload = "auto";
      probe.src = src;
      probe.load();
      try {
        await this._waitForReady(probe, 8000);
      } catch (_) {
        /* Preload is best-effort; playback will retry. */
      }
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
          requestAnimationFrame(() => done());
          return;
        }
        video.addEventListener("loadeddata", () => done(), { once: true });
      });
    }

    async _arm(video, src) {
      return this._enqueue(() => this._armNow(video, src));
    }

    async _armNow(video, src) {
      video.pause();
      video.loop = false;
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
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

    async _crossfadeTo(next, prev, epoch) {
      if (!this._alive(epoch)) return false;
      next.classList.add("is-active");
      next.style.transition = "none";
      next.style.opacity = "0";
      prev.style.transition = `opacity ${FADE_MS}ms ease`;
      await this._waitForPaintedFrame(next);
      if (!this._alive(epoch)) {
        this._hideVideos(false);
        return false;
      }
      next.style.transition = `opacity ${FADE_MS}ms ease`;
      next.style.opacity = "1";
      if (prev && prev !== next) prev.style.opacity = "0";
      await wait(FADE_MS);
      if (!this._alive(epoch)) {
        this._hideVideos(false);
        return false;
      }
      if (prev && prev !== next) {
        prev.classList.remove("is-active");
        prev.pause();
      }
      this.active = next;
      this.standby = prev && prev !== next ? prev : (next === this.vidA ? this.vidB : this.vidA);
      return true;
    }

    async playCutscene(src, holdPlate) {
      this.stopIdle();
      const epoch = ++this.epoch;
      if (holdPlate) this.showPlateImmediate(holdPlate);
      const next = this.standby;
      const prev = this.active;
      await this._arm(next, src);
      if (!this._alive(epoch)) return;
      next.loop = false;
      next.autoplay = false;
      next.style.opacity = "0";
      const playPromise = next.play();
      await this._waitForPaintedFrame(next);
      if (!this._alive(epoch)) return;
      await this._crossfadeTo(next, prev, epoch);
      try {
        await Promise.race([playPromise, wait(1600)]);
      } catch (_) {
        await next.play().catch(() => {});
      }
      if (!this._alive(epoch)) return;
      if (next.paused && !next.ended) await next.play().catch(() => {});
      await this._waitForEnd(next);
      next.pause();
    }

    _waitForEnd(video) {
      return new Promise((resolve) => {
        if (video.ended) {
          resolve();
          return;
        }
        const duration = Number.isFinite(video.duration) ? video.duration : 8;
        const timeoutMs = Math.max(2800, duration * 1000 + 1400);
        const timer = setTimeout(() => {
          video.removeEventListener("ended", onEnd);
          resolve();
        }, timeoutMs);
        const onEnd = () => {
          clearTimeout(timer);
          video.removeEventListener("ended", onEnd);
          resolve();
        };
        video.addEventListener("ended", onEnd);
      });
    }

    async playIdle(src, plate) {
      this.stopIdle();
      const epoch = ++this.epoch;
      if (plate) {
        this.plateBack.src = plate;
        this.plateBack.style.opacity = "1";
        this.currentPlate = plate;
      }
      if (!src) {
        await this.dissolveToPlate(plate);
        return;
      }
      const token = ++this.idleToken;
      this.idleSrc = src;
      const visible = Number(this.active.style.opacity) === 1 ? this.active : this.standby;
      const next = visible === this.vidA ? this.vidB : this.vidA;
      const prev = visible;
      try {
        await this._arm(next, src);
        if (!this._alive(epoch) || token !== this.idleToken) return;
        next.style.opacity = "0";
        next.muted = true;
        next.playsInline = true;
        next.autoplay = true;
        next.loop = true;
        next.setAttribute("muted", "");
        next.setAttribute("playsinline", "");
        next.setAttribute("autoplay", "");
        next.setAttribute("loop", "");
        await next.play();
        await this._waitForPaintedFrame(next);
        if (!this._alive(epoch) || token !== this.idleToken) return;
        if (Number(prev.style.opacity) === 1) {
          await this._crossfadeTo(next, prev, epoch);
        } else {
          next.classList.add("is-active");
          next.style.transition = `opacity ${FADE_MS}ms ease`;
          next.style.opacity = "1";
          this.active = next;
          this.standby = prev;
        }
      } catch (_) {
        if (!this._alive(epoch) || token !== this.idleToken) return;
        this.stopIdle();
        this._hideVideos(false);
        if (plate) this.showPlateImmediate(plate);
      }
    }

    async _runIdleLoop(token, epoch) {
      while (token === this.idleToken && this.idleSrc && this._alive(epoch)) {
        const current = this.active;
        const next = this.standby;
        const duration = current.duration || 0;
        if (!duration || Number.isNaN(duration)) {
          await wait(120);
          continue;
        }
        const remain = duration - current.currentTime;
        if (remain > 0.38) {
          await wait(Math.min(180, remain * 400));
          continue;
        }
        try {
          await this._arm(next, this.idleSrc);
          if (token !== this.idleToken || !this._alive(epoch)) return;
          await next.play();
          await this._waitForPaintedFrame(next);
          if (token !== this.idleToken || !this._alive(epoch)) return;
          await this._crossfadeTo(next, current, epoch);
        } catch (_) {
          if (token !== this.idleToken || !this._alive(epoch)) return;
          try {
            current.currentTime = 0;
            await current.play();
          } catch (__) {}
          await wait(200);
        }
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
        video.classList.remove("is-active");
      });
    }

    async dissolveToPlate(src) {
      this.holdLastFrame();
      this._hideVideos();
      await this.setPlate(src);
      this._hideVideos();
    }
  }

  global.CinemaEngine = CinemaEngine;
})(window);
