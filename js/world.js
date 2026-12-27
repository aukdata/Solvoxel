'use strict';
// ===== 描画の土台・地形・ボクセルの物体・粒子・音 =====

const coarse = matchMedia('(pointer: coarse)').matches;   // スマホ・タブレット
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9dbe6);
scene.fog = new THREE.Fog(0xa9dbe6, 60, 130);
const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 260);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

scene.add(new THREE.HemisphereLight(0xf2f6ff, 0x9a8fb8, 1.9));
const sun = new THREE.DirectionalLight(0xfff2d8, 2.5);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(coarse ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 32, bottom: -32, near: 1, far: 110 });
sun.shadow.normalBias = 0.06;
scene.add(sun, sun.target);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  // 縦長の画面では左右が見切れないよう画角を広げ、背の低い画面では少し寄る
  const wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(17)) / camera.aspect);
  camera.fov = Math.max(innerHeight < 480 ? 31 : 36, THREE.MathUtils.radToDeg(wide));
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const tmpM = new THREE.Matrix4(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpC = new THREE.Color();
const NOROT = new THREE.Quaternion();
const cubeGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);

const voxMat = {
  wood:  new THREE.MeshLambertMaterial({ color: 0xffffff }),
  stone: new THREE.MeshLambertMaterial({ color: 0xffffff }),
  water: new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.82, emissive: 0x0a3a80, emissiveIntensity: 0.5 }),
  fire:  new THREE.MeshBasicMaterial({ color: 0xffffff }),
  gold:  new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x7a4a00, emissiveIntensity: 0.6 }),
  ice:   new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, emissive: 0x3a7a90, emissiveIntensity: 0.5 }),
};
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5; return s - Math.floor(s); };
function voxColor(mat, x, y, z, out) {
  const r = hash(x, y, z);
  out.set(MATS[mat].color);
  if (mat === 'fire') return out.offsetHSL(r * 0.014, 0, (r - 0.5) * 0.08);
  return out.offsetHSL(0, 0, (r - 0.5) * 0.09);
}

// ----- 地形(分解できない) -----
const solids = [];   // {x0,x1,y0,y1,z0,z1}
function addSolid(x0, x1, y0, y1, z0, z1) { const s = { x0, x1, y0, y1, z0, z1, obj: null }; solids.push(s); return s; }

function gridTexture(base, line) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const col = new THREE.Color(base).offsetHSL(0, 0, (hash(i, j, 3) - 0.5) * 0.035);
    g.fillStyle = '#' + col.getHexString(); g.fillRect(i * 32, j * 32, 32, 32);
    g.strokeStyle = line; g.lineWidth = 1; g.strokeRect(i * 32 + 0.5, j * 32 + 0.5, 32, 32);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const texGrass = gridTexture(0x7fc56a, 'rgba(40,90,40,.16)');
const texSoil = gridTexture(0x7a6b9e, 'rgba(30,20,60,.2)');
const matGrass = new THREE.MeshLambertMaterial({ map: texGrass });
const matSoil = new THREE.MeshLambertMaterial({ map: texSoil });

function terrainBox(x0, x1, y0, y1, z0, z1, top, side) {
  const w = x1 - x0, h = y1 - y0, d = z1 - z0;
  const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) { const s = dims[i >> 2]; uv.setXY(i, uv.getX(i) * s[0] / (4 * VS), uv.getY(i) * s[1] / (4 * VS)); }
  const m = new THREE.Mesh(geo, [side, side, top, side, side, side]);
  m.position.set(x0 + w / 2, y0 + h / 2, z0 + d / 2);
  m.receiveShadow = m.castShadow = true;
  scene.add(m);
  return m;
}
function plainBox(x0, x1, y0, y1, z0, z1, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.receiveShadow = true;
  scene.add(m);
  return m;
}

const pondGap = STAGE.gaps.find(g => g.kind === 'pond');
const fireGap = STAGE.gaps.find(g => g.kind === 'fire');
const HAZ_W = 10 / VS, HAZ = HAZ_W * DEPTH / VS;   // 溝の炎の柱
let pondMesh, hazardFlames, fireLight, goalSpin;
const metal = new THREE.MeshLambertMaterial({ color: 0x3a3358 });
const goldTrim = new THREE.MeshLambertMaterial({ color: 0xe9b93c });

