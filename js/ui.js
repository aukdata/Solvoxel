'use strict';
// ===== 画面表示 =====
const $ = id => document.getElementById(id);
const matIcon = m => `<i style="background:${MATS[m].css}">${MATS[m].name}</i>`;

const ui = {
  cache: {},
  set(id, html) { if (this.cache[id] !== html) { this.cache[id] = html; $(id).innerHTML = html; } },
  init() {
    $('mats').innerHTML = MAT_ORDER.map(m => `<div class="mat" id="m-${m}">${matIcon(m)}<b></b></div>`).join('');
    $('recipes').innerHTML = RECIPE_ORDER.map(r => `<div class="rec" id="r-${r}"></div>`).join('');
  },
  reset() { $('toasts').innerHTML = ''; $('clear').hidden = true; for (const r of RECIPE_ORDER) $('r-' + r).classList.remove('new'); },
  bump(m) { const e = $('m-' + m); e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); },
  toast(text, cls = '', ms = 2400) {
    const box = $('toasts');
    for (const c of [...box.children]) if (c.textContent === text) c.remove();
    while (box.children.length > 2) box.firstChild.remove();
    const d = document.createElement('div'); d.className = 'toast ' + cls; d.textContent = text; box.append(d);
    setTimeout(() => d.remove(), ms);
  },
  learned(r) {
    this.toast(`レシピ「${RECIPES[r].name}」を覚えた！ [${RECIPES[r].key}] で選べる`, 'learn', 4200);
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
    $('title').classList.toggle('off', game.player.pos.x > 9);   // 歩き出したら題名を消す
    const plan = game.plan, b = $('build');
    b.hidden = !plan;
    if (plan) {
      b.className = plan.ok ? 'ok' : 'ng';
      const M = MATS[game.mat], pct = plan.need ? Math.min(100, plan.have / plan.need * 100) : 0;
      this.set('build', `<h2>${M.name}の${RECIPES[game.mode].name}<small>${M.name}：${M.trait}</small></h2>
        <div class="bar"><i style="width:${pct}%;background:${M.css}"></i></div>
        <div><span class="cnt">必要 ${plan.need ?? '－'}　／　所持 ${plan.have}</span>　${plan.ok ? '<span class="good">構築できる</span>' : `<span class="why">${plan.reason}</span>`}</div>
        <div class="help"><kbd>F</kbd> 構築　<kbd>Q</kbd> 素材切り替え　<kbd>X</kbd> キャンセル</div>`);
    }
    const t = game.target, el = $('target');
    el.hidden = !t || !!plan || game.cleared;
    if (!el.hidden) {
      this.set('target', `<kbd>E</kbd>${t.name}を分解　${MATS[t.mat].name}×${t.pond ? t.count : t.vox.length}`);
      const p = game.player.pos;
      if (t.pond) tmpV.set(THREE.MathUtils.clamp(p.x, pondGap.x0 + 2, pondGap.x1 - 2), -1, p.z + 2);
      else tmpV.set(THREE.MathUtils.clamp(p.x, t.b.x0 + t.off.x + 1, t.b.x1 + t.off.x - 1), t.b.y0 + t.off.y, t.b.z1 + t.off.z);
      tmpV.project(camera);
      const x = THREE.MathUtils.clamp((tmpV.x + 1) / 2 * innerWidth, 130, innerWidth - 130), y = Math.min((1 - tmpV.y) / 2 * innerHeight, innerHeight - 60);
      el.style.transform = `translate(${x}px,${y}px) translate(-50%,8px)`;
    }
    this.set('zone', STAGE.zones[game.zone][1]);
    this.set('goalText', objective());
  },
  clear() {
    const s = game.stats, f = t => `${Math.floor(t / 60)}分${String(Math.floor(t % 60)).padStart(2, '0')}秒`;
    const name = m => m ? MATS[m].name : '－';
    $('clear').hidden = false;
    $('clear').innerHTML = `<h1>コースクリア！</h1><p>ソルボクセル　クリアタイム ${f(game.time)}</p><table>
      ${STAGE.zones.map((z, i) => `<tr><td>${z[1]}</td><td>${f(s.zoneTime[i])}</td></tr>`).join('')}
      <tr><td>分解 / 構築 / 落下</td><td>${s.broken}回 / ${s.built}回 / ${s.falls}回</td></tr>
      <tr><td>階段に使った素材 / 最後の橋に使った素材</td><td>${name(s.stairs)} / ${name(s.lastBridge)}</td></tr></table>
      <p style="margin:16px 0 0"><kbd>R</kbd> もう一度遊ぶ</p>`;
  },
};

function objective() {
  const p = game.player.pos, k = game.known, x = p.x;
  if (x < 25 && !k.bridge) return x < 16 ? '木の橋を渡って右へ進もう' : '対岸まで渡ろう';
  if (x < 49) {
    if (!k.bridge) return '次の溝には橋がない。振り返って、渡ってきた橋を分解してみよう';
    if (x < 41) return game.objects.some(o => o.gap === 1) ? '橋を渡って先へ進もう' : '溝のふちで [1] 橋を選び、[F] で構築しよう';
    return '対岸まで渡ろう';
  }
  if (x < 91) {
    if (!k.raft) return '池は広くて橋では届かない。岸にある筏を分解してみよう';
    if (game.objects.some(o => o.kind === 'raft')) return x < 69 ? '筏に乗ると対岸へ流れ出す' : '対岸に着くまで落ちないように';
    return game.objects.some(o => o.gap === 1) ? '渡り終えた橋も分解すれば素材に戻る。池は [2] 板／筏で渡ろう' : '池のふちで [2] 板／筏を選ぼう。どの素材なら浮く？';
  }
  if (x < 121) {
    if (!k.stairs) return '高台に届かない。途中まで残った階段を分解してみよう';
    if (game.objects.some(o => o.kind === 'stairs' && o.built)) return '階段で高台へ。上ってから階段を分解してもいい';
    if (game.inv.wood >= STAIR_COST || game.inv.stone >= STAIR_COST) return '素材がそろった。高台の下で [3] 階段を構築しよう';
    return `階段には同じ素材が${STAIR_COST}個いる。筏・柵・木箱で木を集めるか、石を集めよう`;
  }
  if (x < 155) return '炎の溝は木を燃やす。松明の炎、泉の水、石…何で橋を架ける？';
  return '金色の門がゴール！';
}
