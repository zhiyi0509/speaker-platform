const test = require('node:test'), assert = require('node:assert/strict'), create = require('./gas-mock');
const ok = r => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };

// 直接在模擬試算表綁定並核准，登入流程由 login.test.js 測試
function setup() {
  const a = create();
  a.who = (name, role) => a.fresh(g => {
    const r = g.rows_('身分').find(x => x['身分'] === role && g.find_('人員', '人員編號', x['人員編號'])['姓名'] === name);
    const p = g.find_('人員', '人員編號', r['人員編號']);
    if (!p['LINE編號']) g.bind_(p, 'L' + p['人員編號']);
    g.update_('身分', r, { '核准狀態': '已核准' });
    const cred = { token: g.sessionFor_(p), roleId: r['身分編號'] };
    const call = (action, x) => a.raw({ action, ...cred, ...x });
    return { id: p['人員編號'], call, list: () => ok(call('sessions')).items, notes: () => ok(call('me')).me.notices.map(n => n.text) };
  });
  a.day = n => a.g.Utilities.formatDate(new Date(Date.now() + n * 864e5), '', 'yyyy-MM-dd');
  a.branch = n => a.fresh(g => g.rows_('分會').find(b => b['分會'] === n)['分會編號']);
  a.wang = a.who('王示範', '宣講員'); a.zhang = a.who('張示範', '宣講員'); a.li = a.who('李示範', '宣講員');
  a.north = a.who('示範法師甲', '輔導法師'); a.mid = a.who('示範法師乙', '輔導法師'); a.chair = a.who('陳示範', '分會會長');
  return a;
}
const row = (a, x) => ({ branchId: a.branch('蓮花分會'), date: a.day(30), time: '19:00', place: '講堂', ...x });
const free = (u, b) => u.list().find(s => s.branch === b && !s.claimed);

test('認領：只有一位成功，認領後才看得到會長電話，會長收到通知', () => {
  const a = setup(), s = free(a.wang, '蓮花分會');
  assert.equal('chairPhone' in s, false);
  ok(a.wang.call('claim', { id: s.id }));
  assert.equal(a.li.call('claim', { id: s.id }).code, 'TAKEN');
  assert.equal(a.wang.call('claim', { id: s.id }).code, 'DONE');
  assert.equal(a.wang.list().find(x => x.id === s.id).chairPhone, '0900000011');
  assert.equal(a.li.list().some(x => x.id === s.id), false);
  assert.match(a.chair.notes()[0], /王示範 已認領/);
  assert.equal(a.north.call('claim', { id: free(a.li, '清涼分會').id }).code, 'FORBIDDEN');
});

test('取消：第 7 天可以、第 6 天不行；重新開放並通知、寄信', () => {
  const a = setup();
  ok(a.north.call('saveEmail', { email: 'master@example.com' }));
  assert.equal(a.north.call('saveEmail', { email: 'a@b.c,d@e.f' }).code, 'INPUT');
  ok(a.north.call('publish', { rows: [row(a, { date: a.day(7), time: '09:00' }), row(a, { date: a.day(6), time: '09:00' })] }));
  const at = n => a.wang.list().find(s => s.date === a.day(n) && s.time === '09:00');
  ok(a.wang.call('claim', { id: at(7).id })); ok(a.wang.call('claim', { id: at(6).id }));
  assert.deepEqual([at(7).canCancel, at(6).canCancel], [true, false]);
  assert.equal(a.wang.call('cancel', { id: at(6).id }).code, 'LATE');
  assert.equal(a.li.call('cancel', { id: at(7).id }).code, 'FORBIDDEN');
  assert.equal(ok(a.wang.call('cancel', { id: at(7).id, reason: '=身體不適' })).mailed, 1);
  assert.equal(a.mails[0].to, 'master@example.com');
  assert.doesNotMatch(a.mails[0].body, /09\d{8}/);
  assert.match(a.li.notes()[0], /重新開放/);
  assert.equal(a.zhang.notes().length, 0); // 其他區協會不通知
  ok(a.li.call('claim', { id: at(7).id }));
  assert.equal(a.li.notes().some(t => /重新開放/.test(t)), false); // 有人認領後不再顯示
  assert.equal(a.fresh(g => g.rows_('取消紀錄').length), 1);
});

test('法師取消與改派只限自己區，且只能指派區內宣講員', () => {
  const a = setup(), s = a.wang.list().find(x => x.mine);
  assert.equal(a.mid.call('cancel', { id: s.id }).code, 'FORBIDDEN');
  assert.equal(a.north.call('assign', { id: s.id, personId: a.zhang.id }).code, 'INPUT');
  assert.equal(ok(a.north.call('findSpeakers', { search: '張' })).items.length, 0);
  const li = ok(a.north.call('findSpeakers', { search: '李' })).items[0];
  ok(a.north.call('assign', { id: s.id, personId: li.id }));
  assert.ok(a.li.list().find(x => x.id === s.id).mine);
  assert.match(a.wang.notes()[0], /改派/);
  ok(a.north.call('cancel', { id: s.id }));
  assert.match(a.li.notes().join(), /法師已取消/);
  for (const act of ['assign', 'editSession', 'removeSession', 'publish', 'findSpeakers']) assert.equal(a.wang.call(act, { id: s.id }).code, 'FORBIDDEN');
  for (const act of ['cancel', 'assign']) assert.equal(a.chair.call(act, { id: s.id }).code, 'FORBIDDEN');
});

