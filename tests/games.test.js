const test = require('node:test'), assert = require('node:assert/strict'), { setup, ok } = require('./helpers');

test('花園只算真實紀錄；種子每天一顆；沒有種子不能種', () => {
  const a = setup(), g0 = ok(a.wang.call('games')).garden;
  assert.deepEqual([g0.talks, g0.flowers, g0.lanterns, g0.seeds], [0, 0, 0, 0]);
  a.fresh(g => g.insert_('場次', { '場次編號': 'P', '分會編號': a.branch('蓮花分會'), '日期': a.day(-1), '時間': '19:00', '認領人編號': a.wang.id }));
  ok(a.wang.call('saveRecord', { id: 'P', title: 'x', audience: '120' })); ok(a.wang.call('saveReflection', { id: 'P', text: 'x' }));
  assert.equal(a.wang.call('plantSeed').code, 'INPUT');
  ok(a.wang.call('finishStages')); assert.equal(ok(a.wang.call('finishStages')).garden.seeds, 1);
  const g1 = ok(a.wang.call('plantSeed')).garden;
  assert.deepEqual([g1.talks, g1.audience, g1.flowers, g1.lanterns, g1.seeds], [1, 120, 3, 1, 0]);
  a.fresh(g => g.update_('遊戲進度', g.rows_('遊戲進度')[0], { '最後遊玩日': '2020-01-01' }));
  assert.equal(ok(a.wang.call('finishStages')).garden.seeds, 1);
  assert.equal(ok(a.li.call('games')).garden.flowers, 0);
  assert.equal(a.north.call('games').code, 'FORBIDDEN');
});

test('題庫：預設 5 題、可增修、不完整的略過、重新執行不覆蓋', () => {
  const a = setup();
  assert.equal(ok(a.wang.call('games')).stages.length, 5);
  a.fresh(g => {
    g.insertMany_('題庫', [{ '關卡': '10', '情境': '新題', '選項': 'A', '建議答案': '是' }, { '關卡': '10', '選項': 'B' }, { '關卡': '11', '情境': '只有一個選項', '選項': 'A', '建議答案': '是' }]);
    g.setup_();
  });
  const s = ok(a.wang.call('games')).stages;
  assert.equal(s.length, 6);
  assert.deepEqual([s[5].text, s[5].options.map(o => o.best)], ['新題', [true, false]]);
});
