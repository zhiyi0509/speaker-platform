const test = require('node:test'), assert = require('node:assert/strict'), create = require('./gas-mock');
const ok = r => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const WANG = { role: '宣講員', name: '王示範', phone: '0900000021' };
const line = u => ({ idToken: 'fake:' + u });
const google = (a, sub) => ({ method: 'Google', nonce: 'n1', credential: a.google(sub) });
const cool = a => Object.keys(a.cache).filter(k => k.startsWith('cool_')).forEach(k => delete a.cache[k]);
const mail = (a, email) => { cool(a); ok(a.raw({ action: 'sendCode', email })); return { method: 'Email', email, code: a.code() }; };
const login = (a, who) => a.raw({ action: 'login', ...who });
const reg = (a, who, x) => a.raw({ action: 'register', ticket: ok(login(a, who)).ticket, ...x });

test('Google、Email 都能第一次登入，之後直接進入', () => {
  const a = create();
  assert.equal(ok(reg(a, google(a, '1001'), WANG)).state, 'ok');
  const d = ok(login(a, google(a, '1001')));
  assert.deepEqual([d.state, d.me.logins], ['ok', { LINE: false, Google: true, Email: '', Phone: '' }]);
  const b = create();
  assert.equal(ok(reg(b, mail(b, ' A@Example.com '), WANG)).state, 'ok');
  assert.equal(ok(login(b, mail(b, 'a@example.com'))).me.logins.Email, 'a@example.com');
  assert.deepEqual([a.errors, b.errors], [[], []]);
});

test('偽造的 Google 憑證全部擋下', () => {
  const a = create(), other = { ...create.rsa('k1') }, now = Math.floor(Date.now() / 1000);
  const [h, p, s] = a.google('1').split('.'), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = JSON.parse(Buffer.from(p, 'base64url'));
  const bad = {
    別人的金鑰: a.google('1', {}, other), 沒看過的金鑰: a.google('1', {}, create.rsa('zz')),
    改內容: [h, b64({ ...body, sub: '2' }), s].join('.'), 不簽章: [b64({ alg: 'none' }), p, ''].join('.'), 換演算法: a.google('1', {}, a.keys[0], { alg: 'HS256' }),
    空簽章: [h, p, ''].join('.'), 零簽章: [h, p, Buffer.alloc(256).toString('base64url')].join('.'), 超大簽章: [h, p, Buffer.alloc(256, 255).toString('base64url')].join('.'),
    別的網站: a.google('1', { aud: 'x.apps.googleusercontent.com' }), 別的發行者: a.google('1', { iss: 'https://evil.example' }), 過期: a.google('1', { exp: now - 1 }), 別次登入的憑證: a.google('1', { nonce: 'n2' }), 沒有編號: a.google(''), 空白: '', 亂碼: 'a.b.c'
  };
  for (const [k, credential] of Object.entries(bad)) assert.equal(login(a, { method: 'Google', nonce: 'n1', credential }).code, 'GOOGLE', k);
  assert.equal(ok(login(a, google(a, '1'))).state, 'new');
  assert.ok(a.certFetches <= 2, '不能被用來大量下載金鑰');
  assert.equal(login(a, { method: 'Facebook' }).code, 'INPUT');
  a.props.GOOGLE_CLIENT_ID = null;
  assert.equal(login(a, google(a, '1')).code, 'SETUP');
});

test('Google 更換金鑰後仍可登入', () => {
  const a = create();
  ok(login(a, google(a, '1')));
  a.keys.unshift(create.rsa('k2')); delete a.cache.google_keys_new; // 過了一分鐘
  assert.equal(ok(login(a, google(a, '1'))).state, 'new');
});

test('驗證碼：只能用一次、會過期、錯 5 次作廢、不寫入試算表', () => {
  const a = create(), email = 'a@example.com', m = mail(a, email), wrong = m.code === '111111' ? '222222' : '111111';
  assert.match(m.code, /^\d{6}$/);
  assert.ok(!JSON.stringify([a.cache, Object.values(a.sheets).map(s => s.data)]).includes(m.code));
  assert.equal(login(a, { ...m, email: 'b@example.com' }).code, 'CODE');
  assert.equal(login(a, { ...m, code: wrong }).code, 'CODE');
  assert.equal(ok(login(a, m)).state, 'new');
  assert.equal(login(a, m).code, 'CODE');
  const again = () => mail(a, email);
  const n = again(), bad = n.code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) assert.equal(login(a, { ...n, code: bad }).code, 'CODE');
  assert.equal(login(a, n).code, 'CODE');
  const o = again(), k = Object.keys(a.cache).find(x => x.startsWith('code_'));
  a.cache[k] = JSON.stringify({ ...JSON.parse(a.cache[k]), exp: Date.now() - 1 });
  assert.equal(login(a, o).code, 'CODE');
});

