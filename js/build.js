'use strict';
// ===== 分解・レシピ・構築・素材の性質 =====

const game = {
  objects: [], inv: {}, known: {}, 
  mode: null,            // 選択中のレシピ
  mat: 'wood', time: 0, cleared: false, over: false, respawning: 0,
  stats: null, player: null,
};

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
    if (!o.vox.length ) continue;
    const b = o.b, cx = THREE.MathUtils.clamp(p.x + f.x * 2, b.x0 + o.off.x, b.x1 + o.off.x), cz = THREE.MathUtils.clamp(p.z + f.z * 2, b.z0 + o.off.z, b.z1 + o.off.z);
    const d = o.distTo(p); let extra = game.player.ground === o ? 2.5 : 0;
    if (d <= TUNE.reach) {
      const see = reachState(o); if (see === 'hidden') continue;      // 壁や床の向こうの物は対象にしない
      extra = (game.player.ground === o ? 8 : 0) + (see || lockOf(o) ? 1.5 : 0);
    }
    consider(o, d, cx, cz, extra);
  }
  considerPools(consider);
  return best;
}

function gain(mat, n) { game.inv[mat] += n; ui.bump(mat); }

function decompose() {
  const t = game.target, p = game.player;
  p.cast = 0.4;
  if (!t) {
    ui.toast(nearVent(p.pos) ? '溝の炎は熱すぎて触れない。台の上の炎なら集められる' : '近くに分解できる物がない', 'ng'); sound.no(); return;
  }
  const lock = lockOf(t);
  if (lock) { ui.toast(lock, 'ng'); sound.no(); return; }
  sound.break(); game.stats.broken++;
  if (t.pool) { scoopPool(t); return; }
  for (const v of t.vox) {
    const x = v.x + VS / 2 + t.off.x, y = v.y + VS / 2 + t.off.y, z = v.z + VS / 2 + t.off.z;
    fly.add(t.mat, x, y, z, Math.min(0.5, Math.hypot(x - p.pos.x, z - p.pos.z) * 0.035));
  }
  gain(t.mat, t.vox.length);
  removeObj(t); sourceGone(t);
  if (t.recipe && !game.known[t.recipe]) {
    game.known[t.recipe] = true; sound.learn(); ui.learned(t.recipe);
  } else ui.toast(`${t.name}を分解　${MATS[t.mat].name} +${t.vox.length}`);
}

function removeObj(o) { o.dispose(); game.objects = game.objects.filter(q => q !== o); if (game.player.ground === o) game.player.ground = null; }

// ----- 構築場所を決める -----
const snapZ = d => THREE.MathUtils.clamp(Math.round(game.player.pos.z - d / 2), 0, DEPTH - d);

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
  if (recipe === 'stairs') game.stats.stairs = mat; else if (recipe === 'bridge') game.stats.lastBridge = mat;
  place(plan, mat, recipe);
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
    this.target.visible = !!o && !o.pool && !plan && !lockOf(o);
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
