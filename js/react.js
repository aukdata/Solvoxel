'use strict';
// ===== 全ステージ共通の規則:反応・重力・水位・重さ =====
// 場所ごとの判定は書かない。素材の性質(config.js の REACT)と地形だけから決まる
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
let ventMesh, dropMesh, rig, leaves = [], ventLights = [];
(function buildParts() {
  for (const [x0, x1, h, z0, z1, y0 = -40] of STAGE.blocks) { terrainBox(x0, x1, y0, h, z0, z1, matSoil, matSoil); addSolid(x0, x1, y0, h, z0, z1); }
  for (const [x0, x1, y0, y1, z0, z1] of STAGE.walls || []) {
    plainBox(x0, x1, y0, y1, z0, z1, metal).castShadow = true; addSolid(x0, x1, y0, y1, z0, z1);
    plainBox(x0 - 0.1, x1 + 0.1, y0 - 0.02, y0 + 0.5, z0, z1 + 0.1, goldTrim);
  }
  for (const [x, z, w, tall] of STAGE.cages || []) {                       // 柱を囲む鉄格子
    for (let i = 0; i <= 4; i++) for (let k = 0; k <= 4; k++) if (i % 4 === 0 || k % 4 === 0) plainBox(x + i * w / 4 - 0.06, x + i * w / 4 + 0.06, 0, tall, z + k * w / 4 - 0.06, z + k * w / 4 + 0.06, metal);
    for (const y of [1.4, 4.4, tall - 0.2]) for (const [a, b, c, d] of [[x, x + w, z - .1, z + .1], [x, x + w, z + w - .1, z + w + .1], [x - .1, x + .1, z, z + w], [x + w - .1, x + w + .1, z, z + w]]) plainBox(a, b, y, y + 0.2, c, d, metal);
    addSolid(x, x + w, 0, tall, z, z + w).cage = true;
  }
  for (const [x, z, y] of STAGE.trees || []) {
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
  for (const [x, y, z, w, , d] of STAGE.vents) { const l = new THREE.PointLight(0xff6a2a, 90, 26, 1.7); l.position.set(x + w / 2, y + 4, z + d / 2); scene.add(l); ventLights.push(l); }

  buildFlow();
  const waterMat = new THREE.MeshLambertMaterial({ color: 0x2f86ea, transparent: true, opacity: 0.72 });
  for (const P of flow.pools) for (const q of P.rects) q.mesh = plainBox(q.x0, q.x1, 0, 1, Math.max(q.z0, 0.02), Math.min(q.z1, DEPTH - 0.02), waterMat);
  if (STAGE.cave) { const lamp = new THREE.PointLight(0xffe2b0, 60, 40, 1.4); lamp.position.set(114, -9, 9); scene.add(lamp); }

  // 天秤と扉
  const S = STAGE.scale; if (!S) return;
  const [x0, x1, z0, z1] = S.pan, half = S.pivot - (x0 + x1) / 2, zc = (z0 + z1) / 2, top = S.base + 15.5;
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
  if (!rig) return;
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
  for (const P of flow.pools) { P.amount = 0; P.feed = 0; P.level = levelFor(P, 0); }
  for (const w of STAGE.water) { const P = poolAt(w.x, w.y, w.z); P.amount = amountFor(P, w.level); P.level = levelFor(P, P.amount); P.feed = w.feed || 0; P.full = P.amount; }
  world2.trail = [];
  setRig(); mapCells();
}
function once(id, text, cls) { if (!world2.said[id]) { world2.said[id] = true; ui.toast(text, cls, 3200); } }

// ----- 問い合わせ -----
const iceLeft = () => game.objects.some(o => o.mat === 'ice');
function sightBlock(x, y, z) {                                // 目から点までの間にある地形
  const p = game.player.pos, ax = p.x, ay = p.y + 2.2, az = p.z, dx = x - ax, dy = y - ay, dz = z - az;
  let hit = null;
  for (const s of solids) {
    let t0 = 0, t1 = 0.98;
    for (const [a, d, lo, hi] of [[ax, dx, s.x0, s.x1], [ay, dy, s.y0, s.y1], [az, dz, s.z0, s.z1]]) {
      if (Math.abs(d) < 1e-6) { if (a <= lo || a >= hi) t1 = -1; continue; }
      const u = (lo - a) / d, v = (hi - a) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    }
    if (t1 - t0 > 1e-3) { if (!s.cage) return s; hit = s; }
  }
  return hit;
}
function reachState(o) {                                      // '' 手が届く / 'cage' 格子ごし / 'hidden' 壁や床の向こう
  const p = game.player.pos, near = o.vox.map(v => {
    const x = v.x + VS / 2 + o.off.x, y = v.y + VS / 2 + o.off.y, z = v.z + VS / 2 + o.off.z;
    return [Math.hypot(x - p.x, y - p.y - 1.2, z - p.z), x, y, z];
  }).filter(q => q[0] <= TUNE.reach + 0.4);
  let state = 'hidden';
  const n = Math.ceil(near.length / 40);
  for (let i = 0; i < near.length; i += n) {
    const s = sightBlock(near[i][1], near[i][2], near[i][3]);
    if (!s) return ''; if (s.cage) state = 'cage';
  }
  return state;
}
function frozen(o) {
  return o.vox.some(v => NEAR.some(([a, b, c]) => { const q = world2.hard.get(cellKey(v.x + o.off.x + a * VS, v.y + o.off.y + 0.02 + b * VS, v.z + c * VS)); return q && q.o !== o && q.o.mat === 'ice'; }));
}
function lockOf(o) {
  if (o.pool) return null;
  return REACT.handless[o.mat] || (reachState(o) === 'cage' ? '鉄格子で手が届かない。炎なら届く' : HARD.has(o.mat) && frozen(o) ? '氷に凍りついている。まず氷を溶かそう' : null);
}
function considerPools(consider) {                            // 手の届く水面
  const p = game.player.pos, f = game.player.face;
  for (const P of flow.pools) if (P.amount >= 1 && Math.abs(p.y - P.level) < 4) for (const q of P.rects) {
    if (P.level <= q.y0 || P.level >= q.y1 + 0.01) continue;
    const cx = THREE.MathUtils.clamp(p.x, q.x0 + 0.1, q.x1 - 0.1), cz = THREE.MathUtils.clamp(p.z, q.z0 + 0.1, q.z1 - 0.1), d = Math.hypot(cx - p.x, cz - p.z);
    if (d > TUNE.reach) continue;
    const tx = d ? cx + (cx - p.x) / d : cx + f.x, tz = d ? cz + (cz - p.z) / d : cz + f.z;
    if (sightBlock(d ? tx : cx, P.level + 0.1, d ? tz : cz)) continue;
    consider({ pool: P, name: P.feed ? '池の水' : 'たまり水', mat: 'water', count: Math.min(STAGE.scoop, Math.floor(P.amount)), at: [cx, P.level, cz] }, d, tx, tz, 3.5);
  }
}
function scoopPool(t) {
  const P = t.pool, o = game.player.ground;
  P.amount -= t.count; gain('water', t.count);
  if (o) o.sail = 0;                                          // くむ間は筏を止める
  for (let i = 0; i < t.count; i++) fly.add('water', t.at[0] + (Math.random() - 0.5) * 4, P.level, t.at[2] + (Math.random() - 0.5) * 4, i * 0.2 / t.count);
}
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

function setLit({ o, v }) {
  v.lit = true; v.die = o.age + rnd(REACT.burn); o.hot++; o.dirty = true;
  if (!o.said) { o.said = true; ui.toast(`${o.name}に火が燃え移った！`, 'ng'); sound.crumble(); }
}

// ----- 供給源・溝の炎・反応(0.1秒ごと) -----
function reactStep() {
  const W = world2, objs = game.objects;
  mapCells();
  // 溝の炎:物がかぶさると消える。全部消えるまでは燃え直す
  for (const v of W.vents) {
    const P = poolAt(v.x + 0.1, v.y + 0.1, v.z + 0.1);
    if (W.hard.has(v.key) || (P && P.level > v.y + 0.1)) { v.on = false; v.back = REACT.regrow; }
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
      const over = W.hard.get(k), P = poolAt(e.v.x + e.o.off.x + 0.1, e.v.y + e.o.off.y + 0.1, e.v.z + 0.1);
      if (P && P.level > e.v.y + e.o.off.y + 0.3) { e.v.die = 0; continue; }
      if (over && over.o.mat !== 'wood' && over.o.mat !== 'ice') { e.v.die = 0; continue; }      // 押しつぶされる
      for (const [a, b, c] of NEAR) { const q = W.wet.get(keyOf(i + a, j + b, l + c)); if (q && q.v.die > 0 && e.v.die > 0) { q.v.die = 0; e.v.die = 0; } }
      if (e.v.die === 0) continue;
    }
    for (const [a, b, c] of HEAT) {
      const q = W.hard.get(keyOf(i + a, j + b, l + c));
      if (!q || q.o.mat !== 'wood' || q.v.lit || Math.random() > REACT.spread) continue;
      setLit(q);
    }
  }
  // 噴き出す炎の熱は、その真上へも届く
  for (const v of W.vents) if (v.on && v.top) for (let n = 1; n <= REACT.rise; n++) {
    const q = W.hard.get(cellKey(v.x, v.y + n * VS, v.z)); if (!q) continue;
    if (q.o.mat === 'wood' && !q.v.lit && Math.random() <= REACT.spread) setLit(q);
    break;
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
      v.die = 0; alive[i].die = 0; addDrop(v.x, v.y + ice.off.y, v.z, true);   // 打ち消し合いは済んでいるので、このしずくは炎を消さない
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
    if (o.mat === 'fire' && burns(o, game.player.pos)) { o.dispose(); r.t = 0.5; return true; }     // 炎の上に立っている間は待つ
    game.objects.push(o); return false;
  });
}

