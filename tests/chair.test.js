const test = require('node:test'), assert = require('node:assert/strict'), { setup, ok } = require('./helpers');
const imp = (a, ...rows) => a.fresh(g => {
  g.insertMany_('名單匯入', rows.map(([n, p]) => ({ '身分': '分會會長', '姓名': n, '手機': p, '區協會': '示範北區協會', '督導區': '北一督導區', '分會': '蓮花分會' })));
  const r = g.importRoster_();
  return { ...r, notes: g.rows_('名單匯入').slice(-rows.length).map(x => x['匯入結果']) };
});
const lotus = u => u.list().filter(s => s.branch === '蓮花分會');

test('換會長：未來場次更新並通知，過去場次保留，原會長失去權限', () => {
  const a = setup();
  a.fresh(g => g.insert_('場次', { '場次編號': 'OLD', '分會編號': a.branch('蓮花分會'), '日期': a.day(-5), '時間': '19:00', '地點': 'x', '會長姓名': '陳示範', '會長電話': '0900000011', '認領人編號': a.wang.id }));
  assert.match(imp(a, ['新會長', '0900-000-555']).notes[0], /已取代原會長 陳示範/);
  for (const s of lotus(a.north)) assert.equal(s.chairPhone, s.id === 'OLD' ? '0900000011' : '0900000555');
  const mine = lotus(a.wang).find(s => s.mine && s.id !== 'OLD');
  assert.ok(mine.updatedAt && mine.chair === '新會長');
  assert.equal(a.wang.notes().filter(t => /會長聯絡資料已更新/.test(t)).length, 1);
  assert.doesNotMatch(a.wang.notes()[0], /09\d{8}/);
  assert.equal(a.chair.call('sessions').code, 'FORBIDDEN');
  // 卸任者不能再用會長身分申請；宣講員身分不受影響
  a.fresh(g => {
    assert.equal(g.matchPerson_('陳示範', '0900000011', '分會會長'), null);
    assert.ok(g.matchPerson_('陳示範', '0900000011', '宣講員'));
    assert.equal(g.matchPerson_('新會長', '0900000555', '分會會長')['姓名'], '新會長');
  });
  // 原會長回任要重新核准
  imp(a, ['陳示範', '0900000011']);
  assert.equal(a.chair.call('sessions').code, 'FORBIDDEN');
  assert.ok(ok(a.chair.call('me')).me.waiting.some(r => r.role === '分會會長'));
  assert.equal(lotus(a.north).find(s => s.id !== 'OLD').chair, '陳示範');
});

test('會長換手機：同一人更新號碼，權限與綁定不變', () => {
  const a = setup(), n = a.fresh(g => g.rows_('人員').length);
  assert.match(imp(a, ['陳示範', '0900000777']).notes[0], /已更新會長手機/);
  assert.equal(a.fresh(g => g.rows_('人員').length), n);
  assert.ok(a.chair.list().every(s => s.chairPhone === '0900000777'));
});

test('同次匯入兩位會長要求修正；直接改人員分頁也立即反映；上傳帶入新會長', () => {
  const a = setup(), r = imp(a, ['甲會長', '0900000661'], ['乙會長', '0900000662']);
  assert.deepEqual([r.done, r.bad], [1, 1]);
  assert.match(r.notes[1], /兩位會長/);
  a.fresh(g => g.update_('人員', g.rows_('人員').find(p => p['姓名'] === '甲會長'), { '手機': '0900000663' }));
  assert.ok(lotus(a.north).every(s => s.chairPhone === '0900000663'));
  const row = { branchId: a.branch('蓮花分會'), date: a.day(40), time: '08:00', place: 'x' };
  assert.equal(ok(a.north.call('checkUpload', { rows: [row] })).items[0].chair, '甲會長');
  ok(a.north.call('publish', { rows: [row] }));
  assert.equal(a.fresh(g => g.rows_('場次').pop()['會長電話']), '0900000663');
});
