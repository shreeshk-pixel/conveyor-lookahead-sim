/**
 * Deterministic conveyor energy & vision-lookahead simulation engine.
 * Faithful 1:1 port of the reference Python `Sim` and CPython MT19937 PRNG.
 */

export const EPS = 1e-9;

export const SIM_CONFIG = Object.freeze({
  DT: 0.05,
  STEPS: 1200,
  V: 0.5,
  LC: 3.0,
  LZ: 1.5,
  PLEN: 0.35,
  SEP: 0.45,
  CAM_X: 1.5,

  P_RUN: 0.37,
  P_IDLE: 0.25,
  P_SLEEP: 0.01,
  E_START: 0.5,
  T_WAKE: 1.0,
  T_OUT: 5.0,
  MARGIN: 0.3,
  LATENCY: 0.2,
  P_MISS: 0.05,
});

export const STATE_COLORS = Object.freeze({
  RUN: [0.13, 0.77, 0.37],
  IDLE: [0.09, 0.64, 0.29],
  WAKING: [0.96, 0.62, 0.04],
  SLEEP: [0.20, 0.29, 0.43],
});

/**
 * CPython-compatible MT19937 PRNG (`random.Random(seed)` for non-negative ints).
 */
export class PythonRandom {
  constructor(seed = 42) {
    this.N = 624;
    this.M = 397;
    this.MATRIX_A = 0x9908b0df;
    this.UPPER_MASK = 0x80000000;
    this.LOWER_MASK = 0x7fffffff;
    this.mt = new Uint32Array(this.N);
    this.mti = this.N + 1;
    this.seed(seed);
  }

  _initGenrand(s) {
    this.mt[0] = s >>> 0;
    for (this.mti = 1; this.mti < this.N; this.mti++) {
      const prev = this.mt[this.mti - 1] ^ (this.mt[this.mti - 1] >>> 30);
      this.mt[this.mti] = (Math.imul(1812433253, prev) + this.mti) >>> 0;
    }
  }

  seed(n) {
    let val = Math.abs(Math.floor(Number(n) || 0));
    const key = [];
    if (val === 0) {
      key.push(0);
    } else {
      while (val > 0) {
        key.push(val >>> 0);
        val = Math.floor(val / 4294967296);
      }
    }
    this._initGenrand(19650218);
    let i = 1;
    let j = 0;
    let k = this.N > key.length ? this.N : key.length;
    for (; k; k--) {
      const prev = this.mt[i - 1] ^ (this.mt[i - 1] >>> 30);
      this.mt[i] = ((this.mt[i] ^ Math.imul(prev, 1664525)) + key[j] + j) >>> 0;
      i++;
      j++;
      if (i >= this.N) {
        this.mt[0] = this.mt[this.N - 1];
        i = 1;
      }
      if (j >= key.length) j = 0;
    }
    for (k = this.N - 1; k; k--) {
      const prev = this.mt[i - 1] ^ (this.mt[i - 1] >>> 30);
      this.mt[i] = ((this.mt[i] ^ Math.imul(prev, 1566083941)) - i) >>> 0;
      i++;
      if (i >= this.N) {
        this.mt[0] = this.mt[this.N - 1];
        i = 1;
      }
    }
    this.mt[0] = 0x80000000;
  }

