const test = require('node:test'), assert = require('node:assert/strict'), create = require('./gas-mock');

const ok = r => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const login = (a, u) => ok(a.raw({ action: 'login', idToken: 'fake:' + u }));
const reg = (a, u, x) => a.raw({ action: 'register', ticket: login(a, u).ticket, ...x });
const roleOf = (d, name) => d.me.roles.find(r => r.role === name).id;
const WANG = { role: '宣講員', name: '王示範', phone: '0900-000-021' };

function admin(a) {
  assert.equal(ok(reg(a, 'ADM', { role: '管理員', name: '管理員示範', phone: '0900000099' })).state, 'pending');
  a.fresh(g => g.approveAdmin_(g.rows_('登入申請').find(x => x['申請身分'] === '管理員')['申請編號']));
  const d = login(a, 'ADM');
  return { token: d.token, roleId: roleOf(d, '管理員') };
}
function master(a, ad, user, name, phone, area) {
  assert.equal(ok(reg(a, user, { role: '輔導法師', name, phone, ...area })).state, 'pending');
  const it = ok(a.raw({ action: 'applications', ...ad })).items.find(i => i.name === name);
  ok(a.raw({ action: 'decide', ...ad, appId: it.id, approve: true, candidateId: it.candidates[0].roleId }));
  const d = login(a, user);
  return { token: d.token, roleId: roleOf(d, '輔導法師') };
}
const north = (a, ad) => master(a, ad, 'M1', '示範法師甲', '0900000001', { assoc: '示範北區協會' });
const mid = (a, ad) => master(a, ad, 'M2', '示範法師乙', '0900000002', { assoc: '示範中區協會', district: '中一督導區' });

test('宣講員姓名手機相符直接登入，之後不用再填', () => {
  const a = create();
  for (const phone of ['0900-000-021']) assert.equal(ok(reg(a, 'U1', { ...WANG, phone, name: ' 王 示範 ' })).state, 'ok');
  assert.equal(login(a, 'U1').state, 'ok');
  assert.equal(a.errors.length, 0);
});

test('手機格式統一', () => {
  const { g } = create();
  for (const p of ['0912-345-678', '912345678', '+886 912 345 678', '０９１２３４５６７８']) assert.equal(g.normPhone_(p), '0912345678');
});

test('假的 LINE 憑證與不同頻道的憑證都不能登入', () => {
  const a = create();
  assert.equal(a.raw({ action: 'login', idToken: 'bad' }).code, 'LINE');
  a.aud = '999';
  assert.equal(a.raw({ action: 'login', idToken: 'fake:U1' }).code, 'LINE');
});

test('竄改、過期、用途不符的憑證都無效', () => {
  const a = create(), d = ok(reg(a, 'U1', WANG)), [b, s] = d.token.split('.');
  const p = JSON.parse(Buffer.from(b, 'base64url')); p.p = 'other';
  const forged = Buffer.from(JSON.stringify(p)).toString('base64url') + '.' + s;
  const old = a.g.issue_({ k: 'session', p: p.p, v: '1' }, -10);
  for (const token of [forged, old, login(a, 'U9').ticket, '', 'x.y', b]) assert.equal(a.raw({ action: 'me', token }).code, 'LOGIN');
});

test('填錯 5 次暫停，但仍可請法師協助', () => {
  const a = create(), bad = { ...WANG, phone: '0911111111' };
  for (let i = 0; i < 5; i++) assert.equal(ok(reg(a, 'U1', bad)).state, 'nomatch');
  assert.equal(reg(a, 'U1', WANG).code, 'LOCKED');
  assert.equal(ok(reg(a, 'U1', { ...bad, help: true, assoc: '示範北區協會', district: '北一督導區' })).state, 'pending');
});

test('一筆名單只能綁一個 LINE，並通知管理員', () => {
  const a = create(), ad = admin(a);
  ok(reg(a, 'U1', WANG));
  assert.equal(ok(reg(a, 'U2', WANG)).state, 'taken');
  assert.equal(ok(a.raw({ action: 'me', ...ad })).me.notices.length, 1);
});

test('會長與法師不能只靠姓名手機進入', () => {
  const a = create();
  const b = login(a, 'C1').branches.find(x => x.name === '蓮花分會');
  assert.equal(ok(reg(a, 'C1', { role: '分會會長', name: '陳示範', phone: '0900000011', branchId: b.id })).state, 'pending');
  assert.equal(login(a, 'C1').state, 'pending');
  // 用宣講員身分進入，也不會拿到會長權限
  const d = ok(reg(a, 'C2', { role: '宣講員', name: '陳示範', phone: '0900000011' }));
  assert.deepEqual(d.me.roles.map(r => r.role), ['宣講員']);
  assert.equal(a.raw({ action: 'sessions', token: d.token, roleId: d.me.waiting[0].id }).code, 'FORBIDDEN');
});

test('法師只能處理自己區的申請，也不能核准法師', () => {
  const a = create(), ad = admin(a), n = north(a, ad), m = mid(a, ad);
  ok(reg(a, 'U1', { role: '宣講員', name: '李示範', phone: '0900000022', help: true, assoc: '示範北區協會', district: '北一督導區' }));
  assert.equal(ok(a.raw({ action: 'applications', ...m })).items.length, 0);
  const it = ok(a.raw({ action: 'applications', ...n })).items[0];
  const go = { action: 'decide', appId: it.id, approve: true, candidateId: it.candidates[0].roleId };
  assert.equal(a.raw({ ...go, ...m }).code, 'FORBIDDEN');
  assert.equal(a.raw({ ...go, ...n, candidateId: 'x' }).code, 'INPUT');
  ok(a.raw({ ...go, ...n }));
  assert.equal(login(a, 'U1').state, 'ok');
  assert.equal(a.raw({ ...go, ...n }).code, 'DONE');
  a.fresh(g => g.insert_('登入申請', { '申請編號': 'AX', 'LINE編號': 'Z', '姓名': '某', '申請身分': '輔導法師', '區協會': '示範北區協會', '狀態': '待核准' }));
  assert.equal(a.raw({ action: 'decide', ...n, appId: 'AX', approve: true }).code, 'FORBIDDEN');
});