test('寄驗證碼有次數限制，並保留額度給取消通知', () => {
  const a = create(), send = email => a.raw({ action: 'sendCode', email });
  ok(send('a@example.com'));
  assert.equal(send('A@example.com').code, 'WAIT');
  for (let i = 0; i < 4; i++) { cool(a); ok(send('a@example.com')); }
  cool(a); assert.equal(send('a@example.com').code, 'WAIT');
  for (const bad of ['', 'abc', 'a@b.c,d@e.f']) assert.equal(send(bad).code, 'INPUT');
  a.quota = a.mails.length + 20;
  assert.equal(send('c@example.com').code, 'WAIT');
  a.quota = 1500; a.mailDown = true;
  assert.equal(send('d@example.com').code, 'MAIL');
  a.mailDown = false; ok(send('d@example.com')); // 寄失敗不用等一分鐘
});

test('本人登入後加上其他方式，三種都進同一個帳號', () => {
  const a = create(), d = ok(reg(a, line('U1'), WANG));
  const add = (token, who) => a.raw({ action: 'addLogin', token, ...who });
  assert.equal(add('x.y', google(a, '1')).code, 'LOGIN');
  ok(add(d.token, google(a, '1')));
  assert.equal(add(d.token, google(a, '2')).code, 'USED'); // 已設定過，不能自行更換
  assert.equal(add(d.token, { ...mail(a, 'w@example.com'), code: 'x' }).code, 'CODE');
  const me = ok(add(d.token, mail(a, 'w@example.com'))).me;
  assert.deepEqual(me.logins, { LINE: true, Google: true, Email: 'w@example.com', Phone: '' });
  assert.match(me.notices[0].text, /已加上「Email」登入/);
  for (const who of [line('U1'), google(a, '1'), mail(a, 'w@example.com')]) assert.equal(ok(login(a, who)).me.name, '王示範');
  assert.equal(ok(a.raw({ action: 'me', token: d.token })).me.name, '王示範'); // 原本的登入不受影響
  // 別人已用的帳號不能再加
  const z = ok(reg(a, line('U3'), { role: '宣講員', name: '張示範', phone: '0900000023' }));
  assert.equal(add(z.token, google(a, '1')).code, 'USED');
});

test('用別種方式填同一個人的資料會被擋，並說明先前的登入方式', () => {
  const a = create();
  ok(reg(a, line('U1'), WANG));
  const r = ok(reg(a, google(a, '9'), WANG));
  assert.deepEqual([r.state, r.used, r.via], ['taken', ['LINE'], 'Google']);
  assert.equal(ok(login(a, google(a, '9'))).state, 'new');
});

test('等候核准時不用重新登入；核准後三種身分資料正確；解除綁定全部失效', () => {
  const a = create(), g1 = google(a, '7');
  const bid = ok(login(a, g1)).branches.find(b => b.name === '蓮花分會').id;
  const p = ok(reg(a, g1, { role: '分會會長', name: '陳示範', phone: '0900000011', branchId: bid }));
  assert.equal(p.state, 'pending');
  assert.equal(login(a, { wait: p.wait }).data.state, 'pending');
  assert.equal(login(a, { wait: ok(login(a, line('X'))).ticket }).code, 'LOGIN'); // 用途不符
  assert.equal(a.raw({ action: 'me', token: p.wait }).code, 'LOGIN');
  ok(reg(a, google(a, 'ADM'), { role: '管理員', name: '管理員示範', phone: '0900000099' }));
  a.fresh(g => g.approveAdmin_(g.rows_('登入申請').find(x => x['申請身分'] === '管理員')['申請編號']));
  const ad = ok(login(a, google(a, 'ADM'))), auth = { token: ad.token, roleId: ad.me.roles[0].id };
  const it = ok(a.raw({ action: 'applications', ...auth })).items[0];
  assert.deepEqual(it.via, ['Google']);
  ok(a.raw({ action: 'decide', ...auth, appId: it.id, approve: true, candidateId: it.candidates[0].roleId }));
  const d = ok(login(a, { wait: p.wait }));
  assert.deepEqual(d.me.roles.map(r => r.role).sort(), ['分會會長', '宣講員'].sort());
  const who = ok(a.raw({ action: 'searchPeople', ...auth, search: '陳示範' })).items[0];
  assert.deepEqual(who.logins, ['Google']);
  ok(a.raw({ action: 'unbind', ...auth, personId: who.id }));
  assert.equal(a.raw({ action: 'me', token: d.token }).code, 'LOGIN');
  assert.equal(ok(login(a, g1)).state, 'new');
});

test('舊試算表執行「建立或更新分頁」後補上新欄位，原資料不變', () => {
  const a = create();
  ok(reg(a, line('U1'), WANG));
  ['人員', '登入申請'].forEach(n => { a.sheets[n].data = a.sheets[n].data.map(r => r.slice(0, a.sheets[n].data[0].indexOf('Google編號'))); });
  assert.equal(login(a, line('U1')).code, 'SETUP');
  assert.equal(a.raw({ action: 'sendCode', email: 'a@example.com' }).code, 'SETUP');
  assert.equal(a.mails.length, 0);
  a.g.setup_();
  assert.equal(ok(login(a, line('U1'))).me.name, '王示範');
  assert.equal(ok(login(a, google(a, '1'))).state, 'new');
});
