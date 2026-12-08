// 声音：镇上每一种响动都是当场算出来的（WebAudio 合成），仓库里没有一个音频文件。
// 好处是不用担心版权、不用等下载；代价是每一声都得自己"做"出来。
//
// 三层总线，各管各的：
//   ambient —— 环境床：风、鸟、虫、喷泉、烤炉、放映机
//   sfx     —— 动作声：脚步、拿货、收银、上币、开门、木椅吱呀、蛋壳裂
//   music   —— 一点点琴，不是配乐，是屋里有人在做事的那种底子
//
// 浏览器不允许页面一打开就出声，所以第一次点/按键盘时才 unlock()。
// 在此之前所有播放函数都直接返回，不会排队憋一堆声音在解锁的瞬间一起炸出来。

const SAVE_KEY = 'my-world-audio-v1';

// 脚下是什么，声音就不一样。band = 鞋底摩擦的带通中心，thump = 落脚的低频
const SURFACES = {
  wood: { band: 980, q: 1.15, decay: 0.085, peak: 0.3, thump: 82, thumpPeak: 0.2, thumpDecay: 0.075 },
  stone: { band: 2350, q: 0.9, decay: 0.06, peak: 0.27, thump: 118, thumpPeak: 0.15, thumpDecay: 0.05 },
  tile: { band: 3050, q: 1.05, decay: 0.05, peak: 0.23, thump: 132, thumpPeak: 0.12, thumpDecay: 0.045 },
  grass: { band: 1550, q: 0.65, decay: 0.13, peak: 0.16, thump: 60, thumpPeak: 0.09, thumpDecay: 0.09 },
  carpet: { band: 640, q: 0.8, decay: 0.11, peak: 0.12, thump: 70, thumpPeak: 0.07, thumpDecay: 0.08 }
};

// 每个场景的空气不一样：风多大、有多"闷"、有没有水声
const BEDS = {
  street: { wind: 0.2, air: 0.1, low: 380, band: 1150, water: 0, hum: 0 },
  streetNight: { wind: 0.13, air: 0.045, low: 300, band: 880, water: 0, hum: 0 },
  park: { wind: 0.26, air: 0.15, low: 430, band: 1350, water: 0.1, hum: 0 },
  parkNight: { wind: 0.16, air: 0.08, low: 350, band: 1000, water: 0.07, hum: 0 },
  room: { wind: 0.05, air: 0.018, low: 215, band: 620, water: 0, hum: 0 },
  shop: { wind: 0.08, air: 0.04, low: 285, band: 800, water: 0, hum: 0 },
  bakery: { wind: 0.07, air: 0.03, low: 260, band: 760, water: 0, hum: 0.055 },
  cinema: { wind: 0.035, air: 0.008, low: 180, band: 500, water: 0, hum: 0 }
};

