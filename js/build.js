'use strict';
// ===== 分解・レシピ・構築・素材の性質 =====

const game = {
  objects: [], inv: {}, known: {}, pondTaken: 0,
  mode: null,            // 選択中のレシピ
  mat: 'wood', time: 0, started: false, cleared: false, respawning: 0,
  stats: null, player: null,
};

const pondTarget = () => STAGE.pond.level - game.pondTaken * STAGE.pond.rate;
const pondLevel = () => STAGE.react ? game.level : pondTarget();

// ----- 分解 -----
function findTarget() {
  const p = game.player.pos, f = game.player.face;
  let best = null, score = 1e9;
  const consider = (t, d, cx, cz, extra) => {
    if (d > TUNE.reach) return;
    const dx = cx - p.x, dz = cz - p.z, n = Math.hypot(dx, dz) || 1;
    const s = d + (1 - (dx * f.x + dz * f.z) / n) * 4 + extra;    // 向いている物を優先
    if (s < score) { score = s; best = t; }
  };
  for (const o of game.objects) {
    if (!o.vox.length || o.sinking) continue;
    const b = o.b, cx = THREE.MathUtils.clamp(p.x + f.x * 2, b.x0 + o.off.x, b.x1 + o.off.x), cz = THREE.MathUtils.clamp(p.z + f.z * 2, b.z0 + o.off.z, b.z1 + o.off.z);
    consider(o, o.distTo(p), cx, cz, (game.player.ground === o ? STAGE.react ? 8 : 2.5 : 0) + (STAGE.react && lockOf(o) ? 1.5 : 0));
  }
  const g = pondGap;
  if (Math.abs(p.y - (STAGE.react ? pondLevel() : g.level)) < (STAGE.react ? 4 : 3) && game.pondTaken < STAGE.pond.max) {
    const cx = THREE.MathUtils.clamp(p.x, g.x0, g.x1);
    consider({ pond: true, name: '池の水', mat: 'water', count: Math.min(STAGE.pond.scoop, STAGE.pond.max - game.pondTaken) }, Math.abs(cx - p.x),
      STAGE.react && cx === p.x ? cx + f.x : cx + (cx > p.x ? 1 : -1), STAGE.react && cx === p.x ? p.z + f.z : p.z, 3.5);   // 筏の上ではどちらを向いても足元の水をくめる
  }
  return best;
}

function gain(mat, n) { game.inv[mat] += n; ui.bump(mat); }

function decompose() {
  const t = game.target, p = game.player;
  p.cast = 0.4;
  if (!t) {
    const nearFire = STAGE.react ? nearVent(p.pos) : p.pos.y > 5 && Math.min(Math.abs(p.pos.x - fireGap.x0), Math.abs(p.pos.x - fireGap.x1)) < TUNE.reach;
    ui.toast(nearFire ? `溝の炎は熱すぎて触れない。${STAGE.react ? 'かがり火' : '松明'}の炎なら集められる` : '近くに分解できる物がない', 'ng'); sound.no(); return;
  }
  const lock = STAGE.react && !t.pond && lockOf(t);
  if (lock) { ui.toast(lock, 'ng'); sound.no(); return; }
  sound.break(); game.stats.broken++;
  if (t.pond) {
    game.pondTaken += t.count; gain('water', t.count);
    const cx = THREE.MathUtils.clamp(p.pos.x, pondGap.x0 + 2, pondGap.x1 - 2);
    for (let i = 0; i < t.count; i++) fly.add('water', cx + (Math.random() - 0.5) * 4, pondLevel(), p.pos.z + (Math.random() - 0.5) * 4, i * 0.2 / t.count, false);
    return;
  }
  for (const v of t.vox) {
    const x = v.x + VS / 2 + t.off.x, y = v.y + VS / 2 + t.off.y, z = v.z + VS / 2 + t.off.z;
    fly.add(t.mat, x, y, z, Math.min(0.5, Math.hypot(x - p.pos.x, z - p.pos.z) * 0.035), false);
  }
  gain(t.mat, t.vox.length);
  removeObj(t); if (STAGE.react) sourceGone(t);
  if (t.recipe && !game.known[t.recipe]) {
    game.known[t.recipe] = true; sound.learn(); ui.learned(t.recipe);
  } else ui.toast(`${t.name}を分解　${MATS[t.mat].name} +${t.vox.length}`);
}

