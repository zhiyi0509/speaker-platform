(function () {
  'use strict';
  var C = window.APP_CONFIG || {};
  // index.html 以 ?v= 載入程式，換版時手機才不會沿用舊檔案
  var VERSION = (/v=([\w.-]+)/.exec((document.currentScript || {}).src || '') || [])[1] || '測試';
  var KEY = 'speaker_token', ROLE_KEY = 'speaker_role', WAIT = 'speaker_wait', LINK = 'speaker_link', LAST = 'speaker_last';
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
    atWelcome = false;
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
    if (e.code === 'LOGIN') { save(KEY, ''); save(WAIT, ''); return welcome(e.message); }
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

  // ── 登入畫面 ──
  var KIND = { LINE: 'LINE', Google: 'Google', Email: 'Email', Phone: '手機號碼和密碼' };
  function kinds(list, sep) { return (list || ['LINE']).map(function (k) { return KIND[k] || k; }).join(sep || '、'); }

  // 後端目前提供哪些登入方式。先用上次記住的，再到背景更新，畫面才不用等。
  var OPT = null, optWait = null, atWelcome = false, welcomeMsg = '';
  try { OPT = JSON.parse(load('speaker_opt') || 'null'); } catch (e) { /* 重新取得 */ }
  function options() {
    if (!optWait) {
      optWait = Promise.race([
        fetch(C.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: '{"action":"options"}' }).then(function (r) { return r.json(); }),
        new Promise(function (ok, no) { setTimeout(no, 8000); })
      ]).then(function (r) {
        var now = r.ok ? r.data : { google: '', phone: false }, changed = JSON.stringify(now) !== JSON.stringify(OPT);
        OPT = now; save('speaker_opt', JSON.stringify(now));
        return changed;
      }).catch(function () { optWait = null; OPT = OPT || { google: '', phone: false }; return false; });
    }
    return optWait;
  }

  function svg(size, shapes) {
    function make(tag, a) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.keys(a).forEach(function (k) { e.setAttribute(k, a[k]); }); return e; }
    var el = make('svg', { viewBox: '0 0 ' + size + ' ' + size, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    shapes.forEach(function (d) { el.appendChild(make('path', typeof d === 'string' ? { d: d } : { d: d[1], fill: d[0], stroke: 'none' })); });
    return el;
  }
  var ICON = {
    // Google 規定標誌要用標準顏色，不能改色
    Google: [48, [['#EA4335', 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z'], ['#4285F4', 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z'], ['#FBBC05', 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z'], ['#34A853', 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z']]],
    Email: [24, ['M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 17V7A1.5 1.5 0 0 1 4 5.5z', 'M3 7l9 6 9-6']],
    Phone: [24, ['M8 2.5h8A1.5 1.5 0 0 1 17.5 4v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5z', 'M11 18.5h2']],
    go: [24, ['M5 12h14', 'M13 6l6 6-6 6']]
  };
  function lastUsed(kind) { return load(LAST) === kind ? h('span', { class: 'last' }, '上次使用') : null; }
  function method(kind, text, fn) {
    return h('button', { type: 'button', class: 'way', onclick: fn }, h('span', { class: 'icon' }, svg.apply(null, ICON[kind])), h('span', { class: 'say' }, text), svg.apply(null, ICON.go), lastUsed(kind));
  }

  function welcome(msg) {
    me = role = null;
    welcomeMsg = msg;
    if (!OPT) {
      show(h('h1', {}, '宣講認領平台'), h('p', {}, '載入中，請稍候…'));
      atWelcome = true;
      return options().then(function () { if (atWelcome) welcome(msg); });
    }
    show(h('h1', {}, '宣講認領平台'), msg ? h('p', { class: 'err', role: 'alert' }, msg) : null,
      h('p', {}, '選擇一種方式登入'),
      h('button', { type: 'button', class: 'line', onclick: function () { save(LAST, 'LINE'); if (window.liff.isLoggedIn()) run(lineLogin); else lineOpen(); } }, '用 LINE 登入', lastUsed('LINE')),
      OPT.google ? method('Google', '使用 Google 帳號登入', function () { googleOpen(false); }) : null,
      C.EMAIL_LOGIN ? method('Email', '用 Email 驗證碼登入', function () { emailForCode('login', entered, function () { welcome(); }); }) : null,
      OPT.phone ? method('Phone', '用手機號碼和密碼登入', phoneLogin) : null,
      OPT.phone ? h('div', { class: 'foot' }, h('p', {}, '沒有 Email 嗎？'), btn('註冊平台帳號', signup)) : null,
      h('p', { class: 'note' }, '第一次登入會用姓名和手機號碼與名單核對。'));
    atWelcome = true;
  }
  function lineOpen() { window.liff.login({ redirectUri: home0() }); }
  function lineLogin() { return api('login', { idToken: window.liff.getIDToken() }).then(entered); }
  function home0() { return location.origin + location.pathname.replace(/index\.html$/, ''); }

  // ── Google 登入：前往 Google 的登入頁，完成後帶著憑證回到這裡 ──
  // Google 不支援在 LINE、Facebook 等 App 的內建瀏覽器裡登入
  function inApp() { return window.liff.isInClient() || /\bLine\/|FBAN|FBAV|Instagram|; wv\)/i.test(navigator.userAgent); }
  function rand() { return [].map.call(crypto.getRandomValues(new Uint8Array(16)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function googleOpen(link) {
    if (inApp()) {
      return show(h('h1', {}, 'Google 登入'), h('p', {}, 'Google 不支援在 LINE 這類 App 裡面登入。請用手機的 Chrome 或 Safari 開啟這個網頁，再選 Google 登入。'),
        window.liff.isInClient() ? btn('用瀏覽器開啟', function () { window.liff.openWindow({ url: home0(), external: true }); }, 'p') : null,
        btn('返回', function () { if (link) loginMethods(); else welcome(); }));
    }
    var g = { nonce: rand(), state: rand(), link: link };
    try { sessionStorage.setItem('google', JSON.stringify(g)); } catch (e) { return fail({ message: '這個瀏覽器不能使用 Google 登入，請改用其他方式。' }); }
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: OPT.google, redirect_uri: home0(), response_type: 'id_token', scope: 'openid profile', nonce: g.nonce, state: g.state, prompt: 'select_account', hl: 'zh-TW'
    });
  }
  // 從 Google 回來時，憑證在網址 # 後面。取出後立刻從網址移除，也避免和 LINE 的參數混淆。
  function googleBack() {
    var q = new URLSearchParams(location.hash.slice(1)), saved = null;
    if (!q.get('state') || !(q.get('id_token') || q.get('error'))) return null;
    try { saved = JSON.parse(sessionStorage.getItem('google')); sessionStorage.removeItem('google'); } catch (e) { /* 當作沒有完成 */ }
    history.replaceState(null, '', location.pathname + location.search);
    if (!saved || saved.state !== q.get('state') || !q.get('id_token')) return { failed: true, link: !!(saved && saved.link) };
    return { link: saved.link, data: { method: 'Google', credential: q.get('id_token'), nonce: saved.nonce } };
  }

  // ── 平台帳號：手機號碼＋密碼 ──
  function password(id, label, auto) {
    var input = h('input', { id: id, type: 'password', autocomplete: auto, maxlength: 100, required: true });
    return [h('label', { for: id }, label), input];
  }
  function reveal() {
    return h('label', { class: 'pick' }, h('input', { type: 'checkbox', onchange: function () {
      var on = this.checked;
      [].forEach.call(document.querySelectorAll('input[autocomplete$="password"]'), function (e) { e.type = on ? 'text' : 'password'; });
    } }), h('span', {}, '顯示密碼'));
  }
  function phoneInput(v) { return [h('label', { for: 'phone' }, '手機號碼'), h('input', { id: 'phone', type: 'tel', inputmode: 'tel', autocomplete: 'username', maxlength: 20, required: true, value: v || '', placeholder: '例如 0912-345-678' })]; }
  function twoPasswords() { return [password('pw', '設定密碼（至少 8 個字）', 'new-password'), password('pw2', '再輸入一次密碼', 'new-password'), reveal()]; }
  function samePasswords() {
    if (val('pw') === val('pw2')) return true;
    fail({ message: '兩次輸入的密碼不一樣，請再檢查一次。' });
    return false;
  }
  function phoneLogin() {
    show(h('h1', {}, '手機號碼登入'),
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        run(function () { return api('login', { method: 'Phone', phone: val('phone'), password: val('pw') }).then(function (d) { save(LAST, 'Phone'); return entered(d); }); });
      } }, phoneInput(), password('pw', '密碼', 'current-password'), reveal(), h('button', { class: 'p' }, '登入')),
      btn('還沒有帳號，我要註冊', signup), btn('忘記密碼', forgot), btn('返回', function () { welcome(); }));
  }
  function forgot() {
    show(h('h1', {}, '忘記密碼'), h('p', {}, '請打電話給您那一區的輔導法師，或聯絡管理員，請他們重設密碼。'),
      h('p', {}, '他們會給您一組 8 位數的臨時密碼。用臨時密碼登入後，就可以設定新密碼。'), btn('返回登入', phoneLogin, 'p'));
  }
  function signup() {
    show(h('h1', {}, '註冊平台帳號'), h('p', {}, '請用名單上登記的手機號碼註冊，之後用手機號碼和密碼登入。'),
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        if (!samePasswords()) return;
        run(function () { return api('signup', { phone: val('phone'), password: val('pw') }).then(function (d) { save(LAST, 'Phone'); return entered(d); }); });
      } }, phoneInput(), twoPasswords(), h('p', { class: 'note' }, '請不要用手機號碼、生日或連續數字當密碼。'), h('button', { class: 'p' }, '下一步')),
      btn('已經有帳號，我要登入', phoneLogin), btn('返回', function () { welcome(); }));
  }
  function newPassword(ticket) {
    show(h('h1', {}, '設定新密碼'), h('p', {}, '臨時密碼正確。請設定您自己的新密碼，設定好就會直接登入。'),
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        if (samePasswords()) run(function () { return api('setPassword', { ticket: ticket, password: val('pw') }).then(entered); });
      } }, twoPasswords(), h('button', { class: 'p' }, '儲存並登入')));
  }
  function addPhone(done) {
    show(top(true), h('h1', {}, '加上手機號碼登入'), h('div', { class: 'info' }, '帳號（名單上的手機）：' + (fmt(me.phone) || '名單上沒有手機，請聯絡管理員')),
      me.phone ? h('form', { onsubmit: function (e) {
        e.preventDefault();
        if (samePasswords()) run(function () { return api('addLogin', { method: 'Phone', phone: me.phone, password: val('pw') }).then(done); });
      } }, twoPasswords(), h('button', { class: 'p' }, '儲存')) : null, btn('返回', function () { loginMethods(); }));
  }
  function changePassword() {
    show(top(true), h('h1', {}, '更改密碼'), h('form', { onsubmit: function (e) {
      e.preventDefault();
      if (samePasswords()) run(function () { return api('setPassword', { old: val('old'), password: val('pw') }).then(function (d) { save(KEY, d.token); setMe(d.me); loginMethods('密碼已更改，其他裝置要重新登入。'); }); });
    } }, password('old', '目前的密碼', 'current-password'), twoPasswords(), h('button', { class: 'p' }, '儲存')), btn('返回', function () { loginMethods(); }));
  }

  // Email 驗證碼：action 是 login（登入）或 addLogin（加上登入方式）
  function emailForCode(action, done, back, old) {
    show(h('h1', {}, 'Email 登入'), h('p', {}, '我們會寄一組 6 位數驗證碼到您的信箱。'),
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        var email = val('email');
        run(function () { return api('sendCode', { email: email }).then(function () { enterCode(action, email, done, back); }); });
      } }, h('label', { for: 'email' }, 'Email'), h('input', { id: 'email', type: 'email', autocomplete: 'email', maxlength: 120, required: true, value: old || '' }), h('button', { class: 'p' }, '寄驗證碼給我')),
      btn('返回', back));
  }
  function enterCode(action, email, done, back) {
    show(h('h1', {}, '輸入驗證碼'), h('div', { class: 'info text' }, '驗證碼已寄到：' + email), h('p', {}, '10 分鐘內有效。沒收到的話，請看看垃圾郵件匣。'),
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        run(function () { return api(action, { method: 'Email', email: email, code: val('code') }).then(function (d) { if (action === 'login') save(LAST, 'Email'); return done(d); }); });
      } }, h('label', { for: 'code' }, '6 位數驗證碼'), h('input', { id: 'code', class: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, required: true }), h('button', { class: 'p' }, '確認')),
      btn('沒收到，重新寄送', function () { emailForCode(action, done, back, email); }), btn('返回', back));
    document.getElementById('code').focus();
  }

  function entered(d) {
    save(WAIT, d.state === 'pending' ? d.wait || '' : '');
    if (d.state === 'ok') { save(KEY, d.token); setMe(d.me); return home(); }
    if (d.state === 'pending') return waiting(d.role);
    if (d.state === 'password') return newPassword(d.ticket);
    reg = { ticket: d.ticket, branches: d.branches, phone: d.phone, fixed: !!d.phone };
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
    var master = r === '輔導法師', picks = null;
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
        if (master) { picks = pickDistricts(ds.map(function (x) { return { name: x }; }), false); l1.appendChild(picks.el); return; }
        select('district', '督導區', '請選擇', ds.map(function (x) { return [x, x]; }), function () { fill(2); })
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
      var area2 = master && picks ? picks.value() : null;
      if (master && !(area2 && (area2.whole || area2.districts.length))) return fail({ message: '請選擇區協會，並勾選您負責的督導區。' });
      reg.name = val('name'); reg.phone = val('phone');
      run(function () {
        return api('register', {
          ticket: reg.ticket, role: r, help: !!help, name: reg.name, phone: reg.phone,
          assoc: val('assoc'), district: val('district'), branchId: val('branch'),
          districts: area2 ? area2.districts : undefined, whole: area2 ? area2.whole : undefined
        }).then(function (d) {
          if (d.state === 'nomatch') return noMatch(r);
          if (d.state === 'taken') return taken(d);
          return entered(d);
        });
      });
    }
    show(h('h1', {}, help ? '請法師協助確認' : '核對名單'),
      h('p', {}, help ? '請填寫資料，該區輔導法師會確認是不是您本人。' : '請填寫和名單相同的姓名與手機號碼。'),
      h('form', { onsubmit: submit },
        h('label', { for: 'name' }, '姓名'), h('input', { id: 'name', autocomplete: 'name', maxlength: 40, required: true, value: reg.name || '' }),
        h('label', { for: 'phone' }, '手機號碼'), h('input', { id: 'phone', type: 'tel', inputmode: 'tel', autocomplete: 'tel', maxlength: 20, required: true, value: reg.phone || '', readonly: reg.fixed ? '' : undefined, placeholder: '例如 0912-345-678' }),
        reg.fixed ? h('p', { class: 'note' }, '這是您註冊的帳號，不能更改。') : null,
        area,
        h('button', { class: 'p' }, r === '宣講員' && !help ? '登入' : '送出申請')),
      btn('重新選擇身分', chooseRole));
    if (needArea) fill(0);
  }

  // 法師可勾選多個督導區；勾「整個區協會」時不必再勾個別督導區
  function pickDistricts(list, whole) {
    var all = h('input', { type: 'checkbox', checked: whole ? '' : undefined, onchange: sync }), boxes = list.map(function (d) { return h('input', { type: 'checkbox', value: d.name, checked: d.mine ? '' : undefined }); });
    function sync() { boxes.forEach(function (b) { b.disabled = all.checked; if (all.checked) b.checked = false; }); }
    sync();
    return {
      el: h('fieldset', {}, h('legend', {}, '負責的督導區（可以勾選多個）'), h('label', { class: 'pick' }, all, h('span', {}, '整個區協會')),
        boxes.map(function (b) { return h('label', { class: 'pick' }, b, h('span', {}, b.value)); })),
      value: function () { return { whole: all.checked, districts: boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; }) }; }
    };
  }
  function areaForm() {
    return api('myArea').then(function (d) {
      var picks = pickDistricts(d.all, d.whole);
      show(top(true), h('h1', {}, '我負責的督導區'), h('p', {}, h('span', { class: 'tag' }, d.assoc)),
        d.asked ? h('div', { class: 'info' }, '等候管理員核准中：' + d.asked) : null,
        h('p', {}, '勾選後送出，管理員核准才會生效。核准前仍照原本的範圍。'),
        h('form', { onsubmit: function (e) {
          e.preventDefault();
          var v = picks.value();
          if (!v.whole && !v.districts.length) return fail({ message: '請至少勾選一個督導區。' });
          run(function () { return api('askArea', v).then(function (r) { return goHome(r.same ? '和目前的範圍相同，不需要申請。' : '已送出，等候管理員核准。'); }); });
        } }, picks.el, h('button', { class: 'p' }, '送出申請')));
    });
  }

  function noMatch(r) {
    show(h('h1', {}, '和名單對不上'),
      h('div', { class: 'info' }, h('p', {}, '您填的姓名：' + reg.name), h('p', {}, '您填的手機：' + fmt(reg.phone))),
      h('p', {}, '請先看看有沒有打錯字。若都正確，可能是名單上的號碼是舊的，或還沒有登記。'),
      btn('重新填寫', function () { form(r); }, 'p'),
      btn(r === '輔導法師' ? '請管理員協助確認' : '請法師協助確認', function () { form(r, true); }));
  }
  function taken(d) {
    var used = kinds(d.used, ' 或 '), via = KIND[d.via] || 'LINE', other = (d.used || []).indexOf(d.via) < 0 && d.used;
    show(h('h1', {}, '這份資料已有人使用'),
      h('p', {}, other ? '名單上的這個人先前用「' + used + '」登入過。' : '名單上的這個人已經用另一個「' + via + '」帳號登入過。'),
      other ? h('p', {}, '如果是您本人，請改用「' + used + '」登入，再到首頁的「登入方式」加上「' + via + '」。') : null,
      h('p', {}, '如果您換了帳號，或覺得不對勁，請聯絡管理員處理。'),
      btn('回到登入', function () { welcome(); }));
  }
  function waiting(r) {
    var who = r === '輔導法師' || r === '管理員' ? '管理員' : '該區輔導法師';
    show(h('h1', {}, '已送出，等候確認'),
      h('div', { class: 'info' }, '您申請的身分：' + r),
      h('p', {}, who + '確認後就能使用，之後登入不用再填資料。'),
      btn('看看通過了沒', function () { run(function () { return load(WAIT) ? api('login', { wait: load(WAIT) }).then(entered) : lineLogin(); }); }, 'p'),
      btn('換一種方式登入', function () { save(WAIT, ''); welcome(); }));
  }

  // ── 登入後 ──
  function top(back) {
    return h('div', { class: 'top' }, h('span', {}, me.name + (role ? '（' + role.role + '）' : '')),
      back ? btn('回首頁', function () { goHome(); }) : btn('登出', logout));
  }
  function logout() {
    save(KEY, ''); save(ROLE_KEY, ''); save(WAIT, ''); save(LINK, '');
    try { if (!window.liff.isInClient()) window.liff.logout(); } catch (e) { /* 未登入 LINE */ }
    welcome('您已登出。');
  }
  // 本人登入後，自己加上其他登入方式
  function loginMethods(msg) {
    var L = me.logins;
    function done(d) { setMe(d.me); loginMethods('已加上，下次可以用這個方式登入。'); }
    function line() {
      if (!window.liff.isLoggedIn()) { save(LINK, 'LINE'); return lineOpen(); }   // 登入 LINE 後會回到這一頁
      run(function () {
        return api('addLogin', { idToken: window.liff.getIDToken() }).then(done, function (e) {
          if (e.code === 'LINE' && !window.liff.isInClient()) { window.liff.logout(); throw { message: 'LINE 登入已過期，請再按一次。' }; }
          throw e.code === 'LINE' ? { message: e.message } : e;
        });
      });
    }
    function row(name, on, add) { return h('div', { class: 'card' }, h('b', { class: 't' }, name), on ? h('div', {}, '✅ 已設定' + (on === true ? '' : '：' + on)) : add); }
    show(top(true), h('h1', {}, '登入方式'), msg ? h('div', { class: 'info', role: 'status' }, msg) : null,
      h('p', {}, '多設定一種，換手機或忘記帳號時比較不怕登不進來。'),
      row('LINE', L.LINE, btn('加上 LINE 登入', line)),
      (OPT && OPT.google) || L.Google ? row('Google', L.Google, btn('加上 Google 登入', function () { googleOpen(true); })) : null,
      C.EMAIL_LOGIN || L.Email ? row('Email', L.Email, btn('加上 Email 登入', function () { emailForCode('addLogin', done, function () { loginMethods(); }); })) : null,
      L.Phone ? h('div', { class: 'card' }, h('b', { class: 't' }, KIND.Phone), h('div', {}, '✅ 已設定：' + fmt(L.Phone)), btn('更改密碼', changePassword))
        : OPT && OPT.phone ? row(KIND.Phone, false, btn('加上手機號碼登入', function () { addPhone(done); })) : null,
      h('p', { class: 'note' }, '要更換或移除，請聯絡管理員。'));
  }
  function manager() { return role && (role.role === '輔導法師' || role.role === '管理員'); }
  // 回首頁前重新取得通知；連線失敗時仍可回到首頁。
  function goHome(msg) { return run(function () { return api('me').then(function (d) { setMe(d.me); home(msg); }); }); }
  function emailForm() {
    show(top(true), h('h1', {}, '通知信箱'), h('p', {}, '有宣講員取消或場次異動時，會寄信到這裡。'),
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        run(function () { return api('saveEmail', { email: val('email') }).then(function (d) { setMe(d.me); home('通知信箱已儲存。'); }); });
      } }, h('label', { for: 'email' }, 'Email（不想收信就留空白）'), h('input', { id: 'email', type: 'email', autocomplete: 'email', value: me.email || '' }), h('button', { class: 'p' }, '儲存')));
  }
  function home(msg) {
    var others = me.roles.filter(function (r) { return !role || r.id !== role.id; });
    show(top(), h('h1', {}, '宣講認領平台'), msg ? h('div', { class: 'info', role: 'status' }, msg) : null,
      role ? h('p', {}, h('span', { class: 'tag' }, role.role + '・' + role.scope)) : h('p', {}, me.waiting.length ? '您的身分還在等候核准。' : '您目前沒有使用中的身分，如有疑問請聯絡管理員。'),
      role && role.role === '宣講員' && me.unfilled ? h('div', { class: 'info' }, '您有 ' + me.unfilled + ' 場宣講還沒填紀錄。', btn('去填寫', function () { run(function () { return sessions('mine'); }); }, 'p')) : null,
      role ? btn(role.role === '宣講員' ? '📅 認領場次' : '📅 看場次', function () { run(function () { return sessions('open'); }); }, 'p') : null,
      role && role.role === '宣講員' ? btn('🙋 我的認領', function () { run(function () { return sessions('mine'); }); }) : null,
      role ? btn('📊 宣講次數', function () { run(counts); }) : null,
      role && role.role === '宣講員' ? btn('🌳 宣講之路小遊戲', function () { run(games.open); }) : null,
      manager() ? btn('📤 上傳每月場次', uploadHome) : null,
      manager() ? btn('✅ 登入申請', function () { run(applications); }) : null,
      role && role.role === '管理員' ? btn('🔎 查名單', people) : null,
      role && role.role === '輔導法師' && me.logins ? btn('🔎 幫人重設密碼', people) : null,
      role && role.role === '輔導法師' ? btn('📍 我負責的督導區', function () { run(areaForm); }) : null,
      others.length ? h('h2', {}, '切換身分') : null,
      others.map(function (r) { return btn(r.role + '・' + r.scope + (r.role === '宣講員' ? '（認領、小遊戲）' : ''), function () { role = r; save(ROLE_KEY, r.id); home(); }); }),
      me.waiting.length ? h('h2', {}, '名單上還有的身分') : null,
      me.waiting.map(function (r) {
        return r.asked ? h('p', { class: 'info' }, r.role + '・' + r.scope + '：等候核准中')
          : btn('申請使用：' + r.role + '・' + r.scope, function () { run(function () { return api('askRole', { askId: r.id }).then(function (d) { setMe(d.me); home(); }); }); });
      }),
      me.notices.length ? h('h2', {}, '通知') : null,
      me.notices.map(function (n) { return h('div', { class: 'card' }, n.text, h('div', { class: 'note' }, n.at)); }),
      role && role.role !== '宣講員' ? btn('✉️ 通知信箱：' + (me.email || '尚未設定'), emailForm) : null,
      me.logins ? btn('🔑 登入方式', function () { run(function () { return options().then(function () { loginMethods(); }); }); }) : null,
      h('p', { class: 'note' }, '網頁版本：' + VERSION));
  }

  function day(s) { var p = s.split('-').map(Number); return p[1] + ' 月 ' + p[2] + ' 日（' + '日一二三四五六'[new Date(p[0], p[1] - 1, p[2]).getDay()] + '）'; }
  // 手機顯示成 0987-654321；市話或位數不符的保持原樣。
  function fmt(n) { return /^09\d{8}$/.test(n) ? n.slice(0, 4) + '-' + n.slice(4) : n; }
  function tel(n) { return h('a', { class: 'tel', href: 'tel:' + n.replace(/[^\d+]/g, '') }, fmt(n)); }

  // ── 場次 ──
  function sessions(view, area, msg) {
    return api('sessions').then(function (d) {
      d.items.forEach(function (s) { s.jointNames = s.jointNames || []; });
      var speaker = role.role === '宣講員', box = h('div', { 'aria-live': 'polite' });
      var views = speaker ? [] : [['', '全部'], ['open', '待認領'], ['taken', '已認領'], ['past', '已過日期']];
      if (role.role === '輔導法師' || role.role === '分會會長') views.push(['fb', '等我回饋']);
      if (!speaker && view === 'open') view = '';
      function draw() {
        var list = d.items.filter(function (s) {
          if (area && s.district !== area) return false;
          if (view === 'mine') return s.mine;
          if (view === 'fb') return canFeedback(s) && !myFeedback(s);
          if (view === 'past') return s.past;
          if (s.past) return false;
          return view === 'open' ? !s.claimed : view === 'taken' ? s.claimed : true;
        });
        // 我的認領：待填紀錄的排最前面，其次是還沒宣講的，已完成的排最後
        if (view === 'mine') list.sort(function (a, b) { return rank(a) - rank(b) || (a.date + a.time).localeCompare(b.date + b.time) * (rank(a) === 2 ? -1 : 1); });
        box.textContent = '';
        box.appendChild(h('p', {}, list.length ? '共 ' + list.length + ' 場' : '目前沒有場次。'));
        list.forEach(function (s) { box.appendChild(sessionCard(s, function (m) { return sessions(view, area, m); })); });
      }
      var areas = uniq(d.items.map(function (s) { return s.district; }));
      show(top(true), h('h1', {}, view === 'mine' ? '我的認領' : speaker ? '認領場次' : '場次'),
        msg ? h('div', { class: 'info', role: 'status' }, msg) : null,
        areas.length > 1 && view !== 'mine' ? select('area', '督導區', '全部', areas.map(function (a) { return [a, a]; }), function () { area = this.value; draw(); }) : null,
        views.length ? [h('label', { for: 'view' }, '狀態'), h('select', { id: 'view', onchange: function () { view = this.value; draw(); } }, views.map(function (v) { return h('option', { value: v[0] }, v[1]); }))] : null, box);
      if (area && document.getElementById('area')) document.getElementById('area').value = area;
      if (views.length) document.getElementById('view').value = view;
      draw();
    });
  }
  function rank(s) { return s.record ? 2 : s.started ? 0 : 1; }
  function canFeedback(s) { return !!s.record && !s.own && (role.role === '輔導法師' || role.role === '分會會長'); }
  function myFeedback(s) { return s.feedback.filter(function (f) { return f.mine; })[0]; }
  // 紀錄、心得、回饋：三方看到的內容相同，只有按鈕不同
  function results(s, reload) {
    var fb = canFeedback(s) && myFeedback(s);
    return [
      s.record ? h('div', { class: 'info' }, h('div', { class: 'text' }, '📖 ' + s.record.title), h('div', {}, '👥 聽眾 ' + s.record.audience + ' 人')) : null,
      s.reflection ? h('div', { class: 'info' }, h('b', {}, '宣講心得'), h('div', { class: 'text' }, s.reflection)) : null,
      (s.feedback || []).map(function (f) { return h('div', { class: 'info' }, h('b', {}, '💬 ' + f.by), h('div', { class: 'text' }, f.text)); }),
      s.mine && s.started ? btn(s.record ? '修改宣講紀錄' : '填寫宣講紀錄', function () { recordForm(s, reload); }, s.record ? '' : 'p') : null,
      s.mine && !s.started ? h('p', { class: 'info' }, '📝 ' + day(s.date) + ' ' + s.time + ' 宣講開始後，這裡會出現「填寫宣講紀錄」。') : null,
      s.mine && s.record ? btn(s.reflection ? '修改心得' : '填寫宣講心得', function () { textForm(s, reload, 'saveReflection', '宣講心得', s.reflection, 2000, '這次宣講有什麼體會？'); }, s.reflection ? '' : 'p') : null,
      canFeedback(s) ? btn(fb ? '修改我的回饋' : '給宣講員回饋', function () { textForm(s, reload, 'saveFeedback', '給 ' + s.speaker + ' 的回饋', fb ? fb.text : '', 1000, '寫下您的感謝、鼓勵或建議'); }, fb ? '' : 'p') : null
    ];
  }
  function recordForm(s, reload) {
    var r = s.record || {};
    show(top(true), h('h1', {}, '宣講紀錄'), h('div', { class: 'card' }, facts(s)),
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        run(function () { return api('saveRecord', { id: s.id, title: val('title'), audience: val('audience') }).then(function () { return reload(s.record ? '已儲存修改。' : '紀錄已儲存，隨喜讚歎！接著可以填寫心得。'); }); });
      } }, h('label', { for: 'title' }, '篇名'), h('input', { id: 'title', required: true, maxlength: 100, value: r.title || '' }),
        h('label', { for: 'audience' }, '聽眾人數'), h('input', { id: 'audience', required: true, inputmode: 'numeric', maxlength: 5, value: r.audience || '' }),
        s.jointNames.length > 1 ? h('p', { class: 'note' }, '聯合宣講只要填一次，人數請填全部分會的總人數。') : null,
        h('button', { class: 'p' }, '儲存')),
      btn('返回', function () { run(function () { return reload(); }); }));
  }
  // 打字時先存在這支手機，萬一斷線或關掉網頁也不會白寫；送出後就清除。
  function textForm(s, reload, action, title, old, max, hint) {
    var key = 'draft_' + action + '_' + s.id, draftText = load(key);
    var area = h('textarea', { id: 'text', required: true, maxlength: max, placeholder: hint }, draftText || old || '');
    area.oninput = function () { save(key, area.value); };
    show(top(true), h('h1', {}, title), h('div', { class: 'card' }, facts(s), s.record ? h('div', {}, '📖 ' + s.record.title) : null),
      draftText && draftText !== old ? h('p', { class: 'info' }, '已帶入您上次還沒送出的內容。') : null,
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        run(function () { return api(action, { id: s.id, text: area.value }).then(function () { save(key, ''); return reload('已儲存。'); }); });
      } }, h('label', { for: 'text' }, '內容（最多 ' + max + ' 字，之後可以修改）'), area, h('button', { class: 'p' }, '儲存')),
      btn('返回', function () { run(function () { return reload(); }); }));
  }

  function counts() {
    return api('counts').then(function (d) {
      if (role.role === '宣講員') {
        var x = d.items[0] || { total: 0, year: 0, audience: 0 };
        show(top(true), h('h1', {}, '我的宣講次數'), h('div', { class: 'stat' }, h('div', {}, h('b', {}, x.total), '累計次數'), h('div', {}, h('b', {}, x.year), '今年次數'), h('div', {}, h('b', {}, x.audience), '累計聽眾')),
          h('p', {}, x.total ? '每一次宣講都是一份供養，隨喜讚歎！' : '填寫第一次宣講紀錄後，就會開始累計。'), h('p', { class: 'note' }, '依宣講紀錄計算，聯合宣講算 1 次。'));
        return;
      }
      var box = h('div', { 'aria-live': 'polite' }), q = h('input', { id: 'q', placeholder: '輸入姓名' });
      function draw() {
        var list = d.items.filter(function (p) { return p.name.indexOf(q.value.trim()) >= 0; });
        box.textContent = '';
        box.appendChild(h('p', {}, '共 ' + list.length + ' 位' + (list.length > 50 ? '，先顯示 50 位，請用姓名搜尋' : '')));
        list.slice(0, 50).forEach(function (p) {
          box.appendChild(h('div', { class: 'card' }, h('b', { class: 't' }, p.name), h('div', { class: 'note' }, p.district),
            h('div', {}, '累計 ' + p.total + ' 次・今年 ' + p.year + ' 次'), role.role === '管理員' ? null : h('div', {}, '在' + d.scope + '：' + p.here + ' 次')));
        });
      }
      q.oninput = draw;
      show(top(true), h('h1', {}, '宣講次數'), h('p', { class: 'note' }, '依姓名排列。依宣講紀錄計算，聯合宣講算 1 次。'), h('label', { for: 'q' }, '搜尋宣講員'), q, box);
      draw();
    });
  }

  function facts(s) {
    return [h('b', { class: 't' }, s.branch), h('div', { class: 'note' }, s.assoc + '・' + s.district),
      s.jointNames.length > 1 ? h('div', { class: 'info' }, '聯合宣講（整組一起認領）：' + s.jointNames.join('、')) : null,
      h('div', {}, '📅 ' + day(s.date) + ' ' + s.time), h('div', {}, '📍 ' + s.place)];
  }
  function sessionCard(s, reload) {
    function act(action, ask, done, extra) {
      if (!confirm(ask)) return;
      run(function () {
        return api(action, Object.assign({ id: s.id }, extra)).then(function () { return reload(done); }, function (e) {
          // 被別人搶先或資料已變動：重新整理清單並說明原因
          if (e.code === 'TAKEN' || e.code === 'GONE') return reload(e.message);
          throw e;
        });
      });
    }
    var what = s.branch + '，' + day(s.date) + ' ' + s.time;
    return h('div', { class: 'card' }, facts(s),
      s.chairPhone ? h('div', {}, '👤 ' + s.chair + ' 會長　☎ ', tel(s.chairPhone)) : null,
      s.speaker && !s.mine ? h('div', {}, '🎤 ' + s.speaker + (s.speakerPhone ? '　☎ ' : ''), s.speakerPhone ? tel(s.speakerPhone) : null) : null,
      s.updatedAt ? h('div', { class: 'err' }, '資料已更新（' + s.updatedAt + '）') : null,
      h('span', { class: 'tag' }, s.record ? '已完成宣講' : s.past ? '日期已過' : s.mine ? '我已認領' : s.claimed ? '已認領' : s.openAt ? s.openAt + ' 開放認領' : '待認領'),
      results(s, reload),
      role.role === '宣講員' && !s.claimed ? btn('我來認領', function () { act('claim', '確定認領嗎？\n' + what, '認領成功！請到「我的認領」查看會長電話，並提早聯絡會長。'); }, 'p') : null,
      s.canCancel ? btn('取消認領', function () { cancelForm(s, reload); }) : null,
      s.mine && !s.started && !s.canCancel ? h('p', { class: 'note' }, '如需取消，請聯絡輔導法師。') : null,
      manager() && !s.past && !s.record ? h('details', {}, h('summary', {}, '管理這一場'),
        s.claimed || s.openAt ? null : share(s),
        btn(s.claimed ? '改派宣講員' : '指派宣講員', function () { assignForm(s, reload); }),
        s.claimed ? btn('取消認領', function () { cancelForm(s, reload); }) : null,
        btn('修改日期、時間、地點', function () { editForm(s, reload); }),
        s.claimed ? null : btn('撤下這一場', function () { act('removeSession', '撤下後宣講員就看不到。確定嗎？\n' + what, '已撤下。'); })) : null);
  }
  function share(s) {
    var text = '【宣講場次開放認領】\n' + (s.jointNames.length > 1 ? '聯合宣講：' + s.jointNames.join('、') : s.branch) + '\n' + day(s.date) + ' ' + s.time + '\n' + s.place + '\n請到平台認領：https://liff.line.me/' + C.LIFF_ID;
    return h('a', { class: 'btn', href: 'https://line.me/R/share?text=' + encodeURIComponent(text), target: '_blank', rel: 'noopener' }, '分享到 LINE 群組');
  }
  function near(date) { var p = date.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]) - Date.now() < 7 * 864e5; }
  function cancelForm(s, reload) {
    show(top(true), h('h1', {}, '取消認領'), h('div', { class: 'card' }, facts(s)),
      h('p', {}, '取消後會立刻開放給其他宣講員認領，並通知法師和會長。'),
      s.mine && near(s.date) && s.chairPhone ? h('div', { class: 'info' }, '⏰ 離宣講只剩幾天，請您也打電話告訴會長：', tel(s.chairPhone)) : null,
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        run(function () {
          return api('cancel', { id: s.id, reason: val('reason') }).then(function () {
            show(top(true), h('h1', {}, '已取消'), h('p', {}, '場次已重新開放，也通知了法師和會長。您也可以分享到群組，讓更多人知道。'), share(s), btn('回場次', function () { run(function () { return reload(); }); }));
          });
        });
      } }, h('label', { for: 'reason' }, '原因（可以不填）'), h('input', { id: 'reason', maxlength: 200 }), h('button', { class: 'p' }, '確定取消')),
      btn('不取消，返回', function () { run(function () { return reload(); }); }));
  }
  function assignForm(s, reload) {
    var box = h('div', {});
    show(top(true), h('h1', {}, s.claimed ? '改派宣講員' : '指派宣講員'), h('div', { class: 'card' }, facts(s), s.speaker ? h('div', {}, '目前：' + s.speaker) : null),
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        run(function () {
          return api('findSpeakers', { search: val('q') }).then(function (d) {
            box.textContent = '';
            if (!d.items.length) box.appendChild(h('p', {}, '您的區域內找不到這位宣講員。'));
            d.items.forEach(function (p) {
              box.appendChild(h('div', { class: 'card' }, h('b', { class: 't' }, p.name), h('div', {}, p.district + '　' + fmt(p.phone)),
                p.joined ? null : h('div', { class: 'note' }, '還沒登入過平台，請另外打電話通知。'),
                btn('選 ' + p.name, function () {
                  if (confirm('確定由「' + p.name + '」宣講嗎？')) run(function () { return api('assign', { id: s.id, personId: p.id }).then(function () { return reload('已指派給 ' + p.name + '。'); }); });
                }, 'p')));
            });
          });
        });
      } }, h('label', { for: 'q' }, '搜尋宣講員姓名'), h('input', { id: 'q', required: true }), h('button', { class: 'p' }, '搜尋')), box,
      btn('返回', function () { run(function () { return reload(); }); }));
  }
  function editForm(s, reload) {
    show(top(true), h('h1', {}, '修改場次'), h('div', { class: 'card' }, facts(s)),
      s.jointNames.length > 1 ? h('p', { class: 'err' }, '這是聯合宣講，會整組一起修改。') : null,
      s.claimed ? h('p', {}, '已經有人認領，儲存後會通知宣講員和會長。') : null,
      h('form', { onsubmit: function (e) {
        e.preventDefault();
        run(function () { return api('editSession', { id: s.id, date: val('date'), time: val('time'), place: val('place') }).then(function () { return reload('已儲存。'); }); });
      } }, h('label', { for: 'date' }, '日期'), h('input', { id: 'date', type: 'date', required: true, value: s.date }),
        h('label', { for: 'time' }, '時間'), h('input', { id: 'time', type: 'time', required: true, value: s.time }),
        h('label', { for: 'place' }, '地點'), h('input', { id: 'place', required: true, maxlength: 100, value: s.place }), h('button', { class: 'p' }, '儲存')),
      btn('返回', function () { run(function () { return reload(); }); }));
  }

  // ── 上傳場次 ──
  var draft = null;
  function uploadHome() {
    var now = new Date(), months = [0, 1, 2].map(function (i) { var d = new Date(now.getFullYear(), now.getMonth() + i, 1); return [d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2), d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月']; });
    function start(fn) {
      var month = val('month');
      run(function () {
        return api('uploadStart').then(function (d) {
          if (!d.branches.length) throw { message: '您負責的區域還沒有分會名單，請聯絡管理員。' };
          draft = { month: month, branches: d.branches, rows: [] };
          return fn();
        });
      });
    }
    function check(rows) { return api('checkUpload', { rows: rows, month: draft.month }).then(function (d) { draft.rows = d.items; editor(); }); }
    var file = h('input', { type: 'file', id: 'file', accept: '.xlsx', hidden: '', onchange: function () {
      var f = file.files[0];
      if (f) start(function () { return window.readXlsx(f).then(fromExcel).then(check); });
      file.value = '';
    } });
    show(top(true), h('h1', {}, '上傳場次'),
      h('label', { for: 'month' }, '1. 選擇月份'), h('select', { id: 'month' }, months.map(function (m) { return h('option', { value: m[0] }, m[1]); })),
      h('h2', {}, '2. 選擇方式'),
      btn('沿用上個月的場次', function () { start(function () { return api('copyMonth', { month: draft.month }).then(function (d) { draft.rows = d.items; editor(); }); }); }, 'p'),
      btn('單場新增', function () { start(function () { draft.rows = [blank()]; editor(); }); }),
      btn('上傳 Excel（建議用電腦）', function () { file.click(); }), file,
      h('a', { class: 'btn', href: 'template.xlsx', download: '宣講場次範本.xlsx' }, '下載 Excel 範本'),
      h('p', { class: 'note' }, '會長姓名和電話會從名單自動帶入，不用填。送出前可以先檢查和修改。'));
    document.getElementById('month').value = months[1][0];
  }
  function blank() { return { branchId: '', date: '', time: '', place: '', joint: '', errors: [], fresh: true }; }
  function fromExcel(rows) {
    var cols = { assoc: '區協會', district: '督導區', temple: '別分院', branch: '分會', date: '日期', time: '時間', place: '地點', joint: '聯合場次編號' };
    var at = rows.findIndex(function (r) { return r.indexOf('分會') >= 0 && r.indexOf('日期') >= 0; });
    if (at < 0) throw { message: '找不到欄位名稱，請使用下載的範本，不要刪除第一列。' };
    var list = rows.slice(at + 1).map(function (r) {
      var o = {};
      Object.keys(cols).forEach(function (k) { o[k] = r[rows[at].indexOf(cols[k])] || ''; });
      return o;
    }).filter(function (o) { return o.branch || o.date || o.place; });
    if (!list.length) throw { message: 'Excel 裡沒有場次資料。' };
    return list;
  }
  function collect() {
    draft.rows.forEach(function (r, i) {
      if (!document.getElementById('b' + i)) return;
      r.branchId = val('b' + i); r.date = val('d' + i); r.time = val('t' + i); r.place = val('p' + i); r.joint = val('j' + i);
    });
    draft.openAt = val('openAt');
  }
  // 需要修正的排最前面並直接展開；其餘收合成一行，場次多時才不用一直往下找。
  function editor(msg) {
    var many = uniq(draft.branches.map(function (b) { return b.district; })).length > 1;
    var bad = [], ready = [], dup = [], noChair = [];
    draft.rows.forEach(function (r, i) {
      (r.errors.length || r.fresh ? bad : r.dup ? dup : ready).push(card(r, i));
      if (r.warn && !r.dup) noChair.push(r.branch);
    });
    var wrong = draft.rows.filter(function (r) { return r.errors.length; }).length;
    noChair = uniq(noChair);
    function field(id, label, type, v) { return [h('label', { for: id }, label), h('input', { id: id, type: type, value: v || '', maxlength: 100 })]; }
    function card(r, i) {
      var open = r.errors.length || r.fresh;
      var sel = h('select', { id: 'b' + i }, h('option', { value: '' }, r.branch && !r.branchId ? '請選擇（檔案寫「' + r.branch + '」）' : '請選擇'),
        draft.branches.map(function (b) { return h('option', { value: b.id, selected: b.id && b.id === r.branchId ? '' : undefined }, b.name + (many ? '（' + b.district + '）' : '')); }));
      var title = '第 ' + (i + 1) + ' 場' + (r.branch ? '　' + r.branch : '');
      var form = [h('label', { for: 'b' + i }, '分會'), sel,
        field('d' + i, '日期', 'date', r.date), field('t' + i, '時間', 'time', r.time), field('p' + i, '地點', 'text', r.place),
        h('details', r.joint ? { open: '' } : {}, h('summary', {}, '聯合宣講才需要填'), field('j' + i, '聯合場次編號（同一組填相同的字，例如 A）', 'text', r.joint)),
        btn('刪除第 ' + (i + 1) + ' 場', function () { collect(); draft.rows.splice(i, 1); editor(); })];
      return h('div', { class: 'card' }, h('b', { class: 't' }, title),
        r.errors.map(function (e) { return h('div', { class: 'err' }, '⚠ ' + e); }),
        open ? form : [h('div', {}, '📅 ' + day(r.date) + ' ' + r.time), h('div', {}, '📍 ' + r.place), h('div', { class: 'note' }, r.chair ? '會長：' + r.chair : '還沒有會長資料'),
          h('details', {}, h('summary', {}, '修改'), form)]);
    }
    function send(rows, ask) {
      if (!rows.length) return fail({ message: '目前沒有可以發布的場次。' });
      if (!confirm(ask + (draft.openAt ? '\n' + draft.openAt.replace('T', ' ') + ' 開放認領' : '\n宣講員馬上就能認領'))) return;
      run(function () {
        return api('publish', { rows: rows, month: draft.month, openAt: draft.openAt }).then(function (d) {
          if (d.items) { draft.rows = d.items; return editor('還沒有發布，請先修正紅字的地方。'); }
          return goHome('已發布 ' + d.published + ' 場' + (d.skipped ? '，略過重複 ' + d.skipped + ' 場' : '') + '。');
        });
      });
    }
    show(top(true), h('h1', {}, '確認場次'),
      msg ? h('p', { class: 'err', role: 'alert' }, msg) : null,
      h('div', { class: 'info' }, h('div', {}, '✅ 可以發布：' + ready.length + ' 場'),
        wrong ? h('div', { class: 'err' }, '⚠ 需要修正：' + wrong + ' 場') : null,
        dup.length ? h('div', {}, '↩ 已上傳過，自動略過：' + dup.length + ' 場') : null),
      noChair.length ? h('div', { class: 'card' }, h('b', {}, '有 ' + noChair.length + ' 個分會還沒有會長資料'), h('p', {}, '仍然可以發布，之後在名單補上會長，場次會自動帶入姓名和電話。'),
        h('details', {}, h('summary', {}, '看是哪些分會'), h('p', {}, noChair.join('、')))) : null,
      bad.length ? h('h2', {}, wrong ? '請先修正這幾場' : '新增場次') : null, bad,
      wrong && ready.length ? btn('先不管這 ' + wrong + ' 場，發布其他場次', function () {
        collect();
        send(draft.rows.filter(function (r) { return !r.errors.length && !r.fresh; }), '有 ' + wrong + ' 場會先不發布，之後可以再上傳。確定發布其他場次嗎？');
      }) : null,
      ready.length ? h('h2', {}, '可以發布的場次') : null, ready,
      dup.length ? h('details', {}, h('summary', {}, '看已上傳過的 ' + dup.length + ' 場'), dup) : null,
      btn('＋ 再加一場', function () { collect(); draft.rows.push(blank()); editor(); document.getElementById('b' + (draft.rows.length - 1)).scrollIntoView({ block: 'center' }); }),
      h('label', { for: 'openAt' }, '開放認領時間（空白代表立即開放）'), h('input', { id: 'openAt', type: 'datetime-local', value: draft.openAt || '' }),
      btn('確認發布', function () { collect(); send(draft.rows, '確定發布嗎？'); }, 'p'));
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
          h('div', {}, '☎ ', tel(a.phone)), h('div', { class: 'note' }, '申請時間：' + a.at + (a.via && a.via.length ? '・用 ' + kinds(a.via) + ' 登入' : '')),
          h('p', { class: a.matched ? 'info' : 'err' }, a.matched ? '姓名和手機都與名單相符。' : '與名單不完全相符，建議先打電話確認。'),
          a.grant ? h('div', { class: 'info' }, '核准後負責：' + a.grant) : null,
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
    var box = h('div', {}), admin = role.role === '管理員';
    function find() {
      return api('searchPeople', { search: val('q') }).then(function (d) {
        box.textContent = '';
        if (!d.items.length) box.appendChild(h('p', {}, '找不到這個姓名。'));
        d.items.forEach(function (p) {
          box.appendChild(h('div', { class: 'card' }, h('b', { class: 't' }, p.name), h('div', {}, p.roles.join('、')), h('div', {}, p.area),
            h('div', {}, '☎ ' + (fmt(p.phone) || '沒有手機資料')), h('span', { class: 'tag' }, (p.active ? '' : '已停用・') + (p.bound ? '已綁定 ' + kinds(p.logins) : '尚未登入過')),
            p.canReset ? btn('重設密碼', function () {
              if (confirm('請先打電話確認是「' + p.name + '」本人。確定要重設密碼嗎？')) run(function () { return api('resetPassword', { personId: p.id }).then(function (r) { tempPassword(p, r); }); });
            }) : null,
            admin && p.bound ? btn('解除登入綁定', function () {
              if (confirm('解除後，「' + p.name + '」要重新核對名單才能登入。確定嗎？')) run(function () { return api('unbind', { personId: p.id }).then(find); });
            }) : null));
        });
      });
    }
    show(top(true), h('h1', {}, admin ? '查名單' : '幫人重設密碼'), admin ? null : h('p', {}, '只能查到您負責區域的宣講員和會長。有設定「手機號碼和密碼」登入的人，才會出現重設按鈕。'), h('form', { onsubmit: function (e) { e.preventDefault(); run(find); } },
      h('label', { for: 'q' }, '姓名'), h('input', { id: 'q', required: true }), h('button', { class: 'p' }, '搜尋')), box);
  }

  function tempPassword(p, r) {
    show(top(true), h('h1', {}, '臨時密碼'), h('p', {}, '請用電話告訴「' + p.name + '」：'), h('div', { class: 'info code' }, r.password.slice(0, 4) + ' ' + r.password.slice(4)),
      h('p', {}, r.hours + ' 小時內有效。對方用手機號碼和這組密碼登入後，會自己設定新密碼。'),
      h('p', { class: 'err' }, '請不要傳到群組。離開這一頁後就看不到了。'), btn('完成', function () { goHome(); }, 'p'));
  }

  var games = window.Games({ h: h, btn: btn, show: show, top: top, api: api, run: run });

  // 手機可能沿用舊網頁：開啟後在背景比對版本，有新版就更新快取並重新載入一次。
  // 使用者已經開始操作時不打斷，下次開啟就會是新版。
  var touched = false;
  ['pointerdown', 'keydown'].forEach(function (t) { document.addEventListener(t, function () { touched = true; }, { once: true }); });
  function checkUpdate() {
    var here = location.href.split('#')[0];
    if (VERSION === '測試') return;
    fetch(here, { cache: 'reload' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
      var v = (/app\.js\?v=(\w+)/.exec(t) || [])[1];
      if (!v || v === VERSION || touched) return;
      // 同一版本只重載一次；不能記錄時就不重載，避免一直重複
      try { if (sessionStorage.getItem('updated_to') === v) return; sessionStorage.setItem('updated_to', v); } catch (e) { return; }
      location.reload();
    }).catch(function () { /* 離線時略過 */ });
  }

  // ── 啟動 ──
  function sdk() {
    return window.liff ? Promise.resolve() : script('https://static.line-scdn.net/liff/edge/2/sdk.js');
  }
  function script(src) {
    return new Promise(function (ok, no) { document.head.appendChild(Object.assign(document.createElement('script'), { src: src, onload: ok, onerror: no })); });
  }
  if (!C.API_URL || !C.LIFF_ID) {
    show(h('h1', {}, '宣講認領平台'), h('p', {}, '平台還在準備中，尚未開放登入。'));
    return;
  }
  var back = googleBack();   // 要在載入 LINE 工具之前處理
  if (!load(KEY)) options().then(function (changed) { if (changed && atWelcome && !touched) welcome(welcomeMsg); });
  sdk().then(function () { return window.liff.init({ liffId: C.LIFF_ID }); }).then(function () {
    if (load(KEY)) return api('me').then(function (d) {
      setMe(d.me);
      if (back && back.link) {
        if (back.failed) return options().then(function () { loginMethods('Google 登入沒有完成，請再試一次。'); });
        return Promise.all([api('addLogin', back.data), options()]).then(function (r) { setMe(r[0].me); loginMethods('已加上，下次可以用這個方式登入。'); }, function (e) {
          if (e.code === 'LOGIN') throw e;
          home(); fail(e);
        });
      }
      if (!load(LINK) || !me.logins) return home();
      save(LINK, '');
      return options().then(function () { loginMethods(window.liff.isLoggedIn() ? '已登入 LINE，請再按一次「加上 LINE 登入」就完成。' : ''); });
    });
    if (back && back.failed) return welcome('Google 登入沒有完成，請再試一次。');
    if (back) return api('login', back.data).then(function (d) { save(LAST, 'Google'); return entered(d); }, function (e) { return welcome(e.message); });
    if (load(WAIT)) return api('login', { wait: load(WAIT) }).then(entered);
    if (window.liff.isLoggedIn()) return lineLogin();
    welcome();
  }).catch(function (e) {
    if (e && e.message && !e.code && !window.liff) e = { message: '' };
    if (e && (e.code === 'LOGIN' || e.code === 'LINE')) return fail(e);
    show(h('h1', {}, '宣講認領平台'), h('p', { class: 'err' }, (e && e.ok === false && e.message) || '無法開啟，請檢查網路後再試一次。'),
      btn('再試一次', function () { location.reload(); }, 'p'), btn('重新登入', function () { save(KEY, ''); location.reload(); }));
  }).finally(checkUpdate);
})();
