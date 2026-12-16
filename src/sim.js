// Pure conveyor lookahead simulation. No DOM / Three.js dependencies.
// Units: metres, seconds, kW, kJ (kW * s).

export const DEFAULTS = Object.freeze({
  MODE: "vision", PATTERN: "sparse", SEED: 42, DT: 0.05, STEPS: 1200,
  V: 0.5, LC: 3.0, LZ: 1.5, NZ: 3, PLEN: 0.35, SEP: 0.45, CAM_X: 1.5,
  P_RUN: 0.37, P_IDLE: 0.25, P_SLEEP: 0.01, E_START: 0.5,
  T_WAKE: 1.0, T_OUT: 5.0, MARGIN: 0.3, LATENCY: 0.2, P_MISS: 0.05,
  BH: 0.42, BW: 0.82, PK: [0.35, 0.32, 0.22],
});

export const COLORS = Object.freeze({
  RUN: [0.13, 0.77, 0.37], IDLE: [0.09, 0.64, 0.29],
  WAKING: [0.96, 0.62, 0.04], SLEEP: [0.20, 0.29, 0.43],
});

export const MODES = ["always", "timeout", "vision"];
export const PATTERNS = ["steady", "sparse", "burst"];
const EPS = 1e-9;

// Deterministic PRNG (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Scheduled arrival times (s) at the infeed start, within the horizon.
export function makeArrivals(pattern, seed, horizon, c = DEFAULTS) {
  const r = rng(seed);
  const minDt = (c.PLEN + c.SEP) / c.V; // 1.6 s: tightest spacing the infeed allows
  const out = [];
  let t = 0.5;
  if (pattern === "steady") {
    while (t < horizon) { out.push(t); t += 2.5 + (r() - 0.5) * 0.6; }
  } else if (pattern === "sparse") {
    t = 1.0;
    while (t < horizon) { out.push(t); t += Math.max(4.0, -Math.log(1 - r()) * 10.0); }
  } else if (pattern === "burst") {
    while (t < horizon) {
      const n = 3 + Math.floor(r() * 3); // 3..5 packages
      for (let i = 0; i < n && t < horizon; i++) { out.push(t); t += minDt + r() * 0.3; }
      t += 12 + r() * 8; // quiet gap 12..20 s
    }
  } else throw new Error("unknown pattern " + pattern);
  return out.map((x) => Math.round(x * 1000) / 1000);
}

export class ConveyorSim {
  constructor(opts = {}) {
    this.c = { ...DEFAULTS, ...opts };
    const c = this.c;
    if (!MODES.includes(c.MODE)) throw new Error("unknown mode " + c.MODE);
    this.horizon = c.DT * c.STEPS;
    this.arrivals = opts.arrivals ?? makeArrivals(c.PATTERN, c.SEED, this.horizon, c);
    this.missRng = rng((c.SEED * 7919 + 13) >>> 0);
    this.exitX = c.LC + c.NZ * c.LZ;
    this.breakEven = c.E_START / (c.P_IDLE - c.P_SLEEP);
    this.reset();
  }
  reset() {
    const c = this.c;
    this.t = 0; this.stepCount = 0; this.nextArrival = 0; this.nextId = 1;
    this.packages = []; // {id, x (leading edge), tSched, wait, detected, detectAt, missed, done}
    this.delivered = []; this.queue = []; // scheduled but not yet able to enter
    this.zones = Array.from({ length: c.NZ }, (_, i) => ({
      i, x0: c.LC + i * c.LZ, x1: c.LC + (i + 1) * c.LZ,
      state: c.MODE === "always" ? "IDLE" : "IDLE", idleFor: 0, wakeLeft: 0,
      energy: 0, restarts: 0, occupied: false,
    }));
    this.history = []; // {t, power}
    this.events = [];
    this.missCount = 0;
  }
  zoneAt(x) { // zone index containing x, -1 infeed, NZ exit
    const c = this.c;
    if (x < c.LC) return -1;
    const k = Math.floor((x - c.LC) / c.LZ + EPS);
    return k >= c.NZ ? c.NZ : k;
  }
  power(z) { const c = this.c; return { RUN: c.P_RUN, IDLE: c.P_IDLE, WAKING: c.P_RUN, SLEEP: c.P_SLEEP }[z.state]; }
  startWake(z, why) {
    if (z.state !== "SLEEP") return;
    z.state = "WAKING"; z.wakeLeft = this.c.T_WAKE; z.restarts++; z.energy += this.c.E_START;
    this.events.push({ t: this.t, zone: z.i, ev: "wake", why });
  }
  sleep(z, why) {
    if (z.state === "SLEEP") return;
    z.state = "SLEEP"; z.idleFor = 0;
    this.events.push({ t: this.t, zone: z.i, ev: "sleep", why });
  }
  // A zone belt can move packages when RUN or IDLE (IDLE = energised standby, instantly ready).
  ready(z) { return z.state === "RUN" || z.state === "IDLE"; }

