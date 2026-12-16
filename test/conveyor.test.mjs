import test from "node:test";
import assert from "node:assert/strict";
import { ConveyorSim, runSim, compareModes, PATTERNS, MODES } from "../src/sim.js";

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

test("deterministic and packages flow through", () => {
  for (const p of PATTERNS) {
    const r = compareModes(p);
    const r2 = compareModes(p);
    assert.deepEqual(r.map((x) => x.energy), r2.map((x) => x.energy));
    for (const x of r) assert.ok(x.delivered > 0);
    console.log(p, r.map((x) => x.mode + ": " + x.energy.toFixed(1) + " kJ, saved " + x.savedPct.toFixed(1) + "%, restarts " + x.restarts + ", avg wait " + x.avgWait.toFixed(2) + " s, max " + x.maxWait.toFixed(2) + ", delivered " + x.delivered + "/" + x.spawned).join(" | "));
  }
});
