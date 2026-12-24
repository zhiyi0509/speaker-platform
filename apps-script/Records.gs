/** 宣講紀錄、心得、回饋、宣講次數。聯合宣講整組共用一筆，次數算 1 次。 */
function inGroup_(table, group) {
  var ids = {};
  group.forEach(function (s) { ids[s['場次編號']] = 1; });
  return rows_(table).filter(function (r) { return ids[r['場次編號']]; });
}

function recordOf_(group) {
  return inGroup_('宣講紀錄', group).filter(function (r) { return r['宣講員編號'] === group[0]['認領人編號']; })[0] || null;
}

function started_(s) { return s['日期'] + ' ' + s['時間'] <= now_(); }

function mySession_(req) {
  var person = requirePerson_(req.token);
  requireRole_(person, req.roleId, [ROLE.SPEAKER]);
  var group = groupOf_(req.id);
  if (group[0]['認領人編號'] !== person['人員編號']) throw appError_('FORBIDDEN', '這不是您認領的場次。');
  if (!started_(group[0])) throw appError_('EARLY', '宣講開始後才能填寫。');
  return { person: person, group: group };
}

function longText_(v, max, label) {
  var s = String(v || '').replace(/\r\n?/g, '\n').trim();
  if (!s) throw appError_('INPUT', '請填寫' + label + '。');
  if (s.length > max) throw appError_('INPUT', label + '最多 ' + max + ' 個字，目前有 ' + s.length + ' 個字。');
  return s;
}

function saveRecord_(req) {
  return withLock_(function () {
    var x = mySession_(req);
    var title = longText_(req.title, 100, '篇名');
    var n = String(req.audience === undefined ? '' : req.audience).normalize('NFKC').trim();
    if (!/^\d{1,5}$/.test(n)) throw appError_('INPUT', '請填寫聽眾人數，只能填數字。');
    var old = recordOf_(x.group), data = { '篇名': title, '聽眾人數': String(Number(n)), '填寫時間': now_() };
    if (old) { update_('宣講紀錄', old, data); return {}; }
    data['場次編號'] = x.group[0]['場次編號'];
    data['聯合場次編號'] = x.group[0]['聯合場次編號'];
    data['宣講員編號'] = x.person['人員編號'];
    insert_('宣講紀錄', data);
    notify_(mastersOf_(x.group).concat(chairsOf_(x.group)), x.person['姓名'] + ' 已填寫宣講紀錄，歡迎給予回饋：' + groupText_(x.group), x.group[0]);
    return {};
  });
}

function saveReflection_(req) {
  return withLock_(function () {
    var x = mySession_(req);
    if (!recordOf_(x.group)) throw appError_('INPUT', '請先填寫宣講紀錄，再填心得。');
    var text = longText_(req.text, 2000, '心得');
    var old = inGroup_('宣講心得', x.group).filter(function (r) { return r['宣講員編號'] === x.person['人員編號']; })[0];
    if (old) update_('宣講心得', old, { '心得': text, '更新時間': now_() });
    else insert_('宣講心得', { '場次編號': x.group[0]['場次編號'], '宣講員編號': x.person['人員編號'], '心得': text, '填寫時間': now_() });
    return {};
  });
}

/** 法師與會長給回饋，每人每場一則，可修改。 */
function saveFeedback_(req) {
  return withLock_(function () {
    var person = requirePerson_(req.token);
    var role = requireRole_(person, req.roleId, [ROLE.MASTER, ROLE.CHAIR]);
    var group = groupOf_(req.id);
    if (!group.some(function (s) { return covers_(role, branchOf_(s)); })) throw appError_('FORBIDDEN', '這個場次不在您的範圍。');
    if (!recordOf_(group)) throw appError_('INPUT', '宣講員填寫紀錄後，才能給回饋。');
    if (group[0]['認領人編號'] === person['人員編號']) throw appError_('INPUT', '這是您自己宣講的場次，不能給自己回饋。');
    var text = longText_(req.text, 1000, '回饋');
    var old = inGroup_('回饋', group).filter(function (r) { return r['回饋人編號'] === person['人員編號']; })[0];
    if (old) update_('回饋', old, { '身分': role['身分'], '內容': text, '更新時間': now_() });
    else {
      insert_('回饋', { '場次編號': group[0]['場次編號'], '回饋人編號': person['人員編號'], '身分': role['身分'], '內容': text, '填寫時間': now_() });
      notify_([group[0]['認領人編號']], role['身分'] + ' ' + person['姓名'] + ' 給了您回饋：' + groupText_(group), group[0]);
    }
    return {};
  });
}