  _genrandInt32() {
    let y;
    const mag01 = [0x0, this.MATRIX_A];
    if (this.mti >= this.N) {
      let kk;
      for (kk = 0; kk < this.N - this.M; kk++) {
        y = (this.mt[kk] & this.UPPER_MASK) | (this.mt[kk + 1] & this.LOWER_MASK);
        this.mt[kk] = this.mt[kk + this.M] ^ (y >>> 1) ^ mag01[y & 0x1];
      }
      for (; kk < this.N - 1; kk++) {
        y = (this.mt[kk] & this.UPPER_MASK) | (this.mt[kk + 1] & this.LOWER_MASK);
        this.mt[kk] = this.mt[kk + (this.M - this.N)] ^ (y >>> 1) ^ mag01[y & 0x1];
      }
      y = (this.mt[this.N - 1] & this.UPPER_MASK) | (this.mt[0] & this.LOWER_MASK);
      this.mt[this.N - 1] = this.mt[this.M - 1] ^ (y >>> 1) ^ mag01[y & 0x1];
      this.mti = 0;
    }
    y = this.mt[this.mti++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  random() {
    const a = this._genrandInt32() >>> 5;
    const b = this._genrandInt32() >>> 6;
    return (a * 67108864.0 + b) * (1.0 / 9007199254740992.0);
  }
}

export class Package {
  constructor(pid, p) {
    this.pid = pid;
    this.p = p;
    this.seen = false;
    this.passed = [false, false, false];
    this.heldAt = -1;
    this.wait = 0.0;
    this.fc = null;
    this.fcAt = 0.0;
    this.done = false;
    // Visual metadata (never affects physics)
    this.missed = false;
    this.yaw = 0.0;
    this.variant = pid % 3;
  }
}

export class Sim {
  constructor({ mode = "vision", pattern = "sparse", seed = 42 } = {}) {
    this.mode = mode;
    this.pattern = pattern;
    this.seed = seed;

    const { LC, LZ, P_IDLE, P_SLEEP, P_RUN, E_START, T_WAKE, MARGIN } = SIM_CONFIG;
    this.zx = [0, 1, 2].map((i) => LC + i * LZ);
    this.end = LC + 3 * LZ;

    const denom = Math.max(P_IDLE - P_SLEEP, EPS);
    this.tBe = (E_START + (P_RUN - P_SLEEP) * (T_WAKE + MARGIN)) / denom;

    this.reset(mode, pattern, seed);
  }

  reset(mode = this.mode, pattern = this.pattern, seed = this.seed) {
    this.mode = mode;
    this.pattern = pattern;
    this.seed = seed;

    this.rng = new PythonRandom(this.seed);
    this.k = 0;
    this.t = 0.0;
    this.pk = [];
    this.nextId = 1;
    this.burstLeft = 0;
    this.nextArrival = 2.0;

    this.state = ["IDLE", "IDLE", "IDLE"];
    this.wakeDone = [0.0, 0.0, 0.0];
    this.emptyT = [0.0, 0.0, 0.0];
    this.zoneE = [0.0, 0.0, 0.0];
    this.zoneRestarts = [0, 0, 0];
    this.completed = 0;
    this.waitTotal = 0.0;
    this.camFired = false;
    this.camMissedLast = false;
    this.exitedEvents = [];
  }

  _gap() {
    const r = this.rng;
    if (this.pattern === "steady") {
      return 5.5;
    }
    if (this.pattern === "sparse") {
      return Math.max(1.8, -Math.log(1.0 - r.random()) * 18.0);
    }
    if (this.burstLeft > 0) {
      this.burstLeft -= 1;
      return 1.6;
    }
    this.burstLeft = 3 + Math.floor(r.random() * 3);
    return 12.0 + r.random() * 16.0;
  }

  _wake(i) {
    if (this.state[i] !== "SLEEP") return;
    this.state[i] = "WAKING";
    this.wakeDone[i] = this.t + SIM_CONFIG.T_WAKE;
    this.zoneE[i] += SIM_CONFIG.E_START;
    this.zoneRestarts[i] += 1;
  }

  _sleep(i) {
    this.state[i] = "SLEEP";
    this.emptyT[i] = 0.0;
  }

  _occupancy() {
    const { PLEN, LZ } = SIM_CONFIG;
    return this.zx.map((x0, i) =>
      this.pk.some((q) => !q.done && q.passed[i] && q.p - PLEN < x0 + LZ - EPS)
    );
  }

  step() {
    const { DT, V, PLEN, SEP, CAM_X, T_WAKE, T_OUT, MARGIN, LATENCY, P_MISS, P_SLEEP, P_IDLE, P_RUN } =
      SIM_CONFIG;

    this.k += 1;
    this.t = this.k * DT;
    const t = this.t;
    this.camFired = false;
    this.camMissedLast = false;
    this.exitedEvents = [];

    if (t >= this.nextArrival - EPS) {
      const last = this.pk.length ? this.pk[this.pk.length - 1] : null;
      if (last === null || last.p - PLEN - PLEN >= SEP - EPS) {
        const pkg = new Package(this.nextId, PLEN);
        // Purely cosmetic slight orientation jitter that does not touch rng
        pkg.yaw = (((this.nextId * 37) % 11) - 5) * 0.006;
        this.pk.push(pkg);
        this.nextId += 1;
        this.nextArrival = t + this._gap();
      }
    }

    for (let i = 0; i < 3; i++) {
      if (this.state[i] === "WAKING" && t >= this.wakeDone[i] - EPS) {
        this.state[i] = "IDLE";
        this.emptyT[i] = 0.0;
      }
    }

    const occ = this._occupancy();
    for (let i = 0; i < 3; i++) {
      let nxt = Infinity;
      if (this.mode === "vision") {
        for (const q of this.pk) {
          if (q.done || q.fc === null || t < q.fcAt - EPS || q.passed[i]) continue;
          if (q.fc[i] < nxt) nxt = q.fc[i];
        }
      }
      const held = this.pk.some((q) => q.heldAt === i);
      if (this.state[i] === "SLEEP") {
        if (held || (this.mode === "vision" && t >= nxt - T_WAKE - MARGIN - EPS)) {
          this._wake(i);
        }
      } else if (this.state[i] === "IDLE" && !occ[i]) {
        if (this.mode === "timeout") {
          this.emptyT[i] += DT;
          if (this.emptyT[i] >= T_OUT - EPS) {
            this._sleep(i);
          }
        } else if (this.mode === "vision") {
          if (nxt - t > this.tBe) {
            this._sleep(i);
          }
        }
      }
      if (occ[i]) {
        this.emptyT[i] = 0.0;
      }
    }

    for (let idx = 0; idx < this.pk.length; idx++) {
      const q = this.pk[idx];
      q.heldAt = -1;
      let np = q.p + V * DT;
      if (idx > 0) {
        const mx = this.pk[idx - 1].p - PLEN - SEP;
        if (np > mx) {
          np = Math.max(q.p, mx);
        }
      }
      for (let i = 0; i < 3; i++) {
        if (q.passed[i]) continue;
        if (np >= this.zx[i] - EPS) {
          if (this.state[i] === "IDLE" || this.state[i] === "RUN") {
            q.passed[i] = true;
          } else {
            np = this.zx[i];
            q.heldAt = i;
            break;
          }
        } else {
          break;
        }
      }
      const moved = np - q.p;
      q.wait += DT * Math.max(0.0, 1.0 - moved / (V * DT));
      q.p = np;

      if (!q.seen && q.p >= CAM_X - EPS) {
        q.seen = true;
        this.camFired = true;
        if (this.rng.random() >= P_MISS) {
          q.fc = this.zx.map((x) => t + (x - CAM_X) / V);
          q.fcAt = t + LATENCY;
        } else {
          q.missed = true;
          this.camMissedLast = true;
        }
      }
    }

    for (const q of this.pk) {
      if (!q.done && q.p - PLEN >= this.end - EPS) {
        q.done = true;
        this.completed += 1;
        this.waitTotal += q.wait;
        this.exitedEvents.push({ pid: q.pid, variant: q.variant, yaw: q.yaw });
      }
    }
    while (this.pk.length && this.pk[0].p - PLEN >= this.end + 0.6) {
      this.pk.shift();
    }

    for (const q of this.pk) {
      if (q.heldAt >= 0) {
        this._wake(q.heldAt);
      }
    }

    const occ2 = this._occupancy();
    for (let i = 0; i < 3; i++) {
      if (this.state[i] === "IDLE" || this.state[i] === "RUN") {
        this.state[i] = occ2[i] ? "RUN" : "IDLE";
      }
      const pw = this.state[i] === "SLEEP" ? P_SLEEP : this.state[i] === "IDLE" ? P_IDLE : P_RUN;
      this.zoneE[i] += pw * DT;
    }
  }

  getMetrics() {
    const totalEnergy = this.zoneE[0] + this.zoneE[1] + this.zoneE[2];
    const epp = this.completed > 0 ? totalEnergy / this.completed : 0.0;
    const avgWait = this.completed > 0 ? this.waitTotal / this.completed : 0.0;
    const restarts = this.zoneRestarts[0] + this.zoneRestarts[1] + this.zoneRestarts[2];
    const zonePower = this.state.map((st) =>
      st === "SLEEP" ? SIM_CONFIG.P_SLEEP : st === "IDLE" ? SIM_CONFIG.P_IDLE : SIM_CONFIG.P_RUN
    );
    const wakeRemaining = this.state.map((st, i) =>
      st === "WAKING" ? Math.max(0, this.wakeDone[i] - this.t) : 0
    );
    const sensorBroken = this.zx.map((zx) =>
      this.pk.some((q) => q.p >= zx - EPS && q.p - SIM_CONFIG.PLEN <= zx + EPS)
    );

    return {
      k: this.k,
      t: this.t,
      completed: this.completed,
      totalEnergy,
      epp,
      avgWait,
      restarts,
      zonePower,
      wakeRemaining,
      sensorBroken,
      state: [...this.state],
      zoneE: [...this.zoneE],
    };
  }
}

/**
 * Runs a fast headless benchmark for N steps (default 1200) without mutating live sim.
 */
export function runHeadlessBenchmark(mode, pattern, seed = 42, steps = SIM_CONFIG.STEPS) {
  const s = new Sim({ mode, pattern, seed });
  for (let i = 0; i < steps; i++) {
    s.step();
  }
  return s.getMetrics();
}
