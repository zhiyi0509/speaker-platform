// 宣講之路：三個小遊戲。由 app.js 傳入共用的畫面工具。
window.Games = function (ui) {
  'use strict';
  var h = ui.h, btn = ui.btn, data = null;
  function page(title) {
    ui.show.apply(null, [ui.top(true), h('h1', {}, title)].concat([].slice.call(arguments, 1)));
  }
  function back() { return btn('回遊戲選單', menu); }
  function open() { return ui.api('games').then(function (d) { data = d; menu(); }); }
  function menu() {
    page('宣講之路', h('p', {}, '只看自己的成長，不和別人比較。'),
      btn('🌳 我的福田花園', garden, 'p'), btn('🚶 宣講一日行', function () { stage(0); }), btn('🏯 認識分會', match));
  }

  // ── 福田花園 ──
  function svg(tag, a, kids) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(a || {}).forEach(function (k) { e.setAttribute(k, a[k]); });
    (kids || []).forEach(function (c) { e.appendChild(c); });
    return e;
  }
  function circle(x, y, r, f) { return svg('circle', { cx: x, cy: y, r: r, fill: f }); }
  // 位置由編號決定，每次打開花園，同一棵樹都在同一個地方
  function spot(i, step) { return (i * step + 0.13) % 1; }
  function wob(i, n) { var v = Math.sin(i * 127.1 + 3) * 43758.5; return ((v - Math.floor(v)) * 2 - 1) * n; }
  function scene(g, bloom) {
    var kids = [svg('rect', { width: 400, height: 300, fill: '#cfe8f3' }), circle(345, 48, 22, '#ffd873'),
      svg('path', { d: 'M0 150Q100 105 210 145T400 125V300H0Z', fill: '#a9cf9b' }), svg('path', { d: 'M0 205Q130 165 260 200T400 190V300H0Z', fill: '#86b978' })];
    var things = [], i, n;
    for (i = 0; i < Math.min(g.talks, 30); i++) things.push({ t: 'tree', x: 28 + spot(i, 0.7549) * 344 + wob(i, 9), y: 168 + spot(i, 0.5698) * 88 + wob(i + 50, 7) });
    n = Math.min(g.flowers, 60);
    for (i = 0; i < n; i++) things.push({ t: 'flower', x: 16 + spot(i, 0.5698) * 368 + wob(i + 9, 10), y: 216 + spot(i, 0.7549) * 70 + wob(i + 70, 5), fresh: bloom && i === n - 1 });
    things.sort(function (a, b) { return a.y - b.y; }).forEach(function (o) {
      var s = 0.55 + (o.y - 165) / 180, at = 'translate(' + o.x.toFixed(1) + ' ' + o.y.toFixed(1) + ') scale(' + s.toFixed(2) + ')';
      kids.push(svg('g', { transform: at }, [svg('g', o.fresh ? { 'class': 'bloom' } : {}, o.t === 'tree'
        ? [svg('ellipse', { cx: 0, cy: 1, rx: 20, ry: 4, fill: '#0002' }), svg('rect', { x: -4, y: -28, width: 8, height: 29, rx: 3, fill: '#83603c' }), circle(-13, -36, 15, '#3f8054'), circle(13, -36, 15, '#3f8054'), circle(0, -52, 18, '#569a68')]
        : [svg('path', { d: 'M0 0V-12', stroke: '#3d7a3a', 'stroke-width': 2 })].concat([0, 72, 144, 216, 288].map(function (d) { return svg('ellipse', { cx: 0, cy: -19, rx: 3.6, ry: 6, fill: '#f28fb1', transform: 'rotate(' + d + ' 0 -13)' }); }), [circle(0, -13, 3, '#ffd34d')]))]));
    });
    n = Math.min(g.lanterns, 12);
    if (n) kids.push(svg('path', { d: 'M0 14Q200 48 400 14', stroke: '#7a5230', 'stroke-width': 2, fill: 'none' }));
    for (i = 0; i < n; i++) {
      var t = (i + 1) / (n + 1), y = 14 + 68 * t * (1 - t);
      kids.push(svg('g', { transform: 'translate(' + (400 * t).toFixed(1) + ' ' + y.toFixed(1) + ')' }, [circle(0, 15, 15, '#ffb84d55'), svg('path', { d: 'M0 0V6', stroke: '#7a5230', 'stroke-width': 2 }), svg('ellipse', { cx: 0, cy: 15, rx: 9, ry: 10, fill: '#d8432f' }), svg('rect', { x: -5, y: 4, width: 10, height: 3, fill: '#f2c14e' }), svg('rect', { x: -5, y: 23, width: 10, height: 3, fill: '#f2c14e' })]));
    }
    return svg('svg', { viewBox: '0 0 400 300', role: 'img', 'class': 'garden', 'aria-label': '花園裡有 ' + g.talks + ' 棵樹、' + g.flowers + ' 朵花、' + g.lanterns + ' 盞燈' }, kids);
  }
  function garden(bloom) {
    var g = data.garden, left = g.per - g.audience % g.per;
    page('我的福田花園', scene(g, bloom === true),
      h('div', { class: 'stat' }, h('div', {}, h('b', {}, g.talks), '棵樹'), h('div', {}, h('b', {}, g.flowers), '朵花'), h('div', {}, h('b', {}, g.lanterns), '盞燈')),
      bloom === true ? h('div', { class: 'info', role: 'status' }, '🌸 種下了，花園多開了一朵花！') : null,
      g.talks || g.flowers ? h('p', {}, '福田越種越廣，隨喜讚歎！' + (g.talks ? '再有 ' + left + ' 位聽眾，就會多開一朵花。' : ''))
        : h('p', {}, '花園正等著您。完成第一次宣講紀錄，就會長出第一棵樹。'),
      h('div', { class: 'card' }, h('div', {}, '🌳 每完成一次宣講紀錄，長出一棵樹'), h('div', {}, '🌸 每 ' + g.per + ' 位聽眾，開一朵花'), h('div', {}, '🏮 每寫一篇心得，點亮一盞燈')),
      h('p', {}, '福田種子：' + g.seeds + ' 顆'),
      g.seeds ? btn('🌱 種下一顆種子', function () { ui.run(function () { return ui.api('plantSeed').then(function (d) { data.garden = d.garden; garden(true); }); }); }, 'p')
        : h('p', { class: 'note' }, '走完「宣講一日行」，每天可以得到一顆種子。'), back());
  }

  // ── 宣講一日行 ──
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function stage(i) {
    var Q = data.stages;
    if (!Q.length) return page('宣講一日行', h('p', {}, '題目還在準備中。'), back());
    if (i >= Q.length) return ui.run(finish);
    page('宣講一日行', h('p', { class: 'note' }, '第 ' + (i + 1) + ' 站，共 ' + Q.length + ' 站'), h('h2', {}, Q[i].text),
      shuffle(Q[i].options).map(function (o) { return btn(o.text, function () { answer(i, o); }); }), back());
  }
  function answer(i, o) {
    var Q = data.stages, best = Q[i].options.filter(function (x) { return x.best; })[0];
    page('宣講一日行', h('p', { class: 'note' }, '第 ' + (i + 1) + ' 站，共 ' + Q.length + ' 站'), h('h2', {}, Q[i].text),
      h('div', { class: 'card' }, '您的選擇：' + o.text),
      h('div', { class: 'info', role: 'status' }, h('div', {}, (o.best ? '🌟 ' : '💡 ') + o.reply), o.best ? null : h('p', {}, h('b', {}, '更圓融的做法：'), best.text)),
      btn(i + 1 < Q.length ? '下一站' : '完成一日行', function () { stage(i + 1); }, 'p'));
  }
  function finish() {
    var had = data.garden.playedToday;
    return ui.api('finishStages').then(function (d) {
      data.garden = d.garden;
      page('🎉 圓滿一日行', h('div', { class: 'info' }, had ? '您又走完了一次，溫故知新！今天的種子已經領過了，明天再來會有新的種子。' : '您走完了宣講的一整天，得到一顆福田種子！'),
        btn('到花園看看', garden, 'p'), btn('再走一次', function () { stage(0); }), back());
    });
  }

  // ── 認識分會：把分會和督導區配成一對 ──
  function match() {
    var list = shuffle(data.branches).slice(0, 6);
    if (list.length < 2) return page('認識分會', h('p', {}, '分會資料還在準備中。'), back());
    var cards = shuffle(list.map(function (b) { return { t: b.name, d: b.district, branch: true }; }).concat(list.map(function (b) { return { t: '📍' + b.district, d: b.district }; })));
    var sel = null, done = 0, msg = '先點一個分會，再點它的督導區。';
    function draw(focus) {
      var all = done === list.length;
      page('認識分會', h('p', { role: 'status' }, all ? '全部配對完成！認識了這些分會，宣講時更熟悉。' : msg), h('p', { class: 'note' }, '已配對 ' + done + '，共 ' + list.length + ' 對'),
        h('div', { class: 'grid' }, cards.map(function (c, i) {
          return h('button', { type: 'button', id: 'k' + i, class: c.ok ? 'ok' : sel === i ? 'sel' : '', disabled: c.ok ? '' : undefined, 'aria-pressed': sel === i ? 'true' : 'false', onclick: function () { tap(i); } }, (c.ok ? '✓ ' : '') + c.t);
        })), all ? btn('再玩一次', match, 'p') : null, back());
      if (focus !== undefined) document.getElementById('k' + focus).focus();
    }
    function tap(i) {
      var c = cards[i], s = sel === null ? null : cards[sel];
      if (sel === i) sel = null;
      else if (!s || !s.branch === !c.branch) { sel = i; msg = c.branch ? '「' + c.t + '」在哪個督導區呢？' : '這個督導區有哪個分會呢？'; }
      else if (s.d === c.d) {
        s.ok = c.ok = true; sel = null; done++;
        msg = '配對成功：' + (c.branch ? c.t : s.t) + '在' + c.d + '。';
      } else { sel = null; msg = '還差一點，再試試看，沒關係。'; }
      draw(i);
    }
    draw();
  }
  return { open: open };
};
