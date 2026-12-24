(function () {
  'use strict';
  var C = window.APP_CONFIG || {};
  var KEY = 'speaker_token', ROLE_KEY = 'speaker_role';
  var app = document.getElementById('app'), busy = document.getElementById('busy');
  var me = null, role = null, reg = null;

  // 建立畫面元素。文字一律用 textContent 放入，使用者輸入的內容不會被當成程式執行。
  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'onclick' || k === 'onsubmit' || k === 'onchange') el[k] = attrs[k];
      else if (attrs[k] !== false && attrs[k] !== undefined) el.setAttribute(k, attrs[k]);
    });
    [].slice.call(arguments, 2).forEach(function add(c) {
      if (Array.isArray(c)) c.forEach(add);
      else if (c !== null && c !== undefined && c !== '') el.appendChild(typeof c === 'object' ? c : document.createTextNode(c));
    });
    return el;
  }
  function show() {
    app.textContent = '';
    [].slice.call(arguments).forEach(function add(c) { if (Array.isArray(c)) c.forEach(add); else if (c) app.appendChild(c); });
    window.scrollTo(0, 0);
  }
  function btn(text, fn, cls) { return h('button', { type: 'button', class: cls || '', onclick: fn }, text); }

  // 有些瀏覽器的無痕模式不能存資料，這時仍可使用，只是下次要重新登入。
  var mem = {};
  function save(k, v) { mem[k] = v; try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) { /* 改用記憶體 */ } }
  function load(k) { try { return localStorage.getItem(k) || mem[k] || ''; } catch (e) { return mem[k] || ''; } }

  function api(action, data) {
    var body = Object.assign({ action: action, token: load(KEY) }, data || {});
    if (role) body.roleId = role.id;
    busy.hidden = false;
    return fetch(C.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .catch(function () { throw { message: '連線失敗，請檢查網路後再試一次。' }; })
      .then(function (r) { if (!r.ok) throw r; return r.data; })
      .finally(function () { busy.hidden = true; });
  }

  // 執行期間鎖住按鈕，避免重複送出。
  function run(promiseFn) {
    var buttons = [].slice.call(document.querySelectorAll('button:not(:disabled)'));
    buttons.forEach(function (b) { b.disabled = true; });
    return promiseFn().catch(fail).finally(function () { buttons.forEach(function (b) { b.disabled = false; }); });
  }
  function fail(e) {
    if (e.code === 'LOGIN') { save(KEY, ''); return welcome(e.message); }
    if (e.code === 'LINE') {
      try { if (window.liff.isLoggedIn() && !window.liff.isInClient()) window.liff.logout(); } catch (x) { /* 尚未初始化 */ }
      return welcome(e.message);
    }
    var old = document.getElementById('err');
    if (old) old.remove();
    var box = h('div', { id: 'err', class: 'card err', role: 'alert' }, e.message || '發生錯誤，請再試一次。');
    app.appendChild(box);
    box.scrollIntoView({ block: 'center' });
  }

  function welcome(msg) {
    me = role = null;
    show(h('h1', {}, '宣講認領平台'), msg ? h('p', { class: 'err', role: 'alert' }, msg) : null,
      h('p', {}, '請用您的 LINE 帳號登入。第一次登入要填姓名和手機號碼，與名單核對。'),
      btn('用 LINE 登入', function () {
        if (window.liff.isLoggedIn()) run(lineLogin);
        else window.liff.login({ redirectUri: location.origin + location.pathname });
      }, 'line'));
  }
  function lineLogin() { return api('login', { idToken: window.liff.getIDToken() }).then(entered); }

  function entered(d) {
    if (d.state === 'ok') { save(KEY, d.token); setMe(d.me); return home(); }
    if (d.state === 'pending') return waiting(d.role);
    reg = { ticket: d.ticket, branches: d.branches };
    return chooseRole(d.rejected);
  }
  function setMe(m) {
    me = m;
    role = m.roles.filter(function (r) { return r.id === load(ROLE_KEY); })[0] || m.roles[0] || null;
  }

  // ── 第一次登入 ──
  function chooseRole(rejected) {
    show(h('h1', {}, '第一次登入'),
      rejected === true ? h('p', { class: 'err' }, '上次的申請沒有通過。如有疑問，請聯絡輔導法師或管理員。') : null,
      h('p', {}, '請選擇您的身分：'),
      btn('🎤 我是宣講員', function () { form('宣講員'); }),
      btn('🏯 我是分會會長', function () { form('分會會長'); }),
      btn('🙏 我是輔導法師', function () { form('輔導法師'); }),
      h('p', { class: 'note' }, '同時有兩種身分的人，先選一種即可，登入後可以再加。'),
      btn('我是管理員', function () { form('管理員'); }));
  }

  function select(id, label, first, options, onchange) {
    return [h('label', { for: id }, label), h('select', { id: id, onchange: onchange }, h('option', { value: '' }, first),
      options.map(function (o) { return h('option', { value: o[0] }, o[1]); }))];
  }
  function uniq(a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }).sort(); }
  function val(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }

  function form(r, help) {
    var area = h('div', {});
    var needArea = help ? r !== '管理員' : r === '分會會長' || r === '輔導法師';
    function fill(level) {
      var B = reg.branches, a = val('assoc'), d = val('district');
      if (level === 0) {
        area.replaceChildren.apply(area, select('assoc', '區協會', '請選擇', uniq(B.map(function (b) { return b.assoc; })).map(function (x) { return [x, x]; }), function () { fill(1); })
          .concat(h('div', { id: 'l1' }), h('div', { id: 'l2' })));
        return;
      }
      if (level === 1) {
        document.getElementById('l2').textContent = '';
        var l1 = document.getElementById('l1');
        l1.textContent = '';
        if (!a) return;
        var ds = uniq(B.filter(function (b) { return b.assoc === a; }).map(function (b) { return b.district; }));
        select('district', '督導區', r === '輔導法師' ? '整個區協會' : '請選擇', ds.map(function (x) { return [x, x]; }), function () { fill(2); })
          .forEach(function (e) { l1.appendChild(e); });
        return;
      }
      if (r !== '分會會長') return;
      var l2 = document.getElementById('l2');
      l2.textContent = '';
      if (!d) return;
      select('branch', '分會', '請選擇', B.filter(function (b) { return b.assoc === a && b.district === d; }).map(function (b) { return [b.id, b.name]; }))
        .forEach(function (e) { l2.appendChild(e); });
    }
    function submit(ev) {
      ev.preventDefault();
      reg.name = val('name'); reg.phone = val('phone');
      run(function () {
        return api('register', {
          ticket: reg.ticket, role: r, help: !!help, name: reg.name, phone: reg.phone,
          assoc: val('assoc'), district: val('district'), branchId: val('branch')
        }).then(function (d) {
          if (d.state === 'nomatch') return noMatch(r);
          if (d.state === 'taken') return taken();
          return entered(d);
        });
      });
    }
    show(h('h1', {}, help ? '請法師協助確認' : '核對名單'),
      h('p', {}, help ? '請填寫資料，該區輔導法師會確認是不是您本人。' : '請填寫和名單相同的姓名與手機號碼。'),
      h('form', { onsubmit: submit },
        h('label', { for: 'name' }, '姓名'), h('input', { id: 'name', autocomplete: 'name', maxlength: 40, required: true, value: reg.name || '' }),
        h('label', { for: 'phone' }, '手機號碼'), h('input', { id: 'phone', type: 'tel', inputmode: 'tel', autocomplete: 'tel', maxlength: 20, required: true, value: reg.phone || '', placeholder: '例如 0912-345-678' }),
        area,
        h('button', { class: 'p' }, r === '宣講員' && !help ? '登入' : '送出申請')),
      btn('重新選擇身分', chooseRole));
    if (needArea) fill(0);
  }

  function noMatch(r) {
    show(h('h1', {}, '和名單對不上'),
      h('div', { class: 'info' }, h('p', {}, '您填的姓名：' + reg.name), h('p', {}, '您填的手機：' + fmt(reg.phone))),
      h('p', {}, '請先看看有沒有打錯字。若都正確，可能是名單上的號碼是舊的，或還沒有登記。'),
      btn('重新填寫', function () { form(r); }, 'p'),
      btn(r === '輔導法師' ? '請管理員協助確認' : '請法師協助確認', function () { form(r, true); }));
  }
  function taken() {
    show(h('h1', {}, '這份資料已有人使用'),
      h('p', {}, '名單上的這個人已經用另一個 LINE 登入過。如果您換了 LINE 帳號，或覺得不對勁，請聯絡管理員處理。'),
      btn('回到登入', function () { welcome(); }));
  }
  function waiting(r) {
    var who = r === '輔導法師' || r === '管理員' ? '管理員' : '該區輔導法師';
    show(h('h1', {}, '已送出，等候確認'),
      h('div', { class: 'info' }, '您申請的身分：' + r),
      h('p', {}, who + '確認後就能使用，之後登入不用再填資料。'),
      btn('看看通過了沒', function () { run(lineLogin); }, 'p'));
  }

  // ── 登入後 ──
  function top(back) {
    return h('div', { class: 'top' }, h('span', {}, me.name + (role ? '（' + role.role + '）' : '')),
      back ? btn('回首頁', function () { home(); }) : btn('登出', logout));
  }
  function logout() {
    save(KEY, ''); save(ROLE_KEY, '');
    try { if (!window.liff.isInClient()) window.liff.logout(); } catch (e) { /* 未登入 LINE */ }
    welcome('您已登出。');
  }
  function home() {
    var others = me.roles.filter(function (r) { return !role || r.id !== role.id; });
    show(top(), h('h1', {}, '宣講認領平台'),
      role ? h('p', {}, h('span', { class: 'tag' }, role.role + '・' + role.scope)) : h('p', {}, '您的身分還在等候核准。'),
      role ? btn('📅 看場次', function () { run(sessions); }, 'p') : null,
      role && (role.role === '輔導法師' || role.role === '管理員') ? btn('✅ 登入申請', function () { run(applications); }) : null,
      role && role.role === '管理員' ? btn('🔎 查名單', people) : null,
      others.length ? h('h2', {}, '切換身分') : null,
      others.map(function (r) { return btn(r.role + '・' + r.scope, function () { role = r; save(ROLE_KEY, r.id); home(); }); }),
      me.waiting.length ? h('h2', {}, '名單上還有的身分') : null,
      me.waiting.map(function (r) {
        return r.asked ? h('p', { class: 'info' }, r.role + '・' + r.scope + '：等候核准中')
          : btn('申請使用：' + r.role + '・' + r.scope, function () { run(function () { return api('askRole', { askId: r.id }).then(function (d) { setMe(d.me); home(); }); }); });
      }),
      me.notices.length ? h('h2', {}, '通知') : null,
      me.notices.map(function (n) { return h('div', { class: 'card' }, n.text, h('div', { class: 'note' }, n.at)); }));
  }

  function day(s) { var p = s.split('-').map(Number); return p[1] + ' 月 ' + p[2] + ' 日（' + '日一二三四五六'[new Date(p[0], p[1] - 1, p[2]).getDay()] + '）'; }
  // 手機顯示成 0987-654321；市話或位數不符的保持原樣。
  function fmt(n) { return /^09\d{8}$/.test(n) ? n.slice(0, 4) + '-' + n.slice(4) : n; }
  function tel(n) { return h('a', { class: 'tel', href: 'tel:' + n.replace(/[^\d+]/g, '') }, fmt(n)); }

  function sessions() {
    return api('sessions').then(function (d) {
      var box = h('div', {});
      function draw(area) {
        var list = d.items.filter(function (s) { return !area || s.district === area; });
        box.textContent = '';
        if (!list.length) box.appendChild(h('p', {}, '目前沒有場次。'));
        list.forEach(function (s) {
          box.appendChild(h('div', { class: 'card' }, h('b', { class: 't' }, s.branch), h('div', { class: 'note' }, s.assoc + '・' + s.district),
            h('div', {}, '📅 ' + day(s.date) + ' ' + s.time), h('div', {}, '📍 ' + s.place),
            s.chairPhone ? h('div', {}, '👤 ' + s.chair + ' 會長　☎ ', tel(s.chairPhone)) : null,
            h('span', { class: 'tag' }, s.mine ? '我已認領' : s.speaker ? '已認領・' + s.speaker : '待認領')));
        });
      }
      var areas = uniq(d.items.map(function (s) { return s.district; }));
      show(top(true), h('h1', {}, '場次'),
        areas.length > 1 ? select('area', '督導區', '全部', areas.map(function (a) { return [a, a]; }), function () { draw(this.value); }) : null, box);
      draw('');
    });
  }

  function applications(appId, search) {
    return api('applications', { appId: appId, search: search }).then(function (d) {
      show(top(true), h('h1', {}, '登入申請'), d.items.length ? null : h('p', {}, '目前沒有等候確認的申請。'), d.items.map(function (a) {
        var name = 'c_' + a.id;
        function send(approve) {
          var c = document.querySelector('input[name="' + name + '"]:checked');
          if (approve && !c) return fail({ message: '請先選擇名單上的人。' });
          if (!approve && !confirm('確定不認識「' + a.name + '」，不讓此人登入嗎？')) return;
          run(function () { return api('decide', { appId: a.id, approve: approve, candidateId: c ? c.value : '' }).then(function () { return applications(); }); });
        }
        return h('div', { class: 'card' }, h('b', { class: 't' }, a.name), h('div', {}, '申請身分：' + a.role), h('div', {}, '區域：' + a.area),
          h('div', {}, '☎ ', tel(a.phone)), h('div', { class: 'note' }, '申請時間：' + a.at),
          h('p', { class: a.matched ? 'info' : 'err' }, a.matched ? '姓名和手機都與名單相符。' : '與名單不完全相符，建議先打電話確認。'),
          a.candidates.length ? h('p', {}, '請選擇名單上的人：') : h('p', {}, '名單上找不到相近的人，請用姓名搜尋。'),
          a.candidates.map(function (c) {
            return h('label', { class: 'pick' }, h('input', { type: 'radio', name: name, value: c.roleId, checked: a.matched && a.candidates.length === 1 ? '' : undefined }),
              h('span', {}, c.name + '　' + (fmt(c.phone) || '沒有手機資料') + '　' + c.scope));
          }),
          a.matched ? null : [h('label', { for: 'q_' + a.id }, '搜尋名單姓名'), h('input', { id: 'q_' + a.id, value: a.id === appId ? search : '' }),
            btn('搜尋', function () { var q = val('q_' + a.id); run(function () { return applications(a.id, q); }); })],
          btn('是本人，核准', function () { send(true); }, 'p'), btn('不認識，拒絕', function () { send(false); }));
      }));
    });
  }

  function people() {
    var box = h('div', {});
    function find() {
      return api('searchPeople', { search: val('q') }).then(function (d) {
        box.textContent = '';
        if (!d.items.length) box.appendChild(h('p', {}, '找不到這個姓名。'));
        d.items.forEach(function (p) {
          box.appendChild(h('div', { class: 'card' }, h('b', { class: 't' }, p.name), h('div', {}, p.roles.join('、')), h('div', {}, p.area),
            h('div', {}, '☎ ' + (fmt(p.phone) || '沒有手機資料')), h('span', { class: 'tag' }, (p.active ? '' : '已停用・') + (p.bound ? '已綁定 LINE' : '尚未登入過')),
            p.bound ? btn('解除 LINE 綁定', function () {
              if (confirm('解除後，「' + p.name + '」要重新核對名單才能登入。確定嗎？')) run(function () { return api('unbind', { personId: p.id }).then(find); });
            }) : null));
        });
      });
    }
    show(top(true), h('h1', {}, '查名單'), h('form', { onsubmit: function (e) { e.preventDefault(); run(find); } },
      h('label', { for: 'q' }, '姓名'), h('input', { id: 'q', required: true }), h('button', { class: 'p' }, '搜尋')), box);
  }

  // ── 啟動 ──
  function sdk() {
    if (window.liff) return Promise.resolve();
    return new Promise(function (ok, no) {
      document.head.appendChild(Object.assign(document.createElement('script'), { src: 'https://static.line-scdn.net/liff/edge/2/sdk.js', onload: ok, onerror: no }));
    });
  }
  if (!C.API_URL || !C.LIFF_ID) {
    show(h('h1', {}, '宣講認領平台'), h('p', {}, '平台還在準備中，尚未開放登入。'));
    return;
  }
  sdk().then(function () { return window.liff.init({ liffId: C.LIFF_ID }); }).then(function () {
    if (load(KEY)) return api('me').then(function (d) { setMe(d.me); home(); });
    if (window.liff.isLoggedIn()) return lineLogin();
    welcome();
  }).catch(function (e) {
    if (e && e.message && !e.code && !window.liff) e = { message: '' };
    if (e && (e.code === 'LOGIN' || e.code === 'LINE')) return fail(e);
    show(h('h1', {}, '宣講認領平台'), h('p', { class: 'err' }, (e && e.ok === false && e.message) || '無法開啟，請檢查網路後再試一次。'),
      btn('再試一次', function () { location.reload(); }, 'p'), btn('重新登入', function () { save(KEY, ''); location.reload(); }));
  });
})();
