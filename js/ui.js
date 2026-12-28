'use strict';
// ===== 画面表示 =====
const $ = id => document.getElementById(id);
const matIcon = m => `<i style="background:${MATS[m].css}">${MATS[m].name}</i>`;

const isTouch = () => document.body.classList.contains('touch');
const plainKeys = s => isTouch() ? s.replace(/ ?\[(\d|F)\] ?(で)?/g, '') : s;   // タッチではキー名を省く

// ----- 題名ロゴ:ドット文字をボクセル風に描き、右端は粒にほどける -----
function drawLogo() {
  const F = {
    S: '01111110 11111111 11000011 11000000 11111110 01111111 00000011 00000011 11000011 11111111 01111110',
    o: '01111110 11111111 11000011 11000011 11000011 11000011 11111111 01111110',
    l: '11 11 11 11 11 11 11 11 11 11 11',
    v: '11000011 11000011 11000011 11100111 01100110 01111110 00111100 00011000',
    x: '11000011 11100111 01111110 00111100 00111100 01111110 11100111 11000011',
    e: '01111110 11111111 11000011 11111111 11111111 11000000 11111111 01111110',
  };
  const cells = []; let cx = 1;
  for (const ch of 'Solvoxel') {
    const rows = F[ch].split(' ');
    rows.forEach((r, y) => [...r].forEach((b, x) => b === '1' && cells.push([cx + x, y + 12 - rows.length, '#fbf6ea', 1])));
    cx += rows[0].length + 2;
  }
  [[-0.6, 10.2, 'wood', .95], [0.3, 7.6, 'fire', .9], [1.7, 9, 'stone', .8], [1.9, 5.6, 'water', .8], [3.4, 6.9, 'wood', .7], [3.7, 3.6, 'fire', .6], [5.3, 4.6, 'water', .5], [5.6, 1.9, 'stone', .4]]
    .forEach(([x, y, m, k]) => cells.push([cx + x, y, MATS[m].css, k]));
  const U = 16, c = $('title'), g = c.getContext('2d');
  c.width = (cx + 8) * U; c.height = 14 * U;
  const put = (x, y, k, d, col, o = 0) => { g.fillStyle = col; g.fillRect((x + (1 - k) / 2) * U + d - o, (y + (1 - k) / 2) * U + d - o, k * U + o * 2, k * U + o * 2); };
  for (const [x, y, , k] of cells) for (let d = 0; d <= (k < 1 ? 8 * k : 14); d += 2) put(x, y, k, d, '#2a2140', k < 1 ? 4 * k : 7);   // 縁取りと奥行き
  for (const [x, y, , k] of cells) for (let d = 1; d <= (k < 1 ? 5 * k : 8); d++) put(x, y, k, d, '#8f7fc0');
  for (const [x, y, col, k] of cells) {
    put(x, y, k, 0, col);
    const X = (x + (1 - k) / 2) * U, Y = (y + (1 - k) / 2) * U, s = k * U;
    g.fillStyle = 'rgba(42,33,64,.2)'; g.fillRect(X + s - 2, Y, 2, s); g.fillRect(X, Y + s - 2, s, 2);
    g.fillStyle = 'rgba(255,255,255,.45)'; g.fillRect(X, Y, s, 2); g.fillRect(X, Y, 2, s);
  }
}

