/* The Last Bowman - Web Audio. Real recordings (Freesound, CC0) placed in stereo by bearing and muffled by distance,
   plus synthesised bow tension, aiming tones, shield, shouts and cues. Layers each have their own volume. */
(function (root) {
  'use strict';
  var FILES = ['creak', 'release', 'release2', 'whoosh', 'impact', 'thudwood', 'target', 'musket', 'musket2', 'rifle', 'farshot', 'volley', 'cock', 'cock2', 'ramrod',
    'drumroll', 'horn', 'whistle', 'horse', 'chop', 'chop2', 'anvil', 'anvil2', 'cheer', 'march', 'steps', 'fire', 'forest', 'river', 'village', 'wind', 'distant'];
  var LAYERS = ['amb', 'enemy', 'bow', 'aim', 'camp'];
  var fetched = {};
  function prefetch(base) { base = base || 'audio/'; FILES.forEach(function (k) { if (!fetched[k]) fetched[k] = fetch(base + k + '.mp3').then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).catch(function () { return null; }); }); }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function Sound() { this.ctx = null; this.buf = {}; this.failed = []; this.ready = false; this.vol = { master: 0.9, amb: 0.5, enemy: 0.85, bow: 0.9, aim: 0.6, camp: 0.8 }; this.loops = {}; this.lastPlay = {}; this.log = []; }
  var S = Sound.prototype;
  S.unlock = function () {
    var self = this;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    if (!this.ctx) {
      var AC = root.AudioContext || root.webkitAudioContext; if (!AC) return Promise.resolve(false);
      try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { this.ctx = new AC(); }
      this.build();
    }
    try { var b = this.ctx.createBuffer(1, 1, 22050), s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start(0); } catch (e) {}
    if (!this.silentEl && !navigator.audioSession && typeof Audio !== 'undefined') {
      try { var el = new Audio('audio/silence.mp3'); el.loop = true; el.volume = 0.01; el.setAttribute('playsinline', ''); var p = el.play(); if (p && p.catch) p.catch(function () {}); this.silentEl = el; } catch (e) {}
    }
    var r = this.ctx.state === 'suspended' && this.ctx.resume ? this.ctx.resume() : null;
    return Promise.resolve(r).then(function () { return self.load(); }).then(function () { return true; }, function () { return true; });
  };
  S.load = function () {
    var self = this; if (this.loading) return this.loading; prefetch();
    this.loading = Promise.all(FILES.map(function (k) {
      return fetched[k].then(function (ab) {
        if (!ab) { self.failed.push(k); return; }
        return new Promise(function (res) {
          var done = false, ok = function (b) { if (done) return; done = true; self.buf[k] = b; res(); }, bad = function () { if (done) return; done = true; self.failed.push(k); res(); };
          try { var p = self.ctx.decodeAudioData(ab.slice(0), ok, bad); if (p && p.then) p.then(ok, bad); } catch (e) { bad(); }
          setTimeout(bad, 8000);
        });
      });
    })).then(function () { self.ready = true; });
    return this.loading;
  };
  S.build = function () {
    var c = this.ctx, self = this;
    this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.connect(c.destination);
    this.master = c.createGain(); this.master.connect(this.comp);
    this.L = {}; LAYERS.forEach(function (k) { var g = c.createGain(); g.connect(self.master); self.L[k] = g; });
    this.duckG = c.createGain(); this.duckG.connect(this.L.amb); // ambience ducks under speech
    var n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = n;
    this.applyVol();
  };
  S.setVol = function (k, v) { this.vol[k] = v; this.applyVol(); };
  S.applyVol = function () {
    if (!this.ctx) return; var self = this, t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.05);
    LAYERS.forEach(function (k) { self.L[k].gain.setTargetAtTime(self.vol[k], t, 0.05); });
  };
  S.setDuck = function (on) { if (this.ctx) this.duckG.gain.setTargetAtTime(on ? 0.55 : 1, this.ctx.currentTime, 0.15); };
  S.out = function (layer) { return layer === 'amb' ? this.duckG : this.L[layer] || this.L.bow; };
  // a chain: gain -> lowpass (distance) -> panner -> layer
  S.chain = function (o) {
    var c = this.ctx, g = c.createGain(), dist = o.dist || 0, last = g;
    g.gain.value = (o.gain == null ? 1 : o.gain) / (1 + dist / 80);
    if (dist > 8) { var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = clamp(16000 - dist * 55, 1800, 16000); last.connect(lp); last = lp; }
    if (c.createStereoPanner) { var p = c.createStereoPanner(); p.pan.value = clamp(o.pan || 0, -1, 1); last.connect(p); last = p; g._pan = p; }
    last.connect(this.out(o.layer));
    return g;
  };
  S.panOf = function (bearing) { return clamp(bearing / 55, -1, 1); };
  // play a recording. o: {pan|bearing, dist, gain, rate, layer, at, offset, dur}
  S.play = function (name, o) {
    o = o || {}; this.log.push(name); if (this.log.length > 300) this.log.shift();
    if (!this.ctx || !this.buf[name]) return null;
    if (o.bearing != null) o.pan = this.panOf(o.bearing);
    var c = this.ctx, s = c.createBufferSource(); s.buffer = this.buf[name];
    s.playbackRate.value = o.rate || 1; var g = this.chain(o); s.connect(g);
    var at = c.currentTime + (o.at || 0);
    try { if (o.dur) s.start(at, o.offset || 0, o.dur); else s.start(at, o.offset || 0); } catch (e) {}
    return s;
  };
  S.loop = function (key, name, o) {
    o = o || {}; this.stopLoop(key);
    this.log.push('loop:' + name);
    if (!this.ctx || !this.buf[name]) return null;
    var c = this.ctx, s = c.createBufferSource(); s.buffer = this.buf[name]; s.loop = true; s.playbackRate.value = o.rate || 1;
    var g = this.chain(o), target = g.gain.value; g.gain.value = 0; g.gain.setTargetAtTime(target, c.currentTime, 0.6);
    s.connect(g); try { s.start(0, Math.random() * (this.buf[name].duration * 0.8)); } catch (e) {}
    this.loops[key] = { s: s, g: g, base: target };
    return this.loops[key];
  };
  S.moveLoop = function (key, bearing, dist, gain) {
    var l = this.loops[key]; if (!l || !this.ctx) return;
    var t = this.ctx.currentTime;
    if (l.g._pan) l.g._pan.pan.setTargetAtTime(this.panOf(bearing), t, 0.3);
    l.g.gain.setTargetAtTime((gain == null ? 1 : gain) / (1 + dist / 80), t, 0.4);
  };
  S.stopLoop = function (key, fade) {
    var l = this.loops[key]; if (!l) return; delete this.loops[key];
    try { var t = this.ctx.currentTime; l.g.gain.cancelScheduledValues(t); l.g.gain.setTargetAtTime(0, t, fade || 0.25); l.s.stop(t + (fade || 0.25) * 6); } catch (e) {}
  };
  S.stopAll = function () { var self = this; Object.keys(this.loops).forEach(function (k) { self.stopLoop(k, 0.2); }); this.aimOff(); this.drawEnd(); };
  S.tone = function (o) {
    if (!this.ctx) return 0; var c = this.ctx, t = c.currentTime + (o.at || 0), d = o.dur || 0.1;
    var osc = c.createOscillator(); osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(o.f, t); if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + d);
    var g = this.chain({ pan: o.pan, gain: 1, layer: o.layer || 'aim' }), e = c.createGain();
    e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(o.gain || 0.3, t + Math.min(0.01, d / 4)); e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    osc.connect(e); e.connect(g); osc.start(t); osc.stop(t + d + 0.05);
    return d;
  };
  S.noiseHit = function (o) {
    if (!this.ctx) return; var c = this.ctx, t = c.currentTime + (o.at || 0), d = o.dur || 0.2;
    var s = c.createBufferSource(); s.buffer = this.noise; var f = c.createBiquadFilter(); f.type = o.ftype || 'bandpass'; f.frequency.setValueAtTime(o.f || 1000, t); if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + d); f.Q.value = o.q || 1;
    var e = c.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(o.gain || 0.3, t + (o.attack || 0.01)); e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    var g = this.chain({ pan: o.pan, dist: o.dist, gain: 1, layer: o.layer || 'bow' });
    if (o.pan2 != null && g._pan) g._pan.pan.linearRampToValueAtTime(clamp(o.pan2, -1, 1), t + d);
    s.connect(f); f.connect(e); e.connect(g); s.start(t, Math.random()); s.stop(t + d + 0.05);
  };
  // ---------- the bow ----------
  S.drawStart = function () {
    if (!this.ctx) return; var c = this.ctx, t = c.currentTime;
    this.play('creak', { gain: 0.5, layer: 'bow', rate: 0.95 + Math.random() * 0.1 });
    if (this.dr) return;
    var o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 70;
    var f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 400; f.Q.value = 6;
    var g = c.createGain(); g.gain.value = 0.0001;
    var ns = c.createBufferSource(); ns.buffer = this.noise; ns.loop = true; var nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 8; var ng = c.createGain(); ng.gain.value = 0.0001;
    o.connect(f); f.connect(g); g.connect(this.L.bow); ns.connect(nf); nf.connect(ng); ng.connect(this.L.bow);
    o.start(t); ns.start(t);
    this.dr = { o: o, f: f, g: g, ns: ns, nf: nf, ng: ng };
  };
  // d 0..1 how far drawn, speed: change per second (for the creak), wob: fatigue shake
  S.drawSet = function (d, speed, wob) {
    if (!this.dr) return; var t = this.ctx.currentTime, r = this.dr;
    r.o.frequency.setTargetAtTime(70 + d * 150 + (wob || 0) * 25, t, 0.03);
    r.f.frequency.setTargetAtTime(300 + d * 900, t, 0.05);
    r.g.gain.setTargetAtTime(0.02 + d * 0.09, t, 0.05);
    r.nf.frequency.setTargetAtTime(600 + d * 1400, t, 0.05);
    r.ng.gain.setTargetAtTime(Math.min(0.25, Math.abs(speed) * 0.12) + (wob ? Math.abs(wob) * 0.05 : 0) + 0.0001, t, 0.04);
  };
  S.drawEnd = function () { var r = this.dr; if (!r) return; this.dr = null; var t = this.ctx.currentTime; try { r.g.gain.setTargetAtTime(0, t, 0.03); r.ng.gain.setTargetAtTime(0, t, 0.03); r.o.stop(t + 0.3); r.ns.stop(t + 0.3); } catch (e) {} };
  S.fullClick = function () { this.tone({ f: 2400, dur: 0.03, type: 'square', gain: 0.25, layer: 'bow' }); this.play('thudwood', { gain: 0.25, rate: 2.2, layer: 'bow' }); };
  S.loose = function (full) {
    this.drawEnd();
    this.play(full ? 'release' : 'release2', { gain: full ? 1 : 0.8, layer: 'bow' });
    if (full) { this.tone({ f: 110, f2: 70, dur: 0.35, type: 'triangle', gain: 0.35, layer: 'bow' }); this.noiseHit({ f: 300, f2: 120, dur: 0.18, gain: 0.25, ftype: 'lowpass', layer: 'bow' }); }
  };
  S.flight = function (bearing, dist) { this.play('whoosh', { pan: 0, gain: 0.6, layer: 'bow', rate: 1.1 }); this.noiseHit({ f: 2500, f2: 900, dur: Math.min(1.2, 0.3 + dist / 160), gain: 0.12, pan: 0, pan2: this.panOf(bearing), layer: 'bow' }); };
  S.letDownSound = function () { this.drawEnd(); this.noiseHit({ f: 700, f2: 300, dur: 0.3, gain: 0.12, layer: 'bow' }); };
  // ---------- aiming ----------
  S.aimSet = function (on, pan, close, locked, wob) {
    if (!this.ctx) return; var c = this.ctx, t = c.currentTime;
    if (!on) { this.aimOff(); return; }
    if (!this.am) {
      var o = c.createOscillator(); o.type = 'sine'; var g = c.createGain(); g.gain.value = 0.0001;
      var p = c.createStereoPanner ? c.createStereoPanner() : null; o.connect(g); if (p) { g.connect(p); p.connect(this.L.aim); } else g.connect(this.L.aim);
      o.start(t); this.am = { o: o, g: g, p: p, lastBell: 0 };
    }
    var a = this.am, f = 220 + 700 * close * close + (wob || 0) * 40;
    a.o.frequency.setTargetAtTime(f, t, 0.04); a.g.gain.setTargetAtTime(locked ? 0.05 : 0.13, t, 0.05);
    if (a.p) a.p.pan.setTargetAtTime(clamp(pan, -1, 1), t, 0.05);
    if (locked && t - a.lastBell > 0.3) { a.lastBell = t; this.tone({ f: 1568, dur: 0.22, type: 'sine', gain: 0.22, layer: 'aim' }); this.tone({ f: 2349, dur: 0.15, type: 'sine', gain: 0.08, layer: 'aim' }); }
  };
  S.aimOff = function () { var a = this.am; if (!a) return; this.am = null; var t = this.ctx.currentTime; try { a.g.gain.setTargetAtTime(0, t, 0.03); a.o.stop(t + 0.3); } catch (e) {} };
  // ---------- battle sounds ----------
  S.gun = function (kind, bearing, dist, at) {
    var name = kind === 'baker' || kind === 'rifle' ? 'rifle' : dist > 170 ? 'farshot' : Math.random() < 0.5 ? 'musket' : 'musket2';
    this.play(name, { bearing: bearing, dist: dist, gain: 1, layer: 'enemy', at: at || 0, rate: kind === 'blunderbuss' ? 0.8 : 0.95 + Math.random() * 0.1 });
  };
  S.volleySound = function (bearing, dist, n) {
    this.play('volley', { bearing: bearing, dist: dist, gain: 1, layer: 'enemy' });
    for (var i = 0; i < Math.min(n, 5); i++) this.gun('musket', bearing + (Math.random() - 0.5) * 10, dist, Math.random() * 0.18);
  };
  S.whiz = function (bearing) { var p = this.panOf(bearing) * 0.6; this.noiseHit({ f: 3800, f2: 1400, dur: 0.22, q: 3, gain: 0.25, pan: p, pan2: -p, layer: 'enemy', at: 0.15 + Math.random() * 0.2 }); };
  S.ballThud = function () { this.play('thudwood', { gain: 0.5, rate: 0.6 + Math.random() * 0.3, pan: (Math.random() - 0.5) * 0.8, layer: 'enemy', at: 0.2 + Math.random() * 0.2 }); };
  S.shieldUp = function () { this.noiseHit({ f: 500, f2: 1600, dur: 0.18, gain: 0.3, layer: 'bow' }); this.tone({ f: 90, f2: 60, dur: 0.18, type: 'sine', gain: 0.5, layer: 'bow', at: 0.12 }); this.play('thudwood', { gain: 0.5, rate: 0.7, layer: 'bow', at: 0.12 }); };
  S.shieldDown = function () { this.noiseHit({ f: 900, f2: 400, dur: 0.15, gain: 0.08, layer: 'bow' }); };
  S.shieldHit = function (n, iron) {
    for (var i = 0; i < n; i++) { var at = 0.15 + i * 0.07 + Math.random() * 0.05; this.play('thudwood', { gain: 0.9, rate: 1.1 + Math.random() * 0.3, layer: 'bow', at: at }); if (iron) this.tone({ f: 2200 + Math.random() * 300, dur: 0.35, type: 'triangle', gain: 0.12, layer: 'bow', at: at }); }
  };
  S.hurt = function () { this.tone({ f: 70, f2: 40, dur: 0.4, type: 'sine', gain: 0.8, layer: 'bow', at: 0.1 }); this.noiseHit({ f: 300, dur: 0.3, gain: 0.4, ftype: 'lowpass', layer: 'bow', at: 0.1 }); this.tone({ f: 55, dur: 0.12, gain: 0.5, layer: 'bow', at: 0.7 }); this.tone({ f: 55, dur: 0.12, gain: 0.4, layer: 'bow', at: 0.95 }); };
  S.notReady = function () { this.tone({ f: 180, dur: 0.15, type: 'square', gain: 0.12, layer: 'aim' }); };
  S.readyCue = function () { this.tone({ f: 880, dur: 0.06, gain: 0.12, layer: 'aim' }); };
  // a short wordless shout: o.kind 'order' (deep, falling) or 'pain'/'panic' (higher)
  S.shout = function (bearing, dist, kind, at) {
    if (!this.ctx) return; var c = this.ctx, t = c.currentTime + (at || 0), d = kind === 'order' ? 0.5 : 0.35;
    var f0 = kind === 'order' ? 150 : kind === 'panic' ? 260 : 210;
    var o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0 * 1.15, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.8, t + d);
    var out = this.chain({ bearing: bearing, pan: this.panOf(bearing), dist: dist, gain: 0.6, layer: 'enemy' });
    [[700, 8, 1], [1150, 10, 0.6], [2500, 12, 0.25]].forEach(function (fm) {
      var f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fm[0] * (kind === 'order' ? 0.9 : 1.05); f.Q.value = fm[1];
      var g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(fm[2], t + 0.04); g.gain.setValueAtTime(fm[2], t + d * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(f); f.connect(g); g.connect(out);
    });
    o.start(t); o.stop(t + d + 0.05);
  };
  S.hitEnemy = function (bearing, dist, wood) { this.play(wood ? 'thudwood' : 'impact', { bearing: bearing, dist: dist * 0.5, gain: 1, layer: 'bow', at: Math.min(1.2, 0.15 + dist / 220) }); };
  S.fall = function (bearing, dist, at) { var a = (at || 0) + Math.min(1.2, 0.15 + dist / 220) + 0.15; this.noiseHit({ f: 400, dur: 0.35, gain: 0.5, ftype: 'lowpass', pan: this.panOf(bearing), dist: dist * 0.4, layer: 'enemy', at: a }); this.tone({ f: 80, f2: 50, dur: 0.2, gain: 0.4, layer: 'enemy', pan: this.panOf(bearing), at: a }); this.shout(bearing, dist * 0.5, 'pain', a - 0.1); };
  S.missLand = function (bearing, dist) { this.noiseHit({ f: 1200, dur: 0.12, gain: 0.15, pan: this.panOf(bearing), dist: dist * 0.5, layer: 'bow', at: Math.min(1.3, 0.2 + dist / 200) }); };
  S.fireBurst = function (bearing, dist) { var at = Math.min(1.2, 0.15 + dist / 220); this.noiseHit({ f: 300, f2: 1500, dur: 0.6, gain: 0.6, ftype: 'lowpass', pan: this.panOf(bearing), layer: 'bow', at: at }); this.play('fire', { bearing: bearing, dist: dist * 0.5, gain: 0.8, layer: 'bow', at: at, dur: 2.5 }); };
  S.ok = function () { this.tone({ f: 660, dur: 0.1, gain: 0.25 }); this.tone({ f: 990, dur: 0.14, gain: 0.25, at: 0.11 }); };
  S.bad = function () { this.tone({ f: 330, dur: 0.12, gain: 0.2, type: 'triangle' }); this.tone({ f: 247, dur: 0.18, gain: 0.2, type: 'triangle', at: 0.12 }); };
  S.warn = function () { this.tone({ f: 988, dur: 0.09, type: 'square', gain: 0.18 }); this.tone({ f: 740, dur: 0.12, type: 'square', gain: 0.18, at: 0.11 }); };
  S.knock = function (accent, at) { this.tone({ f: accent ? 1200 : 800, dur: 0.05, type: 'triangle', gain: 0.35, layer: 'camp', at: at || 0 }); };
  S.suspend = function () { if (this.ctx && this.ctx.suspend) try { this.ctx.suspend(); } catch (e) {} };
  S.resume = function () { if (this.ctx && this.ctx.resume) try { this.ctx.resume(); } catch (e) {} };
  root.LBSound = Sound; root.LBSoundPrefetch = prefetch; root.LBSoundFiles = FILES;
})(this);