function removeObj(o) { o.dispose(); game.objects = game.objects.filter(q => q !== o); if (game.player.ground === o) game.player.ground = null; }

// ----- 構築場所を決める -----
const snapZ = d => THREE.MathUtils.clamp(Math.round(game.player.pos.z - d / 2), 0, DEPTH - d);

function findSite(recipe) {
  if (STAGE.react) return findSite2(recipe);
  const p = game.player.pos, near = g => Math.min(Math.abs(p.x - g.x0), Math.abs(p.x - g.x1));
  const inGap = g => p.x > g.x0 && p.x < g.x1;
  const fail = (reason, vox) => ({ ok: false, reason, vox });

  if (recipe === 'bridge') {
    const z = snapZ(4), demo = boxVox(Math.round(p.x) + (game.player.face.x < 0 ? -8 : 2), Math.round(p.y), z, 6, 1, 4);
    const i = STAGE.gaps.findIndex(g => Math.abs(p.y - g.level) < 2.6 && (near(g) <= TUNE.reach || inGap(g)));
    if (i < 0) return fail('近くに溝がない(溝のふちに近づこう)', demo);
    const g = STAGE.gaps[i], L = g.x1 - g.x0;
    if (L > TUNE.bridgeMax) return fail(`対岸が遠すぎて届かない(幅${L}・橋は最大${TUNE.bridgeMax})`, demo);
    if (game.objects.some(o => o.gap === i)) return fail('この溝にはもう橋がある', demo);
    let vox = boxVox(g.x0, g.level - 1, z, L, 1, 4);
    if (Math.abs(p.x - g.x1) < Math.abs(p.x - g.x0)) vox = boxVox(0, g.level - 1, z, L, 1, 4).map(([x, y, zz]) => [g.x1 - VS - x, y, zz]);
    return { ok: true, vox, gap: i, onFire: g.kind === 'fire' };
  }
  if (recipe === 'raft') {
    const g = pondGap, { w, d } = RAFT, z = snapZ(d);
    const demo = boxVox(Math.round(p.x) + (game.player.face.x < 0 ? -8 : 2), Math.round(p.y), z, w, 1, d);
    if (Math.abs(p.y - g.level) > 2.6 || near(g) > TUNE.reach) return fail('近くに水面がない(池の岸に近づこう)', demo);
    if (game.objects.some(o => o.kind === 'raft')) return fail('もう筏が浮かんでいる', demo);
    const left = Math.abs(p.x - g.x0) < Math.abs(p.x - g.x1);
    return { ok: true, vox: boxVox(left ? g.x0 : g.x1 - w, -1, z, w, 1, d), kind: 'raft' };
  }
  const l = STAGE.ledge, foot = l.x - l.height, z = snapZ(4);
  const demo = stairVox(Math.round(p.x) + 2, Math.round(p.y), z, 0, 4 / VS);
  if (p.x > l.x || p.x < foot - TUNE.reach) return fail(p.x > l.x ? '近くに見上げる高台がない' : '近くに高台がない(高台の下に近づこう)', demo);
  const vox = stairVox(foot, l.base, z, 0, l.height / VS);
  const used = new Set(vox.map(v => v.join()));
  const block = game.objects.find(o => o.vox.some(v => used.has(`${v.x},${v.y},${v.z}`)));
  if (block) return fail(block.built ? 'ここにはもう階段がある' : `${block.name}がじゃまで置けない(分解するか、手前か奥にずれよう)`, vox);
  return { ok: true, vox, kind: 'stairs' };
}

function planBuild() {
  if (!game.mode) return null;
  const site = findSite(game.mode), have = game.inv[game.mat];
  const need = site.ok || game.mode === 'stairs' ? (site.ok ? site.vox.length : STAIR_COST) : game.mode === 'raft' ? RAFT.w * RAFT.d * PER : null;
  const short = need === null ? 0 : Math.max(0, need - have);
  let reason = site.ok ? '' : site.reason;
  if (site.ok && short) reason = `${MATS[game.mat].name}が あと${short}個 足りない`;
  return { ...site, siteOk: site.ok, need, have, short, reason, ok: site.ok && !short };
}