  step() {
    const c = this.c, dt = c.DT, V = c.V;
    const t = this.t;
    // 1) arrivals into queue
    while (this.nextArrival < this.arrivals.length && this.arrivals[this.nextArrival] <= t + EPS) {
      this.queue.push({ tSched: this.arrivals[this.nextArrival++] });
    }
    // 2) spawn from queue if infeed entry is clear (min gap SEP to the last package)
    if (this.queue.length) {
      const last = this.packages[this.packages.length - 1];
      if (!last || last.x - c.PLEN >= c.SEP - EPS) {
        const q = this.queue.shift();
        this.packages.push({ id: this.nextId++, x: 0, tSched: q.tSched, tSpawn: t, wait: t - q.tSched,
          detected: false, detectAt: Infinity, missed: false, done: false });
      }
    }
    // 3) camera: leading edge crossing CAM_X; result usable after LATENCY; may miss
    for (const p of this.packages) {
      if (!p.detected && !p.missed && p.x >= c.CAM_X - EPS) {
        if (this.missRng() < c.P_MISS) { p.missed = true; this.missCount++; this.events.push({ t, ev: "miss", id: p.id }); }
        else { p.detected = true; p.detectAt = t + c.LATENCY; }
      }
    }
    // 4) zone controllers
    const vis = this.packages.filter((p) => p.detected && t + EPS >= p.detectAt);
    for (const z of this.zones) {
      z.occupied = this.packages.some((p) => p.x > z.x0 + EPS && p.x - c.PLEN < z.x1 - EPS);
      // a package waiting right at the entry of a non-ready zone demands it (entry photo-eye)
      const atEntry = this.packages.some((p) => Math.abs(p.x - z.x0) < 0.02 + V * dt && p.x <= z.x0 + EPS);
      if (z.state === "WAKING") {
        z.wakeLeft -= dt;
        if (z.wakeLeft <= EPS) { z.state = "IDLE"; z.idleFor = 0; }
      }
      if (c.MODE === "always") {
        if (z.state === "SLEEP") z.state = "IDLE";
      } else if (c.MODE === "timeout") {
        if (z.state === "SLEEP" && atEntry) this.startWake(z, "entry sensor");
        if ((z.state === "IDLE") && !z.occupied && !atEntry) {
          z.idleFor += dt;
          if (z.idleFor >= c.T_OUT - EPS) this.sleep(z, "timeout");
        }
      } else { // vision
        // ETA of tracked (camera-detected) packages to this zone entry, using encoder tracking
        let eta = Infinity;
        for (const p of vis) if (p.x <= z.x0 + EPS) eta = Math.min(eta, (z.x0 - p.x) / V);
        const lead = c.T_WAKE + c.MARGIN;
        if (z.state === "SLEEP") {
          if (atEntry) this.startWake(z, "entry sensor (missed detection)");
          else if (eta <= lead + EPS) this.startWake(z, "lookahead");
        } else if (z.state === "IDLE" && !z.occupied && !atEntry) {
          // sleep only if the gap until the next known arrival beats break-even + wake lead
          if (eta - lead > this.breakEven + EPS) this.sleep(z, "lookahead gap " + (isFinite(eta) ? eta.toFixed(1) + "s" : "none"));
        }
      }
    }
    // 5) move packages front-to-back with hold + min-gap accumulation
    let aheadTail = Infinity;
    for (let k = 0; k < this.packages.length; k++) {
      const p = this.packages[k];
      let target = p.x + V * dt;
      // every zone the package occupies (or is about to enter) must be ready
      const zHead = this.zoneAt(target), zTail = this.zoneAt(p.x - c.PLEN);
      for (let zi = Math.max(0, zTail); zi <= Math.min(c.NZ - 1, zHead); zi++) {
        const z = this.zones[zi];
        if (!this.ready(z)) {
          // can move only up to that zone's entry (if not already inside it)
          const lim = p.x <= z.x0 + EPS ? z.x0 : p.x;
          target = Math.min(target, lim);
        }
      }
      target = Math.min(target, aheadTail - c.SEP);
      target = Math.max(target, p.x); // never move backwards
      const moved = target - p.x;
      p.wait += Math.max(0, (V * dt - moved) / V);
      p.x = target;
      aheadTail = p.x - c.PLEN;
    }
    // 6) zone RUN/IDLE from occupancy after motion
    for (const z of this.zones) {
      z.occupied = this.packages.some((p) => p.x > z.x0 + EPS && p.x - c.PLEN < z.x1 - EPS);
      if (z.state === "IDLE" && z.occupied) { z.state = "RUN"; }
      else if (z.state === "RUN" && !z.occupied) { z.state = "IDLE"; z.idleFor = 0; }
      if (z.state === "RUN") z.idleFor = 0;
    }
    // 7) exit
    const keep = [];
    for (const p of this.packages) {
      if (p.x - c.PLEN >= this.exitX - EPS) { p.done = true; p.tDone = t + dt; this.delivered.push(p); }
      else keep.push(p);
    }
    this.packages = keep;
    // 8) energy
    let P = 0;
    for (const z of this.zones) { const pz = this.power(z); z.energy += pz * dt; P += pz; }
    this.t = t + dt; this.stepCount++;
    this.history.push({ t: this.t, power: P });
    return this;
  }
  get finished() { return this.stepCount >= this.c.STEPS; }
  run() { while (!this.finished) this.step(); return this.summary(); }

