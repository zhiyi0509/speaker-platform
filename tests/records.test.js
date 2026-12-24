const test = require('node:test'), assert = require('node:assert/strict'), { setup, ok } = require('./helpers');

// 建立已經開始的場次（昨天）
function past(a, who, branches = ['蓮花分會'], days = -1) {
  const ids = branches.map((_, i) => 'P' + days + i);
  a.fresh(g => branches.forEach((b, i) => g.insert_('場次', { '場次編號': ids[i], '聯合場次編號': branches.length > 1 ? 'J' + days : '', '分會編號': g.rows_('分會').find(x => x['分會'] === b)['分會編號'], '日期': a.day(days), '時間': '19:00', '地點': 'x', '認領人編號': who.id })));
  return ids;
}
const seen = (u, id) => u.list().find(s => s.id === id);

test('紀錄：本人、宣講開始後才能填；可修改；次數不重複計算', () => {
  const a = setup(), [id] = past(a, a.wang), future = a.wang.list().find(s => s.mine && !s.started);
  const rec = (u, x) => u.call('saveRecord', { id, title: '如何預防失智', audience: '35', ...x });
  assert.equal(rec(a.wang, { id: future.id }).code, 'EARLY');
  assert.equal(rec(a.li).code, 'FORBIDDEN');
  assert.equal(rec(a.north).code, 'FORBIDDEN');
  for (const audience of ['', '-1', '3.5', '很多', undefined]) assert.equal(rec(a.wang, { audience }).code, 'INPUT');
  assert.equal(rec(a.wang, { title: ' ' }).code, 'INPUT');
  assert.equal(ok(a.wang.call('me')).me.unfilled, 1);
  ok(rec(a.wang)); ok(rec(a.wang, { audience: '４０' }));
  assert.equal(ok(a.wang.call('me')).me.unfilled, 0);
  const c = ok(a.wang.call('counts')).items;
  assert.deepEqual([c.length, c[0].total, c[0].audience], [1, 1, 40]);
  assert.match(a.chair.notes()[0], /已填寫宣講紀錄/);
});

test('心得與回饋：三方可見、每人一則可修改、他區看不到', () => {
  const a = setup(), [id] = past(a, a.wang);
  assert.equal(a.wang.call('saveReflection', { id, text: '好' }).code, 'INPUT');
  assert.equal(a.north.call('saveFeedback', { id, text: '好' }).code, 'INPUT');
  ok(a.wang.call('saveRecord', { id, title: '=1+1', audience: '10' }));
  ok(a.wang.call('saveReflection', { id, text: '=第一行\n第二行' })); ok(a.wang.call('saveReflection', { id, text: '改過的心得' }));
  ok(a.north.call('saveFeedback', { id, text: '讚歎' })); ok(a.north.call('saveFeedback', { id, text: '隨喜讚歎' })); ok(a.chair.call('saveFeedback', { id, text: '感謝' }));
  for (const u of [a.wang, a.north, a.chair]) {
    const s = seen(u, id);
    assert.deepEqual([s.record.title, s.reflection, s.feedback.map(f => f.text)], ['=1+1', '改過的心得', ['隨喜讚歎', '感謝']]);
  }
  assert.equal(seen(a.north, id).feedback.filter(f => f.mine).length, 1);
  assert.equal(a.mid.call('saveFeedback', { id, text: 'x' }).code, 'FORBIDDEN');
  assert.equal(a.wang.call('saveFeedback', { id, text: 'x' }).code, 'FORBIDDEN');
  assert.equal(seen(a.mid, id), undefined);
  assert.equal(seen(a.li, id), undefined);
  assert.equal(a.wang.notes().filter(t => /給了您回饋/.test(t)).length, 2);
  assert.equal(a.wang.call('saveReflection', { id, text: '字'.repeat(2001) }).code, 'INPUT');
});

test('聯合宣講：從任一場填都是同一筆，次數算 1 次', () => {
  const a = setup(), ids = past(a, a.wang, ['蓮花分會', '清涼分會']);
  ok(a.wang.call('saveRecord', { id: ids[1], title: 'A', audience: '80' })); ok(a.wang.call('saveRecord', { id: ids[0], title: 'B', audience: '90' }));
  assert.equal(a.fresh(g => g.rows_('宣講紀錄').length), 1);
  assert.ok(ids.every(i => seen(a.wang, i).record.title === 'B'));
  assert.equal(seen(a.chair, ids[0]).record.audience, '90');
  assert.equal(ok(a.chair.call('counts')).items[0].here, 1);
  assert.equal(ok(a.wang.call('counts')).items[0].total, 1);
});

test('次數範圍：法師看本區，會長看來過本分會的人', () => {
  const a = setup(), [id] = past(a, a.wang), [z] = past(a, a.zhang, ['菩提分會'], -2);
  ok(a.wang.call('saveRecord', { id, title: 'A', audience: '1' })); ok(a.zhang.call('saveRecord', { id: z, title: 'A', audience: '1' }));
  const names = u => ok(u.call('counts')).items.map(x => x.name).sort();
  assert.deepEqual(names(a.chair), ['王示範']);
  assert.deepEqual(names(a.mid), ['張示範']);
  assert.ok(names(a.north).includes('李示範') && !names(a.north).includes('張示範'));
});

test('填了紀錄的當天場次不能再取消或改派', () => {
  const a = setup(), [id] = past(a, a.wang, ['蓮花分會'], 0);
  a.fresh(g => g.update_('場次', g.find_('場次', '場次編號', id), { '時間': '00:00' }));
  ok(a.wang.call('saveRecord', { id, title: 'A', audience: '1' }));
  assert.equal(a.north.call('cancel', { id }).code, 'GONE');
  assert.equal(a.north.call('assign', { id, personId: a.li.id }).code, 'GONE');
});
