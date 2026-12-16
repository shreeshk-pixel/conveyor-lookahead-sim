import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { createStage, addContactShadows, mesh, setDefaultParent, label, presetButtons, qualityButtons, photoButton, enhance, isPhone } from "./engine/stage.js";
import { pbr, canvasTex, radialGlow, texMap } from "./engine/pbr.js";
import { drawChart } from "./engine/chart.js";
import { ConveyorSim, DEFAULTS as C, COLORS, compareModes, PATTERNS } from "./sim.js";
import { CanvasRecorder } from "./recorder.js";

const OX = -3.9; // world x of sim x = 0
const stage = createStage({
  camPos: [-4.6, 1.9, 4.3], target: [0.9, 0.35, -0.6], hdr: new URL("../assets/hdri/warehouse_512.hdr", import.meta.url).href,
  envIntensity: 0.8, bg: 0x7d8288, fog: [24, 70], qualityKey: "conveyor-quality", exposure: 0.9,
});
const { scene, camera, renderer } = stage;
setDefaultParent(scene);
stage.defaultFov = 42;
if (innerWidth < innerHeight) { camera.position.set(-2.2, 4.6, 9.5); stage.controls.target.set(0.4, 0.4, 0); }

// ---------- lighting ----------
scene.add(new THREE.HemisphereLight(0xe8f0ff, 0x5a5854, 0.5));
const sun = new THREE.DirectionalLight(0xfff3e0, 2.2);
sun.position.set(6, 14, 5); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 6, bottom: -6, near: 1, far: 40 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
scene.add(sun); stage.addShadowLight(sun);

// ---------- materials (CC0 PBR textures from ambientCG) ----------
const M = {
  floor: pbr("ConcreteGrey", { physical: true, repeat: [12, 8], roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.22, color: 0xa7abb0, envMapIntensity: 0.5 }),
  wall: pbr("CorrugatedSteel005", { maps: ["NormalGL", "Roughness"], repeat: [26, 4], metalness: 0.55, roughness: 0.65, color: 0xb9c0c7, normalScale: 1.5 }),
  roof: pbr("CorrugatedSteel005", { maps: ["NormalGL", "Roughness"], repeat: [20, 10], metalness: 0.6, roughness: 0.7, color: 0x9aa1a8 }),
  alu: pbr("Metal009", { maps: ["NormalGL", "Roughness"], repeat: [2, 1], metalness: 1, roughness: 0.55, color: 0xd9dee4 }),
  aluDark: pbr("Metal009", { maps: ["NormalGL", "Roughness"], repeat: [2, 1], metalness: 0.9, roughness: 0.55, color: 0x6b7178 }),
  galv: pbr("Metal032", { maps: ["Color", "NormalGL", "Roughness"], repeat: [1, 1], metalness: 1, roughness: 0.8 }),
  steelPaint: pbr("PaintedMetal004", { maps: ["NormalGL", "Roughness"], repeat: [1, 1], color: 0x5b6470, metalness: 0.5, roughness: 0.8 }),
  motor: pbr("PaintedMetal004", { maps: ["NormalGL", "Roughness"], repeat: [1, 1], color: 0x2f4a6e, metalness: 0.45, roughness: 0.75 }),
  gearbox: pbr("PaintedMetal004", { maps: ["NormalGL", "Roughness"], repeat: [1, 1], color: 0x8d949b, metalness: 0.5, roughness: 0.7 }),
  roller: new THREE.MeshStandardMaterial({ color: 0xd5d9dd, metalness: 1, roughness: 0.22 }),
  black: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.2 }),
  rubberFoot: new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.95 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xf2c40f, roughness: 0.55 }),
  beam: new THREE.MeshStandardMaterial({ color: 0x7d858d, metalness: 0.7, roughness: 0.5 }),
  door: pbr("CorrugatedSteel005", { maps: ["NormalGL", "Roughness"], repeat: [1, 6], rot: Math.PI / 2, metalness: 0.7, roughness: 0.6, color: 0x9ea6ae }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1220, metalness: 0, roughness: 0.05, clearcoat: 1 }),
};

