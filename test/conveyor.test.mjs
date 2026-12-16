import test from "node:test";
import assert from "node:assert/strict";
import { ConveyorSim, runSim, compareModes, PATTERNS, MODES, Sim, SIM_CONFIG } from "../src/sim.js";

// Reference results of the reference engine (web/sim.js logic), seed 42, 1200 steps of 0.05 s.
const REF = {
  steady: { always: [57.3125, 0, 0, 8], timeout: [54.6535, 3, 0.35625, 8], vision: [52.966, 11, 0.725, 8] },
  sparse: { always: [49.626, 0, 0, 3], timeout: [33.3345, 8, 1.9, 3], vision: [32.4155, 20, 6.3, 3] },
  burst: { always: [54.18, 0, 0, 12], timeout: [51.768, 9, 2.67727, 11], vision: [37.836, 9, 0, 12] },
};

test("always mode never restarts", () => {
  for (const p of PATTERNS) assert.equal(runSim({ MODE: "always", PATTERN: p }).restarts, 0);
});

test("vision uses less energy than always on sparse", () => {
  const a = runSim({ MODE: "always", PATTERN: "sparse" });
  const v = runSim({ MODE: "vision", PATTERN: "sparse" });
  assert.ok(v.energy < a.energy, v.energy + " < " + a.energy);
});

test("no package overlaps / min gap respected in every mode and pattern", () => {
  for (const m of MODES) for (const p of PATTERNS) {
    const s = new ConveyorSim({ MODE: m, PATTERN: p });
    while (!s.finished) {
      s.step();
      assert.ok(s.minGap() >= s.c.SEP - 1e-6, m + "/" + p + " gap " + s.minGap() + " at t=" + s.t);
    }
  }
});

test("matches the reference engine step for step", () => {
  for (const m of MODES) for (const p of PATTERNS) {
    const ref = new Sim({ mode: m, pattern: p, seed: 42 });
    const s = new ConveyorSim({ MODE: m, PATTERN: p, SEED: 42 });
    for (let k = 0; k < SIM_CONFIG.STEPS; k++) {
      ref.step(); s.step();
      const rm = ref.getMetrics();
      assert.deepEqual(s.zones.map((z) => z.state), rm.state);
      assert.equal(s.summary().energy, rm.totalEnergy);
      assert.deepEqual(s.packages.map((q) => [q.id, q.x]), ref.pk.filter((q) => !q.done).map((q) => [q.pid, q.p]));
    }
  }
});

test("compare-modes numbers match the reference (seed 42)", () => {
  for (const p of PATTERNS) {
    const r = compareModes(p);
    const r2 = compareModes(p);
    assert.deepEqual(r.map((x) => x.energy), r2.map((x) => x.energy));
    for (const x of r) {
      const [e, restarts, avg, done] = REF[p][x.mode];
      assert.ok(Math.abs(x.energy - e) < 1e-3, p + "/" + x.mode + " energy " + x.energy);
      assert.equal(x.restarts, restarts, p + "/" + x.mode + " restarts");
      assert.ok(Math.abs(x.avgWait - avg) < 1e-4, p + "/" + x.mode + " avg wait " + x.avgWait);
      assert.equal(x.delivered, done, p + "/" + x.mode + " completed");
    }
    console.log(p, r.map((x) => x.mode + ": " + x.energy.toFixed(1) + " kJ, saved " + x.savedPct.toFixed(1) + "%, restarts " + x.restarts + ", avg wait " + x.avgWait.toFixed(2) + " s, completed " + x.delivered + "/" + x.spawned).join(" | "));
  }
});
