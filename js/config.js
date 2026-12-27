'use strict';
// ===== 調整用の数値とステージ定義 =====  長さの単位は主人公の身長が3.2

const VS = 0.5;       // ボクセル1粒の1辺。変えると必要数が3乗で増減し、柵や木箱の形・粒の上限数(2000)も要調整
const PER = 1 / VS ** 3;   // 体積1あたりのボクセル数

const TUNE = {
  speed: 7.5, gravity: 45, jump: 15, step: 1.05,   // 移動
  reach: 4.5,          // 分解・構築の手が届く距離
  bridgeMax: 16,       // 橋が伸ばせる最大の長さ
  raftSpeed: 3.2,
  pondWaterMax: 64 * PER,    // 池からくみ出せる水の総量
  pondScoop: 16 * PER,       // 1回でくめる量
  // 崩れ始め / 崩れ終わり(構築からの秒数)
  waterBridge: [2.5, 6.5], waterRaft: [1.2, 4.4],
  fireBridge: [1.5, 3.6], fireRaft: [0.5, 1.3],
  burn: [0.5, 1.0],    // 木に火がついてから
};

const MATS = {
  wood:  { name: '木', color: 0x9c5f2b, css: '#9c5f2b', trait: '浮く・燃える' },
  stone: { name: '石', color: 0x8d9096, css: '#8d9096', trait: '重い・沈む・安定' },
  water: { name: '水', color: 0x2f86ea, css: '#2f86ea', trait: '少しずつ崩れる' },
  fire:  { name: '炎', color: 0xf0391c, css: '#f0391c', trait: 'すぐ崩れる・木を燃やす' },
};
const MAT_ORDER = ['wood', 'stone', 'water', 'fire'];

const RECIPES = {
  bridge: { name: '橋', key: '1', desc: '溝の対岸まで伸びる' },
  raft:   { name: '板／筏', key: '2', desc: '水面に置く' },
  stairs: { name: '階段', key: '3', desc: '高台へ上る' },
};
const RECIPE_ORDER = ['bridge', 'raft', 'stairs'];

// ----- 形のテンプレート(ボクセル座標の配列) -----
// 位置と大きさは世界の長さで渡し、VS 刻みのボクセルに分ける
function boxVox(x0, y0, z0, w, h, d) {
  const v = [];
  for (let x = 0; x < w; x += VS) for (let y = 0; y < h; y += VS) for (let z = 0; z < d; z += VS) v.push([x0 + x, y0 + y, z0 + z]);
  return v;
}
function stairVox(x0, y0, z0, from, to) {           // from段目からto段目まで(1段 = ボクセル1個)
  let v = [];
  for (let i = from; i < to; i++) v = v.concat(boxVox(x0 + i * VS, y0, z0, VS, (i + 1) * VS, 4));
  return v;
}
function fenceVox(x0, z0) {                          // 支柱4本と横木2本の柵
  return boxVox(x0, 0, z0, 6.5, 2, VS).filter(([x, y]) => (x - x0) % 2 === 0 || y === 0.5 || y === 1.5);
}
function crateVox(x0, z0) {                          // 枠とすじかいのある木箱
  const n = 3 / VS - 1, edge = i => i === 0 || i === n;
  return boxVox(x0, 0, z0, 3, 3, 3).filter(([x, y, z]) => {
    const i = (x - x0) / VS, j = y / VS, k = (z - z0) / VS, e = edge(i) + edge(j) + edge(k);
    if (e !== 1) return true;                        // 角・辺・内側は残し、面だけ1粒へこませる
    return edge(i) ? j === k : edge(j) ? i === k : i === j;
  });
}
function rockVox(cx, cz) {                           // 丸みのある岩
  return boxVox(cx - 2.5, 0, cz - 2, 5, 3, 4).filter(([x, y, z]) =>
    ((x + VS / 2 - cx) / 2.5) ** 2 + ((y + VS / 2) / 3) ** 2 + ((z + VS / 2 - cz) / 2) ** 2 < 0.9 + hash(x, y, z) * 0.2);
}
function ruinVox(x0, z0, w) {                        // 上がくずれた石壁
  return boxVox(x0, 0, z0, w, 3, 3).filter(([x, y, z]) => y < 2 || hash(Math.floor(x), y, Math.floor(z)) > (y - 1.5) * 0.35);
}
function flameVox(x0, z0) {                          // 先細りの炎
  return boxVox(x0, 9, z0, 3, 5, 3).filter(([x, y, z]) => {
    const h = (y - 9) / 5, r = 1.75 * (1 - h ** 1.7) * (0.85 + hash(x, y, z) * 0.25);
    return Math.hypot(x + VS / 2 - x0 - 1.5, z + VS / 2 - z0 - 1.5) < r;
  });
}
const RAFT = { w: 6, d: 5 };

// ----- ステージ -----
const DEPTH = 12;     // 奥行き z = 0..12
const STAGE = {
  start: [4, 0, 6],
  end: 174,
  goalX: 164,
  land: [             // 地面 [x0, x1, 高さ]
    [0, 16, 0], [25, 41, 0], [49, 69, 0], [91, 121, 0], [121, 145, 7], [155, 174, 7],
  ],
  gaps: [
    { x0: 16, x1: 25, level: 0, kind: 'pit' },
    { x0: 41, x1: 49, level: 0, kind: 'pit' },
    { x0: 69, x1: 91, level: 0, kind: 'pond' },
    { x0: 145, x1: 155, level: 7, kind: 'fire' },
  ],
  ledge: { x: 121, base: 0, height: 7 },
  zones: [            // [開始x, 名前]
    [0, '1. 橋のリレー'], [49, '2. 池と素材の性質'], [91, '3. 壊れた階段'], [121, '4. 炎の溝'],
  ],
  torches: [[138, 1], [138, 8]],     // 台座3x3の左奥
  spring: { x: 126, z: 1, w: 7, d: 6 },
  objects() {
    const s = this.spring;
    return [
      { name: '木の橋', mat: 'wood', recipe: 'bridge', gap: 0, vox: boxVox(16, -1, 4, 9, 1, 4) },
      { name: '岸の筏', mat: 'wood', recipe: 'raft', vox: boxVox(60, 0, 5, RAFT.w, 1, RAFT.d) },
      { name: '岩', mat: 'stone', vox: rockVox(55, 2.5) },
      { name: '壊れた階段', mat: 'wood', recipe: 'stairs', vox: stairVox(114, 0, 4, 0, 3 / VS) },
      { name: '柵', mat: 'wood', vox: fenceVox(95, 1) },
      { name: '柵', mat: 'wood', vox: fenceVox(104, 1) },
      { name: '木箱', mat: 'wood', vox: crateVox(97, 8) },
      { name: '木箱', mat: 'wood', vox: crateVox(109, 8) },
      { name: '石の遺跡', mat: 'stone', vox: ruinVox(102, 8, 5) },
      { name: '石の遺跡', mat: 'stone', vox: ruinVox(113, 0, 6) },
      { name: '泉の水', mat: 'water', solid: false, vox: boxVox(s.x, 7, s.z, s.w, 1, s.d) },
      ...this.torches.map(([x, z]) => ({ name: '松明の炎', mat: 'fire', solid: false, vox: flameVox(x, z) })),
    ];
  },
};
const STAIR_COST = stairVox(0, 0, 0, 0, STAGE.ledge.height / VS).length;