// ---------- warehouse ----------
const HW = 40, HD = 26, HH = 8.5;
const floorMesh = mesh(new THREE.PlaneGeometry(HW, HD), M.floor, { rot: [-Math.PI / 2, 0, 0], cast: false });
enhance(M.floor, stage, { refl: 0.5, grime: 0.38, grimeScale: 0.22, reflMesh: floorMesh });
enhance(M.wall, stage, { grime: 0.3, grimeScale: 0.45 });
const walls = [[0, -HD / 2, 0, HW], [0, HD / 2, Math.PI, HW], [-HW / 2, 0, Math.PI / 2, HD], [HW / 2, 0, -Math.PI / 2, HD]];
for (const [x, z, ry, w] of walls) mesh(new THREE.PlaneGeometry(w, HH), M.wall, { pos: [x, HH / 2, z], rot: [0, ry, 0], cast: false });
// concrete plinth along walls
for (const [x, z, ry, w] of walls) mesh(new THREE.BoxGeometry(w, 0.6, 0.12), pbr("ConcreteGrey", { repeat: [w / 2, 0.3], color: 0xaeb2b6, roughness: 0.9 }), { pos: [x + Math.sin(ry) * 0.06, 0.3, z + Math.cos(ry) * 0.06], rot: [0, ry, 0], cast: false });
// roller doors on the back wall
for (const dx of [-6, 3]) {
  mesh(new THREE.BoxGeometry(3.6, 4.2, 0.08), M.door, { pos: [dx, 2.1, -HD / 2 + 0.06], cast: false });
  mesh(new THREE.BoxGeometry(3.9, 0.5, 0.35), M.steelPaint, { pos: [dx, 4.45, -HD / 2 + 0.18] });
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.12, 4.4, 0.16), M.steelPaint, { pos: [dx + s * 1.86, 2.2, -HD / 2 + 0.1] });
  // hazard stripes at door threshold
  mesh(new THREE.PlaneGeometry(3.6, 0.3), new THREE.MeshStandardMaterial({ map: hazardTex(), roughness: 0.6 }), { pos: [dx, 0.003, -HD / 2 + 0.5], rot: [-Math.PI / 2, 0, 0], cast: false });
}
function hazardTex() {
  return canvasTex(256, 32, (x, w, h) => { x.fillStyle = "#f2c40f"; x.fillRect(0, 0, w, h); x.fillStyle = "#111"; for (let i = -32; i < w + 32; i += 32) { x.beginPath(); x.moveTo(i, h); x.lineTo(i + 16, h); x.lineTo(i + 48, 0); x.lineTo(i + 32, 0); x.fill(); } }, { repeat: [4, 1] });
}
// columns (I-beams) and trusses with skylights
function ibeam(x, z, h) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  mesh(new THREE.BoxGeometry(0.3, h, 0.02), M.beam, { pos: [0, h / 2, 0], parent: g });
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.3, h, 0.3).scale(1, 1, 0.08), M.beam, { pos: [0, h / 2, s * 0.15], parent: g });
  mesh(new THREE.BoxGeometry(0.5, 0.03, 0.5), M.beam, { pos: [0, 0.015, 0], parent: g });
}
for (let x = -18; x <= 18; x += 6) { ibeam(x, -HD / 2 + 0.4, HH); ibeam(x, HD / 2 - 0.4, HH); }
for (const x of [-12, 0, 12]) { ibeam(x, -7, HH); ibeam(x, 7.5, HH); }
// trusses
const trussMat = M.beam;
const tGeo = new THREE.BoxGeometry(1, 0.08, 0.08);
const members = [];
for (let x = -18; x <= 18; x += 6) {
  const y0 = HH - 1.3, y1 = HH - 0.1;
  const seg = 13, len = HD;
  members.push([[x, y0, -len / 2], [x, y0, len / 2]]);
  members.push([[x, y1, -len / 2], [x, HH + 0.6, 0]]); members.push([[x, HH + 0.6, 0], [x, y1, len / 2]]);
  for (let i = 0; i <= seg; i++) {
    const z = -len / 2 + (i * len) / seg, yt = y1 + 0.7 * (1 - Math.abs(z) / (len / 2));
    members.push([[x, y0, z], [x, yt, z]]);
    if (i < seg) { const z2 = -len / 2 + ((i + 1) * len) / seg, yt2 = y1 + 0.7 * (1 - Math.abs(z2) / (len / 2)); members.push([[x, y0, z], [x, yt2, z2]]); }
  }
}
for (let z = -12; z <= 12; z += 3) members.push([[-HW / 2, HH - 0.1 + 0.7 * (1 - Math.abs(z) / 13), z], [HW / 2, HH - 0.1 + 0.7 * (1 - Math.abs(z) / 13), z]]);
const inst = new THREE.InstancedMesh(tGeo, trussMat, members.length);
const tmpM = new THREE.Matrix4(), q = new THREE.Quaternion(), vA = new THREE.Vector3(), vB = new THREE.Vector3(), sc = new THREE.Vector3();
members.forEach(([a, b], i) => {
  vA.set(...a); vB.set(...b); const d = vB.clone().sub(vA); const L = d.length();
  q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()); sc.set(L, 1, 1);
  tmpM.compose(vA.clone().add(vB).multiplyScalar(0.5), q, sc); inst.setMatrixAt(i, tmpM);
});
inst.castShadow = false; scene.add(inst);
// roof with skylight strips (two pitched planes)
for (const s of [-1, 1]) {
  const pitch = Math.atan2(0.7, HD / 2);
  const roof = mesh(new THREE.PlaneGeometry(HW, HD / 2 + 0.2), M.roof, { pos: [0, HH + 0.25, s * HD / 4], rot: [Math.PI / 2 - s * pitch, 0, 0], cast: false });
  roof.material.side = THREE.DoubleSide;
  for (let x = -15; x <= 15; x += 6) mesh(new THREE.PlaneGeometry(1.6, HD / 2 - 2), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeef4ff, emissiveIntensity: 1.1, side: THREE.DoubleSide }), { pos: [x, HH + 0.24, s * HD / 4], rot: [Math.PI / 2 - s * pitch, 0, 0], cast: false });
}
// high-bay lights
for (let x = -15; x <= 15; x += 6) for (const z of [-5, 3]) {
  mesh(new THREE.CylinderGeometry(0.28, 0.4, 0.3, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x9aa1a8, metalness: 0.8, roughness: 0.4, side: THREE.DoubleSide }), { pos: [x, HH - 1.6, z], cast: false });
  mesh(new THREE.CircleGeometry(0.38, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff5e6, emissiveIntensity: 3 }), { pos: [x, HH - 1.75, z], rot: [Math.PI / 2, 0, 0], cast: false });
  mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.4, 6), M.black, { pos: [x, HH - 0.9, z], cast: false });
}
// floor markings: safety lines and walkway
const yl = new THREE.MeshStandardMaterial({ color: 0xf2c40f, roughness: 0.5 });
for (const z of [-1.35, 1.35]) mesh(new THREE.PlaneGeometry(11.5, 0.1), yl, { pos: [0.4, 0.002, z], rot: [-Math.PI / 2, 0, 0], cast: false });
for (const x of [-5.35, 6.15]) mesh(new THREE.PlaneGeometry(0.1, 2.8), yl, { pos: [x, 0.002, 0], rot: [-Math.PI / 2, 0, 0], cast: false });
for (const z of [-3.6, 3.6]) mesh(new THREE.PlaneGeometry(30, 0.08), yl, { pos: [0, 0.002, z], rot: [-Math.PI / 2, 0, 0], cast: false });
// a pallet rack bay along the right-side wall
for (let r = 0; r < 3; r++) {
  const g = new THREE.Group(); g.position.set(HW / 2 - 1.2, 0, -8 + r * 3); g.rotation.y = -Math.PI / 2; scene.add(g);
  const up = new THREE.MeshStandardMaterial({ color: 0x1f4fa8, metalness: 0.4, roughness: 0.5 }), bm = new THREE.MeshStandardMaterial({ color: 0xe0661b, metalness: 0.3, roughness: 0.5 });
  for (const x of [-1.4, 1.4]) for (const z of [-0.5, 0.5]) mesh(new THREE.BoxGeometry(0.08, 5, 0.08), up, { pos: [x, 2.5, z], parent: g });
  for (const y of [0.15, 1.7, 3.3, 4.9]) for (const z of [-0.5, 0.5]) mesh(new THREE.BoxGeometry(2.9, 0.12, 0.06), bm, { pos: [0, y, z], parent: g });
}

