(function () {
  var Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) {
    document.addEventListener('DOMContentLoaded', function () {
      var warning = document.createElement('div');
      warning.textContent = 'Sound unavailable in this browser';
      warning.style.cssText = 'position:fixed;top:12%;right:12px;z-index:9999;background:#09131f;color:white;padding:8px;pointer-events:none';
      document.body.appendChild(warning);
      setTimeout(function () { warning.remove(); }, 4000);
    });
    return;
  }

  var ctx = null;
  var hp = null;
  var ls = null;
  var p1 = null;
  var p2 = null;
  var p3 = null;
  var hs = null;
  var lp = null;
  var shaper = null;
  var comp = null;
  var master = null;

  var nodes = [];
  var popBufs = [];
  var decoded = null;
  var filterTarget = -1;
  var mixFrame = new Float64Array(0);
  var curProfile = {
    hp: 110, ls_f: 240, ls_db: -4.5,
    p1_f: 520, p1_q: 1.7, p1_db: 3.0,
    p2_f: 1250, p2_q: 2.1, p2_db: 8.5,
    p3_f: 2550, p3_q: 1.5, p3_db: 7.0,
    hs_f: 5400, hs_db: -2.0,
    lp_min: 2600, lp_max: 6800,
    drive: 1.60, asym: 0.20
  };
  var lastArr = null;
  var lastThr = 0.0;
  var lastLoad = 0.0;
  var lastApply = -1;
  var glide = 0.0;
  function diagnostic(message) {
    console.log('[web-diag] engine ' + message);
  }

  // Touch devices can report a running graph even when the speaker is silent.
  // Only an explicit button press requests a media session. No volume overrides.
  var soundStatus, statusTimer;
  var soundOn = true, paused = false, rideGate = null;
  var routeAudio, routeStream, usingMedia = false, tests = 0;
  var touchDevice = navigator.maxTouchPoints > 0 || /iPad|iPhone|iPod/.test(navigator.userAgent);
  var riding = false;
  // Godot creates a separate mixer for effects after this head script. Capture
  // that public context once, then restore the constructor. The engine uses Ctx.
  var effects = null;
  if (touchDevice && typeof Proxy === 'function') {
    var ctorName = window.AudioContext ? 'AudioContext' : 'webkitAudioContext';
    window[ctorName] = new Proxy(Ctx, {
      construct: function (target, args) {
        effects = Reflect.construct(target, args);
        window[ctorName] = Ctx;
        return effects;
      }
    });
  }
  function resumeEffects() {
    if (effects && (effects.state === 'suspended' || effects.state === 'interrupted')) {
      effects.resume().catch(function (e) {
        diagnostic('effects blocked=' + e.name);
        soundNotice('Effects paused. Tap Test Sound to retry.');
      });
    }
  }
  function soundNotice(message) {
    if (!soundStatus) return;
    clearTimeout(statusTimer);
    soundStatus.textContent = message;
    soundStatus.hidden = false;
    statusTimer = setTimeout(function () { soundStatus.hidden = true; }, 4200);
  }

  // Muting the motor here preserves loop phase and the trusted gesture
  // that unlocked Safari. Settings can still play a test chime while paused.
  window.testMotor=()=>{if(ctx&&rideGate)rideGate.gain.setTargetAtTime(paused||window.audioTest===2?0:1,ctx.currentTime,0.012)};
  function setOutput(enabled, isPaused) {
    soundOn = enabled;
    paused = isPaused;
    if (!ctx || !master || !rideGate) return;
    master.gain.setTargetAtTime(soundOn ? 0.95 : 0, ctx.currentTime, 0.008);
    rideGate.gain.setTargetAtTime(paused || window.audioTest===2 ? 0 : 1, ctx.currentTime, 0.008);
    if (soundOn && !paused) unlock();
  }

  function directOutput() {
    if (usingMedia) {
      master.disconnect(routeStream);
      master.connect(ctx.destination);
      usingMedia = false;
    }
    if (routeAudio) routeAudio.pause();
  }

  function useMediaOutput() {
    if (!routeStream) {
      routeStream = ctx.createMediaStreamDestination();
      routeAudio = document.createElement('audio');
      routeAudio.setAttribute('playsinline', '');
      routeAudio.srcObject = routeStream.stream;
      document.body.appendChild(routeAudio);
    }
    master.disconnect(ctx.destination);
    master.connect(routeStream);
    usingMedia = true;
    // Start inside the tap callback, before awaiting any permission or resume.
    return routeAudio.play();
  }

  function chime() {
    // The cue uses the same output as the engine. Never infer audibility from state.
    var oscillator = ctx.createOscillator();
    var gain = ctx.createGain();
    var t = ctx.currentTime + 0.04;
    oscillator.frequency.setValueAtTime(440, t);
    oscillator.frequency.setValueAtTime(660, t + 0.16);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.13, t + 0.02);
    gain.gain.linearRampToValueAtTime(0, t + 0.36);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.onended = function () { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(t);
    oscillator.stop(t + 0.38);
  }

  async function testSound() {
    var id = ++tests;
    var session = false;
    try {
      if (navigator.audioSession) {
        navigator.audioSession.type = 'playback';
        session = navigator.audioSession.type === 'playback';
      }
    } catch (e) { diagnostic('session unavailable=' + e.name); }
    try {
      ensureCtx();
      directOutput();
      var useMedia = !!ctx.createMediaStreamDestination && (session ? id % 2 === 0 : id % 2 === 1);
      var before = ctx.currentTime;
      resumeEffects();
      var resume = ctx.resume();
      var play = useMedia ? useMediaOutput() : null;
      soundNotice('Testing sound…');
      await Promise.race([
        Promise.all([resume, play]),
        new Promise(function (_, reject) { setTimeout(function () { reject(new Error('timeout')); }, 1800); })
      ]);
      if (id !== tests) return;
      chime();
      await new Promise(function (resolve) { setTimeout(resolve, 450); });
      if (id !== tests) return;
      if (ctx.state !== 'running' || ctx.currentTime <= before || (usingMedia && routeAudio.paused)) {
        throw new Error('stalled');
      }
      diagnostic('test route=' + (usingMedia ? 'media' : 'direct') + ' playback=' + session);
      if (effects && effects.state !== 'running') {
        soundNotice('Effects paused. Tap Test Sound to retry.');
      } else {
        soundNotice('No chime? Tap Test Sound again or check volume.');
      }
    } catch (err) {
      if (id !== tests) return;
      diagnostic('test failed=' + err.message);
      directOutput();
      soundNotice('Sound blocked. Tap Test Sound to switch playback.');
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    soundStatus = document.createElement('div');
    soundStatus.hidden = true;
    soundStatus.setAttribute('role', 'status');
    soundStatus.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top,0px) + 12px);left:12px;z-index:9998;background:#101824f0;color:#fff6e3;border-radius:10px;font:700 13px system-ui;padding:10px 14px;max-width:min(250px,40vw);pointer-events:none';
    document.body.appendChild(soundStatus);
  });

  function makeAsymCurve(drive, asym) {
    var d = Math.max(drive || 1.55, 0.2);
    var a = Math.max(0.0, Math.min(0.6, asym || 0.22));
    var norm = Math.max(Math.tanh(d), 1e-6);
    var negScale = Math.max(1.0 - a, 0.25);
    var curve = new Float32Array(2049);
    for (var i = 0; i < 2049; i++) {
      var x = (i / 1024) - 1.0;
      var xp = x * d;
      var v = xp >= 0 ? Math.tanh(xp) : Math.tanh(xp * negScale) / negScale;
      curve[i] = Math.max(-0.98, Math.min(0.98, (v / norm) * 0.92));
    }
    return curve;
  }

  function applyProfile(prof) {
    if (prof) curProfile = prof;
    if (!ctx || !hp) return;
    var now = ctx.currentTime;
    var p = curProfile;
    hp.frequency.setValueAtTime(p.hp || 110, now);
    ls.frequency.setValueAtTime(p.ls_f || 240, now);
    ls.gain.setValueAtTime(p.ls_db || 0, now);
    p1.frequency.setValueAtTime(p.p1_f || 520, now);
    p1.Q.setValueAtTime(p.p1_q || 1.5, now);
    p1.gain.setValueAtTime(p.p1_db || 0, now);
    p2.frequency.setValueAtTime(p.p2_f || 1250, now);
    p2.Q.setValueAtTime(p.p2_q || 1.8, now);
    p2.gain.setValueAtTime(p.p2_db || 0, now);
    p3.frequency.setValueAtTime(p.p3_f || 2550, now);
    p3.Q.setValueAtTime(p.p3_q || 1.4, now);
    p3.gain.setValueAtTime(p.p3_db || 0, now);
    hs.frequency.setValueAtTime(p.hs_f || 5400, now);
    hs.gain.setValueAtTime(p.hs_db || 0, now);
    lp.frequency.setValueAtTime(p.lp_min || 2400, now);
    shaper.curve = makeAsymCurve(p.drive, p.asym);
  }

  function ensureCtx() {
    if (!ctx) {
      ctx = new Ctx({ latencyHint: 'interactive' });

      hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.Q.value = 0.707;

      ls = ctx.createBiquadFilter();
      ls.type = 'lowshelf';

      p1 = ctx.createBiquadFilter();
      p1.type = 'peaking';

      p2 = ctx.createBiquadFilter();
      p2.type = 'peaking';

      p3 = ctx.createBiquadFilter();
      p3.type = 'peaking';

      hs = ctx.createBiquadFilter();
      hs.type = 'highshelf';

      lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.65;

      shaper = ctx.createWaveShaper();
      shaper.oversample = '2x';

      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 14;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.095;

      master = ctx.createGain();
      master.gain.value = soundOn ? 0.95 : 0;
      rideGate = ctx.createGain();
      rideGate.gain.value = paused ? 0 : 1;

      hp.connect(ls);
      ls.connect(p1);
      p1.connect(p2);
      p2.connect(p3);
      p3.connect(hs);
      hs.connect(lp);
      lp.connect(shaper);
      shaper.connect(comp);
      comp.connect(rideGate);
      rideGate.connect(master);
      master.connect(ctx.destination);

      applyProfile(curProfile);
      ctx.onstatechange = function () {
        diagnostic('state=' + ctx.state + ' loops=' + nodes.length);
        if (ctx.state === 'running' && !document.hidden && lastArr) {
          applyUpdates(lastArr, lastThr, lastLoad);
        }
      };
    }
    return ctx;
  }

  // Safari can require the end of a touch to resume an interrupted session.
  // Only resume here. Loop creation belongs to load(), never to async callbacks.
  function unlock() {
    if (document.hidden) return;
    ensureCtx();
    if (tests) resumeEffects();
    if (usingMedia && routeAudio.paused) {
      routeAudio.play().catch(function () {
        if (!usingMedia) return;
        directOutput();
        soundNotice('Playback paused. Tap Test Sound to retry.');
      });
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      ctx.resume().catch(function (err) {
        diagnostic('resume failed=' + err.name + ' state=' + ctx.state);
        soundNotice('Tap Test Sound to resume playback.');
      });
    }
  }

  ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'click', 'keydown'].forEach(function (ev) {
    window.addEventListener(ev, unlock, { passive: true, capture: true });
  });

  document.addEventListener('visibilitychange', function () {
    if (!ctx) return;
    if (!document.hidden) {
      unlock();
    } else if (ctx.state === 'running') {
      ctx.suspend().then(function () {
        if (!document.hidden) unlock();
      }).catch(function (err) { diagnostic('suspend failed=' + err.name); });
    }
  });

  function stopLoops() {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      try { n.src.stop(); } catch (e) {}
      try { n.src.disconnect(); } catch (e) {}
      try { n.gain.disconnect(); } catch (e) {}
    }
    nodes.length = 0;
    popBufs = [];
  }

  function decodeB64Pcm16(b64, sr) {
    var bin = atob(b64);
    var len = bin.length;
    var samples = len >> 1;
    var buf = ctx.createBuffer(1, samples, sr);
    var ch = buf.getChannelData(0);
    for (var i = 0; i < samples; i++) {
      var lo = bin.charCodeAt(i * 2);
      var hi = bin.charCodeAt(i * 2 + 1);
      var v = (hi << 8) | lo;
      if (v & 0x8000) v -= 0x10000;
      ch[i] = v / 32768.0;
    }
    return buf;
  }

  function startLoops(bank) {
    stopLoops();
    if (!bank.loops.length) return;
    ensureCtx();
    applyProfile(bank.profile);
    filterTarget = -1;
    lastApply = -1;
    glide = 0.0;
    var now = ctx.currentTime;
    for (var i = 0; i < bank.loops.length; i++) {
      var audioBuf = bank.loops[i];
      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0, now);
      var src = ctx.createBufferSource();
      src.buffer = audioBuf;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = audioBuf.duration;
      src.playbackRate.setValueAtTime(1.0, now);
      src.connect(gain);
      gain.connect(hp);
      var offset = audioBuf.duration > 0 ? ((i * 0.13) % audioBuf.duration) : 0;
      src.start(0, offset);
      nodes.push({ src: src, gain: gain, level: 0, rate: 1 });
    }
    popBufs = bank.pops;
    if (lastArr) applyUpdates(lastArr, lastThr, lastLoad);
  }

  function applyUpdates(arr, thr, load) {
    if (!ctx || !nodes.length || !arr) return;
    var now = ctx.currentTime;
    // A stalled frame (a landing burst, a phone hiccup, a resume) hands over one big step in pitch and level.
    // Glide across it instead of snapping, then ease back to the usual 18 ms over the next few frames.
    // Ordinary frames, even at 30 fps, never leave 18 ms.
    var gap = lastApply >= 0 ? now - lastApply : 0;
    lastApply = now;
    glide = Math.max(Math.min(0.09, gap * 0.5), glide * 0.8);
    var tc = Math.max(0.018, glide);
    var count = Math.min(nodes.length, arr.length >> 1);
    for (var i = 0; i < count; i++) {
      var g = arr[i * 2];
      var p = arr[i * 2 + 1];
      var n = nodes[i];
      if (n.level !== g) {
        n.gain.gain.setTargetAtTime(g, now, tc);
        n.level = g;
      }
      if (n.rate !== p && p > 0.05) {
        n.src.playbackRate.setTargetAtTime(p, now, tc);
        n.rate = p;
      }
    }
    var t = Math.max(0.0, Math.min(1.0, (thr || 0) * 0.85 + (load || 0) * 0.15));
    var fMin = curProfile.lp_min || 2200;
    var fMax = curProfile.lp_max || 6400;
    if (filterTarget !== t) {
      lp.frequency.setTargetAtTime(fMin + (fMax - fMin) * t, now, Math.max(0.022, tc));
      filterTarget = t;
    }
  }

  window.__mmEngine = {
    setOutput: setOutput,
    testSound: testSound,
    isRiding: function () { return riding; },
    loadBank: function (id, sr, payload) {
      ensureCtx();
      var data = JSON.parse(payload);
      // A numeric reference reuses PCM, never the playing source or its offset.
      var loops = [];
      data[0].forEach(function (sample) {
        loops.push(typeof sample === 'number' ? loops[sample] : decodeB64Pcm16(sample, sr));
      });
      var pops = data[1].map(function (sample) { return decodeB64Pcm16(sample, sr); });
      decoded = { id: id, loops: loops, pops: pops, profile: data[2], rpm: data[3] };
      mixFrame = new Float64Array(loops.length * 2);
      window.__mmEngine.reuse(id);
    },
    reuse: function (id) {
      if (!decoded || id !== decoded.id) return false;
      lastArr = null;
      lastThr = 0.0;
      lastLoad = 0.0;
      riding = true;
      if (soundStatus) soundStatus.hidden = true;
      window.dispatchEvent(new Event("mm-ride-change"));
      // Queued Web Audio sources wait on the context clock until the next unlock.
      startLoops(decoded);
      if (ctx) diagnostic('loaded loops=' + nodes.length + ' state=' + ctx.state);
      unlock();
      return true;
    },
    mix: function (first, rpm, thr, load, a, b, c, d, e, f) {
      if (!riding || !decoded) return;
      // Three layers per band. Retain the original 0.001 automation precision.
      for (var band = 0; band < decoded.rpm.length; band++) {
        var rate = Math.round(Math.max(0.3, Math.min(3.5, rpm / decoded.rpm[band])) * 1000) / 1000;
        for (var i = band * 3; i < band * 3 + 3; i++) {
          var g = (i >= first && i < first + 6) ? arguments[4 + i - first] : 0;
          mixFrame[2 * i] = Math.round(g * 1000) / 1000;
          mixFrame[2 * i + 1] = rate;
        }
      }
      lastArr = mixFrame;
      lastThr = Math.round(thr * 1000) / 1000;
      lastLoad = Math.round(load * 1000) / 1000;
      if (ctx && ctx.state === 'running') applyUpdates(lastArr, lastThr, lastLoad);
    },
    pop: function (idx, gainVal, rate) {
      if (!ctx || ctx.state !== 'running' || idx < 0 || idx >= popBufs.length) return;
      var buf = popBufs[idx];
      if (!buf) return;
      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.max(0.4, Math.min(2.0, rate || 1.0));
      var g = ctx.createGain();
      g.gain.value = Math.max(0.0, Math.min(2.0, gainVal || 0.5));
      src.connect(g);
      // Last index (clunk) bypasses exhaust EQ so gearbox click stays clean.
      g.connect(idx === popBufs.length - 1 ? comp : hp);
      src.onended = function () {
        try { src.disconnect(); } catch (e) {}
        try { g.disconnect(); } catch (e) {}
      };
      src.start(0);
    },
    stop: function () {
      riding = false;
      window.dispatchEvent(new Event("mm-ride-change"));
      lastArr = null;
      stopLoops();
    }
  };
})();