const ui = {
  cache: {},
  set(id, html) { if (this.cache[id] !== html) { this.cache[id] = html; $(id).innerHTML = html; } },
  init() {
    drawLogo();
    document.body.classList.toggle('five', MAT_ORDER.length > 4);
    $('stages').innerHTML = stageLinks();
    $('mats').innerHTML = MAT_ORDER.map(m => `<div class="mat" id="m-${m}">${matIcon(m)}<b></b></div>`).join('');
    $('recipes').innerHTML = RECIPE_ORDER.map(r => `<div class="rec" id="r-${r}"></div>`).join('');
  },
  reset() { $('toasts').innerHTML = ''; $('clear').hidden = true; for (const r of RECIPE_ORDER) $('r-' + r).classList.remove('new'); },
  bump(m) { const e = $('m-' + m); e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); },
  toast(text, cls = '', ms = 2400) {
    if (game.trial) return;
    const box = $('toasts');
    for (const c of [...box.children]) if (c.textContent === text) c.remove();
    while (box.children.length > 2) box.firstChild.remove();
    const d = document.createElement('div'); d.className = 'toast ' + cls; d.textContent = text; box.append(d);
    setTimeout(() => d.remove(), ms);
  },
  learned(r) {
    this.toast(`レシピ「${RECIPES[r].name}」を覚えた！ ${isTouch() ? '左上から選べる' : `[${RECIPES[r].key}] で選べる`}`, 'learn', 4200);
    $('r-' + r).classList.add('new');
  },
  update() {
    for (const m of MAT_ORDER) {
      const e = $('m-' + m), n = game.inv[m];
      if (e.dataset.n !== String(n)) { e.dataset.n = n; e.lastChild.textContent = n; }
      e.classList.toggle('sel', game.mat === m); e.classList.toggle('zero', !n);
    }
    for (const r of RECIPE_ORDER) {
      const R = RECIPES[r], k = game.known[r];
      this.set('r-' + r, `<kbd>${R.key}</kbd>${k ? `${R.name}<small>${R.desc}</small>` : '？？？<small>実物を分解すると覚える</small>'}`);
      $('r-' + r).classList.toggle('locked', !k); $('r-' + r).classList.toggle('sel', game.mode === r);
    }
    const walked = game.player.pos.x > 9 || !!game.mode;
    $('title').classList.toggle('off', walked); $('stages').hidden = walked || game.cleared || game.over;   // 歩き出したら題名を消す
    const plan = game.plan, b = $('build');
    b.hidden = !plan;
    if (plan) {
      b.className = plan.ok ? 'ok' : 'ng';
      const M = MATS[game.mat], pct = plan.need ? Math.min(100, plan.have / plan.need * 100) : 0;
      this.set('build', `<h2>${M.name}の${RECIPES[game.mode].name}<small>${M.name}：${M.trait}</small></h2>
        <div class="bar"><i style="width:${pct}%;background:${M.css}"></i></div>
        <div><span class="cnt">必要 ${plan.need ?? '－'}　／　所持 ${plan.have}</span>${plan.ok ? '<span class="good">構築できる</span>' : `<span class="why">${plan.reason}</span>`}</div>
        <div class="help"><kbd>F</kbd> 構築　<kbd>Q</kbd> 素材切り替え　<kbd>X</kbd> キャンセル</div>`);
    }
    const t = game.target, el = $('target');
    el.hidden = !t || !!plan || game.cleared || game.over;
    if (!el.hidden) {
      const lock = lockOf(t);
      el.classList.toggle('locked', !!lock);
      this.set('target', lock ? `${t.name}：${lock}` : `<kbd>E</kbd>${t.name}を分解　${MATS[t.mat].name}×${t.pool ? t.count : t.vox.length}`);
      const p = game.player.pos;
      if (t.pool) tmpV.set(t.at[0], t.at[1] - 0.4, Math.min(t.at[2] + 2, DEPTH));
      else tmpV.set(THREE.MathUtils.clamp(p.x, t.b.x0 + t.off.x + 1, t.b.x1 + t.off.x - 1), t.b.y0 + t.off.y, t.b.z1 + t.off.z);
      tmpV.project(camera);
      const x = THREE.MathUtils.clamp((tmpV.x + 1) / 2 * innerWidth, 130, innerWidth - 130), y = Math.min((1 - tmpV.y) / 2 * innerHeight, innerHeight - 60);
      el.style.transform = `translate(${x}px,${y}px) translate(-50%,8px)`;
    }
    this.set('zone', STAGE.zones[game.zone][1]);
    this.set('goalText', plainKeys(objective()));
    const act = $('tAct');
    act.textContent = plan ? '構築' : '分解';
    act.className = plan ? (plan.ok ? 'on' : 'ng') : t ? 'on' : '';
    $('tCancel').hidden = !plan;
  },
  over() {
    $('toasts').innerHTML = '';
    $('clear').hidden = false;
    $('clear').innerHTML = `<h1>ゲームオーバー</h1><p>炎に触れてしまった</p>
      <p style="margin:16px 0 0"><button id="resume">直前からやり直す</button>　<kbd>R</kbd></p>
      <p style="margin:12px 0 0"><button id="again" class="sub">最初から</button></p><div class="stages">${stageLinks()}</div>`;
  },
  clear() {
    const s = game.stats, f = t => `${Math.floor(t / 60)}分${String(Math.floor(t % 60)).padStart(2, '0')}秒`;
    const name = m => m ? MATS[m].name : '－';
    $('clear').hidden = false;
    $('clear').innerHTML = `<h1>コースクリア！</h1><p>ステージ${STAGE_NO}　クリアタイム ${f(game.time)}</p><table>
      ${STAGE.zones.map((z, i) => `<tr><td>${z[1]}</td><td>${f(s.zoneTime[i])}</td></tr>`).join('')}
      <tr><td>分解 / 構築 / 落下</td><td>${s.broken}回 / ${s.built}回 / ${s.falls}回</td></tr>
      ${STAGE_NO === 2 ? '' : `<tr><td>階段 / 最後の橋の素材</td><td>${name(s.stairs)} / ${name(s.lastBridge)}</td></tr>`}</table>
      <p style="margin:16px 0 0"><button id="again">もう一度遊ぶ</button>　<kbd>R</kbd></p><div class="stages">${stageLinks()}</div>`;
  },
};

const stageLinks = () => [1, 2].map(n => `<a href="?stage=${n}"${n === STAGE_NO ? ' class="now"' : ''}>ステージ${n}</a>`).join('');