/** 把紀錄、心得、回饋附到場次清單。先建索引，場次多時才不會變慢。 */
function resultIndex_() {
  var ix = { record: {}, reflection: {}, feedback: {} };
  function key(id, who) { return id + '|' + who; }
  rows_('宣講紀錄').forEach(function (r) { ix.record[key(r['場次編號'], r['宣講員編號'])] = r; });
  rows_('宣講心得').forEach(function (r) { ix.reflection[key(r['場次編號'], r['宣講員編號'])] = r; });
  rows_('回饋').forEach(function (r) { (ix.feedback[r['場次編號']] = ix.feedback[r['場次編號']] || []).push(r); });
  return ix;
}

function resultView_(ix, group, meId, names) {
  var out = { record: null, reflection: '', feedback: [] };
  group.forEach(function (s) {
    var k = s['場次編號'] + '|' + s['認領人編號'];
    var r = ix.record[k];
    if (r) out.record = { title: r['篇名'], audience: r['聽眾人數'] };
    if (ix.reflection[k]) out.reflection = ix.reflection[k]['心得'];
    (ix.feedback[s['場次編號']] || []).forEach(function (f) {
      var p = names[f['回饋人編號']];
      out.feedback.push({ by: (p ? p['姓名'] + ' ' : '') + f['身分'], text: f['內容'], mine: f['回饋人編號'] === meId });
    });
  });
  return out;
}

/** 宣講次數：宣講員只看自己；法師看區內宣講員與來過本區的人；會長看來過本分會的人。依姓名排列，不排名次。 */
function counts_(req) {
  var person = requirePerson_(req.token);
  var role = requireRole_(person, req.roleId);
  var year = today_().slice(0, 4);
  var sessions = {}, groups = {}, stat = {};
  activeSessions_().forEach(function (s) {
    sessions[s['場次編號']] = s;
    if (s['聯合場次編號']) (groups[s['聯合場次編號']] = groups[s['聯合場次編號']] || []).push(s);
  });
  rows_('宣講紀錄').forEach(function (r) {
    var s = sessions[r['場次編號']];
    if (!s) return;
    var g = groups[s['聯合場次編號']] || [s];
    var x = stat[r['宣講員編號']] = stat[r['宣講員編號']] || { total: 0, year: 0, here: 0, audience: 0 };
    x.total++;
    x.audience += Number(r['聽眾人數']) || 0;
    if (s['日期'].slice(0, 4) === year) x.year++;
    if (role['身分'] !== ROLE.SPEAKER && g.some(function (y) { return covers_(role, branchOf_(y)); })) x.here++;
  });
  var show = {};
  if (role['身分'] === ROLE.SPEAKER) show[person['人員編號']] = 1;
  else {
    Object.keys(stat).forEach(function (id) { if (stat[id].here) show[id] = 1; });
    if (role['身分'] !== ROLE.CHAIR) speakersIn_(role).forEach(function (p) { show[p['人員編號']] = 1; });
  }
  return {
    scope: roleView_(role).scope,
    items: rows_('人員').filter(function (p) { return show[p['人員編號']]; }).map(function (p) {
      var x = stat[p['人員編號']] || { total: 0, year: 0, here: 0, audience: 0 };
      return { name: p['姓名'], district: p['督導區'], total: x.total, year: x.year, here: x.here, audience: x.audience };
    }).sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-Hant'); })
  };
}

/** 首頁提醒：已宣講但還沒填紀錄的場數。 */
function unfilled_(personId) {
  var done = {}, seen = {};
  rows_('宣講紀錄').forEach(function (r) { if (r['宣講員編號'] === personId) done[r['聯合場次編號'] || r['場次編號']] = 1; });
  return activeSessions_().filter(function (s) {
    var k = s['聯合場次編號'] || s['場次編號'];
    return s['認領人編號'] === personId && started_(s) && !done[k] && !seen[k] && (seen[k] = 1);
  }).length;
}
