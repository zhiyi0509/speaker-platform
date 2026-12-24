const test = require('node:test'), assert = require('node:assert/strict'), create = require('./gas-mock');
const ok = r => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const N = '示範北區協會', ONE = '北一督導區', TWO = '北二督導區';
const login = (a, u) => ok(a.raw({ action: 'login', idToken: 'fake:' + u }));
function setup() {
  const a = create();
  a.admin = a.fresh(g => {
    g.insert_('登入申請', { '申請編號': 'A0', 'LINE編號': 'ADM', '姓名': '管理員示範', '手機': '0900000099', '申請身分': '管理員', '狀態': '待核准' }); g.approveAdmin_('A0');
    g.insertMany_('分會', [{ '分會編號': 'B3', '區協會': N, '督導區': '北三督導區', '分會': '虛構分會' }]);
    const p = g.find_('人員', 'LINE編號', 'ADM'); return { token: g.sessionFor_(p), roleId: g.rolesOf_(p['人員編號'], '已核准')[0]['身分編號'] };
  });
  a.reg = x => a.raw({ action: 'register', ticket: login(a, 'M').ticket, role: '輔導法師', name: '示範法師甲', phone: '0900000001', assoc: N, ...x });
  a.approve = () => { const it = ok(a.raw({ action: 'applications', ...a.admin })).items[0]; ok(a.raw({ action: 'decide', ...a.admin, appId: it.id, approve: true, candidateId: it.candidates[0].roleId })); return it; };
  a.me = () => { const d = login(a, 'M'); return { d, cred: { token: d.token, roleId: d.me.roles[0].id } }; };
  a.seen = c => [...new Set(ok(a.raw({ action: 'sessions', ...c })).items.map(s => s.district))].sort();
  return a;
}

test('法師註冊時可勾選多個督導區，核准後用一個身分看到全部', () => {
  const a = setup();
  assert.equal(a.reg({ districts: [] }).code, 'INPUT');
  assert.equal(a.reg({ districts: [ONE, '中一督導區'] }).code, 'INPUT'); // 別的區協會
  assert.equal(ok(a.reg({ districts: [ONE, TWO] })).state, 'pending');
  assert.match(a.approve().grant, /北一督導區、北二督導區/);
  const { d, cred } = a.me();
  assert.deepEqual(d.me.roles.map(r => r.scope), [[ONE, TWO].join('、')]);
  assert.deepEqual(a.seen(cred), [ONE, TWO].sort());
  assert.deepEqual([...new Set(ok(a.raw({ action: 'uploadStart', ...cred })).branches.map(b => b.district))].sort(), [ONE, TWO].sort()); // 沒勾的北三看不到
});

test('只勾一個、或勾整個區協會', () => {
  const a = setup(); ok(a.reg({ districts: [TWO] })); a.approve();
  assert.deepEqual(a.seen(a.me().cred), [TWO]);
  const b = setup(); ok(b.reg({ districts: [], whole: true })); b.approve();
  assert.equal(ok(b.raw({ action: 'uploadStart', ...b.me().cred })).branches.length, 3);
});

test('登入後可申請調整，管理員核准前不變', () => {
  const a = setup(); ok(a.reg({ districts: [ONE] })); a.approve();
  const { cred } = a.me(), ask = x => a.raw({ action: 'askArea', ...cred, ...x });
  assert.equal(ok(ask({ districts: [ONE] })).same, true);
  assert.equal(ask({ districts: ['中一督導區'] }).code, 'INPUT');
  assert.equal(ask({ districts: [] }).code, 'INPUT');
  ok(ask({ whole: true })); ok(ask({ districts: [ONE, TWO] }));
  assert.equal(ok(a.raw({ action: 'applications', ...a.admin })).items.length, 1); // 只留最新一筆
  assert.deepEqual(a.seen(cred), [ONE]);
  const m = ok(a.raw({ action: 'myArea', ...cred }));
  assert.match(m.asked, /北一督導區、北二督導區/);
  assert.deepEqual(m.all.map(d => d.mine), [ONE, TWO, '北三督導區'].sort().map(d => d === ONE));
  assert.equal(a.raw({ action: 'decide', ...cred, appId: 'x', approve: true }).code, 'FORBIDDEN');
  a.approve();
  assert.deepEqual(a.seen(cred), [ONE, TWO].sort());
  assert.ok(ok(a.raw({ action: 'me', ...cred })).me.notices.some(n => /區域已更新/.test(n.text)));
  assert.equal(a.raw({ action: 'myArea', ...a.admin }).code, 'FORBIDDEN');
});

test('名單匯入：同一位法師多列會合併，也可寫在同一格', () => {
  const a = setup();
  a.fresh(g => {
    const row = d => ({ '身分': '輔導法師', '姓名': '示範法師丙', '手機': '0900000003', '區協會': N, '督導區': d });
    g.insertMany_('名單匯入', [row(ONE), row(TWO), { ...row(ONE + '，' + TWO), '姓名': '示範法師丁', '手機': '0900000004' }]);
    g.importRoster_();
    const live = n => { const p = g.rows_('人員').find(x => x['姓名'] === n); return g.rows_('身分').filter(r => r['人員編號'] === p['人員編號'] && g.live_(r)).map(r => r['督導區']); };
    assert.deepEqual([...live('示範法師丙')], [ONE + '、' + TWO]);
    assert.deepEqual([...live('示範法師丁')], [ONE + '、' + TWO]);
    g.setup_(); assert.deepEqual([...live('示範法師丙')], [ONE + '、' + TWO]);
  });
});

test('手機多打一個 0、法師姓名加上「釋」和「法師」也能對上', () => {
  const a = setup(), n = a.g.normPhone_;
  for (const p of ['+8860912345678', '+886912345678', '886-0912-345-678', '00886912345678', '0912345678', '912345678']) assert.equal(n(p), '0912345678', p);
  assert.deepEqual([n('+886 2 1234 5678'), n('02-1234-5678'), n('8612345678901')], ['0212345678', '0212345678', '8612345678901']);
  a.fresh(g => { g.insert_('名單匯入', { '身分': '輔導法師', '姓名': '測安法師', '手機': '0900000005', '區協會': N }); g.importRoster_(); });
  assert.equal(ok(a.reg({ name: '釋測安法師', phone: '+8860900000005', whole: true, districts: [] })).state, 'pending');
  assert.equal(ok(a.raw({ action: 'register', ticket: login(a, 'Z').ticket, role: '宣講員', name: '釋王示範', phone: '0900000021' })).state, 'nomatch'); // 只有法師適用
});