// ----- 道案内 -----
const objective = () => STAGE_NO === 2 ? objective2() : objective1();
function objective1() {
  const p = game.player.pos, k = game.known, x = p.x, I = game.inv, plate = RAFT.w * RAFT.d * PER;
  const bridge = (a, b) => game.objects.some(o => o.kind === 'bridge' && o.b.x0 < b && o.b.x1 > a);
  if (x < 25 && !k.bridge) return x < 16 ? '木の橋を渡って右へ進もう' : '対岸まで渡ろう';
  if (x < 49) {
    if (!k.bridge) return '次の溝には橋がない。振り返って、渡ってきた橋を分解してみよう';
    if (x < 41) return bridge(41, 49) ? '橋を渡って先へ進もう' : '溝のふちで [1] 橋を選び、[F] で構築しよう';
    return '対岸まで渡ろう';
  }
  if (x < 91) {
    if (!k.raft) return '池は広くて橋では届かない。岸にある筏を分解してみよう';
    if (game.objects.some(o => o.floating)) return x < 69 ? '浮いた板に乗って、右へ歩くと進む' : '対岸に着くまで落ちないように';
    return I.wood < plate && bridge(41, 49) ? '渡り終えた橋も分解すれば素材に戻る。池は [2] 板で渡ろう' : '池のふちで [2] 板を選ぼう。どの素材なら浮く？';
  }
  if (x < 121 && p.y < 6.5) {
    if (!k.stairs) return '高台に届かない。途中まで残った階段を分解してみよう';
    if (game.objects.some(o => o.kind === 'stairs')) return '階段で高台へ。上ってから階段を分解してもいい';
    if (I.wood >= STAIR_COST || I.stone >= STAIR_COST) return '素材がそろった。高台の下で [3] 階段を構築しよう';
    return `階段には同じ素材が${STAIR_COST}個いる。筏・柵・木箱で木を集めるか、石を集めよう`;
  }
  if (x < 155) {
    if (world2.out[0]) return '炎が消えた。木の橋か板で渡ろう';
    if (game.objects.some(o => o.hot)) return '木が燃えている！ 触れないように離れよう';
    if (bridge(145, 155)) return '橋を渡って門へ';
    return '炎に触れたら終わり。木の橋は燃える。燃えない素材で架けるか、炎を消そう';
  }
  return '金色の門がゴール！';
}
function objective2() {
  const p = game.player.pos, x = p.x, I = game.inv, W = world2, plate = RAFT.w * RAFT.d * PER;
  const raft = game.objects.some(o => o.floating), P = poolAt(96, -10, 6), low = levelFor(P, P.amount) < STAGE.cave.floor + 1.4, full = P.level > -7;
  if (x < 38) {
    if (W.out[0]) return '石橋が炎を押しつぶした。渡って先へ';
    if (game.objects.some(o => o.hot)) return '燃えている…石橋から離れて待とう';
    return I.fire >= plate ? '木の柱のそばで [2] 板を選び、炎で構築しよう' : '石橋を支えているのは木の柱だ。かがり火の炎を分解して集めよう';
  }
  if (x < 70) {
    if (W.out[1]) return '炎の門が消えた。溝に下りて壁の下をくぐろう';
    return I.water >= 320 ? '水はすぐ流れ落ちる。溝の上に水を架けたら…？ 板と橋、どちらなら足りる？' : '壁の下が通り道だが、炎がふさいでいる。泉の水を分解しよう';
  }
  if (p.y < -7 && x >= 102) {
    if (I.gold >= plate) return !full ? '金を手に入れた！ 木の板で左の池へ戻り、水を落として昇ろう' : '筏で上へ';
    if (iceLeft() && game.objects.some(o => o.melting)) return '氷が溶けている。金塊が落ちるのを待とう';
    if (!iceLeft()) return '金塊が落ちた。分解して手に入れよう';
    return I.fire >= plate ? '氷のそばに炎の板を置いて溶かそう' : '氷を溶かす炎がいる。水を戻して上のかがり火を取りに行こう';
  }
  if (x < 102) {
    if (I.gold >= plate) return !full ? '筏の上で、水の板か橋を作るたびに水面が上がる' : '池を渡り、天秤のある右側へ';
    if (!raft) return I.wood >= plate ? '池のふちで [2] 板を選び、木で浮かべよう' : '池の底に洞くつが見える。まず木の幹を分解して木を集めよう';
    if (low) return p.y > -7 ? '筏は池の底にある。飛び降りて乗ろう' : '筏から右の洞くつへ入ろう';
    return I.fire >= plate ? '筏に乗って右端へ。池の水を分解すると、水面ごと下がる' : 'かがり火の炎も持って行くと役に立ちそうだ。筏に乗って池の水を分解しよう';
  }
  if (W.tilt >= 0.9) return '扉が開いた。金色の門がゴール！';
  return I.gold >= plate ? '天秤の皿のそばで [2] 板を選び、金で載せよう' : '天秤の向こうには重い石。石より重い素材がいる。池の底を調べよう';
}