(function buildTerrain() {
  for (const [x0, x1, h, z0 = 0, z1 = DEPTH, y0 = -40] of STAGE.land) {
    terrainBox(x0, x1, y0, h - 0.6, z0, z1, matSoil, matSoil);
    terrainBox(x0, x1, h - 0.6, h, z0, z1, matGrass, matGrass);
    addSolid(x0, x1, y0, h, z0, z1);
  }
  const dark = new THREE.MeshLambertMaterial({ color: 0x2b2344 });
  for (const g of STAGE.gaps) if (g.kind === 'pit') plainBox(g.x0, g.x1, -40, -8, 0, DEPTH, dark);

  // 池
  if (pondGap) {
  const pb = STAGE.pond.bottom;
  plainBox(pondGap.x0, pondGap.x1, -40, pb, 0, DEPTH, matSoil);
  pondMesh = plainBox(pondGap.x0, pondGap.x1, 0, 1, 0.02, DEPTH - 0.02,
    new THREE.MeshLambertMaterial({ color: 0x2f86ea, transparent: true, opacity: 0.72 }));
  }

  // 炎の溝
  if (fireGap) {
  plainBox(fireGap.x0, fireGap.x1, -40, 3, 0, DEPTH, new THREE.MeshBasicMaterial({ color: 0x7a1410 }));
  hazardFlames = new THREE.InstancedMesh(cubeGeo, voxMat.fire, HAZ);
  hazardFlames.frustumCulled = false;
  for (let i = 0; i < HAZ; i++) hazardFlames.setColorAt(i, tmpC.set(0xc25a10).offsetHSL(0, 0, (hash(i, 5, 1) - 0.5) * 0.12));
  scene.add(hazardFlames);
  fireLight = new THREE.PointLight(0xff6a2a, 130, 34, 1.7);
  fireLight.position.set((fireGap.x0 + fireGap.x1) / 2, 8, 7);
  scene.add(fireLight);
  }

  // 松明の台座・泉のふち(分解できない暗い金属)
  const gold = goldTrim;
  for (const [x, z, y, w] of STAGE.torches) {
    plainBox(x + 0.6, x + w - 0.6, y, y + 1.5, z + 0.6, z + w - 0.6, metal).castShadow = true;
    plainBox(x, x + w, y + 1.5, y + 2, z, z + w, gold).castShadow = true;
    addSolid(x, x + w, y, y + 2, z, z + w);
  }
  for (const s of STAGE.springs) for (const [a, b, c, d] of [[s.x - 1, s.x, s.z - 1, s.z + s.d + 1], [s.x + s.w, s.x + s.w + 1, s.z - 1, s.z + s.d + 1],
    [s.x, s.x + s.w, s.z - 1, s.z], [s.x, s.x + s.w, s.z + s.d, s.z + s.d + 1]]) {
    plainBox(a, b, s.y, s.y + 0.9, c, d, metal).castShadow = true;
    addSolid(a, b, s.y, s.y + 0.9, c, d).thin = true;
  }

  // ゴール
  const gx = STAGE.goalX, gy = STAGE.goalY;
  for (const z of [2.5, 8.5]) { plainBox(gx, gx + 1, gy, gy + 7, z, z + 1, gold).castShadow = true; }
  plainBox(gx - 0.2, gx + 1.2, gy + 7, gy + 8.2, 1.8, 10.2, gold).castShadow = true;
  goalSpin = new THREE.Mesh(new THREE.OctahedronGeometry(1.4), new THREE.MeshLambertMaterial({ color: 0xffe07a, emissive: 0xb07a10 }));
  goalSpin.position.set(gx + 0.5, gy + 4.5, 6);
  scene.add(goalSpin);

  // 背景(素材の4色とまぎれない色だけを使う)
  const deco = [];
  const open = STAGE.land.filter(l => !STAGE.cave || l[2] !== STAGE.cave.floor);   // 洞くつの床には茂みを置かない
  for (const [x0, x1, h] of open) for (let x = x0; x < x1; x += VS) {
    const n = Math.round((1 + hash(Math.floor(x / 1.5), 1, 1) * 1.6 + hash(x, 1, 1) * 0.6) / VS);
    for (let y = 0; y < n; y++) deco.push([x + VS / 2, h + (y + 0.5) * VS, -0.5 - hash(x, y, 2) * 0.5, 0x58a868]);
  }
  const bush = new THREE.InstancedMesh(new THREE.BoxGeometry(VS, VS, 1), new THREE.MeshLambertMaterial(), deco.length);
  deco.forEach(([x, y, z, c], i) => {
    bush.setMatrixAt(i, tmpM.makeTranslation(x, y, z));
    bush.setColorAt(i, tmpC.set(c).offsetHSL(0, 0, (hash(x, y, 9) - 0.5) * 0.08));
  });
  bush.receiveShadow = true; bush.frustumCulled = false; scene.add(bush);
  for (const [x0, x1, h] of open) terrainBox(x0, x1, -40, h, -2, 0, matGrass, matSoil);

  const hill = new THREE.MeshLambertMaterial({ color: 0x9fd3b4 }), cloud = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8899aa });
  for (let i = 0; i < 26; i++) {
    const w = 10 + hash(i, 2, 2) * 12, x = i * 9 - 20, h = hash(i, 3, 3) * 12;
    plainBox(x, x + w, -60, h - 24, -46 - hash(i, 4, 4) * 14, -32, hill);
    if (i % 2) {
      const cy = -4 + hash(i, 5, 5) * 9;
      plainBox(x, x + 8, cy, cy + 2, -34, -30, cloud); plainBox(x + 2, x + 6, cy + 2, cy + 3.5, -33, -30.5, cloud);
    }
  }
})();

