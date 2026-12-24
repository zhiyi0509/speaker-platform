const assert = require('node:assert/strict'), create = require('./gas-mock');
const ok = r => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };

// 直接在模擬試算表綁定並核准，登入流程由 login.test.js 測試
function setup() {
  const a = create();
  a.who = (name, role) => a.fresh(g => {
    const r = g.rows_('身分').find(x => x['身分'] === role && g.find_('人員', '人員編號', x['人員編號'])['姓名'] === name);
    const p = g.find_('人員', '人員編號', r['人員編號']);
    if (!p['LINE編號']) g.bind_(p, { kind: 'LINE', id: 'L' + p['人員編號'] });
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
module.exports = { ok, setup };
