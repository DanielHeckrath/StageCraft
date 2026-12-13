(function (global) {
  'use strict';

  const StageCraft = (global.StageCraft = global.StageCraft || {});

  function Animator(opts) {
    this.stageView = opts.stageView;
    this.onBeatReached = opts.onBeatReached || function () {};
    this.onPlaybackChange = opts.onPlaybackChange || function () {};
    this.rafId = null;
    this.isAnimatingTransition = false;
    this.isPlayingSequence = false;
    this.pauseTimer = null;
  }

  Animator.prototype.isAnimating = function () {
    return this.isAnimatingTransition || this.isPlayingSequence;
  };

  Animator.prototype.stop = function () {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    const wasPlaying = this.isPlayingSequence || this.isAnimatingTransition;
    this.isAnimatingTransition = false;
    this.isPlayingSequence = false;
    StageCraft.Store.getState().ui.playback.isPlaying = false;
    if (wasPlaying) {
      const st = StageCraft.Store.getState();
      this.stageView.render(st);
      this.onPlaybackChange(false);
    }
  };

  function samplePolyline(points, t) {
    if (!points || points.length === 0) return { x: 0, y: 0 };
    if (points.length === 1) return { x: points[0].x, y: points[0].y };
    const segLens = [];
    let total = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
      segLens.push(len);
      total += len;
    }
    if (total < 1e-6) {
      const last = points[points.length - 1];
      return { x: last.x, y: last.y };
    }
    const targetDist = StageCraft.clamp(t, 0, 1) * total;
    let accum = 0;
    for (let i = 0; i < segLens.length; i++) {
      const len = segLens[i];
      if (accum + len >= targetDist || i === segLens.length - 1) {
        const localT = len < 1e-6 ? 1 : StageCraft.clamp((targetDist - accum) / len, 0, 1);
        return {
          x: StageCraft.lerp(points[i].x, points[i + 1].x, localT),
          y: StageCraft.lerp(points[i].y, points[i + 1].y, localT)
        };
      }
      accum += len;
    }
    const end = points[points.length - 1];
    return { x: end.x, y: end.y };
  }

  Animator.prototype._buildInterpolatedFrame = function (fromBeat, toBeat, t) {
    const eased = StageCraft.easeInOutCubic(t);
    const frame = { characters: {}, mobileProps: {}, fromBeat: fromBeat, toBeat: toBeat };

    const fromChars = (fromBeat && fromBeat.characters) || {};
    const toChars = (toBeat && toBeat.characters) || {};
    const charKeys = {};
    Object.keys(fromChars).forEach(function (k) { charKeys[k] = true; });
    Object.keys(toChars).forEach(function (k) { charKeys[k] = true; });

    Object.keys(charKeys).forEach(function (cid) {
      const a = fromChars[cid];
      const b = toChars[cid];
      if (a && b) {
        const pts = [a].concat(b.waypoints || []).concat([b]);
        const pos = samplePolyline(pts, eased);
        frame.characters[cid] = {
          x: pos.x,
          y: pos.y,
          lookAngle: StageCraft.lerpAngle(a.lookAngle || 0, b.lookAngle || 0, eased),
          opacity: 1
        };
      } else if (b && !a) {
        frame.characters[cid] = {
          x: b.x,
          y: b.y,
          lookAngle: b.lookAngle || 0,
          opacity: eased
        };
      } else if (a && !b) {
        frame.characters[cid] = {
          x: a.x,
          y: a.y,
          lookAngle: a.lookAngle || 0,
          opacity: 1 - eased
        };
      }
    });

    const fromProps = (fromBeat && fromBeat.mobileProps) || {};
    const toProps = (toBeat && toBeat.mobileProps) || {};
    const propKeys = {};
    Object.keys(fromProps).forEach(function (k) { propKeys[k] = true; });
    Object.keys(toProps).forEach(function (k) { propKeys[k] = true; });

    Object.keys(propKeys).forEach(function (pid) {
      const a = fromProps[pid];
      const b = toProps[pid];
      if (a && b) {
        frame.mobileProps[pid] = Object.assign({}, b, {
          x: StageCraft.lerp(a.x, b.x, eased),
          y: StageCraft.lerp(a.y, b.y, eased),
          rotation: StageCraft.lerpAngle(a.rotation || 0, b.rotation || 0, eased),
          opacity: 1
        });
      } else if (b && !a) {
        frame.mobileProps[pid] = Object.assign({}, b, { opacity: eased });
      } else if (a && !b) {
        frame.mobileProps[pid] = Object.assign({}, a, { opacity: 1 - eased });
      }
    });

    return frame;
  };

  Animator.prototype.animateBetweenBeats = function (fromIdx, toIdx, onDone) {
    const self = this;
    const state = StageCraft.Store.getState();
    const scene = StageCraft.Store.getActiveScene();
    if (!scene || !scene.beats[fromIdx] || !scene.beats[toIdx]) {
      if (onDone) onDone();
      return;
    }

    const fromBeat = scene.beats[fromIdx];
    const toBeat = scene.beats[toIdx];
    const reducedMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const speed = state.ui.playback.speed || 1;
    const duration = reducedMotion ? 0 : Math.max(150, (toBeat.durationMs || 1200) / speed);

    // Move UI active beat indicator immediately so cues display for the incoming beat
    StageCraft.Store.setActiveBeatIndex(toIdx);
    this.onBeatReached(toIdx);

    if (duration === 0 || fromIdx === toIdx) {
      this.stageView.render(StageCraft.Store.getState());
      if (onDone) onDone();
      return;
    }

    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.isAnimatingTransition = true;
    const startTime = performance.now();

    function tick(now) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const frame = self._buildInterpolatedFrame(fromBeat, toBeat, t);
      self.stageView.render(StageCraft.Store.getState(), frame);

      if (t < 1) {
        self.rafId = requestAnimationFrame(tick);
      } else {
        self.rafId = null;
        self.isAnimatingTransition = false;
        self.stageView.render(StageCraft.Store.getState());
        if (onDone) onDone();
      }
    }

    this.rafId = requestAnimationFrame(tick);
  };

  Animator.prototype.goToBeat = function (targetIdx, animate) {
    const state = StageCraft.Store.getState();
    const scene = StageCraft.Store.getActiveScene();
    if (!scene) return;
    const clamped = StageCraft.clamp(targetIdx, 0, scene.beats.length - 1);
    const currIdx = state.ui.activeBeatIndex;

    if (animate && clamped !== currIdx) {
      this.animateBetweenBeats(currIdx, clamped);
    } else {
      this.stop();
      StageCraft.Store.setActiveBeatIndex(clamped);
      this.onBeatReached(clamped);
    }
  };

  Animator.prototype.stepNext = function () {
    const state = StageCraft.Store.getState();
    const scene = StageCraft.Store.getActiveScene();
    if (!scene) return;
    if (state.ui.activeBeatIndex < scene.beats.length - 1) {
      this.goToBeat(state.ui.activeBeatIndex + 1, true);
    }
  };

  Animator.prototype.stepPrev = function () {
    const state = StageCraft.Store.getState();
    if (state.ui.activeBeatIndex > 0) {
      this.goToBeat(state.ui.activeBeatIndex - 1, true);
    }
  };

  Animator.prototype.togglePlay = function () {
    if (this.isPlayingSequence) {
      this.stop();
      return;
    }
    const self = this;
    const scene = StageCraft.Store.getActiveScene();
    if (!scene || scene.beats.length < 2) return;

    const state = StageCraft.Store.getState();
    if (state.ui.activeBeatIndex >= scene.beats.length - 1) {
      StageCraft.Store.setActiveBeatIndex(0);
    }

    this.isPlayingSequence = true;
    state.ui.playback.isPlaying = true;
    this.onPlaybackChange(true);

    function advance() {
      if (!self.isPlayingSequence) return;
      const st = StageCraft.Store.getState();
      const sc = StageCraft.Store.getActiveScene();
      if (!sc) {
        self.stop();
        return;
      }
      const curr = st.ui.activeBeatIndex;
      if (curr < sc.beats.length - 1) {
        self.animateBetweenBeats(curr, curr + 1, function () {
          if (!self.isPlayingSequence) return;
          const dwell = Math.max(250, 550 / (st.ui.playback.speed || 1));
          self.pauseTimer = setTimeout(advance, dwell);
        });
      } else if (st.ui.playback.loop) {
        self.pauseTimer = setTimeout(function () {
          if (!self.isPlayingSequence) return;
          self.animateBetweenBeats(curr, 0, function () {
            if (!self.isPlayingSequence) return;
            const dwell = Math.max(250, 550 / (st.ui.playback.speed || 1));
            self.pauseTimer = setTimeout(advance, dwell);
          });
        }, 500);
      } else {
        self.stop();
      }
    }

    // Brief pause on starting beat before moving to next beat
    this.pauseTimer = setTimeout(advance, 220);
  };

  StageCraft.Animator = Animator;
})(window);