// 五声音阶：随便怎么落都不难听，所以琴可以自己弹
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function createAudio({ volume = 0.8 } = {}) {
  let ctx = null;
  let master = null;
  let analyser = null;
  let meter = null;
  let buses = {};
  let noiseBuf = null;
  let musicDelay = null;
  let unlocked = false;
  let muted = false;
  let level = volume;
  let failed = false;

  // 当前环境
  let scene = { kind: 'street', night: false, buildingId: null };
  let pendingScene = { ...scene };
  let bed = null;          // 环境床的节点组
  let bedKey = null;
  let eventTimer = 5;
  let washerTimer = 3;
  let musicTimer = 5;
  let musicStep = 0;

  // 走路 / 打字 / 片子
  let stepPhase = 0;
  let typingPhase = 0;
  let film = { on: false, time: 0, pad: null, section: -1, walkPhase: 0, line: -1 };
  let projector = null;

  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (saved) {
      if (typeof saved.volume === 'number') level = Math.max(0, Math.min(1, saved.volume));
      muted = Boolean(saved.muted);
    }
  } catch (e) { /* 隐私模式：不存就是了 */ }

  function persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ volume: +level.toFixed(2), muted })); } catch (e) { /* 存不下不挡流程 */ }
  }

  /* ---------------- 基础节点 ---------------- */

  function makeNoise(seconds = 2.4) {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // 粉噪声：比白噪声柔，风声靠它才不刺
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.86 + white * 0.14;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  function ensure() {
    if (ctx || failed) return ctx;
    const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!AC) { failed = true; return null; }
    try {
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 22;
      comp.ratio.value = 3.2;
      comp.attack.value = 0.004;
      comp.release.value = 0.22;
      master = ctx.createGain();
      master.gain.value = muted ? 0.0001 : level;
      // 总线上挂个表头：不是给人看的，是让自检能确认"真的出声了"，不是只跑了个函数
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      master.connect(analyser);
      analyser.connect(comp);
      comp.connect(ctx.destination);
      const bus = (value) => {
        const g = ctx.createGain();
        g.gain.value = value;
        g.connect(master);
        return g;
      };
      buses = { amb: bus(0.6), sfx: bus(1), mus: bus(0.4) };
      noiseBuf = makeNoise(2.4);
      // 琴要给一点回声，不然像电子表在响
      musicDelay = ctx.createDelay(1);
      musicDelay.delayTime.value = 0.29;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.26;
      const wet = ctx.createGain();
      wet.gain.value = 0.45;
      musicDelay.connect(feedback);
      feedback.connect(musicDelay);
      musicDelay.connect(wet);
      wet.connect(buses.mus);
    } catch (error) {
      console.warn('WebAudio 建不起来，这个浏览器就只能是无声的', error);
      failed = true;
      ctx = null;
    }
    return ctx;
  }

  // 只有真的在跑才发声：挂起状态下排进去的声音，会在解锁的瞬间一起爆出来
  function live() {
    return Boolean(ctx && unlocked && !muted && ctx.state === 'running');
  }

  function noiseSource(loop = false) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = loop;
    return src;
  }

  function tone(o = {}) {
    if (!live()) return null;
    const t0 = ctx.currentTime + (o.at || 0);
    const attack = o.attack ?? 0.006;
    const decay = o.decay ?? 0.2;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, o.freq || 440), t0);
    if (o.to) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + (o.glide ?? attack + decay * 0.6));
    }
    const gain = ctx.createGain();
    const peak = Math.max(0.0002, o.peak ?? 0.12);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    let tail = gain;
    if (o.pan) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, o.pan));
      gain.connect(pan);
      tail = pan;
    }
    osc.connect(gain);
    tail.connect(o.bus || buses.sfx);
    osc.start(t0);
    osc.stop(t0 + attack + decay + 0.06);
    return osc;
  }

  function noiseHit(o = {}) {
    if (!live()) return null;
    const t0 = ctx.currentTime + (o.at || 0);
    const attack = o.attack ?? 0.004;
    const decay = o.decay ?? 0.15;
    const src = noiseSource(false);
    src.playbackRate.value = o.rate ?? 1;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter || 'bandpass';
    filter.frequency.setValueAtTime(Math.max(40, o.freq || 1200), t0);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(Math.max(40, o.to), t0 + (o.sweep ?? attack + decay));
    filter.Q.value = o.q ?? 1;
    const gain = ctx.createGain();
    const peak = Math.max(0.0002, o.peak ?? 0.16);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    let tail = gain;
    if (o.pan) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, o.pan));
      gain.connect(pan);
      tail = pan;
    }
    src.connect(filter);
    filter.connect(gain);
    tail.connect(o.bus || buses.sfx);
    src.start(t0, Math.random() * 1.4);
    src.stop(t0 + attack + decay + 0.06);
    return src;
  }

  /* ---------------- 解锁 ---------------- */

  function unlock() {
    if (!ensure()) return false;
    unlocked = true;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    buildBed();
    applyBed(pendingScene);
    return true;
  }

  /* ---------------- 脚步 ---------------- */

  function step(surface = 'wood', scale = 1) {
    if (!live()) return;
    const cfg = SURFACES[surface] || SURFACES.wood;
    const jitter = rnd(0.86, 1.14) * scale;
    noiseHit({
      freq: cfg.band * rnd(0.9, 1.15),
      q: cfg.q,
      peak: cfg.peak * jitter,
      decay: cfg.decay,
      attack: 0.003
    });
    // 落脚的低频，室内木地板才有"咯"的那一下
    tone({
      freq: cfg.thump * rnd(0.95, 1.06),
      to: cfg.thump * 0.7,
      type: 'sine',
      peak: cfg.thumpPeak * jitter,
      attack: 0.004,
      decay: cfg.thumpDecay,
      glide: cfg.thumpDecay
    });
  }

  // 走多少米落地一次：走快了步子变大，不是频率变高
  function walk(dt, { surface = 'wood', speed = 0, moving = false } = {}) {
    if (!moving || speed <= 0.1) {
      stepPhase = Math.min(stepPhase, 0.4);
      return;
    }
    const stride = 1.95 + speed * 0.12;
    const before = Math.floor(stepPhase / stride);
    stepPhase += speed * dt;
    if (Math.floor(stepPhase / stride) > before) {
      step(surface);
    }
  }

  /* ---------------- 打字 ---------------- */

  function typing(dt, charsPerSecond = 0) {
    if (!live() || charsPerSecond <= 0) return;
    // 每三四个字符落一个字，快慢跟着"敲"的速度走
    typingPhase += dt * Math.min(charsPerSecond / 3.2, 15);
    while (typingPhase >= 1) {
      typingPhase -= 1;
      const high = Math.random() < 0.45;
      noiseHit({
        freq: high ? rnd(2600, 3400) : rnd(1500, 2100),
        q: 1.6,
        peak: rnd(0.022, 0.05),
        decay: rnd(0.02, 0.045),
        attack: 0.002,
        pan: rnd(-0.25, 0.25)
      });
    }
  }

  /* ---------------- 环境床 ---------------- */

  function buildBed() {
    if (bed || !ctx) return bed;
    const root = ctx.createGain();
    root.gain.value = 0.0001;
    root.connect(buses.amb);

    // 风：低频噪声，忽大忽小靠一个很慢的 LFO
    const wind = noiseSource(true);
    const windLow = ctx.createBiquadFilter();
    windLow.type = 'lowpass';
    windLow.frequency.value = 380;
    windLow.Q.value = 0.4;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.2;
    wind.connect(windLow);
    windLow.connect(windGain);
    windGain.connect(root);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.07;
    lfo.connect(lfoDepth);
    lfoDepth.connect(windGain.gain);

    // 空气：中高频的一层"沙"，街上和公园靠它撑开空间
    const air = noiseSource(true);
    const airBand = ctx.createBiquadFilter();
    airBand.type = 'bandpass';
    airBand.frequency.value = 1150;
    airBand.Q.value = 0.55;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.1;
    air.connect(airBand);
    airBand.connect(airGain);
    airGain.connect(root);

    // 水：只在公园开，喷泉那种细碎的水声
    const water = noiseSource(true);
    const waterBand = ctx.createBiquadFilter();
    waterBand.type = 'bandpass';
    waterBand.frequency.value = 900;
    waterBand.Q.value = 0.9;
    const waterGain = ctx.createGain();
    waterGain.gain.value = 0.0001;
    water.connect(waterBand);
    waterBand.connect(waterGain);
    waterGain.connect(root);
    const waterLfo = ctx.createOscillator();
    waterLfo.frequency.value = 0.9;
    const waterDepth = ctx.createGain();
    waterDepth.gain.value = 0.012;
    waterLfo.connect(waterDepth);
    waterDepth.connect(waterGain.gain);

    // 烤炉 / 冰箱：一点低频嗡嗡，室内才像有机器在转
    const hum = ctx.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 57;
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 180;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.0001;
    hum.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(root);

    wind.start();
    air.start();
    water.start();
    waterLfo.start();
    lfo.start();
    hum.start();

    // 雨：一层"沙"是雨幕本身，一层高频是打在屋檐和地上的细碎噼啪。
    // 室内只剩闷掉的那一层——隔着窗听雨，高频最先没
    const rain = noiseSource(true);
    const rainLow = ctx.createBiquadFilter();
    rainLow.type = 'lowpass';
    rainLow.frequency.value = 1500;
    rainLow.Q.value = 0.5;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.0001;
    rain.connect(rainLow);
    rainLow.connect(rainGain);
    rainGain.connect(root);

    const patter = noiseSource(true);
    const patterBand = ctx.createBiquadFilter();
    patterBand.type = 'bandpass';
    patterBand.frequency.value = 3200;
    patterBand.Q.value = 0.8;
    const patterGain = ctx.createGain();
    patterGain.gain.value = 0.0001;
    patter.connect(patterBand);
    patterBand.connect(patterGain);
    patterGain.connect(root);

    // 雨点砸在地上的密度：一个很快但很浅的抖动，让它不像一条死噪声
    const patterLfo = ctx.createOscillator();
    patterLfo.frequency.value = 7.3;
    const patterDepth = ctx.createGain();
    patterDepth.gain.value = 0.0001;
    patterLfo.connect(patterDepth);
    patterDepth.connect(patterGain.gain);
    rain.start();
    patter.start();
    patterLfo.start();

    bed = {
      root, windGain, windLow, airGain, airBand, waterGain, humGain,
      rainGain, rainLow, patterGain, patterDepth
    };
    return bed;
  }

  function bedKeyFor(state) {
    if (state.kind === 'street') return state.night ? 'streetNight' : 'street';
    if (state.kind === 'park') return state.night ? 'parkNight' : 'park';
    if (BEDS[state.kind]) return state.kind;
    return 'room';
  }

  function applyBed(state) {
    if (!bed || !ctx) return;
    const key = bedKeyFor(state);
    if (key === bedKey) return;
    bedKey = key;
    const preset = BEDS[key] || BEDS.room;
    const t = ctx.currentTime;
    bed.root.gain.cancelScheduledValues(t);
    bed.root.gain.setTargetAtTime(0.0001, t, 0.1);
    bed.root.gain.setTargetAtTime(1, t + 0.45, 0.6);
    bed.windGain.gain.setTargetAtTime(preset.wind, t, 0.5);
    bed.windLow.frequency.setTargetAtTime(preset.low, t, 0.5);
    bed.airGain.gain.setTargetAtTime(preset.air, t, 0.5);
    bed.airBand.frequency.setTargetAtTime(preset.band, t, 0.5);
    bed.waterGain.gain.setTargetAtTime(preset.water || 0.0001, t, 0.8);
    bed.humGain.gain.setTargetAtTime(preset.hum || 0.0001, t, 0.8);
  }

  function setScene(next = {}) {
    scene = {
      kind: next.kind || scene.kind,
      night: Boolean(next.night),
      buildingId: next.buildingId ?? null
    };
    pendingScene = { ...scene };
    if (!bed) return scene;
    applyBed(scene);
    return scene;
  }

  /* ---------------- 雨 ---------------- */

  let rainLevel = 0;
  let rainIndoor = false;

  // 雨不是"开/关"：intensity 从 0 慢慢爬到 1，声音跟着厚起来。
  // 进了屋不是关掉，是把高频闷掉、音量压下去——隔着窗听雨才是那个声音
  function setRain(value = 0, { indoor = false } = {}) {
    const next = Math.max(0, Math.min(1, Number(value) || 0));
    rainLevel = next;
    rainIndoor = Boolean(indoor);
    if (!bed || !ctx) return next;
    const t = ctx.currentTime;
    bed.rainGain.gain.setTargetAtTime(indoor ? next * 0.12 : next * 0.26, t, 0.9);
    bed.rainLow.frequency.setTargetAtTime(indoor ? 460 : 1500, t, 0.9);
    bed.patterGain.gain.setTargetAtTime(indoor ? Math.max(0.0001, next * 0.012) : Math.max(0.0001, next * 0.06), t, 0.9);
    bed.patterDepth.gain.setTargetAtTime(next * 0.03, t, 0.9);
    return next;
  }

  /* ---------------- 场景里的小事件 ---------------- */

  function bird() {
    if (!live()) return;
    const notes = Math.random() < 0.5 ? 2 : 3;
    const base = rnd(1900, 2900);
    for (let i = 0; i < notes; i += 1) {
      const at = i * rnd(0.07, 0.12);
      const up = Math.random() < 0.7;
      tone({
        freq: base * rnd(0.94, 1.06),
        to: up ? base * rnd(1.25, 1.55) : base * rnd(0.72, 0.86),
        type: 'sine',
        peak: rnd(0.05, 0.1),
        attack: 0.008,
        decay: rnd(0.05, 0.09),
        at,
        pan: rnd(-0.8, 0.8),
        bus: buses.amb
      });
    }
  }

  function cricket() {
    if (!live()) return;
    const pulses = 3 + Math.floor(Math.random() * 2);
    const freq = rnd(4200, 4900);
    for (let i = 0; i < pulses; i += 1) {
      noiseHit({
        freq,
        q: 14,
        peak: rnd(0.03, 0.06),
        attack: 0.006,
        decay: 0.03,
        at: i * 0.075,
        pan: rnd(-0.7, 0.7),
        bus: buses.amb
      });
    }
  }

  function droplet() {
    if (!live()) return;
    tone({
      freq: rnd(900, 1500),
      to: rnd(1900, 2600),
      type: 'sine',
      peak: rnd(0.02, 0.045),
      attack: 0.004,
      decay: 0.05,
      pan: rnd(-0.5, 0.5),
      bus: buses.amb
    });
  }

  function washerCycle() {
    if (!live()) return;
    // 滚筒转一圈：低频闷响 + 一点水花
    tone({ freq: 52, to: 40, type: 'sine', peak: 0.09, attack: 0.05, decay: 0.5, bus: buses.amb });
    noiseHit({ freq: 320, q: 5, peak: 0.05, attack: 0.08, decay: 0.55, bus: buses.amb });
    if (Math.random() < 0.4) {
      noiseHit({ freq: 1400, q: 2, peak: 0.02, attack: 0.02, decay: 0.18, at: 0.3, bus: buses.amb });
    }
  }

  function ambientEvent() {
    const night = scene.night;
    if (scene.kind === 'street') {
      if (night) cricket(); else bird();
    } else if (scene.kind === 'park') {
      if (night) { cricket(); if (Math.random() < 0.5) droplet(); }
      else { bird(); if (Math.random() < 0.7) droplet(); }
    } else if (scene.kind === 'bakery') {
      // 烤炉门开合、托盘碰一下
      if (Math.random() < 0.5) {
        noiseHit({ freq: 2200, q: 3, peak: 0.03, decay: 0.09, attack: 0.002, bus: buses.amb });
      }
    } else if (scene.kind === 'cinema' && !film.on) {
      // 空场子的电流声
      if (Math.random() < 0.3) noiseHit({ freq: 5200, q: 6, peak: 0.012, decay: 0.1, bus: buses.amb });
    }
  }

  function eventDelay() {
    const night = scene.night;
    if (scene.kind === 'street') return night ? rnd(1.6, 4.2) : rnd(3.5, 9);
    if (scene.kind === 'park') return night ? rnd(1.4, 3.6) : rnd(2.2, 6);
    if (scene.kind === 'bakery') return rnd(4, 11);
    if (scene.kind === 'cinema') return rnd(3, 8);
    return rnd(6, 14);
  }

  /* ---------------- 琴 ---------------- */

  function musicBox(freq, peak = 0.045) {
    if (!live()) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.5);
    osc.connect(gain);
    gain.connect(buses.mus);
    gain.connect(musicDelay);
    osc.start(t0);
    osc.stop(t0 + 1.6);
    // 泛音一点点，像琴弦而不是纯音
    tone({ freq: freq * 2, type: 'sine', peak: peak * 0.32, attack: 0.004, decay: 0.6, bus: buses.mus });
  }

  function musicTick() {
    const roots = [261.63, 293.66, 349.23, 220];
    const root = roots[Math.floor(musicStep / 6) % roots.length];
    const semitone = pick(PENTA);
    musicBox(root * Math.pow(2, semitone / 12), rnd(0.03, 0.055));
    musicStep += 1;
  }

  /* ---------------- 影院 ---------------- */

  function padChord(freqs, peak = 0.05) {
    if (!live()) return null;
    const t0 = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 2.2);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 780;
    filter.Q.value = 0.6;
    const nodes = [];
    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.detune.value = rnd(-6, 6);
      osc.connect(filter);
      osc.start(t0);
      nodes.push(osc);
    }
    // 一点点三角波垫底，纯正弦太"医院"
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.value = freqs[0] / 2;
    body.connect(filter);
    body.start(t0);
    nodes.push(body);
    filter.connect(gain);
    gain.connect(buses.mus);
    return { gain, nodes };
  }

  function stopPad(handle, fade = 1.6) {
    if (!handle || !ctx) return;
    const t = ctx.currentTime;
    handle.gain.gain.cancelScheduledValues(t);
    handle.gain.gain.setTargetAtTime(0.0001, t, fade / 3);
    for (const node of handle.nodes) {
      try { node.stop(t + fade); } catch (e) { /* 已经停了 */ }
    }
  }

  const FILM_SECTIONS = [
    { from: 0, to: 7.5, chord: [110, 164.81, 220, 261.63] },
    { from: 7.5, to: 27, chord: [98, 146.83, 196, 246.94] },
    { from: 27, to: 34, chord: [130.81, 196, 261.63, 329.63] }
  ];
  // 字幕出现的位置：给一行很轻的"翻页"声
  const FILM_LINES = [9, 13.5, 18, 22.5];

  function projectorOn(on) {
    if (!ensure()) return;
    if (on && !projector) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 60;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 220;
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(buses.amb);
      osc.start();
      gain.gain.setTargetAtTime(0.05, ctx.currentTime, 0.8);
      projector = { osc, gain };
      // 放映机的齿孔声
      noiseHit({ freq: 3200, q: 4, peak: 0.02, decay: 0.05, bus: buses.amb });
    } else if (!on && projector) {
      const handle = projector;
      projector = null;
      handle.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.35);
      try { handle.osc.stop(ctx.currentTime + 1.4); } catch (e) { /* 已停 */ }
    }
  }

  function filmStart() {
    film.on = true;
    film.time = 0;
    film.section = -1;
    film.line = -1;
    film.walkPhase = 0;
    if (!live()) return;
    projectorOn(true);
    // 开场那一记"灯暗下来"
    noiseHit({ freq: 900, to: 200, q: 0.8, peak: 0.09, attack: 0.05, decay: 0.9, bus: buses.amb });
    tone({ freq: 55, to: 44, type: 'sine', peak: 0.12, attack: 0.1, decay: 1.2, bus: buses.amb });
  }

  function filmStop() {
    if (!film.on && !projector) return;
    film.on = false;
    film.section = -1;
    if (film.pad) {
      stopPad(film.pad, 1.2);
      film.pad = null;
    }
    projectorOn(false);
  }

  function filmUpdate(dt, time) {
    if (!film.on) return;
    film.time = time;
    if (!live()) return;
    // 分段换和弦
    const index = FILM_SECTIONS.findIndex((section) => time >= section.from && time < section.to);
    if (index >= 0 && index !== film.section) {
      film.section = index;
      stopPad(film.pad, 1.8);
      film.pad = padChord(FILM_SECTIONS[index].chord, index === 1 ? 0.05 : 0.04);
      if (index === 1) {
        // 从片头字幕切到夜色：一声很轻的风
        noiseHit({ freq: 420, to: 1400, q: 0.6, peak: 0.06, attack: 0.4, decay: 1.2, bus: buses.amb });
      }
      if (index === 2) {
        // 出字幕：一记收束
        tone({ freq: 261.63, type: 'sine', peak: 0.07, attack: 0.02, decay: 2.2, bus: buses.mus });
      }
    }
    // 片子里那个人一直在走，脚步声跟着他的步频
    if (time > 8 && time < 23) {
      const phase = Math.sin(time * 6.4);
      if (film.walkPhase >= 0 && phase < 0 && film.time % 34 > 8) {
        noiseHit({ freq: rnd(700, 900), q: 1.2, peak: 0.035, decay: 0.08, pan: -0.4, bus: buses.amb });
      }
      film.walkPhase = phase;
    }
    // 字幕出现的一下轻响
    for (let i = 0; i < FILM_LINES.length; i += 1) {
      const at = FILM_LINES[i];
      if (time >= at && time < at + dt && film.line !== i) {
        film.line = i;
        tone({ freq: 1046.5, type: 'sine', peak: 0.022, attack: 0.004, decay: 0.5, bus: buses.mus });
      }
    }
  }

  /* ---------------- 动作声 ---------------- */

  const SFX = {
    // 拿货：纸盒被拎起来的一下
    pick() {
      noiseHit({ freq: 2600, q: 2.2, peak: 0.07, decay: 0.045, attack: 0.002 });
      noiseHit({ freq: 1100, q: 1.4, peak: 0.045, decay: 0.1, at: 0.045 });
    },
    // 收银：抽屉"咔" + 两声提示音
    checkout() {
      noiseHit({ freq: 1800, q: 1.2, peak: 0.09, decay: 0.07, attack: 0.002 });
      tone({ freq: 1568, type: 'sine', peak: 0.09, attack: 0.004, decay: 0.1, at: 0.06 });
      tone({ freq: 2093, type: 'sine', peak: 0.075, attack: 0.004, decay: 0.16, at: 0.14 });
      noiseHit({ freq: 420, q: 0.9, peak: 0.06, decay: 0.18, at: 0.05 });
    },
    // 进账：钱币落进铁盒
    coin() {
      tone({ freq: 1318.5, type: 'sine', peak: 0.06, attack: 0.003, decay: 0.18 });
      tone({ freq: 1975.5, type: 'sine', peak: 0.045, attack: 0.003, decay: 0.26, at: 0.045 });
      noiseHit({ freq: 5200, q: 3, peak: 0.02, decay: 0.08, at: 0.01 });
    },
    // 不行：两声往下掉
    deny() {
      tone({ freq: 220, to: 180, type: 'square', peak: 0.05, attack: 0.004, decay: 0.1 });
      tone({ freq: 165, to: 140, type: 'square', peak: 0.045, attack: 0.004, decay: 0.14, at: 0.12 });
    },
    // 木椅吱呀
    creak() {
      noiseHit({ freq: 480, to: 320, q: 6, peak: 0.05, attack: 0.02, decay: 0.28 });
      tone({ freq: 96, to: 78, type: 'sine', peak: 0.05, attack: 0.02, decay: 0.2 });
    },
    // 开门：合页 + 门框轻轻一碰
    door() {
      noiseHit({ freq: 700, to: 1300, q: 1.1, peak: 0.07, attack: 0.03, decay: 0.35 });
      tone({ freq: 120, to: 72, type: 'sine', peak: 0.09, attack: 0.01, decay: 0.3, at: 0.12 });
    },
    // 场景切换（过门、上下楼）：一段吸气似的过渡
    whoosh() {
      noiseHit({ freq: 260, to: 1900, q: 0.7, peak: 0.08, attack: 0.12, decay: 0.5 });
      tone({ freq: 180, to: 90, type: 'sine', peak: 0.05, attack: 0.05, decay: 0.5 });
    },
    // 蛋壳裂开：几下干脆的碎裂
    crack() {
      for (let i = 0; i < 3; i += 1) {
        noiseHit({ freq: rnd(2200, 3800), q: 2.5, peak: rnd(0.05, 0.1), decay: rnd(0.03, 0.07), at: i * rnd(0.18, 0.32) });
      }
    },
    // 孵出来：一串往上走的铃
    hatch() {
      noiseHit({ freq: 1600, to: 3600, q: 1.4, peak: 0.08, attack: 0.05, decay: 0.9 });
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((freq, i) => {
        tone({ freq, type: 'sine', peak: 0.07 - i * 0.008, attack: 0.006, decay: 0.7, at: 0.08 + i * 0.11 });
      });
    },
    // 小兽叫一声：短、软、两个音
    chirp() {
      tone({ freq: rnd(620, 720), to: rnd(880, 980), type: 'triangle', peak: 0.06, attack: 0.01, decay: 0.12, pan: rnd(-0.3, 0.3) });
      tone({ freq: rnd(880, 1000), to: rnd(540, 620), type: 'triangle', peak: 0.045, attack: 0.01, decay: 0.16, at: 0.14, pan: rnd(-0.3, 0.3) });
    },
    // 界面上的一下轻点（切视角、开面板）
    tick() {
      noiseHit({ freq: 3400, q: 3, peak: 0.03, decay: 0.03, attack: 0.002 });
    },
    // 吃东西：两口脆的，再咽一下
    eat() {
      noiseHit({ freq: rnd(1800, 2400), q: 2, peak: 0.08, decay: 0.07, attack: 0.004 });
      noiseHit({ freq: rnd(1600, 2200), q: 2.2, peak: 0.06, decay: 0.08, attack: 0.004, at: 0.22 });
      tone({ freq: 220, to: 150, type: 'sine', peak: 0.05, attack: 0.02, decay: 0.22, at: 0.42 });
    },
    // 心事被听见：三个很轻的往上走的音。它不该像奖励，只该像有人应了一声
    warm() {
      tone({ freq: 392, type: 'sine', peak: 0.05, attack: 0.03, decay: 0.55 });
      tone({ freq: 587.3, type: 'sine', peak: 0.036, attack: 0.03, decay: 0.7, at: 0.12 });
      tone({ freq: 784, type: 'sine', peak: 0.024, attack: 0.03, decay: 0.95, at: 0.26 });
    },
    // 东西递到手里：纸袋一响
    handover() {
      noiseHit({ freq: 2200, q: 2.6, peak: 0.06, decay: 0.09, attack: 0.004 });
      noiseHit({ freq: 1200, q: 1.6, peak: 0.04, decay: 0.14, at: 0.07 });
      tone({ freq: 523.3, type: 'sine', peak: 0.035, attack: 0.02, decay: 0.3, at: 0.12 });
    }
  };

  function sfx(name, options = {}) {
    if (!live()) return false;
    const fn = SFX[name];
    if (!fn) return false;
    fn(options);
    return true;
  }

  /* ---------------- 每帧 ---------------- */

  function update(dt) {
    if (!ctx) return;
    if (!live()) return;
    // 环境里偶尔冒出来的小声音
    eventTimer -= dt;
    if (eventTimer <= 0) {
      eventTimer = eventDelay();
      ambientEvent();
    }
    // 洗衣店：几台机器错开转
    if (scene.buildingId === 'side-b') {
      washerTimer -= dt;
      if (washerTimer <= 0) {
        washerTimer = rnd(1.1, 2.2);
        washerCycle();
      }
    }
    // 琴：慢，别吵
    musicTimer -= dt;
    if (musicTimer <= 0) {
      musicTimer = scene.night ? rnd(7, 13) : rnd(4.5, 9.5);
      if (scene.kind !== 'cinema') musicTick();
    }
  }

  function readLevel() {
    if (!analyser) return 0;
    if (!meter || meter.length !== analyser.fftSize) meter = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(meter);
    let sum = 0;
    for (let i = 0; i < meter.length; i += 1) sum += meter[i] * meter[i];
    return Math.min(1, Math.sqrt(sum / meter.length));
  }

  /* ---------------- 对外 ---------------- */

  return {
    unlock,
    update,
    walk,
    typing,
    step,
    sfx,
    setScene,
    setRain,
    filmStart,
    filmStop,
    filmUpdate,
    projectorOn,
    level: readLevel,

    setVolume(value = 0.8) {
      level = Math.max(0, Math.min(1, value));
      if (master && ctx) master.gain.setTargetAtTime(muted ? 0.0001 : level, ctx.currentTime, 0.06);
      persist();
      return level;
    },
    setMuted(value = true) {
      muted = Boolean(value);
      if (master && ctx) master.gain.setTargetAtTime(muted ? 0.0001 : level, ctx.currentTime, 0.06);
      persist();
      return muted;
    },
    toggleMute() {
      return this.setMuted(!muted);
    },
    get muted() { return muted; },
    get volume() { return level; },

    state: () => ({
      engine: ctx ? 'web-audio' : (failed ? 'none' : 'idle'),
      unlocked,
      state: ctx ? ctx.state : 'none',
      muted,
      volume: +level.toFixed(2),
      scene: bedKeyFor(scene),
      bed: bedKey,
      film: film.on,
      rain: +rainLevel.toFixed(2),
      // 现在的输出电平：静音 / 没解锁时是 0，能出声时才不是 0
      level: +readLevel().toFixed(4),
      // 给大脑用：它"听得见"什么，取决于此刻在哪儿、是不是夜里
      hearing: {
        ambience: bedKeyFor(scene),
        night: scene.night,
        rain: +rainLevel.toFixed(2),
        indoorRain: rainIndoor,
        projector: Boolean(projector)
      }
    })
  };
}
