// Conveyor lookahead simulation: adapter around the reference logic in ./reference_sim.js.
// The reference engine (Sim) is used unchanged; this file only maps its state to the
// objects the 3D scene, HUD, timeline and compare table read.
// Units: metres, seconds, kW, kJ (kW * s).

import { Sim, SIM_CONFIG, STATE_COLORS } from "./reference_sim.js";

export { Sim, SIM_CONFIG, PythonRandom, runHeadlessBenchmark } from "./reference_sim.js";

export const DEFAULTS = Object.freeze({
  MODE: "vision", PATTERN: "sparse", SEED: 42, ...SIM_CONFIG, NZ: 3,
  BH: 0.42, BW: 0.82, PK: [0.35, 0.32, 0.22],
});

export const COLORS = STATE_COLORS;
export const MODES = ["always", "timeout", "vision"];
export const PATTERNS = ["steady", "sparse", "burst"];

const zonePowerOf = (st) => (st === "SLEEP" ? SIM_CONFIG.P_SLEEP : st === "IDLE" ? SIM_CONFIG.P_IDLE : SIM_CONFIG.P_RUN);

export class ConveyorSim {
  constructor(opts = {}) {
    this.c = { ...DEFAULTS, ...opts };
    this.horizon = this.c.DT * this.c.STEPS;
    this.exitX = this.c.LC + this.c.NZ * this.c.LZ;
    this.inner = new Sim({ mode: this.c.MODE, pattern: this.c.PATTERN, seed: this.c.SEED });
    this.breakEven = this.inner.tBe;
    this.delivered = [];
    this.history = [{ t: 0, power: 3 * SIM_CONFIG.P_IDLE }];
    this.events = [];
    this.missedIds = new Set();
    this.maxWaitDone = 0;
    this.packages = [];
    this._sync();
  }
  get t() { return this.inner.t; }
  get stepCount() { return this.inner.k; }
  get finished() { return this.inner.k >= this.c.STEPS; }
  get missCount() { return this.missedIds.size; }

  power(z) { return zonePowerOf(z.state); }

  step() {
    if (this.finished) return this;
    const I = this.inner;
    const before = [...I.state];
    I.step();
    const t = I.t;
    for (let i = 0; i < 3; i++) {
      const a = before[i], b = I.state[i];
      if (a !== "SLEEP" && b === "SLEEP") this.events.push({ t, zone: i, ev: "sleep", why: this.c.MODE === "timeout" ? "timeout " + SIM_CONFIG.T_OUT.toFixed(0) + " s" : "lookahead" });
      if (a === "SLEEP" && b === "WAKING") {
        const held = I.pk.some((q) => q.heldAt === i);
        this.events.push({ t, zone: i, ev: "wake", why: held ? "entry photo-eye" : "lookahead" });
      }
    }
    if (I.camMissedLast) {
      const q = I.pk.find((p) => p.missed && !this.missedIds.has(p.pid));
      if (q) { this.missedIds.add(q.pid); this.events.push({ t, ev: "miss", id: q.pid }); }
    }
    for (const e of I.exitedEvents) {
      const q = I.pk.find((p) => p.pid === e.pid);
      this.delivered.push({ id: e.pid, wait: q ? q.wait : 0 });
      if (q) this.maxWaitDone = Math.max(this.maxWaitDone, q.wait);
    }
    const pw = I.state.reduce((a, st) => a + zonePowerOf(st), 0);
    this.history.push({ t, power: pw });
    this._sync();
    return this;
  }
  _sync() {
    const I = this.inner;
    // packages still on the line (the reference keeps finished ones until 0.6 m past the exit)
    this.packages = I.pk.filter((q) => !q.done).map((q) => ({
      id: q.pid, x: q.p, detected: q.seen && !q.missed, missed: q.missed, yaw: q.yaw, heldAt: q.heldAt, wait: q.wait,
    }));
    this.zones = [0, 1, 2].map((i) => ({
      i, x0: I.zx[i], x1: I.zx[i] + this.c.LZ, state: I.state[i],
      wakeLeft: I.state[i] === "WAKING" ? Math.max(0, I.wakeDone[i] - I.t) : 0,
      energy: I.zoneE[i], restarts: I.zoneRestarts[i],
    }));
  }
  run() { while (!this.finished) this.step(); return this.summary(); }

  minGap() {
    const pk = this.inner.pk; let g = Infinity;
    for (let k = 1; k < pk.length; k++) g = Math.min(g, pk[k - 1].p - this.c.PLEN - pk[k].p);
    return g;
  }
  summary() {
    const I = this.inner, m = I.getMetrics();
    const waits = I.pk.map((q) => q.wait);
    return {
      mode: I.mode, pattern: I.pattern, seed: I.seed, t: I.t,
      energy: m.totalEnergy, zoneEnergy: m.zoneE,
      restarts: m.restarts, zoneRestarts: [...I.zoneRestarts],
      spawned: I.nextId - 1, delivered: m.completed, onBelt: I.pk.filter((q) => !q.done).length,
      totalWait: I.waitTotal, avgWait: m.avgWait,
      maxWait: Math.max(this.maxWaitDone, 0, ...waits),
      epp: m.epp, breakEven: I.tBe,
      misses: this.missedIds.size,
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