test('多重身分：宣講員登入後申請會長，核准後可切換', () => {
  const a = create(), ad = admin(a), n = north(a, ad);
  const d = ok(reg(a, 'C1', { role: '宣講員', name: '陳示範', phone: '0900000011' }));
  ok(a.raw({ action: 'askRole', token: d.token, askId: d.me.waiting[0].id }));
  const it = ok(a.raw({ action: 'applications', ...n })).items[0];
  ok(a.raw({ action: 'decide', ...n, appId: it.id, approve: true, candidateId: it.candidates[0].roleId }));
  const me = ok(a.raw({ action: 'me', token: d.token })).me;
  assert.deepEqual(me.roles.map(r => r.role).sort(), ['分會會長', '宣講員'].sort());
  const s = ok(a.raw({ action: 'sessions', token: d.token, roleId: me.roles.find(r => r.role === '分會會長').id })).items;
  assert.ok(s.length && s.every(x => x.branch === '蓮花分會'));
});

test('場次依身分限制，未認領前不送出會長資料', () => {
  const a = create(), ad = admin(a), m = mid(a, ad), n = north(a, ad), d = ok(reg(a, 'U1', WANG));
  assert.deepEqual(ok(a.raw({ action: 'sessions', ...m })).items.map(x => x.branch), ['菩提分會']);
  assert.equal(ok(a.raw({ action: 'sessions', ...n })).items.length, 3);
  const mine = ok(a.raw({ action: 'sessions', token: d.token, roleId: roleOf(d, '宣講員') })).items;
  assert.equal(mine.length, 4);
  mine.forEach(x => assert.equal('chairPhone' in x, x.mine));
  const z = ok(reg(a, 'U3', { role: '宣講員', name: '張示範', phone: '0900000023' }));
  assert.equal(ok(a.raw({ action: 'sessions', token: z.token, roleId: roleOf(z, '宣講員') })).items.length, 3);
  assert.equal(a.raw({ action: 'sessions', token: z.token, roleId: n.roleId }).code, 'FORBIDDEN');
});

test('解除綁定與停用立即生效；只有管理員能查名單', () => {
  const a = create(), ad = admin(a), n = north(a, ad), d = ok(reg(a, 'U1', WANG));
  assert.equal(a.raw({ action: 'searchPeople', ...d, roleId: d.me.roles[0].id, search: '王' }).code, 'FORBIDDEN');
  // 法師只查得到自己區的人，也不能解除綁定
  assert.deepEqual(ok(a.raw({ action: 'searchPeople', ...n, search: '示範' })).items.map(p => p.name).sort(), ['李示範', '林示範', '王示範', '陳示範'].sort());
  assert.equal(a.raw({ action: 'unbind', ...n, personId: ok(a.raw({ action: 'searchPeople', ...n, search: '王' })).items[0].id }).code, 'FORBIDDEN');
  const p = ok(a.raw({ action: 'searchPeople', ...ad, search: '王示範' })).items[0];
  ok(a.raw({ action: 'unbind', ...ad, personId: p.id }));
  assert.equal(a.raw({ action: 'me', token: d.token }).code, 'LOGIN');
  const again = ok(reg(a, 'U2', WANG));
  a.fresh(g => g.update_('人員', g.find_('人員', '人員編號', p.id), { '啟用': '否' }));
  assert.equal(a.raw({ action: 'me', token: again.token }).code, 'DISABLED');
  const mp = ok(a.raw({ action: 'searchPeople', ...ad, search: '示範法師甲' })).items[0];
  ok(a.raw({ action: 'unbind', ...ad, personId: mp.id }));
  assert.equal(a.raw({ action: 'sessions', ...n }).code, 'LOGIN');
  a.fresh(g => assert.ok(g.rows_('身分').filter(r => r['人員編號'] === mp.id).every(r => r['核准狀態'] === '待核准')));
});

test('輸入公式會被當成文字；匯入可重複執行；兩千筆可匯入', () => {
  const a = create();
  ok(reg(a, 'U1', { role: '宣講員', name: '=IMPORTXML("x")', phone: '0911111111', help: true, assoc: '示範北區協會', district: '北一督導區' }));
  a.fresh(g => {
    assert.equal(g.rows_('登入申請')[0]['姓名'], '=IMPORTXML("x")');
    const before = g.rows_('人員').length;
    assert.equal(g.importRoster_().done, 0);
    g.insertMany_('名單匯入', Array.from({ length: 2200 }, (_, i) => ({ '身分': '宣講員', '姓名': '測' + i, '手機': '09' + String(10000000 + i), '區協會': 'A', '督導區': 'B' })));
    g.insert_('名單匯入', { '身分': '會長', '姓名': '錯' });
    const r = g.importRoster_();
    assert.deepEqual([r.done, r.bad, g.rows_('人員').length], [2200, 1, before + 2200]);
  });
});

test('dist/Code.gs 與來源一致', () => {
  const fs = require('fs'), path = require('path');
  assert.equal(fs.readFileSync(path.join(__dirname, '../dist/Code.gs'), 'utf8'), require('./build').build());
  assert.equal(fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8'), require('./build').index(), '請執行 node tests/build.js');
});
