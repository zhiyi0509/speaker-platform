const test = require('node:test'), assert = require('node:assert/strict'), { setup, ok } = require('./helpers');
const NAMES = ['關山分會', '池上分會', '成功分會'];
function manual() { // 直接在「分會」分頁手填，沒有分會編號
  const a = setup();
  a.fresh(g => {
    NAMES.forEach(n => g.insert_('分會', { '區協會': '東區協會', '督導區': '台東區', '分會': n }));
    g.insert_('身分', { '身分編號': 'RA', '人員編號': a.wang.id, '身分': '管理員', '核准狀態': '已核准' });
  });
  a.admin = (action, x) => a.wang.call(action, { roleId: 'RA', ...x });
  a.rows = NAMES.map(branch => ({ branch, district: '臺東區', date: a.day(20), time: '19:00', place: branch }));
  return a;
}

test('手填的分會自動補編號，同時間的不同分會不會被當成重複', () => {
  const a = manual();
  assert.ok(ok(a.admin('checkUpload', { rows: a.rows })).items.every(x => /還沒有編號/.test(x.errors[0]) && !x.dup));
  assert.ok(ok(a.admin('uploadStart')).branches.every(b => b.id));
  const items = ok(a.admin('checkUpload', { rows: a.rows })).items;
  assert.ok(items.every(x => !x.errors.length && !x.dup && x.warn));
  assert.equal(ok(a.admin('publish', { rows: a.rows })).published, 3);
});

test('列出沒有會長的分會，補上姓名手機後已發布的場次自動帶入', () => {
  const a = manual();
  ok(a.admin('uploadStart')); ok(a.admin('publish', { rows: a.rows }));
  assert.equal(a.fresh(g => g.listNoChair_()), 3);
  assert.equal(a.fresh(g => g.listNoChair_()), 0); // 不重複列出
  a.fresh(g => {
    const x = g.rows_('名單匯入').find(r => r['分會'] === '關山分會');
    g.update_('名單匯入', x, { '姓名': '關會長', '手機': '912345678', '督導區': '臺東區' });
    const r = g.importRoster_();
    assert.deepEqual([r.done, r.bad, r.waiting], [1, 0, 2]);
    assert.equal(g.rows_('分會').filter(b => b['分會'] === '關山分會').length, 1);
    const s = g.rows_('場次').find(s => s['地點'] === '關山分會');
    assert.deepEqual([s['會長姓名'], s['會長電話']], ['關會長', '0912345678']);
  });
});
