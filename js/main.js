'use strict';
// ===== 入力・ゲーム進行・メインループ =====

const input = { x: 0, z: 0, jump: false, jumpHeld: false, keys: new Set() };
let resetArmed = 0;

function resetGame() {
  for (const o of game.objects) o.dispose();
  fly.list.length = 0;
  Object.assign(game, { objects: [], inv: { wood: 0, stone: 0, water: 0, fire: 0 }, known: {}, pondTaken: 0, mode: null, plan: null, target: null,
    mat: 'wood', time: 0, started: false, cleared: false, respawning: 0, zone: 0,
    stats: { broken: 0, built: 0, falls: 0, zoneTime: [0, 0, 0, 0], stairs: null, lastBridge: null } });
  game.objects = STAGE.objects().map(o => new VoxObj(o));
  game.player.reset(); ui.reset(); $('fade').classList.remove('on');
  snapCamera = true;
}

addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const c = e.code;
  if (/^(Arrow|Space|Tab)/.test(c)) e.preventDefault();
  sound.unlock();
  input.keys.add(c);
  if (e.repeat) return;
  if (c === 'KeyM') { sound.on = !sound.on; ui.toast(sound.on ? '音 オン' : '音 オフ'); return; }
  if (c === 'KeyH') { $('keys').hidden = !$('keys').hidden; return; }
  if (c === 'KeyR') {
    if (game.cleared || resetArmed > 0) { resetArmed = 0; resetGame(); ui.toast('最初からやり直し'); }
    else { resetArmed = 2; ui.toast('もう一度 [R] で最初からやり直す', 'ng', 2000); }
    return;
  }
  if (game.cleared || game.respawning) return;
  if (c === 'Space') input.jump = true;
  else if (c === 'KeyE') decompose();
  else if (c === 'KeyF' || c === 'Enter') construct();
  else if (c === 'KeyX' || c === 'Escape') game.mode = null;
  else if (c === 'KeyQ') { game.mat = MAT_ORDER[(MAT_ORDER.indexOf(game.mat) + (e.shiftKey ? 3 : 1)) % 4]; }
  else if (/^(Digit|Numpad)[123]$/.test(c)) {
    const r = RECIPE_ORDER[c.slice(-1) - 1];
    if (!game.known[r]) { ui.toast('まだ覚えていない。実物を分解すると覚えられる', 'ng'); sound.no(); }
    else game.mode = game.mode === r ? null : r;
  }
  refreshAim();                 // 同じフレーム内の連続入力でも正しく判定する
});
addEventListener('keyup', e => input.keys.delete(e.code));
addEventListener('blur', () => input.keys.clear());

function refreshAim() { game.target = findTarget(); game.plan = planBuild(); }

function respawn(msg) {
  if (game.respawning) return;
  game.respawning = 0.6; game.stats.falls++; game.mode = null; sound.splash(); ui.toast(msg); $('fade').classList.add('on');
}

function tick(dt) {
  game.time += game.cleared ? 0 : dt;
  resetArmed -= dt;
  const pl = game.player, p = pl.pos;
  tickObjects(dt);
  if (game.respawning) {
    if ((game.respawning -= dt) <= 0.25 && $('fade').classList.contains('on')) {
      p.copy(pl.safe); pl.vy = 0; pl.carry = 0; pl.ground = null; $('fade').classList.remove('on');
    }
    if (game.respawning <= 0) game.respawning = 0; else return;
  }
  const k = input.keys, d = (...c) => c.some(q => k.has(q)) ? 1 : 0, stop = game.cleared;
  input.x = stop ? 0 : d('KeyD', 'ArrowRight') - d('KeyA', 'ArrowLeft');
  input.z = stop ? 0 : d('KeyS', 'ArrowDown') - d('KeyW', 'ArrowUp');
  input.jumpHeld = k.has('Space');
  pl.tick(dt, input);

  if (p.x > fireGap.x0 && p.x < fireGap.x1 && p.y < fireGap.level - 1.6 && p.y > 2) respawn('炎の溝に落ちた！ ふちから再開');
  else if (p.x > pondGap.x0 && p.x < pondGap.x1 && p.y < pondLevel() - 1.6) respawn('池に落ちた！ 岸から再開');
  else if (p.y < -7) respawn('溝に落ちた！ ふちから再開');

  let z = 0; STAGE.zones.forEach(([x], i) => { if (p.x >= x) z = i; });
  if (z > game.zone && pl.grounded) { game.zone = z; ui.toast(STAGE.zones[z][1], '', 2600); }
  if (!game.cleared) game.stats.zoneTime[game.zone] += dt;
  if (!game.cleared && p.x > STAGE.goalX && pl.grounded) { game.cleared = true; game.mode = null; pl.face.x = 0; pl.face.z = 1; pl.moving = false; sound.clear(); ui.clear(); }
}

// ----- カメラ:横から見下ろす固定角で追従 -----
const cam = { x: 0, y: 0, z: 6, back: 0 };
let snapCamera = true;
function moveCamera(dt) {
  const p = game.player.pos, k = snapCamera ? 1 : 1 - Math.exp(-dt * 5);
  cam.x += (THREE.MathUtils.clamp(p.x + 3, 14, STAGE.end - 12) - cam.x) * k;
  const base = game.player.grounded ? p.y : Math.max(Math.min(p.y, cam.y), 0);
  cam.y += (Math.max(0, base) - cam.y) * (snapCamera ? 1 : 1 - Math.exp(-dt * 3.5));
  cam.z += (6 + (p.z - 6) * 0.25 - cam.z) * k;
  cam.back += ((game.mode ? 5 : 0) - cam.back) * k;
  snapCamera = false;
  camera.position.set(cam.x, cam.y + 17 + cam.back * 0.5, cam.z + 34 + cam.back);
  camera.lookAt(cam.x, cam.y + 2.5, cam.z);
  sun.position.set(cam.x - 16, cam.y + 42, 30); sun.target.position.set(cam.x, cam.y, 6);
}

const STEP = 1 / 120;
let last = 0, acc = 0, clock = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; acc += dt; clock += dt;
  while (acc >= STEP) { tick(STEP); acc -= STEP; }
  refreshAim();
  for (const o of game.objects) o.draw(clock);
  fly.update(dt, game.player.pos);
  game.player.draw(dt, clock);
  drawHazards(clock, pondLevel());
  ghost.draw(clock);
  moveCamera(dt);
  renderer.render(scene, camera);
  ui.update();
}

game.player = new Player();
ui.init();
resetGame();
requestAnimationFrame(frame);
