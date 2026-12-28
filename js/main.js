'use strict';
// ===== 入力・ゲーム進行・メインループ =====

const input = { x: 0, z: 0, jump: false, jumpHeld: false, stick: null, touchJump: false, keys: new Set() };
let resetArmed = 0;

function resetGame() {
  for (const o of game.objects) o.dispose();
  fly.list.length = 0;
  Object.assign(game, { objects: [], inv: { wood: 0, stone: 0, water: 0, fire: 0, gold: 0 }, known: Object.fromEntries(STAGE.known.map(r => [r, true])), mode: null, plan: null, target: null,
    mat: 'wood', time: 0, cleared: false, over: false, respawning: 0, zone: 0,
    stats: { broken: 0, built: 0, falls: 0, zoneTime: [0, 0, 0, 0], stairs: null, lastBridge: null } });
  game.objects = STAGE.objects().map(o => new VoxObj(o));
  resetReact(); clearRewind();
  game.player.reset(); ui.reset(); $('fade').classList.remove('on');
  snapCamera = true;
}

addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const c = e.code;
  if (/^(Arrow|Space|Tab)/.test(c)) e.preventDefault();
  sound.unlock();
  if (e.repeat) return;
  input.keys.add(c);
  document.body.classList.remove('touch');
  if (c === 'KeyM') act('sound');
  else if (c === 'KeyH') $('keys').hidden = !$('keys').hidden;
  else if (c === 'KeyR') act(game.over ? 'resume' : 'reset');
  else if (c === 'Space') act('jump');
  else if (c === 'KeyE') act('break');
  else if (c === 'KeyF' || c === 'Enter') act('build');
  else if (c === 'KeyX' || c === 'Escape') act('cancel');
  else if (c === 'KeyQ') act('mat', MAT_ORDER[(MAT_ORDER.indexOf(game.mat) + (e.shiftKey ? MAT_ORDER.length - 1 : 1)) % MAT_ORDER.length]);
  else if (/^(Digit|Numpad)[123]$/.test(c) && RECIPE_ORDER[c.slice(-1) - 1]) act('recipe', RECIPE_ORDER[c.slice(-1) - 1]);
});

// キーボードとタッチで共通の操作
function act(name, arg) {
  if (name === 'sound') { sound.on = !sound.on; $('tSound').classList.toggle('mute', !sound.on); ui.toast(sound.on ? '音 オン' : '音 オフ'); return; }
  if (name === 'resume') { resume(); return; }
  if (name === 'reset') {
    if (game.cleared || game.over || resetArmed > 0) { resetArmed = 0; resetGame(); ui.toast('最初からやり直し'); }
    else { resetArmed = 2; ui.toast(isTouch() ? 'もう一度押すと最初からやり直す' : 'もう一度 [R] で最初からやり直す', 'ng', 2000); }
    return;
  }
  if (game.cleared || game.over || game.respawning) return;
  if (name === 'jump') input.jump = true;
  else if (name === 'break') decompose();
  else if (name === 'build') construct();
  else if (name === 'cancel') game.mode = null;
  else if (name === 'mat') game.mat = arg;
  else if (name === 'recipe') {
    if (!game.known[arg]) { ui.toast('まだ覚えていない。実物を分解すると覚えられる', 'ng'); sound.no(); }
    else game.mode = game.mode === arg ? null : arg;
  }
  refreshAim();                 // 同じフレーム内の連続入力でも正しく判定する
}

addEventListener('keyup', e => input.keys.delete(e.code));
addEventListener('blur', () => { input.keys.clear(); releaseStick(); input.touchJump = false; });

// ----- タッチ操作 -----
if (coarse) document.body.classList.add('touch');
addEventListener('pointerdown', e => { sound.unlock(); if (e.pointerType === 'touch') document.body.classList.add('touch'); }, true);
addEventListener('pointerup', () => sound.unlock(), true);   // iOSは指を離した時だけ音を許可する
for (const t of ['touchmove', 'gesturestart', 'dblclick', 'contextmenu']) document.addEventListener(t, e => e.preventDefault(), { passive: false });

const STICK_R = 48;
function releaseStick() {
  input.stick = null; $('stick').removeAttribute('style'); $('stick').firstChild.removeAttribute('style');
}
$('pad').addEventListener('pointerdown', e => {       // 触れた所がスティックの中心になる
  if (input.stick) return;
  $('pad').setPointerCapture(e.pointerId);
  input.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, z: 0 };
  const r = $('pad').getBoundingClientRect();
  $('stick').style.left = e.clientX - r.left + 'px'; $('stick').style.bottom = r.bottom - e.clientY + 'px';
});
$('pad').addEventListener('pointermove', e => {
  const s = input.stick; if (!s || s.id !== e.pointerId) return;
  let dx = (e.clientX - s.ox) / STICK_R, dy = (e.clientY - s.oy) / STICK_R; const n = Math.hypot(dx, dy);
  if (n > 1) { dx /= n; dy /= n; }
  $('stick').firstChild.style.transform = `translate(${dx * STICK_R}px,${dy * STICK_R}px)`;
  s.x = n < 0.2 ? 0 : dx; s.z = n < 0.2 ? 0 : dy;
  if (n >= 0.7) { const k = 1 / Math.hypot(dx, dy); s.x = dx * k; s.z = dy * k; }   // 7割倒せば全速
});
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) $('pad').addEventListener(t, e => { if (input.stick && input.stick.id === e.pointerId) releaseStick(); });