// ---------- conveyor ----------
const BH = C.BH, BW = C.BW;
const sections = [{ x0: 0, x1: C.LC, name: "INFEED", sub: "(CamBelt, 3.0 m)" }];
for (let i = 0; i < C.NZ; i++) sections.push({ x0: C.LC + i * C.LZ, x1: C.LC + (i + 1) * C.LZ, name: "ZONE " + (i + 1) + " (1.5 m)", zone: i });
const BELT_TEX_LEN = 0.6; // metres per texture repeat
const zoneFx = [];
const ledGeo = new THREE.BoxGeometry(1, 0.018, 0.012);
const boltGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 0.006, 6).rotateX(Math.PI / 2);
const tmpB = new THREE.Matrix4(), qB = new THREE.Quaternion(), sB = new THREE.Vector3(1, 1, 1);
const glowTex = radialGlow();
// belt colour: dark rubber with fine wear streaks and one laced splice per belt loop
function beltColorTex(len) {
  return canvasTex(1024, 64, (x, w, h) => {
    x.fillStyle = "#202226"; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { const y = Math.random() * h; x.fillStyle = "rgba(" + (Math.random() < 0.5 ? "255,255,255,0.035" : "0,0,0,0.12") + ")"; x.fillRect(Math.random() * w, y, 20 + Math.random() * 160, 1); }
    const sx = w * 0.62; x.fillStyle = "#16171a"; x.fillRect(sx, 0, 10, h);
    x.fillStyle = "#8d949b"; for (let y = 3; y < h; y += 6) { x.fillRect(sx + 1, y, 3, 2); x.fillRect(sx + 6, y + 3, 3, 2); }
  }, { repeat: [1, 1] });
}
for (const s of sections) {
  const len = s.x1 - s.x0, cx = OX + (s.x0 + s.x1) / 2;
  const bm = pbr("Rubber004", { maps: ["NormalGL", "Roughness"], repeat: [len / BELT_TEX_LEN, 1.4], roughness: 0.78, color: 0xffffff, normalScale: 1.0 });
  bm.map = beltColorTex(len); bm.map.userData.mpt = len;
  for (const t of [bm.normalMap, bm.roughnessMap]) t.userData.mpt = BELT_TEX_LEN;
  s.mat = bm;
  // belt as a rounded loop: top, bottom, and end wraps
  mesh(new THREE.BoxGeometry(len - 0.1, 0.012, BW - 0.08), bm, { pos: [cx, BH - 0.006, 0] });
  mesh(new THREE.BoxGeometry(len - 0.1, 0.01, BW - 0.08), bm, { pos: [cx, BH - 0.1, 0] });
  for (const x of [s.x0 + 0.05, s.x1 - 0.05]) {
    const wrap = mesh(new THREE.CylinderGeometry(0.052, 0.052, BW - 0.08, 24, 1, false), bm, { pos: [OX + x, BH - 0.053, 0], rot: [Math.PI / 2, 0, 0] });
    const r = mesh(new THREE.CylinderGeometry(0.03, 0.03, BW + 0.02, 16), M.roller, { pos: [OX + x, BH - 0.053, 0], rot: [Math.PI / 2, 0, 0] });
    s.rollers = (s.rollers || []).concat([wrap, r]);
  }
  // carrying rollers under the belt (visible from the side)
  for (let x = s.x0 + 0.25; x < s.x1 - 0.15; x += 0.3) s.rollers.push(mesh(new THREE.CylinderGeometry(0.022, 0.022, BW - 0.1, 12), M.roller, { pos: [OX + x, BH - 0.035, 0], rot: [Math.PI / 2, 0, 0] }));
  // aluminium side frames with slot profile
  for (const z of [-BW / 2, BW / 2]) {
    mesh(new THREE.BoxGeometry(len, 0.14, 0.035), M.alu, { pos: [cx, BH - 0.05, z] });
    mesh(new THREE.BoxGeometry(len, 0.008, 0.004), M.black, { pos: [cx, BH - 0.05, z + Math.sign(z) * 0.018], cast: false });
    mesh(new THREE.BoxGeometry(len, 0.025, 0.02), M.alu, { pos: [cx, BH + 0.035, z] }); // guide rail
    // hex bolt heads along the side frame and rail brackets
    const nb = Math.floor(len / 0.25);
    const bolts = new THREE.InstancedMesh(boltGeo, M.roller, nb * 2);
    for (let k = 0; k < nb; k++) for (const yy of [BH - 0.09, BH - 0.01]) {
      tmpB.compose(new THREE.Vector3(OX + s.x0 + 0.125 + k * 0.25, yy, z + Math.sign(z) * 0.019), qB, sB); bolts.setMatrixAt(k * 2 + (yy > BH - 0.05 ? 1 : 0), tmpB);
    }
    bolts.castShadow = false; scene.add(bolts);
    for (let k = 0; k < nb; k += 2) mesh(new THREE.BoxGeometry(0.03, 0.05, 0.012), M.aluDark, { pos: [OX + s.x0 + 0.125 + k * 0.25, BH + 0.01, z + Math.sign(z) * 0.006] });
  }
  // splice plates where sections meet
  if (s.x0 > 0) for (const z of [-BW / 2, BW / 2]) mesh(new THREE.BoxGeometry(0.1, 0.11, 0.006), M.aluDark, { pos: [OX + s.x0, BH - 0.05, z + Math.sign(z) * 0.021] });
  // legs (aluminium profile) with braces and levelling feet
  for (const x of [s.x0 + 0.15, s.x1 - 0.15]) {
    for (const z of [-BW / 2 + 0.03, BW / 2 - 0.03]) {
      mesh(new THREE.BoxGeometry(0.05, BH - 0.14, 0.05), M.alu, { pos: [OX + x, (BH - 0.14) / 2 + 0.04, z] });
      mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 8), M.roller, { pos: [OX + x, 0.03, z] });
      mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.015, 16), M.rubberFoot, { pos: [OX + x, 0.008, z] });
    }
    mesh(new THREE.BoxGeometry(0.04, 0.04, BW - 0.06), M.alu, { pos: [OX + x, 0.16, 0] });
  }
  mesh(new THREE.BoxGeometry(len - 0.3, 0.03, 0.03), M.alu, { pos: [cx, 0.16, -BW / 2 + 0.03] });
  // drive gearmotor: finned motor + gearbox + fan cover + terminal box
  const gx = OX + s.x1 - 0.2, gz = -BW / 2 - 0.12, gy = BH - 0.08;
  const gm = new THREE.Group(); gm.position.set(gx, gy, gz); scene.add(gm);
  mesh(new RoundedBoxGeometry(0.16, 0.16, 0.14, 3, 0.02), M.gearbox, { parent: gm });
  mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 12), M.roller, { pos: [0, 0, 0.08], rot: [Math.PI / 2, 0, 0], parent: gm });
  const motor = new THREE.Group(); motor.position.set(-0.19, -0.01, 0); gm.add(motor);
  mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.22, 24), M.motor, { rot: [0, 0, Math.PI / 2], parent: motor });
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; mesh(new THREE.BoxGeometry(0.18, 0.018, 0.004), M.motor, { pos: [0, Math.cos(a) * 0.072, Math.sin(a) * 0.072], rot: [a, 0, 0], parent: motor }); }
  mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 24), M.black, { pos: [-0.13, 0, 0], rot: [0, 0, Math.PI / 2], parent: motor });
  for (let i = 0; i < 5; i++) mesh(new THREE.TorusGeometry(0.012 + i * 0.012, 0.0025, 6, 20), M.aluDark, { pos: [-0.156, 0, 0], rot: [0, Math.PI / 2, 0], parent: motor, cast: false });
  mesh(new RoundedBoxGeometry(0.08, 0.05, 0.07, 2, 0.008), M.motor, { pos: [0, 0.085, 0], parent: motor });
  // floating label
  const lab = label(s.name + '<small class="st"></small>' + (s.sub ? "<small>" + s.sub + "</small>" : ""));
  lab.position.set(cx + (s.zone === undefined ? -0.4 : 0.2), 0.05, BW / 2 + 0.7);
  scene.add(lab); s.label = lab;
  if (s.zone !== undefined) {
    // LED strips along both side rails, floor glow, stack beacon and entry photo-eye
    const mats = [];
    for (const z of [-BW / 2 - 0.02, BW / 2 + 0.02]) {
      const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x000000, emissiveIntensity: 3, roughness: 0.3 });
      const strip = mesh(ledGeo, m, { pos: [cx, BH - 0.01, z], scale: [len - 0.12, 1, 1], cast: false }); mats.push(m);
      const m2 = m.clone(); mats.push(m2); mesh(ledGeo, m2, { pos: [cx, BH - 0.075, z], scale: [len - 0.12, 0.6, 1], cast: false });
    }
    const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, color: 0x22c55e, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
    const glowMesh = mesh(new THREE.PlaneGeometry(len + 0.6, 1.9), glowMat, { pos: [cx, 0.004, 0], rot: [-Math.PI / 2, 0, 0], cast: false });
    stage.reflection.hide.push(glowMesh);
    const light = { color: new THREE.Color(), intensity: 0 };
    // stack beacon
    const bx = OX + s.x0 + 0.12, bz = BW / 2 + 0.08;
    mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 10), M.alu, { pos: [bx, BH + 0.16, bz] });
    const bMat = new THREE.MeshPhysicalMaterial({ color: 0x222222, emissive: 0x000000, emissiveIntensity: 3, roughness: 0.2, transmission: 0, clearcoat: 1 });
    mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 20), bMat, { pos: [bx, BH + 0.36, bz] });
    mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.02, 20), M.black, { pos: [bx, BH + 0.415, bz] });
    // entry photo-eye posts both sides + faint beam
    for (const z of [-BW / 2 - 0.06, BW / 2 + 0.06]) {
      mesh(new THREE.BoxGeometry(0.03, 0.2, 0.03), M.aluDark, { pos: [OX + s.x0 + 0.03, BH + 0.08, z] });
      mesh(new RoundedBoxGeometry(0.035, 0.05, 0.03, 2, 0.006), M.black, { pos: [OX + s.x0 + 0.03, BH + 0.08, z - Math.sign(z) * 0.025] });
    }
    const eye = new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false });
    mesh(new THREE.CylinderGeometry(0.0025, 0.0025, BW + 0.08, 6), eye, { pos: [OX + s.x0 + 0.03, BH + 0.08, 0], rot: [Math.PI / 2, 0, 0], cast: false });
    zoneFx[s.zone] = { mats, glowMat, light, bMat, sec: s };
  }
}
// cable tray along the back of the line with power/sensor cables dropping to each drive
{
  const x0 = OX + 0.1, x1 = OX + C.LC + C.NZ * C.LZ - 0.1, L = x1 - x0, tz = -BW / 2 - 0.3, ty = 0.3;
  const trayMat = pbr("Metal032", { maps: ["Color", "NormalGL", "Roughness"], repeat: [L * 2, 1], metalness: 1, roughness: 0.55 });
  const perf = canvasTex(64, 64, (x, w, h) => { x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.fillStyle = "#000"; x.fillRect(20, 24, 24, 16); }, { srgb: false, repeat: [L * 12, 1] });
  const side = trayMat.clone(); side.alphaMap = perf; side.alphaTest = 0.5; side.side = THREE.DoubleSide;
  mesh(new THREE.BoxGeometry(L, 0.004, 0.16), trayMat, { pos: [(x0 + x1) / 2, ty, tz] });
  for (const dz of [-0.08, 0.08]) mesh(new THREE.PlaneGeometry(L, 0.06), side, { pos: [(x0 + x1) / 2, ty + 0.03, tz + dz] });
  const cab = [new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.55 }), new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.5 }), new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 })];
  [-0.04, 0, 0.045].forEach((dz, i) => mesh(new THREE.CylinderGeometry(0.009 + (i === 0 ? 0.004 : 0), 0.009 + (i === 0 ? 0.004 : 0), L, 10), cab[i], { pos: [(x0 + x1) / 2, ty + 0.014, tz + dz], rot: [0, 0, Math.PI / 2] }));
  for (let x = x0 + 0.4; x < x1; x += 1.5) { mesh(new THREE.BoxGeometry(0.03, ty, 0.03), M.aluDark, { pos: [x, ty / 2, tz] }); mesh(new THREE.BoxGeometry(0.03, 0.03, 0.2), M.aluDark, { pos: [x, ty - 0.015, tz] }); }
  // drops to each gearmotor terminal box
  for (const s of sections) {
    const gx = OX + s.x1 - 0.2 - 0.19, gz = -BW / 2 - 0.12;
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(gx, ty + 0.014, tz), new THREE.Vector3(gx, ty + 0.12, tz + 0.08), new THREE.Vector3(gx, BH + 0.05, gz - 0.02), new THREE.Vector3(gx, BH + 0.02, gz)]);
    mesh(new THREE.TubeGeometry(curve, 24, 0.008, 8), cab[0], {});
  }
}

