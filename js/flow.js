'use strict';
// ===== 水の高さマップと水たまり =====
// 地形をマス目に写し、すべてのマスについて「水が次にどちらへ動くか」を起動時に一度だけ計算する。
// 崖や窪みに近いマスほど低い扱いになり、どこへも流れ出せない窪みは自動で水たまりになる。

const SWELL = 61;            // 溜まった水のふくらみ:水1粒が水たまり61マスぶんになる
const flow = { pools: [] };

function buildFlow() {
  const NX = STAGE.end / VS, NZ = DEPTH / VS, Y0 = -20, NY = 64, N = NX * NZ * NY;
  const id = (i, j, k) => (j * NZ + k) * NX + i;
  const solid = new Uint8Array(N), next = new Int8Array(N).fill(-1), pool = new Int16Array(N).fill(-1), esc = new Uint8Array(N);
  const lim = (v, n) => Math.max(0, Math.min(n, Math.round(v)));
  for (const s of solids) if (!s.cage && !s.thin && !s.moving) {
    for (let j = lim((s.y0 - Y0) / VS, NY); j < lim((s.y1 - Y0) / VS, NY); j++) for (let k = lim(s.z0 / VS, NZ); k < lim(s.z1 / VS, NZ); k++)
      solid.fill(1, id(lim(s.x0 / VS, NX), j, k), id(lim(s.x1 / VS, NX), j, k));
  }
  const SIDE = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const pos = c => { const i = c % NX, r = (c - i) / NX, k = r % NZ; return [i, (r - k) / NZ, k]; };
  // c へ流れ込めるマスをたどる(真上から落ちる / 床の上を横へ動く)
  const feeders = (c, visit) => {
    const [i, j, k] = pos(c);
    if (j + 1 < NY && !solid[c + NX * NZ]) visit(c + NX * NZ, 4, 0);
    SIDE.forEach(([a, b], d) => {
      const x = i + a, z = k + b; if (x < 0 || z < 0 || x >= NX || z >= NZ) return;
      const n = id(x, j, z); if (!solid[n] && j > 0 && solid[n - NX * NZ]) visit(n, d ^ 1, 1);
    });
  };
  // 1) 奈落まで流れ出せるマス。水たまりができたら、そこへ流れ込めるマスも加えて繰り返す(高い所の窪みも見つかる)
  const voids = []; for (let c = 0; c < NX * NZ; c++) if (!solid[c]) { voids.push(c); esc[c] = 1; }
  const spread = from => { for (const q = [...from]; q.length;) feeders(q.pop(), n => { if (!esc[n]) { esc[n] = 1; q.push(n); } }); };
  spread(voids);
  // 2) 流れ出せないマスのつながり=窪み。あふれる高さより下が水たまりになる
  const wet = [];
  for (let more = true; more;) {
  const seen = new Uint8Array(N), fresh = []; more = false;
  for (let s = 0; s < N; s++) if (!solid[s] && !esc[s] && !seen[s]) {
    const part = [s]; let spill = NY; seen[s] = 1;
    for (let h = 0; h < part.length; h++) {
      const c = part[h], [i, j, k] = pos(c);
      const go = n => { if (!solid[n] && !esc[n] && !seen[n]) { seen[n] = 1; part.push(n); } };
      if (j > 0) go(c - NX * NZ); if (j + 1 < NY) go(c + NX * NZ);
      for (const [a, b] of SIDE) { const x = i + a, z = k + b; if (x < 0 || z < 0 || x >= NX || z >= NZ) continue; const n = id(x, j, z); if (!solid[n] && esc[n]) spill = Math.min(spill, j); go(n); }
    }
    const cells = part.filter(c => pos(c)[1] < spill); if (!cells.length) continue;
    const P = { layers: new Array(NY).fill(0), amount: 0, level: 0, cap: Math.floor(cells.length / SWELL), rects: [], spill: Y0 + spill * VS };
    for (const c of cells) { pool[c] = flow.pools.length; P.layers[pos(c)[1]]++; fresh.push(c); }
    P.rects = rectsOf(cells, pos).map(([a, b, c, d, y0, y1]) => ({ x0: a * VS, x1: b * VS, z0: c * VS, z1: d * VS, y0: Y0 + y0 * VS, y1: Y0 + y1 * VS }));
    flow.pools.push(P); more = true;
  }
  for (const c of fresh) { esc[c] = 1; wet.push(c); }
  spread(fresh);
  }
  // 3) 奈落と水たまりから逆にたどり、各マスの流れる向きを決める(横の移動が少ない方が近い)
  let now = [...voids, ...wet]; const done = new Uint8Array(N); for (const c of now) done[c] = 1;
  while (now.length) {
    const later = [];
    for (let h = 0; h < now.length; h++) feeders(now[h], (n, dir, cost) => { if (!done[n] && (!cost || next[n] < 0)) { next[n] = dir; if (cost) later.push(n); else { done[n] = 1; now.push(n); } } });
    now = []; for (const c of later) if (!done[c]) { done[c] = 1; now.push(c); }
  }
  Object.assign(flow, { NX, NZ, NY, Y0, id, solid, next, pool, SIDE });
}
function rectsOf(cells, pos) {                               // 同じ深さの列をまとめて長方形にする
  const col = new Map();
  for (const c of cells) { const [i, j, k] = pos(c), key = i * 64 + k, r = col.get(key); if (r) { r[0] = Math.min(r[0], j); r[1] = Math.max(r[1], j + 1); } else col.set(key, [j, j + 1]); }
  const out = [], same = (key, r) => { const q = col.get(key); return q && q[0] === r[0] && q[1] === r[1]; };
  for (const key of [...col.keys()].sort((a, b) => a - b)) {
    const r = col.get(key); if (!r) continue;
    const i = key >> 6, k = key & 63; let k1 = k + 1, i1 = i + 1;
    while (same(i * 64 + k1, r)) k1++;
    for (let ok = true; ok;) { for (let z = k; z < k1; z++) if (!same(i1 * 64 + z, r)) ok = false; if (ok) i1++; }
    for (let x = i; x < i1; x++) for (let z = k; z < k1; z++) col.delete(x * 64 + z);
    out.push([i, i1, k, k1, r[0], r[1]]);
  }
  return out;
}
function gridAt(x, y, z) {
  const i = Math.floor(x / VS), j = Math.floor((y - flow.Y0) / VS), k = Math.floor(z / VS);
  return i < 0 || k < 0 || i >= flow.NX || k >= flow.NZ || j < 0 || j >= flow.NY ? -1 : flow.id(i, j, k);
}
function poolAt(x, y, z) { const c = gridAt(x, y, z); return c < 0 || flow.pool[c] < 0 ? null : flow.pools[flow.pool[c]]; }
function below(x, y, z) {                                    // 真下にあるもの:水たまり / 床の高さ / 奈落(null)
  for (let c = gridAt(x, Math.min(y, flow.Y0 + flow.NY * VS - 0.1), z), j = 0; c >= 0; c -= flow.NX * flow.NZ, j++) {
    if (flow.solid[c]) return { floor: Math.floor(y / VS) * VS - (j - 1) * VS };
    if (flow.pool[c] >= 0) return { pool: flow.pools[flow.pool[c]] };
  }
  return null;
}
function levelFor(P, amount) {
  let v = amount * SWELL;
  for (let j = 0; j < flow.NY; j++) { const n = P.layers[j]; if (!n) continue; if (v < n) return flow.Y0 + (j + v / n) * VS; v -= n; }
  return P.spill;
}
function amountFor(P, level) {
  let v = 0;
  P.layers.forEach((n, j) => { v += n * THREE.MathUtils.clamp((level - flow.Y0) / VS - j, 0, 1); });
  return Math.round(v / SWELL);
}
