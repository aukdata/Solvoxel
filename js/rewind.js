'use strict';
// ===== ゲームオーバーからの復帰:炎に触れる直前の、安全だった状態へ世界ごと戻す =====
// 安全な時だけ一定間隔で記録し、戻す前に「そのまま立っていても無事か」を実際に動かして確かめる

const REWIND = { every: 0.4, keep: 20, trial: 3, gap: 1.2 };   // 記録の間隔 / 残す数 / 試す秒数 / 炎や崖からの余裕
const rewind = { list: [], wait: 0 };
const SKIP = new Set(['mesh', 'vox', 'off', 'b', 'bot', 'botN', 'move']);

function calmNow() {                                          // 足がつき、火事がなく、炎まで少し余裕がある
  const pl = game.player, p = pl.pos, r = HALF + REWIND.gap;
  if (!pl.grounded || game.objects.some(o => o.hot)) return false;
  let under = false;
  for (const k of world2.fire.keys()) {
    const x = ((k >> 13) - 8) * VS, y = (((k >> 5) & 255) - 128) * VS, z = ((k & 31) - 2) * VS;
    if (p.x + r <= x || p.x - r >= x + VS || p.z + r <= z || p.z - r >= z + VS || y > p.y + TALL || y < p.y - 8) continue;
    if (y + VS > p.y + 0.1) return false;
    under = true;
  }
  // 炎の上では、足場のふちから離れている時だけ
  const g = REWIND.gap, firm = (x, z) => z < 0 || z > DEPTH || hardAt(x, p.y - VS / 2, z);
  return !under || (firm(p.x + g, p.z) && firm(p.x - g, p.z) && firm(p.x, p.z + g) && firm(p.x, p.z - g));
}

function capture() {
  const pl = game.player, W = world2;
  return {
    objects: game.objects.map(o => {
      const own = {}; for (const k of Object.keys(o)) if (!SKIP.has(k)) own[k] = o[k];
      // 粒の座標は変わらないので配列ごと共有し、消えかけの粒がある時だけ寿命も控える
      return { own, vox: o.vox, off: o.off.clone(), die: o.vox.some(v => v.die < Infinity) ? o.vox.map(v => v.die) : null };
    }),
    inv: { ...game.inv }, known: { ...game.known }, mat: game.mat, zone: game.zone, stairs: game.stats.stairs, lastBridge: game.stats.lastBridge,
    vents: W.vents.map(v => [v.on, v.back]), drops: W.drops.map(d => ({ ...d })), regrow: W.regrow.map(r => ({ ...r })),
    tilt: W.tilt, load: W.load, out: [...W.out], said: { ...W.said }, trail: W.trail.map(s => s.clone()),
    pools: flow.pools.map(P => [P.amount, P.level]),
    player: { pos: pl.pos.clone(), safe: pl.safe.clone(), face: { ...pl.face }, side: pl.side, ground: game.objects.indexOf(pl.ground) },
  };
}

function restore(s) {
  const pl = game.player, W = world2;
  for (const o of game.objects) o.dispose();
  game.objects = s.objects.map(q => {
    const o = new VoxObj({ ...q.own, vox: q.vox.map(v => [v.x, v.y, v.z]) });
    Object.assign(o, q.own); o.off.copy(q.off);
    if (q.die) o.vox.forEach((v, i) => { v.die = q.die[i]; });
    return o;
  });
  Object.assign(game, { inv: { ...s.inv }, known: { ...s.known }, mat: s.mat, zone: s.zone, mode: null, plan: null, target: null, over: false, respawning: 0 });
  game.stats.stairs = s.stairs; game.stats.lastBridge = s.lastBridge;
  W.vents.forEach((v, i) => { [v.on, v.back] = s.vents[i]; });
  Object.assign(W, { drops: s.drops.map(d => ({ ...d })), regrow: s.regrow.map(r => ({ ...r })), timer: 0, tilt: s.tilt, load: s.load,
    out: [...s.out], said: { ...s.said }, trail: s.trail.map(q => q.clone()) });
  flow.pools.forEach((P, i) => { [P.amount, P.level] = s.pools[i]; });
  const q = s.player;
  pl.reset(); pl.pos.copy(q.pos); pl.safe.copy(q.safe); Object.assign(pl.face, q.face);
  pl.side = q.side; pl.drawY = q.pos.y; pl.grounded = true; pl.moving = false; pl.ground = game.objects[q.ground] || null;
  setRig(); mapCells();
}

function survives(s) {                                        // 何もせず立っていて、炎にも水にも触れず、木にも火がつかないか
  const stats = game.stats, idle = { x: 0, z: 0, jump: false, jumpHeld: false };
  restore(s); game.stats = { ...stats }; game.trial = true; game.failed = false;
  for (let t = 0; t < REWIND.trial && !game.failed; t += STEP) {
    tickReact(STEP); game.player.tick(STEP, idle); reactHazard(game.player.pos);
    if (game.objects.some(o => o.hot)) game.failed = true;
  }
  game.trial = false; game.stats = stats;
  return !game.failed && game.player.grounded;
}

function tickRewind(dt) {
  if ((rewind.wait -= dt) > 0 || !calmNow()) return;
  rewind.wait = REWIND.every; rewind.list.push(capture());
  if (rewind.list.length > REWIND.keep) rewind.list.shift();
}
function clearRewind() { rewind.list = []; rewind.wait = 0; }

function resume() {
  if (!game.over) return;
  const L = rewind.list;
  while (L.length && !survives(L[L.length - 1])) L.pop();
  if (L.length) restore(L[L.length - 1]); else resetGame();
  fly.list.length = 0; rewind.wait = REWIND.every;
  input.keys.clear(); releaseStick(); input.jump = input.touchJump = false;   // 押しっぱなしで、また炎へ歩かないように
  $('clear').hidden = true; $('toasts').innerHTML = ''; snapCamera = true;
  ui.toast('炎に触れる前に戻った');
}