// infeed photo-eye + gate posts are in sections; camera gate:
const camX = OX + C.CAM_X, gH = 2.05;
const gate = new THREE.Group(); gate.position.set(camX, 0, 0); scene.add(gate);
for (const z of [-BW / 2 - 0.22, BW / 2 + 0.22]) {
  mesh(new THREE.BoxGeometry(0.07, gH, 0.07), M.alu, { pos: [0, gH / 2, z], parent: gate });
  for (const f of [-1, 1]) mesh(new THREE.BoxGeometry(0.004, gH, 0.012), M.black, { pos: [f * 0.036, gH / 2, z], parent: gate, cast: false });
  mesh(new THREE.BoxGeometry(0.28, 0.012, 0.28), M.alu, { pos: [0, 0.006, z], parent: gate });
  mesh(new THREE.BoxGeometry(0.04, 0.3, 0.04), M.alu, { pos: [0.1, 0.16, z], rot: [0, 0, 0.6], parent: gate });
}
mesh(new THREE.BoxGeometry(0.07, 0.07, BW + 0.52), M.alu, { pos: [0, gH, 0], parent: gate });
mesh(new THREE.BoxGeometry(0.07, 0.07, BW + 0.52), M.alu, { pos: [0, gH - 0.3, 0], parent: gate });
const camHead = new THREE.Group(); camHead.position.set(0, gH - 0.38, 0); gate.add(camHead);
mesh(new RoundedBoxGeometry(0.13, 0.11, 0.17, 3, 0.012), M.black, { parent: camHead });
mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.06, 24), M.aluDark, { pos: [0, -0.08, 0], parent: camHead });
mesh(new THREE.CircleGeometry(0.03, 24), M.glass, { pos: [0, -0.111, 0], rot: [Math.PI / 2, 0, 0], parent: camHead });
const ringMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2a2a, emissiveIntensity: 2.5 });
mesh(new THREE.TorusGeometry(0.045, 0.006, 8, 32), ringMat, { pos: [0, -0.105, 0], rot: [Math.PI / 2, 0, 0], parent: camHead, cast: false });
// red light fan + scan line
const fanGeo = new THREE.BufferGeometry();
{ const y0 = gH - 0.5, y1 = BH + 0.004, hw = BW / 2 - 0.03, d = 0.015;
  fanGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, y0, 0, -d, y1, -hw, -d, y1, hw, 0, y0, 0, d, y1, hw, d, y1, -hw, 0, y0, 0, -d, y1, -hw, d, y1, -hw, 0, y0, 0, d, y1, hw, -d, y1, hw], 3)); }
const fanMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
mesh(fanGeo, fanMat, { pos: [camX, 0, 0], cast: false });
const lineMat = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 4 });
const scanLine = mesh(new THREE.BoxGeometry(0.008, 0.003, BW - 0.06), lineMat, { pos: [camX, BH + 0.003, 0], cast: false });
const gateLight = new THREE.PointLight(0xff3030, 0.6, 1.4, 2); gateLight.position.set(camX, BH + 0.25, 0); scene.add(gateLight);
const gLab = label("LOOKAHEAD<br>CAMERA GATE"); gLab.position.set(camX - 0.9, gH + 0.1, -0.2); scene.add(gLab);

// ---------- wire-mesh exit bin ----------
const exitX = OX + C.LC + C.NZ * C.LZ;
const binX = exitX + 0.62;
const wireTex = canvasTex(128, 128, (x, w, h) => { x.clearRect(0, 0, w, h); x.strokeStyle = "#fff"; x.lineWidth = 6; for (let i = 0; i <= w; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke(); x.beginPath(); x.moveTo(0, i); x.lineTo(w, i); x.stroke(); } }, { srgb: false, repeat: [8, 3] });
const wireMat = new THREE.MeshStandardMaterial({ color: 0xb8bec4, metalness: 1, roughness: 0.35, alphaMap: wireTex, alphaTest: 0.5, side: THREE.DoubleSide, transparent: false });
const binG = new THREE.Group(); binG.position.set(binX, 0, 0); scene.add(binG);
const bw = 0.95, bd = 1.15, bh = 0.62, by = 0.12;
for (const [x, z, w, ry] of [[-bw / 2, 0, bd, Math.PI / 2], [bw / 2, 0, bd, Math.PI / 2], [0, -bd / 2, bw, 0], [0, bd / 2, bw, 0]]) {
  const t = wireTex.clone(); t.repeat.set(w * 9, bh * 9); t.needsUpdate = true;
  const mm = wireMat.clone(); mm.alphaMap = t;
  mesh(new THREE.PlaneGeometry(w, bh), mm, { pos: [x, by + bh / 2, z], rot: [0, ry, 0], parent: binG });
}
const binPaint = pbr("PaintedMetal004", { maps: ["NormalGL", "Roughness"], color: 0x2d4f86, metalness: 0.4, roughness: 0.6 });
enhance(binPaint, stage, { grime: 0.35, grimeScale: 2.5 });
mesh(new THREE.BoxGeometry(bw, 0.02, bd), M.galv, { pos: [0, by, 0], parent: binG });
for (const x of [-bw / 2, bw / 2]) for (const z of [-bd / 2, bd / 2]) {
  mesh(new THREE.BoxGeometry(0.045, bh + by, 0.045), binPaint, { pos: [x, (bh + by) / 2, z], parent: binG });
  mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12), M.black, { pos: [x, 0.04, z], rot: [Math.PI / 2, 0, 0], parent: binG });
}
for (const yy of [by + 0.02, by + bh]) {
  for (const z of [-bd / 2, bd / 2]) mesh(new THREE.BoxGeometry(bw, 0.04, 0.04), binPaint, { pos: [0, yy, z], parent: binG });
  for (const x of [-bw / 2, bw / 2]) mesh(new THREE.BoxGeometry(0.04, 0.04, bd), binPaint, { pos: [x, yy, 0], parent: binG });
}
// chute from belt end into the bin
mesh(new THREE.BoxGeometry(0.42, 0.012, BW - 0.06), M.alu, { pos: [exitX + 0.15, BH - 0.09, 0], rot: [0, 0, -0.5] });
const eLab = label("EXIT / REMOVER"); eLab.position.set(binX + 0.2, 1.15, -0.3); scene.add(eLab);

