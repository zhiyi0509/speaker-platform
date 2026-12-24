const test = require('node:test'), assert = require('node:assert/strict'), create = require('./gas-mock');
const ok = r => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const PW = '蓮花lotus88', T = '0900000021';
const signup = (a, phone, password = PW) => a.raw({ action: 'signup', phone, password });
const enter = (a, phone, password = PW) => a.raw({ action: 'login', method: 'Phone', phone, password });
const reg = (a, ticket, x) => a.raw({ action: 'register', ticket, ...x });
const wang = a => ok(reg(a, ok(signup(a, '0900-000-021')).ticket, { role: '宣講員', name: '王示範' }));
function staff(a, name, role, id) { // 直接核准，流程由 login.test.js 測試
  return a.fresh(g => {
    const r = g.rows_('身分').find(x => x['身分'] === role && g.find_('人員', '人員編號', x['人員編號'])['姓名'] === name);
    const p = g.find_('人員', '人員編號', r['人員編號']);
    g.bind_(p, { kind: 'LINE', id }); g.update_('身分', r, { '核准狀態': '已核准' });
    return { token: g.sessionFor_(p), roleId: r['身分編號'], id: p['人員編號'] };
  });
}
function admin(a) {
  return a.fresh(g => {
    g.insert_('登入申請', { '申請編號': 'A0', 'LINE編號': 'ADM', '姓名': '管理員示範', '手機': '0900000099', '申請身分': '管理員', '狀態': '待核准' }); g.approveAdmin_('A0');
    const p = g.find_('人員', 'LINE編號', 'ADM'); return { token: g.sessionFor_(p), roleId: g.rolesOf_(p['人員編號'], '已核准')[0]['身分編號'], id: p['人員編號'] };
  });
}

test('註冊後核對名單直接使用；密碼不以明文保存', () => {
  const a = create(), d = wang(a);
  assert.deepEqual([d.state, d.me.name, d.me.logins.Phone], ['ok', '王示範', T]);
  assert.equal(ok(enter(a, '+886 900 000 021')).me.name, '王示範');
  assert.ok(!JSON.stringify([a.cache, Object.values(a.sheets).map(s => s.data)]).includes('lotus'));
  assert.equal(signup(a, T).code, 'USED');
  assert.equal(a.errors.length, 0);
});

test('註冊時填的手機以帳號為準，不能用別人的手機去核對', () => {
  const a = create(), t = ok(signup(a, '0911111111')).ticket;
  assert.equal(ok(reg(a, t, { role: '宣講員', name: '王示範', phone: T })).state, 'nomatch');
  assert.equal(enter(a, '0911111111').code, 'PASSWORD'); // 沒對上名單，帳號不成立
});

test('太簡單的密碼不能用', () => {
  const a = create();
  for (const p of ['', '1234567', '12345678', '87654321', '11111111', T, '0900-000-021']) assert.equal(signup(a, T, p).code, 'INPUT', p);
  assert.equal(signup(a, '0912', PW).code, 'INPUT');
});

test('連續錯 5 次暫停；錯誤訊息不透露有沒有這個帳號', () => {
  const a = create(); wang(a);
  const x = enter(a, T, 'wrong-pass'), y = enter(a, '0922222222', 'wrong-pass');
  assert.deepEqual([x.code, x.message], [y.code, y.message]);
  ok(enter(a, T)); // 成功後重新計算
  for (let i = 0; i < 5; i++) assert.equal(enter(a, T, 'wrong-pass').code, 'PASSWORD');
  assert.equal(enter(a, T).code, 'LOCKED');
});

test('會長註冊後仍要核准；等候中別人不能搶註冊同一支手機', () => {
  const a = create(), ad = admin(a), s = ok(signup(a, '0900000012')), bid = s.branches.find(b => b.name === '清涼分會').id;
  const other = ok(signup(a, '0900000012', 'another-pass')).ticket; // 兩人同時開始註冊
  assert.equal(ok(reg(a, s.ticket, { role: '分會會長', name: '林示範', branchId: bid })).state, 'pending');
  assert.equal(reg(a, other, { role: '分會會長', name: '林示範', branchId: bid }).code, 'USED');
  assert.equal(signup(a, '0900000012', 'another-pass').code, 'USED');
  assert.equal(ok(enter(a, '0900000012')).state, 'pending');
  const it = ok(a.raw({ action: 'applications', ...ad })).items[0];
  assert.deepEqual(it.via, ['Phone']); assert.ok(!JSON.stringify(it).includes('$'));
  ok(a.raw({ action: 'decide', ...ad, appId: it.id, approve: true, candidateId: it.candidates[0].roleId }));
  assert.equal(ok(enter(a, '0900000012')).me.roles[0].role, '分會會長');
  assert.equal(a.fresh(g => g.rows_('登入申請').some(x => x['密碼雜湊'])), false);
});