  // Minimum gap between consecutive packages currently on the belt (tail of front to head of back).
  minGap() {
    let g = Infinity;
    for (let k = 1; k < this.packages.length; k++) g = Math.min(g, this.packages[k - 1].x - this.c.PLEN - this.packages[k].x);
    return g;
  }
  summary() {
    const all = [...this.delivered, ...this.packages];
    const waits = all.map((p) => p.wait);
    const totalWait = waits.reduce((a, b) => a + b, 0);
    const energy = this.zones.reduce((a, z) => a + z.energy, 0);
    return {
      mode: this.c.MODE, pattern: this.c.PATTERN, seed: this.c.SEED, t: this.t,
      energy, zoneEnergy: this.zones.map((z) => z.energy),
      restarts: this.zones.reduce((a, z) => a + z.restarts, 0),
      zoneRestarts: this.zones.map((z) => z.restarts),
      spawned: all.length, delivered: this.delivered.length, onBelt: this.packages.length, queued: this.queue.length,
      totalWait, avgWait: all.length ? totalWait / all.length : 0, maxWait: waits.length ? Math.max(...waits) : 0,
      throughputPerMin: this.t > 0 ? (this.delivered.length / this.t) * 60 : 0,
      misses: this.missCount,
    };
  }
}

export function runSim(opts) { return new ConveyorSim(opts).run(); }

export function compareModes(pattern, seed = DEFAULTS.SEED, extra = {}) {
  const base = runSim({ ...extra, MODE: "always", PATTERN: pattern, SEED: seed });
  return MODES.map((m) => {
    const s = m === "always" ? base : runSim({ ...extra, MODE: m, PATTERN: pattern, SEED: seed });
    return { ...s, savedPct: (1 - s.energy / base.energy) * 100 };
  });
}
