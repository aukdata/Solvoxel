'use strict';
// ===== ステージ2の規則:反応・重力・水位・重さ =====
// 木+炎=燃え移る / 水+炎=1粒ずつ相殺 / 氷+炎=水になる / 支えのない塊は落ち、炎を押しつぶす

const HARD = new Set(['wood', 'stone', 'gold', 'ice']);      // 形を保ち、他の物を支えられる素材
const cell = n => Math.floor(n / VS + 1e-3);
const keyOf = (i, j, k) => ((i + 8) << 13) | ((j + 128) << 5) | (k + 2);
const cellKey = (x, y, z) => keyOf(cell(x), cell(y), cell(z));
const NEAR = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const HEAT = [[0, 0, 0], ...NEAR, [2, 0, 0], [-2, 0, 0], [0, 0, 2], [0, 0, -2]];     // 熱は1粒ぶん離れても届く(鉄格子ごし)
const rnd = ([a, b]) => a + Math.random() * (b - a);

const world2 = { hard: new Map(), fire: new Map(), wet: new Map(), vents: [], drops: [], regrow: [], timer: 0, tilt: 0, load: 0, riders: [] };

// ----- 見た目と動く地形 -----
const matLeaf = new THREE.MeshLambertMaterial({ color: 0x4f9e5a }), stoneFix = new THREE.MeshLambertMaterial({ color: 0x8d9096 });
let ventMesh, dropMesh, caveWater, rig, leaves = [];
if (STAGE.react) (function buildStage2() {
  for (const [x0, x1, h, z0, z1] of STAGE.blocks) { terrainBox(x0, x1, -40, h, z0, z1, matSoil, matSoil); addSolid(x0, x1, -40, h, z0, z1); }
  for (const [x0, x1, y0, y1, z0, z1] of STAGE.walls) {
    plainBox(x0, x1, y0, y1, z0, z1, metal).castShadow = true; addSolid(x0, x1, y0, y1, z0, z1);
    plainBox(x0 - 0.1, x1 + 0.1, y0 - 0.02, y0 + 0.5, z0, z1 + 0.1, goldTrim);
  }
  for (const [x, z, w] of STAGE.cages) {                       // 柱を囲む鉄格子
    for (let i = 0; i <= 4; i++) for (let k = 0; k <= 4; k++) if (i % 4 === 0 || k % 4 === 0) plainBox(x + i * w / 4 - 0.06, x + i * w / 4 + 0.06, 0, 4.5, z + k * w / 4 - 0.06, z + k * w / 4 + 0.06, metal);
    for (const y of [1.4, 4.4]) for (const [a, b, c, d] of [[x, x + w, z - .1, z + .1], [x, x + w, z + w - .1, z + w + .1], [x - .1, x + .1, z, z + w], [x + w - .1, x + w + .1, z, z + w]]) plainBox(a, b, y, y + 0.2, c, d, metal);
    addSolid(x, x + w, 0, 4.5, z, z + w).cage = true;
  }
  for (const [x, z, y] of STAGE.trees) {
    const m = [];
    for (let i = 0; i < 90; i++) {
      const a = hash(i, 1, 7) * 6.3, r = hash(i, 2, 7) * 2.6, s = 0.9 + hash(i, 3, 7);
      const b = plainBox(-s / 2, s / 2, -s / 2, s / 2, -s / 2, s / 2, matLeaf);
      b.position.set(x + 1 + Math.cos(a) * r, y + 7.2 + hash(i, 4, 7) * 3.6 * (1.2 - r / 3.6), z + 1 + Math.sin(a) * r * 0.8); b.castShadow = true; m.push(b);
    }
    leaves.push(...m);
  }
  STAGE.vents.forEach(([x, y, z, w, h, d], g) => { for (const [a, b, c] of boxVox(x, y, z, w, h, d)) world2.vents.push({ x: a, y: b, z: c, g, key: cellKey(a, b, c), top: b + VS >= y + h }); });
  const inst = (m, n) => { const q = new THREE.InstancedMesh(cubeGeo, m, n); q.frustumCulled = false; q.count = 0; scene.add(q); return q; };
  ventMesh = inst(voxMat.fire, world2.vents.length);
  dropMesh = inst(voxMat.water, 2400);
  for (const [x, y, z, w, , d] of STAGE.vents) { const l = new THREE.PointLight(0xff6a2a, 90, 26, 1.7); l.position.set(x + w / 2, y + 4, z + d / 2); scene.add(l); }

  const c = STAGE.cave;
  caveWater = plainBox(c.x0, c.x1, 0, 1, 0.02, DEPTH - 0.02, pondMesh.material);
  const lamp = new THREE.PointLight(0xffe2b0, 60, 40, 1.4); lamp.position.set(114, -9, 9); scene.add(lamp);

  // 天秤と扉
  const S = STAGE.scale, [x0, x1, z0, z1] = S.pan, half = S.pivot - (x0 + x1) / 2, zc = (z0 + z1) / 2, top = S.base + 15.5;
  const box = (g, w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
  const pan = cx => {
    const g = new THREE.Group(); scene.add(g);
    box(g, x1 - x0, 0.5, z1 - z0, cx, -0.25, zc, goldTrim);
    const ropes = [-1, 1].map(s => { const r = box(g, 0.14, 1, 0.14, 0, 0, zc, metal); r.side = s; r.cx = cx; return r; });
    return { g, ropes, cx, solid: addSolid(cx - (x1 - x0) / 2, cx + (x1 - x0) / 2, 0, 0, z0, z1) };
  };
  const beam = new THREE.Group(); beam.position.set(S.pivot, top, zc); scene.add(beam);
  box(beam, half * 2 + 1, 0.6, 0.8, 0, 0, 0, goldTrim); box(beam, 1.4, 1.4, 1.4, 0, 0, 0, metal);
  plainBox(S.pivot - 0.6, S.pivot + 0.6, S.base + 9, top, zc - 0.5, zc + 0.5, metal).castShadow = true;
  const L = pan(S.pivot - half), R = pan(S.pivot + half);
  for (const [a, b, h] of boxVox(-2.5, 0, -2, 5, 2.5, 4)) if (Math.abs(a) > 1.9 || b > 1.9 || h > 1.4) box(R.g, 0.48, 0.48, 0.48, R.cx + a + .25, b + .25, zc + h + .25, stoneFix);
  const door = new THREE.Group(); scene.add(door);
  const dw = S.door[1] - S.door[0];
  box(door, dw, 14, DEPTH, 0, 7, DEPTH / 2, metal);
  for (const y of [0.3, 4.5, 9, 13.7]) box(door, dw + 0.2, 0.5, DEPTH + 0.1, 0, y, DEPTH / 2, goldTrim);
  door.position.x = (S.door[0] + S.door[1]) / 2;
  rig = { beam, L, R, door, half, top, doorSolid: addSolid(S.door[0], S.door[1], 0, 14, 0, DEPTH) };
})();

function setRig() {
  const S = STAGE.scale, t = world2.tilt, d = S.up;
  const yL = S.base + d * (1 - t) + 0.25 * t, yR = S.base + 0.25 + (d - 0.25) * t;
  for (const [p, y] of [[rig.L, yL], [rig.R, yR]]) {
    p.g.position.y = y; p.solid.y0 = y - 0.5; p.solid.y1 = y;
    const end = rig.top - y + (p === rig.L ? 1 : -1) * (yL - yR) / 2;
    for (const r of p.ropes) { r.scale.y = Math.hypot(end, 3); r.position.set(r.cx + r.side * 1.6, end / 2, r.position.z); r.rotation.z = r.side * Math.atan2(3.2, end); }
  }
  rig.beam.rotation.z = Math.atan2(yR - yL, rig.half * 2);
  const o = Math.max(0, (t - 0.3) / 0.7) * 4.6;
  rig.door.position.y = S.base + o; rig.doorSolid.y0 = S.base + o; rig.doorSolid.y1 = S.base + o + 14;
}

function resetReact() {
  for (const v of world2.vents) { v.on = true; v.back = 0; }
  Object.assign(world2, { drops: [], regrow: [], timer: 0, tilt: 0, load: 0, riders: [], out: STAGE.vents.map(() => false), said: {} });
  game.level = pondTarget();
  setRig(); mapCells();
}
function once(id, text, cls) { if (!world2.said[id]) { world2.said[id] = true; ui.toast(text, cls, 3200); } }

// ----- 問い合わせ -----
const iceLeft = () => game.objects.some(o => o.mat === 'ice');
function lockOf(o) { return o.lock || (o.frozen && iceLeft() ? '氷に凍りついている。まず氷を溶かそう' : null); }
function nearVent(p) { return world2.vents.some(v => v.on && Math.abs(v.x - p.x) < TUNE.reach && Math.abs(v.y - p.y) < 6); }
function sourceGone(o) { if (o.source) world2.regrow.push({ def: o.def, t: REACT.source }); }

function mapCells() {                                         // 粒の位置を引けるようにする
  const { hard, fire, wet } = world2; hard.clear(); fire.clear(); wet.clear();
  for (const o of game.objects) {
    const m = HARD.has(o.mat) ? hard : o.mat === 'fire' ? fire : wet;
    for (const v of o.vox) {
      const k = cellKey(v.x + o.off.x, v.y + o.off.y + 0.02, v.z), e = { o, v };
      m.set(k, e); if (v.lit) fire.set(k, e);
    }
  }
}
function solidAt(x, y, z) { return solids.some(s => !s.cage && x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1 && z > s.z0 && z < s.z1); }

// ----- 供給源・溝の炎・反応(0.1秒ごと) -----
function reactStep() {
  const W = world2, objs = game.objects;
  mapCells();
  // 溝の炎:物がかぶさると消える。全部消えるまでは燃え直す
  for (const v of W.vents) {
    if (W.hard.has(v.key)) { v.on = false; v.back = REACT.regrow; }
    else if (!v.on && !W.out[v.g] && (v.back -= 0.1) <= 0) v.on = true;
    if (v.on) W.fire.set(v.key, { vent: v });
  }
  STAGE.vents.forEach((_, g) => {
    if (!W.out[g] && !W.vents.some(v => v.g === g && v.on)) { W.out[g] = true; ui.toast('溝の炎が完全に消えた！', 'learn', 3000); sound.learn(); }
  });
  // 炎のまわり
  for (const [k, e] of W.fire) {
    const i = (k >> 13) - 8, j = ((k >> 5) & 255) - 128, l = (k & 31) - 2;
    if (e.o && e.o.mat === 'fire') {
      const over = W.hard.get(k);
      if (over && over.o.mat !== 'wood' && over.o.mat !== 'ice') { e.v.die = 0; continue; }      // 押しつぶされる
      for (const [a, b, c] of NEAR) { const q = W.wet.get(keyOf(i + a, j + b, l + c)); if (q && q.v.die > 0 && e.v.die > 0) { q.v.die = 0; e.v.die = 0; } }
      if (e.v.die === 0) continue;
    }
    for (const [a, b, c] of HEAT) {
      const q = W.hard.get(keyOf(i + a, j + b, l + c));
      if (!q || q.o.mat !== 'wood' || q.v.lit || Math.random() > REACT.spread) continue;
      q.v.lit = true; q.v.die = q.o.age + rnd(REACT.burn); q.o.hot++; q.o.dirty = true;
      if (!q.o.said) { q.o.said = true; ui.toast(`${q.o.name}に火が燃え移った！`, 'ng'); sound.crumble(); }
    }
  }
  // 氷と炎:1粒ずつ打ち消し合い、氷は水になって落ちる
  for (const ice of objs.filter(o => o.mat === 'ice')) for (const f of objs.filter(o => o.mat === 'fire' && !o.source)) {
    const touch = f.melting || ice.vox.some(v => HEAT.some(([a, b, c]) => { const q = W.fire.get(cellKey(v.x + a * VS, v.y + ice.off.y + b * VS, v.z + c * VS)); return q && q.o === f; }));
    if (!touch) continue;
    f.melting = true;
    once('melt', '氷が溶けて水になっていく！');
    const cx = (f.b.x0 + f.b.x1) / 2, cz = (f.b.z0 + f.b.z1) / 2, d = v => Math.hypot(v.x - cx, v.z - cz) - v.y * 0.1;
    for (const v of f.vox) if (v.die > 0) v.die = Math.max(v.die, f.age + 1);
    const n = Math.min(7, ice.vox.length), mx = (ice.b.x0 + ice.b.x1) / 2, mz = (ice.b.z0 + ice.b.z1) / 2;
    const far = v => Math.hypot(v.x - mx, v.z - mz), alive = f.vox.filter(v => v.die > 0).sort((a, b) => far(b) - far(a));   // 遠い炎から使う
    [...ice.vox].sort((a, b) => d(a) - d(b)).slice(0, Math.min(n, alive.length)).forEach((v, i) => {
      v.die = 0; alive[i].die = 0; addDrop(v.x, v.y + ice.off.y, v.z, false, 0, true);   // 打ち消し合いは済んでいるので、このしずくは炎を消さない
    });
    if (Math.random() < 0.3) sound.crumble();
  }
  // 供給源は時間がたつと元に戻る
  W.regrow = W.regrow.filter(r => {
    if ((r.t -= 0.1) > 0) return true;
    const o = new VoxObj({ ...r.def, appear: 0.5 });
    if (o.solid && game.player.hits(game.player.pos.x, game.player.pos.y, game.player.pos.z).length === 0) {
      objs.push(o); const hit = game.player.hits(game.player.pos.x, game.player.pos.y, game.player.pos.z).length; objs.pop();
      if (hit) { o.dispose(); r.t = 0.5; return true; }
    }
    game.objects.push(o); return false;
  });
}

// ----- 水のしずく -----
function addDrop(x, y, z, pour = false, wait = 0, spent = false) { if (world2.drops.length < 2400) world2.drops.push({ x, y, z, vy: 0, pour, wait, spent }); }
function tickDrops(dt) {
  const W = world2, g = pondGap;
  W.drops = W.drops.filter(d => {
    if ((d.wait -= dt) > 0) return true;
    d.vy = Math.max(-18, d.vy - 38 * dt); d.y += d.vy * dt;
    if (d.x > g.x0 && d.x < g.x1 && d.y < pondLevel()) { game.pondTaken = Math.max(0, game.pondTaken - 1); return false; }
    if (d.pour) return true;
    const k = cellKey(d.x, d.y, d.z), f = W.fire.get(k);
    if (f && !d.spent && (f.vent ? f.vent.on : f.v.lit || (f.o.mat === 'fire' && f.v.die > 0))) {
      if (f.vent) { f.vent.on = false; f.vent.back = REACT.regrow; }
      else if (f.v.lit) { f.v.lit = false; f.v.die = Infinity; f.o.hot--; f.o.refresh(); }
      else f.v.die = 0;
      W.fire.delete(k); return false;
    }
    return !W.hard.has(k) && !solidAt(d.x + VS / 2, d.y, d.z + VS / 2) && d.y > -30;
  });
}

// ----- 重力:つながった塊ごとに落ちる -----
function bottoms(o) {
  if (o.botN === o.vox.length) return o.bot;
  const own = new Set(o.vox.map(v => cellKey(v.x, v.y, v.z)));
  o.botN = o.vox.length;
  return o.bot = o.vox.filter(v => !own.has(cellKey(v.x, v.y - VS, v.z)));
}
function floorUnder(o) {                                      // 触れている支えの高さ(なければ null)
  const b = o.b, y0 = b.y0 + o.off.y, near = solids.filter(s => b.x1 > s.x0 && b.x0 < s.x1 && b.z1 > s.z0 && b.z0 < s.z1);
  let up = null;
  for (const v of bottoms(o)) {
    const y = v.y + o.off.y, see = top => { if (top <= y + 0.35 && top >= y - 0.03 && (up === null || top - v.y > up)) up = top - v.y; };
    for (const s of near) if (v.x + VS > s.x0 && v.x < s.x1 && v.z + VS > s.z0 && v.z < s.z1) see(s.y1);
    const i = cell(v.x), l = cell(v.z), j = cell(y);
    for (const dj of [0, -1]) { const q = world2.hard.get(keyOf(i, j + dj, l)); if (q && q.o !== o && q.v.die > q.o.age) see(q.v.y + VS + q.o.off.y); }
  }
  return up;
}
function anchored(o) {
  if (o.fixed) return true;
  if (o.gap === null) return false;
  const g = STAGE.gaps[o.gap];
  return o.b.x0 <= g.x0 || o.b.x1 >= g.x1;                    // 橋は端が岸に残っていれば落ちない
}
function tickGravity(o, dt) {
  if (o.kind === 'raft' || anchored(o)) return;
  if (!o.falling) {
    if (world2.timer > 0 || floorUnder(o) !== null) return;   // 静止中は0.1秒ごとに支えを確かめる
    o.falling = true; o.vy = 0; o.from = o.off.y;
  }
  o.vy = Math.max(-30, o.vy - 40 * dt); o.off.y += o.vy * dt;
  const up = floorUnder(o);
  if (up !== null) {
    o.off.y = up; o.falling = false; o.vy = 0;
    if (o.from - up > 1) { sound.tone(90, 0.35, 'sawtooth', 0.12, 0.4); quake = 0.35; }
  }
  if (o.b.y1 + o.off.y < -28) { gain(o.mat, o.vox.length); removeObj(o); ui.toast(`落ちた${MATS[o.mat].name}は手元に戻った`); return; }
  liftOnto(o);
}
let quake = 0;
function liftOnto(o) {
  const p = game.player.pos;
  for (let i = 0; i < 24; i++) {
    const h = game.player.hits(p.x, p.y, p.z).filter(b => b.obj === o);
    if (!h.length) break;
    p.y = Math.max(...h.map(b => b.y1)) + 1e-3;
  }
}
function split(o) {                                           // 燃え残りが離れていたら別々の塊にする
  const map = new Map(o.vox.map(v => [cellKey(v.x, v.y, v.z), v])), parts = [];
  while (map.size) {
    const [k0] = map.keys(), part = [], q = [k0];
    while (q.length) {
      const k = q.pop(), v = map.get(k); if (!v) continue;
      map.delete(k); part.push(v);
      for (const [a, b, c] of NEAR) q.push(cellKey(v.x + a * VS, v.y + b * VS, v.z + c * VS));
    }
    parts.push(part);
  }
  if (parts.length < 2) return;
  parts.sort((a, b) => b.length - a.length);
  o.vox = parts.shift(); o.refresh();
  for (const p of parts) {
    const n = new VoxObj({ name: o.name, mat: o.mat, kind: 'plate', gap: o.gap, built: true, vox: p.map(v => [v.x, v.y, v.z]) });
    n.off.copy(o.off); game.objects.push(n);
  }
}

// ----- 天秤 -----
function tickScale(dt) {
  const S = STAGE.scale, W = world2, s = rig.L.solid, on = new Set();
  let grew = true;
  const rests = (o, y, b) => Math.abs(o.b.y0 + o.off.y - y) < 0.3 && o.b.x1 > b.x0 && o.b.x0 < b.x1 && o.b.z1 > b.z0 && o.b.z0 < b.z1;
  const cand = game.objects.filter(o => o.solid && !o.falling && !o.fixed && o.b.x0 >= s.x0 - 3 && o.b.x1 <= s.x1 + 3 && o.off.y + o.b.y0 > S.base - 1);
  while (grew) { grew = false; for (const o of cand) if (!on.has(o) && (rests(o, s.y1, s) || [...on].some(q => rests(o, q.b.y1 + q.off.y, q.b)))) { on.add(o); grew = true; } }
  W.load = [...on].reduce((n, o) => n + o.vox.length * REACT.weight[o.mat], 0);
  const goal = W.load >= S.counter ? 1 : 0.2 * W.load / S.counter, y0 = s.y1;
  let next = W.tilt + THREE.MathUtils.clamp(goal - W.tilt, -dt * 0.7, dt * 0.7);
  const p = game.player.pos;
  if (next < W.tilt && p.x > S.door[0] - 1 && p.x < S.door[1] + 1 && p.y > S.base - 1) next = W.tilt;   // 扉で挟まない
  if (next !== W.tilt) { W.tilt = next; setRig(); for (const o of on) { o.off.y += s.y1 - y0; } }
  if (W.tilt >= 1) once('door', '天秤が傾き、扉が開いた！', 'learn');
}

// ----- 毎tick -----
function tickReact(dt) {
  const W = world2;
  if ((W.timer -= dt) <= 0) { reactStep(); W.timer = 0; }
  const step = W.timer === 0;
  game.level += THREE.MathUtils.clamp(pondTarget() - game.level, -4 * dt, 4 * dt);
  for (const o of [...game.objects]) {
    o.age += dt;
    if (o.kind === 'raft') tickRaft(o, dt);
    else if (HARD.has(o.mat)) tickGravity(o, dt);
    if (o.mat === 'water' && !o.source && o.age > REACT.waterHold) {      // 水は形を保てず流れ落ちる
      for (const v of o.vox) addDrop(v.x, v.y + o.off.y, v.z, false, (v.i / o.total) * 0.25);
      removeObj(o); continue;
    }
    const left = o.vox.filter(v => v.die > o.age);
    if (left.length === o.vox.length) continue;
    const sunk = o.kind === 'raft' && o.sinking;
    if (sunk) for (const v of o.vox) if (v.die <= o.age) { fly.add(o.mat, v.x + o.off.x, v.y + o.off.y, v.z, 0, false); gain(o.mat, 1); }
    o.vox = left; o.hot = left.reduce((n, v) => n + (v.lit ? 1 : 0), 0);
    if (!left.length) {
      removeObj(o); sourceGone(o);
      if (sunk) ui.toast(`沈んだ${MATS[o.mat].name}は手元に戻った`);
      else if (o.mat === 'wood' && !o.source) once('burnt', '燃えた木は消えてしまった');
      continue;
    }
    o.refresh();
    if (o.mat === 'wood' && !o.hot && !sunk) split(o);
  }
  tickDrops(dt); tickScale(dt);
  if (step) W.timer = 0.1;
}
function keepOffRoof(p) {                                     // 筏で昇る時、洞くつの天井に引っかからないよう池側へ寄せる
  const c = STAGE.cave;
  if (p.x > c.x0 - HALF && p.x < c.x0 + HALF && p.y > c.floor + 0.3 && p.y < pondGap.level - 0.3) p.x = c.x0 - HALF - 1e-3;
}
function reactHazard(p) {
  const c = STAGE.cave;
  if (world2.vents.some(v => v.on && p.x + 0.5 > v.x && p.x - 0.5 < v.x + VS && p.z + 0.5 > v.z && p.z - 0.5 < v.z + VS && p.y < v.y + VS && p.y + 2 > v.y)) { respawn('炎に触れた！ 手前から再開'); return true; }
  if (p.x >= c.x0 && p.x < c.x1 && p.y < c.top && p.y < pondLevel() - 1.6) { respawn('洞くつは水の中。岸まで流された'); return true; }
  return false;
}
function dryPlace(safe) {                                     // 水没した洞くつには戻さない
  return safe.y < pondLevel() - 1.6 ? tmpV.set(pondGap.x0 - 2.5, pondGap.level, 6) : safe;
}

// ----- 構築場所 -----
function overlapHard(x0, y0, z0, w, h, d) {
  const e = 0.05, a = x0 + e, b = x0 + w - e, c = y0 + e, t = y0 + h - e, f = z0 + e, g = z0 + d - e;
  if (solids.some(s => b > s.x0 && a < s.x1 && t > s.y0 && c < s.y1 && g > s.z0 && f < s.z1)) return '壁や台';
  for (const o of game.objects) {
    if (!HARD.has(o.mat) || b < o.b.x0 + o.off.x || a > o.b.x1 + o.off.x || t < o.b.y0 + o.off.y || c > o.b.y1 + o.off.y) continue;
    if (o.vox.some(v => b > v.x + o.off.x && a < v.x + VS + o.off.x && t > v.y + o.off.y && c < v.y + VS + o.off.y && g > v.z && f < v.z + VS)) return o.name;
  }
  return null;
}
function topUnder(x0, z0, w, d, lim) {                        // 足場になる一番高い面
  let y = -1e9; const e = 0.05, a = x0 + e, b = x0 + w - e, f = z0 + e, g = z0 + d - e;
  for (const s of solids) if (b > s.x0 && a < s.x1 && g > s.z0 && f < s.z1 && s.y1 <= lim) y = Math.max(y, s.y1);
  for (const o of game.objects) if (HARD.has(o.mat)) for (const v of o.vox) {
    const t = v.y + VS + o.off.y; if (t <= lim && t > y && b > v.x + o.off.x && a < v.x + VS + o.off.x && g > v.z && f < v.z + VS) y = t;
  }
  return y;
}
function findSite2(recipe) {
  const pl = game.player, p = pl.pos, mat = game.mat, soft = !HARD.has(mat), P = pondGap;
  const near = g => Math.min(Math.abs(p.x - g.x0), Math.abs(p.x - g.x1)), inGap = g => p.x > g.x0 && p.x < g.x1;
  const fail = (reason, vox, more) => ({ ok: false, reason, vox, ...more });
  const demoX = Math.round(p.x) + (pl.side < 0 ? -8 : 2), demoY = Math.round(p.y);
  const bridged = i => game.objects.some(o => o.gap === i && o.kind === 'bridge');
  const raft = game.objects.some(o => o.kind === 'raft'), pi = STAGE.gaps.indexOf(P);
  const pour = vox => game.pondTaken > 0 ? { ok: true, vox, pour: true } : fail('池はもういっぱい', vox);

  if (recipe === 'bridge') {
    const demo = boxVox(demoX, demoY, snapZ(4), 6, 1, 4);
    const i = STAGE.gaps.findIndex(g => Math.abs(p.y - g.level) < 2.6 && (near(g) <= TUNE.reach || inGap(g)));
    if (i < 0) return fail('近くに溝がない(溝のふちに近づこう)', demo);
    const g = STAGE.gaps[i], z = g.z ?? snapZ(4), L = g.x1 - g.x0;
    let vox = boxVox(g.x0, g.level - 1, z, L, 1, 4);
    if (Math.abs(p.x - g.x1) < Math.abs(p.x - g.x0)) vox = boxVox(0, g.level - 1, z, L, 1, 4).map(([x, y, zz]) => [g.x1 - VS - x, y, zz]);
    if (g === P && mat === 'water') return pour(vox);
    if (bridged(i)) return fail('この溝にはもう橋がある', vox);
    if (g === P && raft) return fail('水面の筏がじゃま(先に分解しよう)', vox);
    const block = !soft && overlapHard(g.x0, g.level - 1, z, L, 1, 4);
    return block ? fail(`${block}がじゃまで架けられない`, vox) : { ok: true, vox, gap: i, kind: 'bridge' };
  }

  const { w, d } = RAFT, z = snapZ(d), lv = pondLevel();
  const mid = (P.x0 + P.x1) / 2, toPond = inGap(P) || (near(P) <= TUNE.reach && Math.sign(mid - p.x) === pl.side);
  if (toPond && p.y > lv - 2 && p.y < P.level + 3) {
    const vox = boxVox(p.x < mid ? P.x0 : P.x1 - w, -1, z, w, 1, d), oy = { oy: lv + 0.8 };
    if (mat === 'water') return { ...pour(vox), ...oy };
    if (mat === 'fire') return fail('水の上では炎が消えてしまう', vox, oy);
    if (raft) return fail('もう筏が浮かんでいる', vox, oy);
    if (bridged(pi)) return fail('池に架けた橋がじゃま(先に分解しよう)', vox, oy);
    return { ok: true, vox, kind: 'raft', ...oy };
  }
  // 地面・皿・ほかの板の上。溝のふちでは溝の中へ落とす
  let x = pl.side > 0 ? Math.ceil((p.x + HALF + 0.1) / VS) * VS : Math.floor((p.x - HALF - 0.1) / VS) * VS - w, zz = z, lim = p.y + 2.6;
  const g = mat !== 'fire' && STAGE.gaps.find(q => q !== P && Math.min(Math.abs(p.x - q.x0), Math.abs(p.x - q.x1)) < 2.5 && Math.abs(p.y - q.level) < 2.6 && (pl.side > 0 ? p.x <= q.x0 + 0.7 && x + w > q.x0 : p.x >= q.x1 - 0.7 && x < q.x1));
  if (g) { x = pl.side > 0 ? g.x0 : g.x1 - w; zz = THREE.MathUtils.clamp(z, 3, 4); }
  const s = STAGE.scale.pan;
  if (!soft && Math.abs(p.y - STAGE.scale.base) < 3 && x + w > s[0] && x < s[1] && z + d > s[2] && z < s[3]) { x = s[0] + 0.5; zz = s[2] + 0.5; lim = p.y + 8; }
  let y = Math.round(p.y / VS) * VS;
  const t = topUnder(x, zz, w, d, soft ? p.y + 0.1 : lim);
  if (t > p.y - 1.1) y = t;
  const vox = boxVox(x, 0, zz, w, 1, d), oy = { oy: y };
  if (!soft) {
    const block = overlapHard(x, y, zz, w, 1, d);
    if (block) return fail(`${block}がじゃまで置けない`, vox, oy);
  }
  return { ok: true, vox, kind: 'plate', ...oy };
}

function construct2(plan, mat, recipe) {
  const p = game.player;
  p.cast = 0.4; game.mode = null; sound.build();
  if (plan.pour) {
    const y = Math.max(pondLevel() + 3, p.pos.y + 3);
    for (let i = 0; i < plan.need; i++) addDrop(pondGap.x0 + 0.5 + Math.random() * (pondGap.x1 - pondGap.x0 - 1.5), y + Math.random() * 2, 0.5 + Math.random() * 11, true, Math.random() * 0.7);
    ui.toast('水が池に注がれ、水面が上がる'); return;
  }
  const hard = HARD.has(mat);
  const o = new VoxObj({ name: `${MATS[mat].name}の${RECIPES[recipe].name}`, mat, vox: plan.vox, recipe, gap: plan.gap ?? null, kind: plan.kind, built: true, solid: hard, appear: hard ? 0.3 : 0.12 });
  o.off.y = plan.oy || 0;
  game.objects.push(o); mapCells();
  if (o.kind === 'raft') {
    Object.assign(o, { afloat: true, move: { x: 0, y: 0 }, vx: 0, lonely: 0, b0: o.b });
    if (mat !== 'wood') { o.sinkAt = 0.8; ui.toast(`${MATS[mat].name}は重い。沈んでいく…`); }
  }
  if (mat === 'water') ui.toast('水は形を保てず流れ落ちる');
  if (mat === 'fire') for (const v of o.vox) {                // 周りに何もない炎はすぐ消える
    const y = v.y + o.off.y;
    const held = [0.1, 0.6, 1.1].some(h => solidAt(v.x + 0.25, y - h, v.z + 0.25)) || HEAT.some(([a, b, c]) => world2.hard.has(cellKey(v.x + a * VS, y + b * VS, v.z + c * VS)));
    v.die = held ? rnd(REACT.fireLife) : 0.25 + Math.random() * 0.2;
  }
  if (hard) liftOnto(o);
  const plates = game.objects.filter(q => q.kind === 'plate' && HARD.has(q.mat));
  if (hard && plates.length > REACT.plateMax) {              // 上限を超えたら一番古い板を手元に戻す(置き忘れで詰まないように)
    const old = plates[0]; gain(old.mat, old.vox.length); removeObj(old); ui.toast(`一番古い${old.name}は手元に戻った`);
  }
  if (o.kind === 'plate' && hard) setTimeout(() => {          // 皿に載せた重さを知らせる
    if (!game.objects.includes(o)) return;
    const S = STAGE.scale;
    if (o.b.x0 >= S.pan[0] && o.b.x1 <= S.pan[1] && o.off.y > S.base - 1 && world2.load < S.counter) ui.toast(`${MATS[mat].name}では軽い。重さ ${world2.load}／${S.counter}`, 'ng', 3200);
  }, 700);
}

// ----- 描画 -----
function drawReact(t) {
  let n = 0;
  for (const v of world2.vents) if (v.on) {
    const h = v.top ? 1.5 + Math.sin(t * 6 + v.x * 3.1 + v.z * 5.3) * 0.7 + hash(v.x, 0, v.z) * 0.8 : VS;
    ventMesh.setMatrixAt(n, tmpM.compose(tmpV.set(v.x + VS / 2, v.y + h / 2, v.z + VS / 2), NOROT, tmpS.set(VS * 0.95, h, VS * 0.95)));
    ventMesh.setColorAt(n++, tmpC.set(0xd8481a).offsetHSL(hash(v.x, 1, v.z) * 0.03, 0, (hash(v.x, v.y, v.z) - 0.5) * 0.14));
  }
  ventMesh.count = n; ventMesh.instanceMatrix.needsUpdate = true; if (ventMesh.instanceColor) ventMesh.instanceColor.needsUpdate = true;
  n = 0;
  for (const d of world2.drops) if (d.wait <= 0 || !d.pour) {
    dropMesh.setMatrixAt(n, tmpM.compose(tmpV.set(d.x + VS / 2, d.y + VS / 2, d.z + VS / 2), NOROT, tmpS.set(VS * 0.8, VS * 1.1, VS * 0.8)));
    dropMesh.setColorAt(n++, tmpC.set(MATS.water.color));
  }
  dropMesh.count = n; dropMesh.instanceMatrix.needsUpdate = true; if (dropMesh.instanceColor) dropMesh.instanceColor.needsUpdate = true;
  const c = STAGE.cave, h = Math.min(pondLevel(), c.top) - c.floor;
  caveWater.visible = h > 0.05; caveWater.scale.y = Math.max(0.05, h); caveWater.position.y = c.floor + h / 2;
  const tree = game.objects.some(o => o.tree); for (const l of leaves) l.visible = tree;
}

// ----- 道案内 -----
function objective2() {
  const p = game.player.pos, x = p.x, I = game.inv, W = world2, plate = RAFT.w * RAFT.d * PER;
  const raft = game.objects.some(o => o.kind === 'raft'), low = pondTarget() < STAGE.cave.floor + 1.4;
  if (x < 38) {
    if (W.out[0]) return '石橋が炎を押しつぶした。渡って先へ';
    if (game.objects.some(o => o.hot)) return '燃えている…石橋から離れて待とう';
    return I.fire >= plate ? '木の柱のそばで [2] 板を選び、炎で構築しよう' : '石橋を支えているのは木の柱だ。かがり火の炎を分解して集めよう';
  }
  if (x < 70) {
    if (W.out[1]) return '炎の門が消えた。溝に下りて壁の下をくぐろう';
    return I.water >= 320 ? '水はすぐ流れ落ちる。溝の上に水を架けたら…？ 板と橋、どちらなら足りる？' : '壁の下が通り道だが、炎がふさいでいる。泉の水を分解しよう';
  }
  if (p.y < -7 && x >= 102) {
    if (I.gold >= plate) return game.pondTaken > 60 ? '金を手に入れた！ 筏に乗り、[2] 板を水で作って池に水を戻そう' : '筏で上へ';
    if (iceLeft() && game.objects.some(o => o.melting)) return '氷が溶けている。金塊が落ちるのを待とう';
    if (!iceLeft()) return '金塊が落ちた。分解して手に入れよう';
    return I.fire >= plate ? '氷のそばに炎の板を置いて溶かそう' : '氷を溶かす炎がいる。水を戻して上のかがり火を取りに行こう';
  }
  if (x < 102) {
    if (I.gold >= plate) return game.pondTaken > 60 ? '筏の上で、水の板か橋を作るたびに水面が上がる' : '池を渡り、天秤のある右側へ';
    if (!raft) return I.wood >= plate ? '池のふちで [2] 板を選び、木で浮かべよう' : '池の底に洞くつが見える。まず木の幹を分解して木を集めよう';
    if (low) return p.y > -7 ? '筏は池の底にある。飛び降りて乗ろう' : '筏から右の洞くつへ入ろう';
    return I.fire >= plate ? '筏に乗って右端へ。池の水を分解すると、水面ごと下がる' : 'かがり火の炎も持って行くと役に立ちそうだ。筏に乗って池の水を分解しよう';
  }
  if (W.tilt >= 0.9) return '扉が開いた。金色の門がゴール！';
  return I.gold >= plate ? '天秤の皿のそばで [2] 板を選び、金で載せよう' : '天秤の向こうには重い石。石より重い素材がいる。池の底を調べよう';
}
