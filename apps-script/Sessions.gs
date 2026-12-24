/** 場次清單（本階段只有查看；上傳、認領在下一階段）。 */
function listSessions_(req) {
  var person = requirePerson_(req.token);
  var role = requireRole_(person, req.roleId);
  var speaker = role['身分'] === ROLE.SPEAKER;
  var now = now_();
  var today = now.slice(0, 10);
  var branches = {};
  rows_('分會').forEach(function (b) { branches[b['分會編號']] = b; });
  var names = {};
  rows_('人員').forEach(function (p) { names[p['人員編號']] = p['姓名']; });

  var items = rows_('場次').filter(function (s) {
    var b = branches[s['分會編號']];
    if (!b) return false;
    if (!speaker) return covers_(role, b);
    if (s['認領人編號']) return s['認領人編號'] === person['人員編號'];
    return s['日期'] >= today && (!s['開放時間'] || s['開放時間'] <= now);
  }).map(function (s) {
    var b = branches[s['分會編號']];
    var mine = s['認領人編號'] === person['人員編號'];
    var v = {
      id: s['場次編號'], joint: s['聯合場次編號'], assoc: b['區協會'], district: b['督導區'], temple: b['別分院'], branch: b['分會'],
      date: s['日期'], time: s['時間'], place: s['地點'], mine: mine, speaker: names[s['認領人編號']] || ''
    };
    // 宣講員認領之前，連資料都不送到手機，不是只在畫面隱藏。
    if (!speaker || mine) { v.chair = s['會長姓名']; v.chairPhone = s['會長電話']; }
    return v;
  });
  items.sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); });
  return { items: items };
}