// ----- 構築 -----
function construct() {
  const plan = game.plan;
  if (!plan) { ui.toast('先に 1〜3 でレシピを選ぼう', 'ng'); sound.no(); return; }
  if (!plan.ok) { ui.toast(plan.reason, 'ng'); sound.no(); return; }
  const mat = game.mat, recipe = game.mode;
  game.inv[mat] -= plan.need; ui.bump(mat); game.stats.built++;
  if (STAGE.react) return construct2(plan, mat, recipe);
  const o = new VoxObj({ name: `${MATS[mat].name}の${RECIPES[recipe].name}`, mat, vox: plan.vox, recipe, gap: plan.gap ?? null, kind: plan.kind ?? recipe, built: true, appear: 0.45 });
  game.objects.push(o);
  if (o.kind === 'raft') { o.afloat = true; o.off.y = pondLevel() + 0.8; o.move = { x: 0, y: 0 }; o.vx = 0; o.lonely = 0; o.b0 = o.b; }
  if (plan.gap === 3) game.stats.lastBridge = mat;
  if (recipe === 'stairs') game.stats.stairs = mat;
  applyNature(o);
  if (plan.onFire && mat === 'wood') ignite(o, '木の橋に火が燃え移った！');

  // 足元にせり上がったら上に乗せる
  const p = game.player.pos;
  for (let i = 0; i < 12; i++) {
    const h = game.player.hits(p.x, p.y, p.z).filter(b => b.obj === o);
    if (!h.length) break;
    p.y = Math.max(...h.map(b => b.y1));
  }
  game.player.cast = 0.4; game.mode = null; sound.build();
}

function setDie(o, [a, b], sweep) {
  for (const v of o.vox) v.die = o.age + a + (b - a) * (sweep * (v.i / o.total) + (1 - sweep) * Math.random());
}
function applyNature(o) {
  const raft = o.kind === 'raft';
  if (o.mat === 'water') { setDie(o, raft ? TUNE.waterRaft : TUNE.waterBridge, raft ? 0 : 0.8); ui.toast('水は形を保てない。少しずつ崩れていく…'); }
  if (o.mat === 'fire') { setDie(o, raft ? TUNE.fireRaft : TUNE.fireBridge, raft ? 0 : 0.85); ui.toast(raft ? '炎は水に触れて消えていく…' : '炎はすぐに崩れる。急げ！'); }
  if (raft && o.mat === 'stone') { o.sinkAt = 0.8; ui.toast('石は重い。筏が沈んでいく…'); }
}
function ignite(o, msg) {
  if (o.burning) return;
  o.burning = true; setDie(o, TUNE.burn, 0); ui.toast(msg, 'ng'); sound.crumble();
}

// ----- 毎tickの物体更新 -----
let fireCheck = 0;
function tickObjects(dt) {
  if (STAGE.react) return tickReact(dt);
  const pl = game.player;
  for (const o of [...game.objects]) {
    o.age += dt;
    if (o.kind === 'raft' && o.afloat) tickRaft(o, dt);
    const dead = o.vox.filter(v => v.die <= o.age);
    if (dead.length) {                                  // 崩れた分は手元へ戻る
      o.vox = o.vox.filter(v => v.die > o.age);
      for (const v of dead) fly.add(o.mat, v.x + VS / 2 + o.off.x, v.y + VS / 2 + o.off.y, v.z + VS / 2 + o.off.z, 0, true);
      gain(o.mat, dead.length);
      if (Math.random() < 0.3) sound.crumble();
      if (o.vox.length) o.refresh();
      else { removeObj(o); ui.toast(`${o.name}は崩れ、${MATS[o.mat].name}は手元に戻った`); }
    }
  }
  if ((fireCheck -= dt) <= 0) {                         // 炎が木に触れたら燃え移る
    fireCheck = 0.15;
    const fires = game.objects.filter(o => o.mat === 'fire'), woods = game.objects.filter(o => o.mat === 'wood' && !o.burning);
    for (const w of woods) for (const f of fires) {
      const m = VS * 1.01, A = w.b, B = f.b, a = w.off, b = f.off;
      if (A.x0 + a.x > B.x1 + b.x + m || A.x1 + a.x + m < B.x0 + b.x || A.y0 > B.y1 + m || A.y1 + m < B.y0 || A.z0 > B.z1 + m || A.z1 + m < B.z0) continue;
      if (w.vox.some(v => f.vox.some(q => Math.abs(v.x + a.x - q.x - b.x) <= m && Math.abs(v.y + a.y - q.y - b.y) <= m && Math.abs(v.z + a.z - q.z - b.z) <= m))) ignite(w, `${w.name}に火が燃え移った！`);
    }
  }
}