// ----- 水のしずく:落ちて、低い方へ流れ、窪みに溜まる -----
function addDrop(x, y, z, spent = false) { if (world2.drops.length < 2400) world2.drops.push({ x, y, z, vy: 0, spent, stuck: 0 }); }
function tickDrops(dt) {
  const W = world2, run = 7 * dt, up = flow.NX * flow.NZ;
  W.drops = W.drops.filter(d => {
    const h = VS / 2, k = cellKey(d.x, d.y, d.z), f = W.fire.get(k), P = poolAt(d.x + h, d.y, d.z + h);
    if (P && (d.y < P.level || flow.solid[gridAt(d.x + h, d.y - 0.1, d.z + h)])) { P.amount = Math.min(P.cap, P.amount + 1); return false; }      // 水面か、乾いた窪みの底に着いた
    if (f && !d.spent && (f.vent ? f.vent.on : f.v.lit || (f.o.mat === 'fire' && f.v.die > 0))) {      // 水1粒と炎1粒が消える
      if (f.vent) { f.vent.on = false; f.vent.back = REACT.regrow; }
      else if (f.v.lit) { f.v.lit = false; f.v.die = Infinity; f.o.hot--; f.o.refresh(); }
      else f.v.die = 0;
      W.fire.delete(k); return false;
    }
    const q = W.hard.get(cellKey(d.x, d.y - 0.1, d.z)), c = gridAt(d.x + h, d.y - 0.1, d.z + h);
    if (q && !(c >= 0 && flow.solid[c])) {                    // 物の上では近い縁へ流れる
      const b = q.o.b, ox = q.o.off.x, open = (x, z) => { const g = gridAt(x, d.y + 0.1, z); return g >= 0 && !flow.solid[g]; };
      const e = [[d.x - b.x0 - ox + VS, -1, 0, open(b.x0 + ox - h, d.z + h)], [b.x1 + ox - d.x, 1, 0, open(b.x1 + ox + h, d.z + h)], [d.z - b.z0 + VS, 0, -1, open(d.x + h, b.z0 - h)], [b.z1 - d.z, 0, 1, open(d.x + h, b.z1 + h)]]
        .filter(m => m[3]).sort((m, n) => m[0] - n[0])[0];       // 壁でふさがれた縁へは流れない
      if (!e) return false;
      d.x += e[1] * run; d.z += e[2] * run; d.vy = 0; return (d.stuck += dt) < 4;
    }
    if (c >= 0 && flow.solid[c]) {                            // 床の上では高さマップに従う
      if (d.vy < 0) { d.y = Math.round((Math.floor((d.y - 0.1) / VS) + 1) * VS * 100) / 100; d.vy = 0; }
      const n = flow.next[c + up]; if (n < 0 || n > 3 || (d.stuck += dt) > 9) return false;
      const [a, b] = flow.SIDE[n];
      if (a) { d.x += a * run; d.z += (Math.round(d.z / VS) * VS - d.z) * 0.2; } else { d.z += b * run; d.x += (Math.round(d.x / VS) * VS - d.x) * 0.2; }
      return true;
    }
    d.vy = Math.max(-18, d.vy - 38 * dt); d.y += d.vy * dt;
    return d.y > -30;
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
const hardAt = (x, y, z) => solidAt(x, y, z) || world2.hard.has(cellKey(Math.floor(x / VS) * VS, Math.floor(y / VS) * VS, Math.floor(z / VS) * VS));
function anchored(o) {
  if (o.fixed) return true;
  if (!o.grip) return false;                                  // 橋は、端のどちらかが足場に触れていれば突っ張って落ちない
  const b = o.b, z = o.grip === 'z';
  return o.vox.some(v => {
    const y = v.y + VS / 2 + o.off.y, m = z ? v.x : v.z, lo = z ? v.z === b.z0 : v.x === b.x0, hi = z ? v.z + VS === b.z1 : v.x + VS === b.x1;
    const at = u => z ? hardAt(m + VS / 2, y, u) : hardAt(u, y, m + VS / 2);
    return (lo && at((z ? b.z0 : b.x0) - 0.1)) || (hi && at((z ? b.z1 : b.x1) + 0.1));
  });
}
// 水に浮く物。乗って向いた方へ進み、だれも乗っていなければ錬金術師の方へ寄ってくる
function tickFloat(o, dt) {
  if (o.fixed) return false;
  if (o.grip) { if (world2.timer <= 0) o.held = anchored(o); if (o.held !== false) return false; }
  const pl = game.player, p = pl.pos, b = o.b, on = pl.ground === o, y0 = b.y0 + o.off.y;
  const d = REACT.floats[o.mat] && below((b.x0 + b.x1) / 2 + o.off.x, y0 + 0.6, (b.z0 + b.z1) / 2), P = d && d.pool;
  o.move = { x: 0, y: 0 }; o.vx = 0;
  if (!P || y0 > P.level - 0.15) { o.floating = false; return false; }
  o.floating = true; o.falling = false; o.vy = 0;
  const free = (dx, dy) => !overlapHard(b.x0 + o.off.x + dx, y0 + dy, b.z0, b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, o);
  const head = (dx, dy) => on && pl.hits(p.x + dx, p.y + dy + 0.01, p.z).some(h => h.obj !== o);
  const dy = THREE.MathUtils.clamp(P.level - 0.2 - y0, -4 * dt, 4 * dt);
  if (Math.abs(dy) > 1e-5 && free(0, dy)) {
    let ok = !head(0, dy);
    if (!ok && dy > 0) for (const s of [-0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2]) if (!head(s, dy) && !head(s, 0)) { p.x += s; ok = true; break; }   // 天井に頭がつかえたら横へずれる
    if (ok) { o.off.y += dy; o.move.y = dy; }
  }
  if (on) { o.lonely = 0; if (pl.moving) o.sail = pl.side; }
  else if ((o.lonely = (o.lonely || 0) + dt) > 2.5) { const dx = p.x - (b.x0 + b.x1) / 2 - o.off.x; o.sail = Math.abs(dx) > 3.2 && Math.abs(dx) < 40 ? Math.sign(dx) : 0; }
  else o.sail = 0;
  const dx = (o.sail || 0) * TUNE.raftSpeed * dt;
  const bump = !on && pl.hits(p.x - dx * 3, p.y, p.z).some(h => h.obj === o);        // 立っている人は押さない
  if (dx && !bump && free(dx, 0) && !head(dx, 0)) { o.off.x += dx; o.move.x = dx; o.vx = dx / dt; }
  return true;
}
function tickGravity(o, dt) {
  if (tickFloat(o, dt)) return;
  if (!o.falling) {
    if (world2.timer > 0 || anchored(o) || floorUnder(o) !== null) return;   // 静止中は0.1秒ごとに支えを確かめる
    o.falling = true; o.vy = 0; o.from = o.off.y;
  }
  const P = poolAt((o.b.x0 + o.b.x1) / 2 + o.off.x, o.b.y0 + o.off.y + 0.1, (o.b.z0 + o.b.z1) / 2);
  o.vy = Math.max(P && P.level > o.b.y0 + o.off.y ? -3 : -30, o.vy - 40 * dt); o.off.y += o.vy * dt;
  const up = floorUnder(o);
  if (up !== null) {
    o.off.y = up; o.falling = false; o.vy = 0;
    if (o.from - up > 1) { sound.tone(90, 0.35, 'sawtooth', 0.12, 0.4); }
  }
  if (o.b.y1 + o.off.y < -36) { gain(o.mat, o.vox.length); removeObj(o); ui.toast(`落ちた${MATS[o.mat].name}は手元に戻った`); return; }
  liftOnto(o);
}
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
    const n = new VoxObj({ name: o.name, mat: o.mat, kind: 'plate', built: true, vox: p.map(v => [v.x, v.y, v.z]) });
    n.grip = o.grip;
    n.off.copy(o.off); game.objects.push(n);
  }
}

// ----- 天秤 -----
function tickScale(dt) {
  if (!rig) return;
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
  for (const P of flow.pools) if (P.amount < P.full && P.feed) P.amount = Math.min(P.full, P.amount + P.feed * dt);     // 湧き水
  for (const P of flow.pools) P.level += THREE.MathUtils.clamp(levelFor(P, P.amount) - P.level, -4 * dt, 4 * dt);
  noteDry();
  for (const o of [...game.objects]) {
    o.age += dt;
    if (HARD.has(o.mat)) tickGravity(o, dt);
    if (o.mat === 'water' && !o.source && o.age > REACT.waterHold) {      // 水は形を保てず流れ落ちる
      for (const v of o.vox) if (!solidAt(v.x + 0.25, v.y + o.off.y + 0.25, v.z + 0.25)) addDrop(v.x, v.y + o.off.y, v.z);
      removeObj(o); continue;
    }
    const left = o.vox.filter(v => v.die > o.age);
    if (left.length === o.vox.length) continue;
    o.vox = left; o.hot = left.reduce((n, v) => n + (v.lit ? 1 : 0), 0);
    if (!left.length) {
      removeObj(o); sourceGone(o);
      if (o.mat === 'wood' && !o.source) once('burnt', '燃えた木は消えてしまった');
      continue;
    }
    o.refresh();
    if (o.mat === 'wood' && !o.hot) split(o);
  }
  tickDrops(dt); tickScale(dt);
  if (step) W.timer = 0.1;
}
const inWater = (x, y, z) => { const P = poolAt(x, y + 0.2, z); return P && y < P.level - 1.6; };
function burns(o, p) {                                        // 炎か、燃えている木に体が触れているか
  const r = o.solid ? HALF + 0.03 : 0.5, foot = 0.4, x = p.x - o.off.x, y = p.y - o.off.y, z = p.z - o.off.z, b = o.b;
  if (x + r < b.x0 || x - r > b.x1 || z + r < b.z0 || z - r > b.z1 || y + 2.9 < b.y0 || y - 0.05 > b.y1) return false;
  return o.vox.some(v => {
    if (!(v.lit || o.mat === 'fire') || v.die <= o.age || y > v.y + VS + 0.05 || y + 2.9 < v.y) return false;
    const q = y > v.y + VS - 0.05 ? foot : r;                  // 上に乗っている時は足の下だけを見る
    return x + q > v.x && x - q < v.x + VS && z + q > v.z && z - q < v.z + VS;
  });
}
function reactHazard(p) {
  if (game.objects.some(o => (o.mat === 'fire' || o.hot) && burns(o, p))) { gameOver(); return true; }
  if (world2.vents.some(v => v.on && p.x + 0.5 > v.x && p.x - 0.5 < v.x + VS && p.z + 0.5 > v.z && p.z - 0.5 < v.z + VS && p.y < v.y + VS && p.y + 2 > v.y)) { gameOver(); return true; }
  if (inWater(p.x, p.y, p.z)) { respawn('水が深い！ 岸まで流された'); return true; }
  return false;
}
function noteDry() {                                          // 通った足場を覚えておき、水没していない一番新しい所へ戻す
  const T = world2.trail, s = game.player.safe, l = T[T.length - 1];
  if (l && l.y === s.y && Math.abs(l.x - s.x) < 12) l.copy(s); else T.push(s.clone());
  if (T.length > 30) T.splice(1, 1);
}
const dryPlace = () => [...world2.trail].reverse().find(s => !inWater(s.x, s.y, s.z)) || world2.trail[0];

// ----- 構築場所 -----
function overlapHard(x0, y0, z0, w, h, d, self) {
  const e = 0.05, a = x0 + e, b = x0 + w - e, c = y0 + e, t = y0 + h - e, f = z0 + e, g = z0 + d - e;
  if (solids.some(s => b > s.x0 && a < s.x1 && t > s.y0 && c < s.y1 && g > s.z0 && f < s.z1)) return '壁や台';
  for (const o of game.objects) {
    if (o === self || !HARD.has(o.mat) || b < o.b.x0 + o.off.x || a > o.b.x1 + o.off.x || t < o.b.y0 + o.off.y || c > o.b.y1 + o.off.y) continue;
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
// 立っている面の高さ y を基準に、軸に沿って「足場が切れる所」と「次の足場」を探す
function scanGap(axis, s, side, y, far) {
  const p = game.player.pos, at = u => { const q = u + s * VS / 2; return axis === 'x' ? hardAt(q, y - VS / 2, side) : hardAt(side, y - VS / 2, q); };
  let u = axis === 'x' ? p.x : p.z; u = (s > 0 ? Math.floor(u / VS) : Math.ceil(u / VS)) * VS;
  const max = axis === 'x' ? STAGE.end : DEPTH; let n = 0;
  while (at(u)) { u += s * VS; if ((n += VS) > far) return null; }
  const from = u; let len = 0;
  while (!at(u)) { u += s * VS; len += VS; if (len > TUNE.bridgeMax || u < 0 || u > max) return { from, len: null }; }
  return { from, len };
}
// 溝の底の地形に幅をそろえる。はみ出しが少なく、立ち位置に近い置き方を選ぶ
function alignTo(axis, from, len, s, w, y) {
  const p = game.player.pos, c = axis === 'x' ? p.z : p.x, max = axis === 'x' ? DEPTH : STAGE.end;
  let best = 0, score = -1e9;
  for (let k = -6; k <= 6; k++) {
    const m = THREE.MathUtils.clamp(Math.round((c - w / 2) / VS) * VS + k * VS, 0, max - w); let n = -Math.abs(m + w / 2 - c) * 0.3;
    for (const u of [0.25, 0.5, 0.75]) for (let e = VS / 2; e < w; e += VS) { const q = from + s * len * u; if (axis === 'x' ? below(q, y - 0.3, m + e) : below(m + e, y - 0.3, q)) n++; }
    if (n > score) { score = n; best = m; }
  }
  return best;
}
function findSite(recipe) {
  const pl = game.player, p = pl.pos, f = pl.face, mat = game.mat, soft = !HARD.has(mat), Y = Math.round(p.y / VS) * VS;
  const fail = (reason, vox, more) => ({ ok: false, reason, vox, ...more });

  if (recipe === 'bridge') {
    const demo = boxVox(Math.round(p.x) + (pl.side < 0 ? -8 : 2), Y, snapZ(4), 6, 1, 4);
    const tries = Math.abs(f.z) > Math.abs(f.x) + 0.1 ? [['z', Math.sign(f.z)], ['x', pl.side]] : [['x', pl.side]];
    let hit = null, open = false;
    for (const [axis, s] of tries) {
      const g = scanGap(axis, s, axis === 'x' ? p.z : p.x, Y, TUNE.reach);
      if (g && g.len) { hit = { axis, s, ...g }; break; }
      if (g) open = true;
    }
    if (!hit) return fail(open ? `向いた先${TUNE.bridgeMax}以内に足場がない` : '向いた先に溝がない(溝のふちに近づこう)', demo);
    const { axis, s, from, len } = hit, side = alignTo(axis, from, len, s, 4, Y), lo = s > 0 ? from : from - len;
    let vox = axis === 'x' ? boxVox(lo, Y - 1, side, len, 1, 4) : boxVox(side, Y - 1, lo, 4, 1, len);
    if (s < 0) vox.reverse();
    const block = !soft && (axis === 'x' ? overlapHard(lo, Y - 1, side, len, 1, 4) : overlapHard(side, Y - 1, lo, 4, 1, len));
    return block ? fail(`${block}がじゃまで架けられない`, vox) : { ok: true, vox, grip: axis, kind: 'bridge' };
  }

  if (recipe === 'stairs') {                                 // 近くの段差を探し、その高さぶんの階段を手前に架ける
    const z = snapZ(4), demo = stairVox(Math.round(p.x) + 2, Y, z, 0, 4 / VS), wall = (x, y) => solidAt(x, y, z + 2);
    let high = false;
    for (const s of [pl.side, -pl.side]) for (let n = 0, u = Math.round(p.x / VS) * VS; n < (TUNE.reach + TUNE.climbMax) / VS; n++, u += s * VS) {
      if (!wall(u + s * VS / 2, Y + TUNE.step + 0.2)) continue;
      let H = 0; while (H <= TUNE.climbMax && wall(u + s * VS / 2, Y + H + VS / 2)) H += VS;
      if (H > TUNE.climbMax) { high = true; break; }
      if (Math.abs(u - p.x) > H + TUNE.reach) break;
      const lo = s > 0 ? u - H : u, vox = stairVox(u - H, Y, z, 0, H / VS).map(([x, y, k]) => [s > 0 ? x : 2 * u - VS - x, y, k]);
      for (let q = VS / 2; q < H; q += VS) if (!wall(lo + q, Y - VS / 2)) return fail('手前に階段を置く足場が足りない', vox);
      for (let h = VS; h <= H; h += VS) {
        const block = overlapHard(s > 0 ? lo + h - VS : u + H - h, Y, z, VS, h, 4);
        if (block) return fail(/の階段$/.test(block) ? 'ここにはもう階段がある' : `${block}がじゃまで置けない(分解するか、手前か奥にずれよう)`, vox);
      }
      return { ok: true, vox, kind: 'stairs' };
    }
    return fail(high ? `高すぎて届かない(階段は最大${TUNE.climbMax})` : '近くに高台がない(高台の下に近づこう)', demo);
  }

  // 板:目の前に置く。足場の切れ目が近ければ、その先へ落とす
  const { w, d } = RAFT, s = pl.side, edge = mat === 'fire' ? null : scanGap('x', s, p.z, Y, 3);
  let x = s > 0 ? Math.ceil((p.x + HALF + 0.1) / VS) * VS : Math.floor((p.x - HALF - 0.1) / VS) * VS - w, z = snapZ(d), y = Y;
  const drop = edge && (s > 0 ? edge.from < x + w : edge.from > x) && !(edge.len && edge.len < w);
  if (drop) { x = s > 0 ? edge.from : edge.from - w; z = alignTo('x', edge.from, w, s, d, Y); y = soft ? Y : Y - 1; }
  else {
    const lim = soft ? p.y + 0.1 : p.y + TUNE.reach, t = topUnder(x, z, w, d, lim); if (t > p.y - 1.1) y = t;
    if (t > Y + 0.3) {                                        // 台や皿に載せる時は、はみ出さない位置へ寄せる
      const rows = []; for (let k = 0; k < DEPTH; k += VS) rows.push(Math.abs(topUnder(x, k, w, VS, lim) - t) < 0.05 ? 1 : 0);
      let best = -1e9; const z0 = z;
      for (let k = Math.max(0, z0 - 4); k <= Math.min(DEPTH - d, z0 + 4); k += VS) {
        const n = rows.slice(k / VS, (k + d) / VS).reduce((m, r) => m + r, 0) - Math.abs(k - z0) * 0.1; if (n > best) { best = n; z = k; }
      }
    }
  }
  if (soft) for (let k = 0; k < 16 && solidAt(s > 0 ? x + w - 0.25 : x + 0.25, y + 0.5, z + d / 2); k++) x -= s * VS;     // 壁にめり込む分だけ手前へ
  const vox = boxVox(x, 0, z, w, 1, d), oy = { oy: y };
  if (mat === 'fire' && x < p.x + 0.55 && x + w > p.x - 0.55 && z < p.z + 0.55 && z + d > p.z - 0.55) return fail('近すぎて自分に火がつく', vox, oy);
  if (!soft) { const block = overlapHard(x, y, z, w, 1, d); if (block) return fail(`${block}がじゃまで置けない`, vox, oy); }
  return { ok: true, vox, kind: 'plate', ...oy };
}

function place(plan, mat, recipe) {
  const p = game.player;
  p.cast = 0.4; game.mode = null; sound.build();
  const hard = HARD.has(mat);
  const o = new VoxObj({ name: `${MATS[mat].name}の${RECIPES[recipe].name}`, mat, vox: plan.vox, recipe, kind: plan.kind, built: true, solid: hard, appear: hard ? 0.3 : 0.12 });
  o.off.y = plan.oy || 0; o.grip = plan.grip;
  game.objects.push(o); mapCells();
  if (mat === 'water') ui.toast('水は形を保てず、低い方へ流れる');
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
  if (o.kind === 'plate' && hard && rig) setTimeout(() => {          // 皿に載せた重さを知らせる
    if (!game.objects.includes(o)) return;
    const S = STAGE.scale;
    if (o.b.x0 >= S.pan[0] && o.b.x1 <= S.pan[1] && o.off.y > S.base - 1 && world2.load < S.counter) ui.toast(`${MATS[mat].name}では軽い。重さ ${world2.load}／${S.counter}`, 'ng', 3200);
  }, 700);
}

// ----- 描画 -----
function drawReact(t) {
  let n = 0;
  ventLights.forEach((l, g) => { l.intensity = world2.out[g] ? 0 : 90 + Math.sin(t * 11 + g) * 12; });
  for (const v of world2.vents) if (v.on) {
    let up = 9; if (v.top) for (let n = 1; n < 7; n++) if (world2.hard.has(cellKey(v.x, v.y + n * VS, v.z))) { up = n * VS; break; }     // 上に物があれば、そこまでの高さ
    const h = v.top ? Math.min(up, 1.5 + Math.sin(t * 6 + v.x * 3.1 + v.z * 5.3) * 0.7 + hash(v.x, 0, v.z) * 0.8) : VS;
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
  for (const P of flow.pools) for (const q of P.rects) {
    const h = Math.min(P.level, q.y1) - q.y0; q.mesh.visible = h > 0.05;
    if (q.mesh.visible) { q.mesh.scale.y = h; q.mesh.position.y = q.y0 + h / 2; }
  }
  const tree = game.objects.some(o => o.tree); for (const l of leaves) l.visible = tree;
}