// ---------- cardboard packages ----------
const [PL, PW, PH] = C.PK;
const cardMats = [0xffffff, 0xf0e4d0, 0xe6d2b5, 0xfff2de].map((c) => pbr("Cardboard004", { color: c, roughness: 0.92, normalScale: 0.7 }));
const tapeMat = new THREE.MeshPhysicalMaterial({ color: 0xc9a777, roughness: 0.35, clearcoat: 0.6, transparent: true, opacity: 0.9 });
const labelMats = Array.from({ length: 4 }, (_, k) => new THREE.MeshStandardMaterial({ roughness: 0.6, map: canvasTex(256, 192, (x, w, h) => {
  x.fillStyle = "#f7f7f2"; x.fillRect(0, 0, w, h); x.fillStyle = "#111"; x.font = "bold 20px sans-serif"; x.fillText("SHIP TO:", 12, 26);
  x.font = "15px sans-serif"; ["WAREHOUSE BAY " + (k + 3), "DOCK " + (11 + k * 7) + "-B", "PKG " + (1000 + k * 137)].forEach((t, i) => x.fillText(t, 12, 48 + i * 18));
  let bx = 12; while (bx < w - 14) { const bw2 = 1 + ((bx * 7 + k * 13) % 4); x.fillRect(bx, 112, bw2, 56); bx += bw2 + 1 + ((bx * 3 + k) % 3); }
  x.font = "12px monospace"; x.fillText("0 " + (40217 + k * 911) + " 3302 " + k, 40, 182);
}) }));
const fragileMat = new THREE.MeshStandardMaterial({ roughness: 0.7, transparent: true, map: canvasTex(256, 96, (x, w, h) => { x.clearRect(0, 0, w, h); x.fillStyle = "#c0262d"; x.font = "bold 40px sans-serif"; x.fillText("FRAGILE", 30, 50); x.font = "bold 18px sans-serif"; x.fillText("HANDLE WITH CARE", 34, 80); }) });
const pkgMeshes = new Map();
function makeBox(id) {
  const r = (n) => { const v = Math.sin(id * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
  const L = PL * (0.88 + 0.12 * r(1)), W = PW * (0.82 + 0.18 * r(2)), H = PH * (0.75 + 0.25 * r(3));
  const g = new THREE.Group();
  const body = mesh(new RoundedBoxGeometry(L, H, W, 3, 0.01), cardMats[id % 4], { parent: g, pos: [0, H / 2, 0] });
  mesh(new THREE.BoxGeometry(L + 0.002, 0.0015, 0.05), tapeMat, { parent: g, pos: [0, H + 0.0008, 0], cast: false });
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.0015, H * 0.35, 0.05), tapeMat, { parent: g, pos: [s * (L / 2 + 0.0008), H * 0.82, 0], cast: false });
  mesh(new THREE.PlaneGeometry(0.11, 0.082), labelMats[id % 4], { parent: g, pos: [-L * 0.18, H + 0.002, W * 0.22], rot: [-Math.PI / 2, 0, 0.1 * (r(4) - 0.5)], cast: false });
  mesh(new THREE.PlaneGeometry(0.1, 0.075), labelMats[(id + 1) % 4], { parent: g, pos: [L * 0.1, H * 0.55, W / 2 + 0.002], cast: false });
  if (r(5) > 0.6) mesh(new THREE.PlaneGeometry(0.16, 0.06), fragileMat, { parent: g, pos: [-L / 2 - 0.002, H * 0.5, 0], rot: [0, -Math.PI / 2, 0], cast: false });
  g.rotation.y = (r(6) - 0.5) * 0.06; g.userData.zOff = (r(7) - 0.5) * 0.05;
  scene.add(g); return g;
}
const binned = [];

// contact shadows under the conveyor line
addContactShadows(stage, { w: 11, d: 3, pos: [0.4, 0.003, 0], res: 1024, blur: 2.6, darkness: 1.6, opacity: 0.85, far: 1.0, every: 3 });