test('申請被拒絕後可以再申請；解除綁定後舊密碼失效、可重新註冊', () => {
  const a = create(), ad = admin(a);
  const help = { role: '宣講員', name: '李示範', help: true, assoc: '示範北區協會', district: '北一督導區' };
  const p = ok(reg(a, ok(signup(a, '0933333333')).ticket, help));
  ok(a.raw({ action: 'decide', ...ad, appId: ok(a.raw({ action: 'applications', ...ad })).items[0].id, approve: false }));
  for (const r of [enter(a, '0933333333'), a.raw({ action: 'login', wait: p.wait })]) {
    assert.deepEqual([ok(r).state, r.data.rejected, r.data.phone], ['new', true, '0933333333']);
    assert.equal(ok(reg(a, r.data.ticket, { ...help, help: false })).state, 'nomatch');
  }
  const d = wang(a), id = ok(a.raw({ action: 'searchPeople', ...ad, search: '王示範' })).items[0].id;
  ok(a.raw({ action: 'unbind', ...ad, personId: id }));
  assert.equal(enter(a, T).code, 'PASSWORD');
  assert.equal(a.raw({ action: 'me', token: d.token }).code, 'LOGIN');
  assert.equal(wang(a).state, 'ok');
});

test('重設密碼：臨時密碼只能用來設定新密碼，會過期', () => {
  const a = create(), m = staff(a, '示範法師甲', '輔導法師', 'M'), old = wang(a);
  const id = ok(a.raw({ action: 'searchPeople', ...m, search: '王' })).items[0].id;
  for (let i = 0; i < 5; i++) enter(a, T, 'forgotten!');
  const { password } = ok(a.raw({ action: 'resetPassword', ...m, personId: id }));
  assert.match(password, /^\d{8}$/);
  assert.equal(enter(a, T).code, 'PASSWORD'); // 原密碼失效
  const d = ok(enter(a, T, password)); // 重設後不用等一小時
  assert.deepEqual([d.state, d.token, d.me], ['password', undefined, undefined]);
  assert.equal(a.raw({ action: 'me', token: d.ticket }).code, 'LOGIN');
  const set = password => a.raw({ action: 'setPassword', ticket: d.ticket, password });
  assert.equal(set(password).code, 'INPUT');
  const n = ok(set('new-lotus-99'));
  assert.equal(n.me.name, '王示範');
  assert.equal(set('new-lotus-00').code, 'LOGIN'); // 只能設定一次
  assert.equal(a.raw({ action: 'me', token: old.token }).code, 'LOGIN'); // 舊裝置登出
  assert.equal(ok(enter(a, T, 'new-lotus-99')).state, 'ok');
  assert.ok(n.me.notices.some(x => /示範法師甲（輔導法師）已幫您重設/.test(x.text)));
  const again = ok(a.raw({ action: 'resetPassword', ...m, personId: id })).password;
  a.fresh(g => { const p = g.find_('人員', '人員編號', id); g.update_('人員', p, { '密碼雜湊': p['密碼雜湊'].replace(/^tmp\$\d+/, 'tmp$1') }); });
  assert.match(enter(a, T, again).message, /過期/);
});

test('法師只能重設自己區的宣講員和會長，不能藉此進入權限更大的帳號', () => {
  const a = create(), ad = admin(a), n = staff(a, '示範法師甲', '輔導法師', 'M1'), mid = staff(a, '示範法師乙', '輔導法師', 'M2'), w = wang(a);
  const id = a.fresh(g => g.find_('人員', '帳號手機', T)['人員編號']), go = (who, personId = id) => a.raw({ action: 'resetPassword', ...who, personId }).code;
  assert.equal(go(mid), 'FORBIDDEN');
  assert.equal(go({ token: w.token, roleId: w.me.roles[0].id }), 'FORBIDDEN');
  const extra = r => a.fresh(g => g.insert_('身分', { '身分編號': 'X', '人員編號': id, '核准狀態': '已核准', ...r }));
  const drop = () => a.fresh(g => g.update_('身分', g.find_('身分', '身分編號', 'X'), { '身分編號': 'gone', '人員編號': 'gone' }));
  for (const r of [{ '身分': '管理員' }, { '身分': '輔導法師', '區協會': '示範北區協會' }, { '身分': '輔導法師', '區協會': '示範北區協會', '核准狀態': '待核准' }, { '身分': '宣講員', '區協會': '示範中區協會', '督導區': '中一督導區' }]) {
    extra(r); assert.equal(go(n), 'FORBIDDEN', JSON.stringify(r)); drop();
  }
  assert.equal(go(n), undefined);
  assert.equal(go(n, ad.id), 'FORBIDDEN'); // 沒有平台帳號的人不能重設
  assert.equal(go(ad), undefined);
});

test('本人可加上平台帳號、可更改密碼', () => {
  const a = create(), login = ok(a.raw({ action: 'login', idToken: 'fake:U1' })), d = ok(reg(a, login.ticket, { role: '宣講員', name: '王示範', phone: T }));
  const add = (phone, password = PW) => a.raw({ action: 'addLogin', token: d.token, method: 'Phone', phone, password });
  assert.equal(add('0944444444').code, 'INPUT'); // 只能用名單上的手機
  assert.deepEqual(ok(add(T)).me.logins, { LINE: true, Google: false, Email: '', Phone: T });
  const change = (old, password) => a.raw({ action: 'setPassword', token: d.token, old, password });
  assert.equal(change('wrong-pass', 'new-lotus-99').code, 'PASSWORD');
  const n = ok(change(PW, 'new-lotus-99'));
  assert.equal(a.raw({ action: 'me', token: d.token }).code, 'LOGIN');
  assert.equal(ok(a.raw({ action: 'me', token: n.token })).me.name, '王示範');
  assert.equal(ok(a.raw({ action: 'login', idToken: 'fake:U1' })).state, 'ok');
  assert.deepEqual(ok(a.raw({ action: 'options' })), { google: 'g.apps.googleusercontent.com', phone: true });
});
