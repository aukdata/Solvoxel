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
  gold:  { name: '金', color: 0xffc21f, css: '#e0a010', trait: 'とても重い・沈む' },
  ice:   { name: '氷', color: 0xc4f1ff, css: '#c4f1ff', trait: '炎で溶ける' },
};

const RECIPES = {
  bridge: { name: '橋', key: '1', desc: '溝の対岸まで伸びる' },
  raft:   { name: '板／筏', key: '2', desc: '水面に置く' },
  stairs: { name: '階段', key: '3', desc: '高台へ上る' },
};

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
function flameVox(x0, z0, y0 = 9, w = 3) {           // 先細りの炎
  return boxVox(x0, y0, z0, w, 5, w).filter(([x, y, z]) => {
    const h = (y - y0) / 5, r = 1.75 * w / 3 * (1 - h ** 1.7) * (0.85 + hash(x, y, z) * 0.25);
    return Math.hypot(x + VS / 2 - x0 - w / 2, z + VS / 2 - z0 - w / 2) < r;
  });
}
const RAFT = { w: 6, d: 5 };

// ----- ステージ -----
const DEPTH = 12;     // 奥行き z = 0..12
const STAGE1 = {
  mats: ['wood', 'stone', 'water', 'fire'], recipes: ['bridge', 'raft', 'stairs'], known: [],
  minY: 0, killY: () => -7,
  pond: { level: -0.6, bottom: -6, rate: 0.005 / PER, max: TUNE.pondWaterMax, scoop: TUNE.pondScoop },
  start: [4, 0, 6],
  end: 174,
  goalX: 164, goalY: 7,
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
  torches: [[138, 1, 7, 3], [138, 8, 7, 3]],     // 左奥x, z, 地面の高さ, 台座の幅
  springs: [{ x: 126, z: 1, w: 7, d: 6, y: 7 }],
  objects() {
    const s = this.springs[0];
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

// ----- ステージ2:素材どうしの反応・重力・水位・重さ(react.js の規則で動く) -----
const REACT = {
  burn: [0.9, 1.3],        // 火のついた木が燃えつきるまで
  spread: 0.45,            // 0.1秒ごとに隣の木へ燃え移る確率
  fireLife: [2.6, 3.8],    // 地面に置いた炎の寿命
  handless: { ice: '冷たすぎて触れない。炎で溶かせる' },   // 手で分解できない素材
  floats: { wood: true },  // 水に浮く素材
  regrow: 2.5,             // 消し残した炎が燃え直すまで
  waterHold: 0.4,          // 水が流れ落ち始めるまで
  source: 4,               // 供給源が元に戻るまで
  plateMax: 4,             // 同時に置ける板の数
  weight: { wood: 1, water: 1, fire: 0, stone: 3, gold: 9 },   // 1粒の重さ
};
const STAGE2 = {
  react: true,
  mats: ['wood', 'stone', 'water', 'fire', 'gold'], recipes: ['bridge', 'raft'], known: ['bridge', 'raft'],
  minY: -17, gaps: [], scoop: 128,
  water: [{ x: 96, y: -10, z: 6, level: -5.6 }],         // はじめから水が溜まっている窪みと水位
  start: [4, 0, 6],
  end: 152, goalX: 141, goalY: -5,
  land: [             // [x0, x1, 高さ, z0, z1, 底]
    [0, 26, 0], [38, 60, 0], [70, 74, -5, 4, 8], [74, 90, -5], [102, 128, -5, 0, 12, -6], [102, 128, -15], [128, 152, -5],
  ],
  blocks: [[26, 38, -2, 3, 9], [60, 70, -5, 4, 8], [90, 102, -17, 0, 12],      // 溝と池の底
    [116.5, 117.5, -14, 0, 12, -15], [117.5, 118.5, -13, 0, 12, -15], [118.5, 128, -12, 0, 12, -15]],   // 氷の載った段。溶けた水が溜まっても炎が水没しない高さ
  walls: [[70, 72, -1, 9, 0, 10.5]],                     // 下だけくぐれる壁
  vents: [[26, -2, 3, 12, 1, 6], [60.5, -5, 4, 9, 1, 4]],   // 炎 [x, y, z, 幅, 高さ, 奥行き]
  cave: { x0: 102, x1: 128, floor: -15, top: -6 },
  scale: { pan: [107, 114, 0.5, 6.5], base: -5, up: 2, pivot: 119, counter: 2000, door: [118, 120] },
  cages: [[21.5, 2, 2, 9], [21.5, 8, 2, 9]],               // 鉄格子 [x, z, 幅, 高さ]
  zones: [[0, '1. 木の柱と石橋'], [38, '2. 炎の門'], [70, '3. 池の底'], [102, '4. 金の天秤']],
  torches: [[9, 0.5, 0, 4], [77, 0, -5, 4]],
  springs: [{ x: 44, z: 1, w: 7, d: 6, y: 0 }, { x: 108, z: 1, w: 7, d: 5, y: -15 }],
  trees: [[84, 1, -5]],
  objects() {
    const frame = [];
    for (const z of [2.5, 8.5]) frame.push(...boxVox(22, 0, z, 1, 10, 1), ...boxVox(41, 0, z, 1, 10, 1), ...boxVox(22, 10, z, 20, 1, 1));
    for (const x of [22, 41]) frame.push(...boxVox(x, 10, 3.5, 1, 1, 5));
    const ice = boxVox(122.5, -12, 4.5, 2, 2.5, 2);
    for (const x of [121.5, 125]) for (const z of [3.5, 7]) ice.push(...boxVox(x, -12, z, 0.5, 4, 0.5));
    const roots = boxVox(103.5, -11.5, 0.5, 3, 5.5, 3).filter(([x, y, z]) =>
      Math.hypot(x - 104.75, z - 1.75) < 0.8 + (y + 11.5) * 0.28 && (y > -8 || hash(x, 1, z) < 0.8));
    return [
      { name: '木の柱', mat: 'wood', vox: frame },
      { name: '石の橋げた', mat: 'stone', vox: boxVox(26, 11, 3, 12, 1, 6) },
      { name: '氷', mat: 'ice', vox: ice },
      { name: '金塊', mat: 'gold', vox: boxVox(121.5, -9.5, 3.5, 4, 2, 4) },
      { name: '木の根', mat: 'wood', vox: roots, fixed: true, source: true },
      ...this.trees.map(([x, z, y]) => ({ name: '木の幹', mat: 'wood', vox: boxVox(x, y, z, 2, 8, 2), source: true, tree: true })),
      ...this.springs.map(s => ({ name: '泉の水', mat: 'water', solid: false, vox: boxVox(s.x, s.y, s.z, s.w, 1, s.d), source: true })),
      ...this.torches.map(([x, z, y, w]) => ({ name: 'かがり火', mat: 'fire', solid: false, vox: flameVox(x, z, y + 2, w), source: true })),
    ];
  },
};
const STAGE_NO = /[?&]stage=2\b/.test(location.search) ? 2 : 1;
const STAGE = STAGE_NO === 2 ? STAGE2 : STAGE1;
const MAT_ORDER = STAGE.mats, RECIPE_ORDER = STAGE.recipes;
if (STAGE.react) {
  RECIPES.raft.name = '板'; RECIPES.raft.desc = '目の前に置く・落とす';
  RECIPES.bridge.desc = '向いた先の足場まで伸びる';
  MATS.water.trait = 'すぐ流れ落ちる・炎を消す'; MATS.fire.trait = '木を燃やす・氷を溶かす'; MATS.stone.trait = '重い・沈む';
}
const STAIR_COST = stairVox(0, 0, 0, 0, STAGE1.ledge.height / VS).length;
