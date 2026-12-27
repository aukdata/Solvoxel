'use strict';
// ===== 主人公の移動と当たり判定 =====

const HALF = 0.7, TALL = 3.2;

class Player {
  constructor() {
    this.pos = new THREE.Vector3();
    this.safe = new THREE.Vector3();
    this.face = { x: 1, z: 0 }; this.side = 1;
    this.model = this.makeModel();
    scene.add(this.model);
    this.reset();
  }
  reset() {
    this.pos.set(...STAGE.start); this.safe.copy(this.pos);
    this.vy = 0; this.carry = 0; this.grounded = false; this.ground = null; this.air = 0; this.jumpBuf = 0;
    this.face.x = 1; this.face.z = 0; this.side = 1; this.walk = 0; this.drawY = this.pos.y; this.cast = 0;
  }
  makeModel() {
    const g = new THREE.Group(), L = c => new THREE.MeshLambertMaterial({ color: c });
    const robe = L(0xf5efe0), hat = L(0x7b3fb5), gold = L(0xf3c64e), skin = L(0xffd9b8), dark = L(0x2a2140);
    const add = (w, h, d, x, y, z, m, p = g) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; p.add(b); return b; };
    this.legL = add(0.36, 0.5, 0.42, 0, 0.25, -0.28, dark); this.legR = add(0.36, 0.5, 0.42, 0, 0.25, 0.28, dark);
    add(1.0, 0.8, 1.15, 0, 0.8, 0, robe); add(0.8, 0.6, 0.95, 0, 1.4, 0, robe); add(1.04, 0.16, 1.18, 0, 1.1, 0, gold);
    add(0.8, 0.75, 0.85, 0, 2.05, 0, skin);
    add(0.08, 0.2, 0.14, 0.41, 2.08, -0.2, dark); add(0.08, 0.2, 0.14, 0.41, 2.08, 0.2, dark);
    add(0.2, 0.5, 0.75, -0.42, 1.95, 0, hat);
    add(1.35, 0.16, 1.4, 0, 2.48, 0, hat); add(0.85, 0.35, 0.85, 0, 2.72, 0, hat); add(0.5, 0.35, 0.5, -0.1, 3.05, 0, hat); add(0.25, 0.25, 0.25, -0.25, 3.3, 0, gold);
    this.arm = new THREE.Group(); this.arm.position.set(0.1, 1.5, 0.62); g.add(this.arm);
    add(0.75, 0.24, 0.24, 0.35, 0, 0, robe, this.arm); add(0.13, 1.9, 0.13, 0.75, 0.05, 0, hat, this.arm);
    this.orb = add(0.38, 0.38, 0.38, 0.75, 1.1, 0, new THREE.MeshLambertMaterial({ color: 0xffe07a, emissive: 0xc08a10 }), this.arm);
    return g;
  }
  hits(x, y, z) {        // その位置で重なる箱の一覧
    const e = 1e-4, a = x - HALF + e, b = x + HALF - e, c = y + e, d = y + TALL - e, f = z - HALF + e, h = z + HALF - e, out = [];
    for (const s of solids) if (a < s.x1 && b > s.x0 && c < s.y1 && d > s.y0 && f < s.z1 && h > s.z0) out.push(s);
    for (const o of game.objects) {
      if (!o.solid || !o.vox.length) continue;
      const B = o.b, ox = o.off.x, oy = o.off.y, oz = o.off.z;
      if (a >= B.x1 + ox || b <= B.x0 + ox || c >= B.y1 + oy || d <= B.y0 + oy || f >= B.z1 + oz || h <= B.z0 + oz) continue;
      for (const v of o.vox) {
        if (a < v.x + VS + ox && b > v.x + ox && c < v.y + VS + oy && d > v.y + oy && f < v.z + VS + oz && h > v.z + oz) out.push({ y0: v.y + oy, y1: v.y + VS + oy, obj: o });
      }
    }
    return out;
  }
  tryMove(dx, dz) {
    const p = this.pos, nx = THREE.MathUtils.clamp(p.x + dx, HALF, STAGE.end - HALF), nz = THREE.MathUtils.clamp(p.z + dz, HALF, DEPTH - HALF);
    const h = this.hits(nx, p.y, nz);
    if (!h.length) { p.x = nx; p.z = nz; return; }
    if (!this.grounded) return;
    const top = Math.max(...h.map(b => b.y1));          // 1段なら歩いて上がる
    if (top - p.y <= TUNE.step && !this.hits(nx, top, nz).length) { p.set(nx, top, nz); }
  }
  tick(dt, input) {
    const p = this.pos;
    if (this.ground) {                                  // 動く筏に運ばれる
      const m = this.ground.move; if (m) { p.x += m.x; p.y += m.y; }
      if (m && STAGE.react) keepOffRoof(p);
    }
    let ix = input.x, iz = input.z; const n = Math.hypot(ix, iz);
    if (n > 0) { this.face.x = ix / n; this.face.z = iz / n; this.walk += dt * 13 * Math.min(1, n); }
    if (Math.abs(ix) > 0.3) this.side = Math.sign(ix);
    if (n > 1) { ix /= n; iz /= n; }                    // スティックを浅く倒すとゆっくり歩く
    this.moving = n > 0;
    this.tryMove((ix * TUNE.speed + (this.grounded ? 0 : this.carry)) * dt, 0);
    this.tryMove(0, iz * TUNE.speed * dt);

    this.jumpBuf = input.jump ? 0.12 : this.jumpBuf - dt;
    input.jump = false;
    this.air = this.grounded ? 0 : this.air + dt;
    let jumped = false;
    if (this.jumpBuf > 0 && this.air < 0.09 && this.vy <= 0) {
      this.vy = TUNE.jump; this.jumpBuf = 0; jumped = true; this.air = 1; sound.jump();
      this.carry = this.ground && this.ground.vx || 0;
    }
    const was = this.grounded && !jumped;
    this.vy = Math.max(-32, this.vy - TUNE.gravity * dt);
    if (this.vy > 0 && !input.jumpHeld) this.vy -= TUNE.gravity * dt;   // 短押しで低いジャンプ
    let ny = p.y + this.vy * dt, h = this.hits(p.x, ny, p.z);
    if (!h.length && was) {                             // 階段の下りで跳ねない
      const s = this.hits(p.x, p.y - TUNE.step, p.z);
      if (s.length) { ny = p.y - TUNE.step; h = s; }
    }
    if (h.length && this.vy <= 0) {
      const topBox = h.reduce((a, b) => b.y1 > a.y1 ? b : a);
      if (topBox.y1 - p.y < TUNE.step + 0.3) p.y = topBox.y1;
      this.vy = 0; this.grounded = true; this.ground = topBox.obj; this.carry = 0;
    } else if (h.length) { this.vy = 0; this.grounded = false; this.ground = null; }
    else { p.y = ny; this.grounded = false; this.ground = null; }

    if (this.grounded && !this.ground) {                // 地形の上だけを復帰地点にする
      const L = STAGE.land.find(l => p.x >= l[0] && p.x <= l[1] && Math.abs(p.y - l[2]) < 0.1);
      if (L) this.safe.set(L[1] - L[0] < 5 ? (L[0] + L[1]) / 2 : THREE.MathUtils.clamp(p.x, L[0] + 2.5, L[1] - 2.5), L[2], THREE.MathUtils.clamp(p.z, (L[3] ?? 0) + HALF, (L[4] ?? DEPTH) - HALF));
    }
    this.cast = Math.max(0, this.cast - dt);
  }
  draw(dt, t) {
    const p = this.pos, g = this.model;
    this.drawY += (p.y - this.drawY) * Math.min(1, dt * (this.grounded ? 22 : 60));
    if (Math.abs(p.y - this.drawY) > 2) this.drawY = p.y;
    const swing = this.moving && this.grounded ? Math.sin(this.walk) : 0;
    g.position.set(p.x, this.drawY + Math.abs(swing) * 0.1, p.z);
    const want = Math.atan2(-this.face.z, this.face.x); let d = want - g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d)); g.rotation.y += d * Math.min(1, dt * 16);
    this.legL.position.x = swing * 0.3; this.legR.position.x = -swing * 0.3;
    this.arm.rotation.z = this.cast > 0 ? Math.sin(this.cast / 0.4 * Math.PI) * 1.1 : swing * 0.12;
    this.orb.rotation.y = t * 3;
  }
}