// ----- 分解できる / 構築した物体 -----
let nextOrder = 0;
class VoxObj {
  constructor({ name, mat, vox, fixed = false, source = false, tree = false, recipe = null, gap = null, solid = true, built = false, kind = null, appear = 0 }) {
    Object.assign(this, { fixed, source, tree, name, mat, recipe, gap, solid, built, kind, appear });
    this.id = nextOrder++; this.def = arguments[0]; this.vy = 0; this.hot = 0;
    this.age = 0;
    this.off = new THREE.Vector3();
    this.vox = vox.map(([x, y, z], i) => ({ x, y, z, i, die: Infinity }));
    this.total = vox.length;
    this.mesh = new THREE.InstancedMesh(cubeGeo, voxMat[mat], vox.length);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = mat !== 'fire' && mat !== 'water' && mat !== 'ice';
    this.mesh.receiveShadow = mat !== 'fire';
    scene.add(this.mesh);
    this.refresh();
  }
  refresh() {            // 残っているボクセルをメッシュへ反映
    const b = this.b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 };
    this.vox.forEach((v, i) => {
      b.x0 = Math.min(b.x0, v.x); b.x1 = Math.max(b.x1, v.x + VS);
      b.y0 = Math.min(b.y0, v.y); b.y1 = Math.max(b.y1, v.y + VS);
      b.z0 = Math.min(b.z0, v.z); b.z1 = Math.max(b.z1, v.z + VS);
      this.mesh.setColorAt(i, voxColor(this.mat, v.x, v.y, v.z, tmpC));
    });
    this.mesh.count = this.vox.length;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.dirty = true;
  }
  draw(t) {
    this.mesh.position.copy(this.off);
    const appearing = this.age < this.appear + 0.3;
    const shaky = this.vox.length && this.vox[0].die < Infinity;
    if (!this.dirty && !appearing && !shaky && !this.hot && this.mat !== 'fire') return;
    this.dirty = appearing || shaky || !!this.hot;
    this.vox.forEach((v, i) => {
      let s = VS, dy = 0;
      if (this.appear) s = VS * THREE.MathUtils.clamp((this.age - this.appear * v.i / this.total) / 0.22, 0.001, 1);
      const left = v.die - this.age;
      if (left < 0.6) { s *= 0.75 + 0.25 * Math.max(0, left / 0.6); dy = Math.sin(t * 50 + v.i) * 0.06 * VS; }
      if (this.mat === 'fire') s *= 0.9 + Math.sin(t * 9 + v.i * 1.7) * 0.12;
      tmpM.compose(tmpV.set(v.x + VS / 2, v.y + VS / 2 + dy, v.z + VS / 2), NOROT, tmpS.set(s, s, s));
      this.mesh.setMatrixAt(i, tmpM);
      if (v.lit) this.mesh.setColorAt(i, voxColor(Math.sin(t * 14 + v.i * 2.3) > -0.6 ? 'fire' : 'wood', v.i, 0, 0, tmpC));
      if (this.burning) this.mesh.setColorAt(i, voxColor(Math.sin(t * 14 + v.i * 2.3) > -0.3 ? 'fire' : 'wood', v.i, 0, 0, tmpC));
    });
    if (this.burning || this.hot) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  distTo(p) {            // 一番近いボクセルまでの距離(体の中心から)
    let best = 1e9;
    const cx = p.x - this.off.x, cy = p.y + 1.2 - this.off.y, cz = p.z - this.off.z;
    for (const v of this.vox) {
      const dx = Math.max(v.x - cx, 0, cx - v.x - VS), dy = Math.max(v.y - cy, 0, cy - v.y - VS), dz = Math.max(v.z - cz, 0, cz - v.z - VS);
      best = Math.min(best, dx * dx + dy * dy + dz * dz);
    }
    return Math.sqrt(best);
  }
  dispose() { scene.remove(this.mesh); this.mesh.dispose(); }
}