// ---------- simulation + HUD ----------
const $ = (id) => document.getElementById(id);
const cfg = { MODE: "vision", PATTERN: "sparse", SEED: 42, speed: 1 };
let sim, prevPos = new Map(), acc = 0, playing = false, lastEvt = 0, detected = new Set(), flashT = 0, flashCol = new THREE.Color();
const css = (a) => "rgb(" + a.map((v) => Math.round(v * 255)).join(",") + ")";
const STATE_TXT = { RUN: "RUNNING", IDLE: "IDLE", WAKING: "WAKING", SLEEP: "SLEEPING" };
function seg(id, key, parse, after) {
  const el = $(id); const sync = () => el.querySelectorAll("button").forEach((b) => b.classList.toggle("on", String(cfg[key]) === b.dataset.v));
  el.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; cfg[key] = parse(b.dataset.v); sync(); after?.(); }; sync();
}
seg("modeSeg", "MODE", String, () => reset()); seg("patSeg", "PATTERN", String, () => reset()); seg("spdSeg", "speed", Number);
$("seed").onchange = () => { cfg.SEED = Math.max(0, parseInt($("seed").value || "0", 10)); reset(); };
qualityButtons(stage, $("qSeg"));
presetButtons(stage, $("presets"), [
  { name: "Overview", pos: [4.6, 3.3, 6.6], target: [0.2, 0.55, 0] },
  { name: "Camera gate", pos: [camX + 1.3, 1.5, 1.6], target: [camX, 0.75, 0] },
  { name: "Zone close-up", pos: [OX + 5.25 + 0.9, 1.05, 1.45], target: [OX + 5.25, 0.42, 0] },
  { name: "Exit", pos: [binX + 1.8, 1.6, 1.8], target: [binX - 0.6, 0.4, 0] },
]);
$("play").onclick = () => { if (sim.finished) reset(); playing = !playing; syncPlay(); };
$("stop").onclick = () => { playing = false; reset(); syncPlay(); };
$("step").onclick = () => { playing = false; syncPlay(); if (!sim.finished) { snap(); sim.step(); acc = C.DT; hud(true); } };
photoButton(stage, $("photoBtn"), $("photoBadge"));
stage.onPhoto.push((on) => { if (on) { playing = false; syncPlay(); } });
$("compare").onclick = showCompare;
$("aboutBtn").onclick = () => $("aboutModal").classList.add("open");
document.querySelectorAll(".modal").forEach((m) => m.addEventListener("click", (e) => { if (e.target === m || e.target.hasAttribute("data-close")) m.classList.remove("open"); }));
$("collapse").onclick = () => { const b = $("ctrlBody"); const hid = b.style.display === "none"; b.style.display = hid ? "" : "none"; $("collapse").textContent = hid ? "–" : "+"; };
if (isPhone) { $("dCtl").open = false; $("dPow").open = false; }
function syncPlay() { $("play").textContent = playing ? "❚❚" : "▶"; }
function snap() { prevPos = new Map(sim.packages.map((p) => [p.id, p.x])); }
function clearScene() { for (const m of pkgMeshes.values()) scene.remove(m); pkgMeshes.clear(); for (const b of binned) scene.remove(b.m); binned.length = 0; detected = new Set(); }
function reset() {
  sim = new ConveyorSim({ MODE: cfg.MODE, PATTERN: cfg.PATTERN, SEED: cfg.SEED });
  clearScene(); prevPos = new Map(); acc = 0; lastEvt = 0; $("log").innerHTML = ""; hud(true);
}
function seekTo(t) {
  const target = Math.round(t / C.DT);
  if (target < sim.stepCount) { sim = new ConveyorSim({ MODE: cfg.MODE, PATTERN: cfg.PATTERN, SEED: cfg.SEED }); clearScene(); lastEvt = 0; $("log").innerHTML = ""; }
  while (sim.stepCount < target && !sim.finished) sim.step();
  for (const p of sim.delivered) if (!binned.find((b) => b.id === p.id)) addToBin(makeBox(p.id), p.id, true);
  snap(); acc = 0; hud(true);
}
function addToBin(m, id, instant) {
  const k = binned.length;
  const to = new THREE.Vector3(binX - 0.25 + (k % 2) * 0.42, by + 0.012 + Math.floor(k / 6) * 0.2, -0.35 + (Math.floor(k / 2) % 3) * 0.36);
  const b = { id, m, t: instant ? 1 : 0, from: m.position.clone(), to, spin: Math.sin(id * 3.3) * 0.6 };
  if (instant) { m.position.copy(to); m.rotation.y = b.spin; }
  binned.push(b);
}
function log(s) { const d = document.createElement("div"); d.textContent = s; $("log").prepend(d); }
let tick = 0;
function hud(force) {
  if (!force && ++tick % 5) return;
  const s = sim.summary();
  $("kMode").textContent = { always: "Always On", timeout: "Timeout (5 s)", vision: "Camera Lookahead" }[cfg.MODE];
  $("kPat").textContent = cfg.PATTERN[0].toUpperCase() + cfg.PATTERN.slice(1) + " · seed " + cfg.SEED;
  $("kE").textContent = s.energy.toFixed(2) + " kJ";
  $("kEP").textContent = s.delivered ? (s.energy / s.delivered).toFixed(2) + " kJ/pkg" : "—";
  $("kR").textContent = s.restarts; $("kW").textContent = s.avgWait.toFixed(2) + " s";
  $("kD").textContent = s.delivered + " / " + s.spawned; $("kM").textContent = s.misses;
  $("kBE").textContent = s.breakEven.toFixed(2) + " s"; $("kOB").textContent = s.onBelt;
  sim.zones.forEach((z, i) => { const el = $("z" + i); el.textContent = STATE_TXT[z.state]; el.style.color = z.state === "SLEEP" ? "#8aa0c6" : css(COLORS[z.state]); });
  $("tRead").textContent = sim.t.toFixed(2) + " / 60.0 s";
  if ($("dPow").open) drawChart($("chart"), { series: [{ color: "#4ade80", step: true, glow: "#22c55e", points: sim.history.map((h) => [h.t, h.power]) }], xMin: 0, xMax: 60, yMin: 0, yMax: 1.2, fmt: (v) => v.toFixed(1), hlines: [{ y: 3 * C.P_IDLE, color: "rgba(251,191,36,.6)", label: "3 × idle" }] });
  for (; lastEvt < sim.events.length; lastEvt++) { const e = sim.events[lastEvt]; log(e.t.toFixed(2).padStart(6) + "s  " + (e.ev === "miss" ? "camera MISSED pkg #" + e.id : "Z" + (e.zone + 1) + " " + e.ev + " — " + e.why)); if (e.ev === "miss") { flashT = 0.5; flashCol.set(0xffffff); } }
  // live labels under each zone
  for (const s2 of sections) {
    const st = s2.label.element.querySelector(".st");
    if (s2.zone === undefined) { st.textContent = ""; continue; }
    const z = sim.zones[s2.zone];
    const txt = z.state === "WAKING" ? "[WAKING · " + Math.max(0, z.wakeLeft).toFixed(1) + " s remaining]" : "[" + z.state + " · " + sim.power(z).toFixed(2) + " kW]";
    st.textContent = txt; st.style.color = z.state === "SLEEP" ? "#a9bbdc" : css(COLORS[z.state]);
  }
  if (sim.finished && playing) { playing = false; syncPlay(); }
}
function showCompare() {
  const res = compareModes(cfg.PATTERN, cfg.SEED);
  $("cmpPat").textContent = cfg.PATTERN; $("cmpSeed").textContent = cfg.SEED;
  $("cmpRows").innerHTML = res.map((r) => "<tr><td>" + r.mode + "</td><td>" + r.energy.toFixed(1) + "</td><td>" + (r.mode === "always" ? "—" : r.savedPct.toFixed(1) + "%") + "</td><td>" + r.restarts + "</td><td>" + r.avgWait.toFixed(2) + "</td><td>" + (r.delivered ? (r.energy / r.delivered).toFixed(2) : "—") + "</td><td>" + r.delivered + "/" + r.spawned + "</td></tr>").join("");
  $("cmpAll").innerHTML = PATTERNS.map((p) => { const r = compareModes(p, cfg.SEED); return "<tr><td>" + p + "</td>" + r.map((x) => "<td>" + x.energy.toFixed(1) + " kJ</td>").join("") + "<td>" + r[2].savedPct.toFixed(1) + "%</td></tr>"; }).join("");
  $("cmpModal").classList.add("open");
}