function tickRaft(o, dt) {
  const pl = game.player, L = pondGap.x0 - o.b0.x0, R = pondGap.x1 - o.b0.x1;   // 接岸位置(off.x)
  const px = o.off.x, py = o.off.y;
  if (o.sinkAt && o.age > o.sinkAt) {
    o.vx = 0;
    o.off.y -= Math.min(2.6, (o.age - o.sinkAt) * 1.8) * dt;
    if (o.off.y < -4.2 && !o.sinking) { o.sinking = true; setDie(o, [0.2, 0.7], 0); }
  } else {
    const on = pl.ground === o;
    if (on) {
      if (o.lonely > 0.9 || !o.dir) o.dir = Math.abs(o.off.x - L) < 0.05 ? 1 : Math.abs(o.off.x - R) < 0.05 ? -1 : (o.dir || 1);
      if (STAGE.react) o.dir = pl.side;                 // ステージ2の筏は、乗って向いた方へ進む
      o.lonely = 0; o.ride = (o.ride || 0) + dt;
    } else {
      o.lonely += dt;
      if (o.lonely > 0.9) o.ride = 0;
      if (o.lonely > 2.5) o.dir = pl.pos.x < (pondGap.x0 + pondGap.x1) / 2 ? -1 : 1;   // 無人なら錬金術師のいる岸へ
    }
    const go = (o.ride > 0.4 || o.lonely > 2.5) && o.age > 0.6;
    o.vx = go ? o.dir * TUNE.raftSpeed : 0;
    o.off.x = THREE.MathUtils.clamp(o.off.x + o.vx * dt, L, R);
    if (o.off.x === px) o.vx = 0;
    o.off.y = pondLevel() + 0.8 + Math.sin(o.age * 2) * 0.05;
  }
  o.move = { x: o.off.x - px, y: o.off.y - py };
}

// ----- ゴースト表示 -----
const ghost = {
  mesh: (() => {
    const m = new THREE.InstancedMesh(cubeGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false }), 2000);
    m.frustumCulled = false; m.count = 0; m.renderOrder = 5; scene.add(m); return m;
  })(),
  box: makeFrame(0x8df0b4), target: makeFrame(0xf3c64e),
  draw(t) {
    const plan = game.plan;
    this.mesh.visible = this.box.visible = !!plan;
    if (plan) {
      this.mesh.material.opacity = 0.72 + Math.sin(t * 5) * 0.14;
      this.mesh.count = plan.vox.length; this.mesh.position.y = plan.oy || 0;
      const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 };
      plan.vox.forEach(([x, y, z], i) => {
        this.mesh.setMatrixAt(i, tmpM.makeScale(VS, VS, VS).setPosition(x + VS / 2, y + VS / 2 + 0.02, z + VS / 2));
        const lit = plan.siteOk && i < plan.have;       // 足りない分だけピンクで示す
        this.mesh.setColorAt(i, lit ? voxColor(game.mat, x, y, z, tmpC) : tmpC.set(0xff5fae));
        b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x + VS); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y + VS); b.z0 = Math.min(b.z0, z); b.z1 = Math.max(b.z1, z + VS);
      });
      this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true;
      setFrame(this.box, b, tmpV.set(0, plan.oy || 0, 0)); this.box.material.color.set(plan.ok ? 0x8df0b4 : 0xff5fae);
    }
    const o = game.target;
    this.target.visible = !!o && !o.pond && !plan && !(STAGE.react && lockOf(o));
    if (this.target.visible) setFrame(this.target, o.b, o.off);
  },
};
function makeFrame(color) {
  const l = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color, depthTest: false }));
  l.renderOrder = 6; l.frustumCulled = false; l.visible = false; scene.add(l); return l;
}
function setFrame(l, b, off) {
  l.scale.set(b.x1 - b.x0 + 0.2, b.y1 - b.y0 + 0.2, b.z1 - b.z0 + 0.2);
  l.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2); if (off) l.position.add(off);
}