// ----- 飛び散って手元へ戻るボクセル -----
const FLY_MAX = 2000;
const fly = {
  list: [],
  mesh: (() => {
    const m = new THREE.InstancedMesh(cubeGeo, new THREE.MeshLambertMaterial({ emissive: 0x222222 }), FLY_MAX);
    m.frustumCulled = false; m.count = 0; scene.add(m); return m;
  })(),
  add(mat, x, y, z, delay, fall) {
    if (this.list.length >= FLY_MAX) this.list.shift();
    this.list.push({ mat, x, y, z, sx: x, sy: y, sz: z, t: -delay, fall, r: Math.random() * 6, vx: (Math.random() - 0.5) * 5, vy: fall ? 0 : 5 + Math.random() * 5, vz: (Math.random() - 0.5) * 5 });
  },
  update(dt, p) {
    const scatter = 0.32;
    this.list = this.list.filter(f => {
      f.t += dt;
      if (f.t < 0) return true;
      const free = f.fall ? 0.55 : scatter;
      if (f.t < free) {
        f.vy -= (f.fall ? 30 : 12) * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
        f.sx = f.x; f.sy = f.y; f.sz = f.z;
        return true;
      }
      const k = Math.min(1, (f.t - free) / 0.4), e = k * k;
      f.x = f.sx + (p.x - f.sx) * e; f.y = f.sy + (p.y + 2 - f.sy) * e + Math.sin(k * Math.PI) * 1.5; f.z = f.sz + (p.z - f.sz) * e;
      return k < 1;
    });
    this.list.forEach((f, i) => {
      const free = f.fall ? 0.55 : scatter, s = f.t < free ? 0.9 * VS : 0.9 * VS - 0.5 * VS * Math.min(1, (f.t - free) / 0.4);
      tmpQ.setFromAxisAngle(tmpV.set(0.6, 0.8, 0), f.r + Math.max(0, f.t) * 7);
      this.mesh.setMatrixAt(i, tmpM.compose(tmpV.set(f.x, f.y, f.z), tmpQ, tmpS.set(s, s, s)));
      this.mesh.setColorAt(i, tmpC.set(MATS[f.mat].color));
    });
    this.mesh.count = this.list.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  },
};

function drawHazards(t, pondLevel) {
  if (fireGap) for (let i = 0; i < HAZ; i++) {
    const x = i % HAZ_W, z = Math.floor(i / HAZ_W), h = 1.2 + Math.sin(t * 5 + i * 2.1) * 0.55 + hash(x, 0, z) * 0.7;
    hazardFlames.setMatrixAt(i, tmpM.compose(tmpV.set(fireGap.x0 + (x + 0.5) * VS, 3 + h / 2, (z + 0.5) * VS), NOROT, tmpS.set(VS, h, VS)));
  }
  if (fireGap) { hazardFlames.instanceMatrix.needsUpdate = true; fireLight.intensity = 130 + Math.sin(t * 11) * 20; }
  if (pondGap) { const pb = STAGE.pond.bottom, h = pondLevel - pb; pondMesh.scale.y = h; pondMesh.position.y = pb + h / 2; }
  goalSpin.rotation.y = t * 1.5; goalSpin.position.y = STAGE.goalY + 4.5 + Math.sin(t * 2) * 0.4;
}

// ----- 効果音(合成) -----
const sound = {
  ctx: null, on: true,
  unlock() { try { if (!this.ctx) this.ctx = new AudioContext(); if (this.ctx.state !== 'running') this.ctx.resume(); } catch { /* 音なしで続行 */ } },
  tone(f, dur, type = 'square', vol = 0.05, slide = 1, at = 0) {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime + at, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * slide, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination); o.start(t); o.stop(t + dur);
  },
  jump() { this.tone(260, 0.16, 'square', 0.03, 1.9); },
  break() { for (let i = 0; i < 6; i++) this.tone(420 - i * 45, 0.08, 'triangle', 0.09, 0.6, i * 0.035); },
  build() { for (let i = 0; i < 6; i++) this.tone(220 + i * 70, 0.09, 'triangle', 0.09, 1.2, i * 0.06); },
  learn() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.1, 1, i * 0.09)); },
  no() { this.tone(160, 0.18, 'square', 0.04, 0.7); },
  crumble() { this.tone(300, 0.2, 'sawtooth', 0.025, 0.4); },
  splash() { this.tone(500, 0.35, 'sawtooth', 0.04, 0.2); },
  clear() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.1, 1, i * 0.13)); },
};