// ---------- video recorder ----------
const recorder = new CanvasRecorder();
$("rec").onclick = () => {
  if (recorder.recording) { recorder.stop(); $("rec").textContent = "● Rec"; $("rec").style.color = ""; return; }
  const name = "conveyor-" + cfg.MODE + "-" + cfg.PATTERN + "-seed" + cfg.SEED + ".webm";
  if (recorder.start(name)) { $("rec").textContent = "■ Stop rec"; $("rec").style.color = "#f87171"; }
  else $("rec").textContent = "Rec n/a";
};
function recordFrame() {
  if (!recorder.recording) return;
  const s = sim.summary();
  const rows = [
    { label: "Mode", value: $("kMode").textContent }, { label: "Pattern", value: $("kPat").textContent },
    { label: "Total energy", value: s.energy.toFixed(2) + " kJ" }, { label: "Energy per pkg", value: $("kEP").textContent },
    { label: "Completed", value: s.delivered + " / " + s.spawned }, { label: "Restarts", value: s.restarts },
    { label: "Avg delay", value: s.avgWait.toFixed(2) + " s" }, { label: "Camera misses", value: s.misses },
  ];
  sim.zones.forEach((z, i) => rows.push({ label: "Zone " + (i + 1), value: STATE_TXT[z.state] + " · " + sim.power(z).toFixed(2) + " kW", color: z.state === "SLEEP" ? "#93c5fd" : css(COLORS[z.state]) }));
  rows.push({ label: "Sim time", value: sim.t.toFixed(2) + " / 60.0 s" });
  recorder.captureFrame(stage.renderer.domElement, rows);
}

// ---------- loop ----------
let lastT = performance.now();
const cA = new THREE.Color(), cB = new THREE.Color();
function frame() {
  const tNow = performance.now(); const dt = Math.min((tNow - lastT) / 1000, 0.1); lastT = tNow; const now = tNow / 1000;
  if (playing && !sim.finished) {
    acc += dt * cfg.speed; let n = 0;
    while (acc >= C.DT && n < 40 && !sim.finished) { snap(); sim.step(); acc -= C.DT; n++; }
    hud();
  }
  const alpha = playing ? Math.min(1, acc / C.DT) : 1;
  const live = new Set();
  for (const p of sim.packages) {
    live.add(p.id);
    let m = pkgMeshes.get(p.id); if (!m) { m = makeBox(p.id); pkgMeshes.set(p.id, m); }
    const x0 = prevPos.has(p.id) ? prevPos.get(p.id) : p.x, x = x0 + (p.x - x0) * alpha;
    m.position.set(OX + x - PL / 2, BH, m.userData.zOff);
    if (p.detected && !detected.has(p.id)) { detected.add(p.id); flashT = 0.45; flashCol.set(0xff7070); }
  }
  for (const [id, m] of pkgMeshes) if (!live.has(id)) { pkgMeshes.delete(id); addToBin(m, id, false); }
  for (const b of binned) if (b.t < 1) {
    b.t = Math.min(1, b.t + dt * 2.0 * Math.max(1, cfg.speed * 0.6));
    b.m.position.lerpVectors(b.from, b.to, b.t); b.m.position.y += Math.sin(b.t * Math.PI) * 0.12;
    b.m.rotation.y = b.spin * b.t; b.m.rotation.z = -0.5 * Math.sin(b.t * Math.PI);
  }
  // belt scroll at belt speed (per-zone), rollers spin, LEDs by state
  for (const s of sections) {
    let v = 1;
    if (s.zone !== undefined) { const z = sim.zones[s.zone]; v = z.state === "SLEEP" ? 0 : z.state === "WAKING" ? Math.max(0, 1 - z.wakeLeft / C.T_WAKE) : 1; }
    if (playing) {
      const dist = v * C.V * dt * cfg.speed;
      for (const t of [s.mat.map, s.mat.normalMap, s.mat.roughnessMap]) if (t) t.offset.x -= dist / (t.userData.mpt || BELT_TEX_LEN);
      for (const r of s.rollers) r.rotation.y -= (v * C.V * dt * cfg.speed) / 0.03;
    }
  }
  const pulse = 0.55 + 0.45 * Math.sin(now * 9);
  sim.zones.forEach((z, i) => {
    const f = zoneFx[i]; const c = cA.setRGB(...COLORS[z.state]);
    let k = z.state === "RUN" ? 1 : z.state === "IDLE" ? 0.7 : z.state === "WAKING" ? pulse : 0.12;
    for (const m of f.mats) { m.color.copy(c).multiplyScalar(0.5); m.emissive.copy(c); m.emissiveIntensity = 3.2 * k; }
    f.glowMat.color.copy(c); f.glowMat.opacity = 0.32 * k;
    f.light.color.copy(c); f.light.intensity = 0.6 * k;
    f.bMat.emissive.copy(c); f.bMat.emissiveIntensity = 3 * Math.max(k, 0.25); f.bMat.color.copy(c).multiplyScalar(0.3);
  });
  flashT = Math.max(0, flashT - dt);
  const fk = flashT / 0.45;
  cB.set(0xff2a2a).lerp(flashCol, fk);
  fanMat.color.copy(cB); fanMat.opacity = 0.12 + 0.03 * Math.sin(now * 3) + fk * 0.35;
  lineMat.emissive.copy(cB); lineMat.emissiveIntensity = 4 + fk * 8; scanLine.scale.x = 1 + fk * 3;
  gateLight.intensity = 0.5 + fk * 2.5; ringMat.emissiveIntensity = 2 + fk * 4;
  stage.render(dt);
  recordFrame();
  requestAnimationFrame(frame);
}
reset(); syncPlay();
if (!new URLSearchParams(location.search).has("paused")) { playing = true; syncPlay(); }
stage.ready.then(() => { $("loading").classList.add("done"); });
requestAnimationFrame(frame);
window.__sim = () => sim; window.__seek = (t) => seekTo(t); window.__stage = stage;

// Photo mode (path tracer) is experimental: shown only with ?photo in the URL
if (!new URLSearchParams(location.search).has("photo")) document.getElementById("photoBtn").style.display = "none";