const onPress = (id, f) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); f(e); });
onPress('tJump', e => { $('tJump').setPointerCapture(e.pointerId); input.touchJump = true; act('jump'); });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) $('tJump').addEventListener(t, () => { input.touchJump = false; });
onPress('tAct', () => act(game.plan ? 'build' : 'break'));
onPress('tCancel', () => act('cancel'));
onPress('tSound', () => act('sound'));
onPress('tReset', () => act('reset'));
onPress('mats', e => { const m = e.target.closest('.mat'); if (m) act('mat', m.id.slice(2)); });
onPress('recipes', e => { const r = e.target.closest('.rec'); if (r) act('recipe', r.id.slice(2)); });
$('clear').addEventListener('click', e => { if (e.target.id === 'again') act('reset'); else if (e.target.id === 'resume') act('resume'); });

function refreshAim() { game.target = findTarget(); game.plan = planBuild(); }

function respawn(msg) {
  if (game.trial) { game.failed = true; return; }
  if (game.respawning) return;
  game.respawning = 0.6; game.stats.falls++; game.mode = null; sound.splash(); ui.toast(msg); $('fade').classList.add('on');
}

function gameOver() {                                         // 炎に触れたら終わり
  if (game.trial) { game.failed = true; return; }
  if (game.over || game.cleared) return;
  game.over = true; game.mode = null; game.player.moving = false; sound.over(); ui.over();
}

function tick(dt) {
  if (game.over) return;
  game.time += game.cleared ? 0 : dt;
  resetArmed -= dt;
  const pl = game.player, p = pl.pos;
  tickReact(dt);
  if (game.respawning) {
    if ((game.respawning -= dt) <= 0.25 && $('fade').classList.contains('on')) {
      p.copy(dryPlace()); pl.vy = 0; pl.carry = 0; pl.ground = null; $('fade').classList.remove('on');
    }
    if (game.respawning <= 0) game.respawning = 0; else return;
  }
  const k = input.keys, d = (...c) => c.some(q => k.has(q)) ? 1 : 0, stop = game.cleared;
  input.x = stop ? 0 : d('KeyD', 'ArrowRight') - d('KeyA', 'ArrowLeft') + (input.stick ? input.stick.x : 0);
  input.z = stop ? 0 : d('KeyS', 'ArrowDown') - d('KeyW', 'ArrowUp') + (input.stick ? input.stick.z : 0);
  input.jumpHeld = k.has('Space') || input.touchJump;
  pl.tick(dt, input);

  if (reactHazard(p)) { if (game.over) return; }                // 炎に触れたか、水に沈んだ
  else if (p.y < pl.safe.y - 7 && !below(p.x, p.y + 0.3, p.z)) respawn('溝に落ちた！ ふちから再開');

  if (!game.cleared && !game.respawning) tickRewind(dt);

  let z = 0; STAGE.zones.forEach(([x], i) => { if (p.x >= x) z = i; });
  if (STAGE.cave && p.y < STAGE.cave.top) z = Math.min(z, 2);     // 洞くつは池の区間
  if (z > game.zone && pl.grounded) { game.zone = z; ui.toast(STAGE.zones[z][1], '', 2600); }
  if (!game.cleared) game.stats.zoneTime[game.zone] += dt;
  if (!game.cleared && p.x > STAGE.goalX && pl.grounded) { game.cleared = true; game.mode = null; pl.face.x = 0; pl.face.z = 1; pl.moving = false; sound.clear(); ui.clear(); }
}

// ----- カメラ:横から見下ろす固定角で追従 -----
const cam = { x: 0, y: 0, z: 6, back: 0 };
let snapCamera = true;
function moveCamera(dt) {
  const tall = camera.aspect < 1, p = game.player.pos, k = snapCamera ? 1 : 1 - Math.exp(-dt * 5);
  cam.x += (THREE.MathUtils.clamp(p.x + (tall ? 2 : 3), tall ? 7 : 14, STAGE.end - (tall ? 5 : 12)) - cam.x) * k;
  const base = game.player.grounded ? p.y : Math.max(Math.min(p.y, cam.y), STAGE.minY);
  cam.y += (Math.max(STAGE.minY, base) - cam.y) * (snapCamera ? 1 : 1 - Math.exp(-dt * 3.5));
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
  drawGoal(clock); drawReact(clock);
  ghost.draw(clock);
  moveCamera(dt);
  renderer.render(scene, camera);
  ui.update();
}

game.player = new Player();
ui.init();
resetGame();
requestAnimationFrame(frame);