test('聯合宣講整組一起認領、取消；同時間不能重複認領', () => {
  const a = setup(), q = { branchId: a.branch('清涼分會') };
  ok(a.north.call('publish', { rows: [row(a, { joint: '甲' }), row(a, { ...q, joint: '甲' }), row(a, { ...q, time: '10:00' })] }));
  const j = a.wang.list().filter(s => s.joint);
  assert.deepEqual([j.length, j[0].jointNames.length], [2, 2]);
  ok(a.wang.call('claim', { id: j[0].id }));
  assert.ok(a.wang.list().filter(s => s.joint).every(s => s.mine));
  a.fresh(g => g.insert_('場次', { '場次編號': 'SX', '分會編號': a.branch('菩提分會'), '日期': a.day(30), '時間': '19:00', '地點': 'x' }));
  assert.equal(a.wang.call('claim', { id: 'SX' }).code, 'CLASH');
  ok(a.wang.call('cancel', { id: j[1].id }));
  assert.ok(a.li.list().filter(s => s.joint).every(s => !s.claimed));
});

test('上傳檢查：區域、日期、重複、聯合規則；有錯就整批不發布', () => {
  const a = setup();
  const chk = rows => ok(a.north.call('checkUpload', { rows, month: '2099-01' })).items;
  assert.match(chk([row(a, { branchId: a.branch('菩提分會') })])[0].errors[0], /沒有這個分會/);
  assert.match(chk([{ branch: '蓮花分會', date: '1/5', time: '', place: 'x' }])[0].errors[0], /時間/);
  assert.match(chk([row(a, { date: '2020-01-01' })])[0].errors[0], /過了/);
  assert.match(chk([row(a, { joint: 'A' })])[0].errors[0], /兩個分會/);
  assert.equal(chk([row(a), row(a)])[1].dup, true);
  const bad = ok(a.north.call('publish', { rows: [row(a), row(a, { place: '' })] }));
  assert.equal(bad.published, 0);
  assert.equal(ok(a.north.call('publish', { rows: [row(a)] })).published, 1);
  assert.deepEqual(ok(a.north.call('publish', { rows: [row(a)] })), { published: 0, skipped: 1 });
  assert.equal(a.north.call('publish', { rows: Array(301).fill(row(a)) }).code, 'INPUT');
});

test('日期與時間格式', () => {
  const { g } = create();
  for (const d of ['2027/1/5', '2027-01-05', '116/1/5', '116年1月5日', '1/5', '46392', '2027/1/5（二）']) assert.equal(g.normDate_(d, '2027-01'), '2027-01-05', d);
  for (const d of ['2027/2/30', '', 'abc', '13/5']) assert.equal(g.normDate_(d, '2027-01'), '', d);
  for (const [t, w] of [['19:00', '19:00'], ['下午7:00', '19:00'], ['7:30 PM', '19:30'], ['0.791666666666667', '19:00'], ['１９：００', '19:00'], ['中午12:00', '12:00'], ['25:00', ''], ['七點', '']]) assert.equal(g.normTime_(t), w, t);
});

test('沿用上月依第幾個星期幾推算；沒有第五個時要求補日期', () => {
  const a = setup();
  a.fresh(g => ['2098-12-05', '2098-12-31'].forEach((d, i) => g.insert_('場次', { '場次編號': 'O' + i, '分會編號': a.branch('蓮花分會'), '日期': d, '時間': '19:00', '地點': 'x' })));
  const it = ok(a.north.call('copyMonth', { month: '2099-01' })).items;
  assert.equal(new Date('2098-12-05').getUTCDay(), new Date(it[0].date).getUTCDay());
  assert.equal(it[0].date, '2099-01-02');
  const w5 = new Date('2098-12-31').getUTCDay();
  assert.equal(it[1].date, [28, 29, 30, 31].map(d => '2099-01-' + d).slice(1).find(d => new Date(d).getUTCDay() === w5) || '');
  assert.equal(a.mid.call('copyMonth', { month: '2099-01' }).code, 'INPUT');
});

test('修改已認領場次會標示並通知；未到開放時間看不到也不能認領；撤下', () => {
  const a = setup(), s = a.wang.list().find(x => x.mine);
  ok(a.north.call('editSession', { id: s.id, date: a.day(12), time: '20:00', place: '新地點' }));
  const n = a.wang.list().find(x => x.id === s.id);
  assert.ok(n.updatedAt && n.place === '新地點');
  assert.match(a.wang.notes()[0], /已更新/);
  assert.equal(a.north.call('removeSession', { id: s.id }).code, 'INPUT');
  ok(a.north.call('publish', { rows: [row(a)], openAt: a.day(3) + 'T09:00' }));
  const f = a.north.list().find(x => x.openAt);
  assert.equal(a.wang.list().some(x => x.id === f.id), false);
  assert.equal(a.wang.call('claim', { id: f.id }).code, 'GONE');
  ok(a.north.call('removeSession', { id: f.id }));
  assert.equal(a.north.list().some(x => x.id === f.id), false);
});

test('舊試算表更新後補上新欄位，資料不動', () => {
  const a = create(), sh = a.sheets['場次'];
  sh.data = sh.data.map(r => r.slice(0, 12));
  const before = JSON.stringify(sh.data.slice(1));
  assert.throws(() => a.fresh(g => g.rows_('場次')), /缺少欄位/);
  a.g.setup_();
  assert.equal(a.fresh(g => g.rows_('場次').length), 4);
  assert.equal(JSON.stringify(sh.data.slice(1)), before);
});
