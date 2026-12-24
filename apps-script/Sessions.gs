/** 場次：查看、認領、取消、改派、修改。聯合宣講整組一起處理。 */
var CANCEL_DAYS = 7;   // 宣講幾天前可自行取消（含當天數）
var REMOVED = '已撤下';

function today_() { return now_().slice(0, 10); }
function daysTo_(date) {
  function n(s) { var p = s.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]) / 86400000; }
  return n(date) - n(today_());
}
function activeSessions_() { return rows_('場次').filter(function (s) { return s['狀態'] !== REMOVED; }); }
function branchOf_(s) { return find_('分會', '分會編號', s['分會編號']); }

/** 同一組聯合宣講的全部場次；一般場次就只有自己。 */
function groupOf_(id) {
  var s = activeSessions_().filter(function (x) { return x['場次編號'] === String(id); })[0];
  if (!s) throw appError_('GONE', '這個場次已經不存在，請重新整理。');
  if (!s['聯合場次編號']) return [s];
  return activeSessions_().filter(function (x) { return x['聯合場次編號'] === s['聯合場次編號']; });
}

function groupText_(group) {
  return group.map(function (s) { return branchOf_(s)['分會']; }).join('、') + ' ' + group[0]['日期'] + ' ' + group[0]['時間'];
}

function listSessions_(req) {
  var person = requirePerson_(req.token);
  var role = requireRole_(person, req.roleId);
  var speaker = role['身分'] === ROLE.SPEAKER;
  var now = now_(), today = today_();
  var branches = {}, names = {}, joint = {}, groups = {}, ix = resultIndex_(), chairs = chairMap_();
  rows_('分會').forEach(function (b) { if (b['分會編號']) branches[b['分會編號']] = b; });
  rows_('人員').forEach(function (p) { names[p['人員編號']] = p; });
  var all = activeSessions_().filter(function (s) { return branches[s['分會編號']]; });
  all.forEach(function (s) {
    var j = s['聯合場次編號'];
    if (j) {
      (joint[j] = joint[j] || []).push(branches[s['分會編號']]['分會']);
      (groups[j] = groups[j] || []).push(s);
    }
  });

  var items = all.filter(function (s) {
    if (!speaker) return covers_(role, branches[s['分會編號']]);
    if (s['認領人編號']) return s['認領人編號'] === person['人員編號'];
    return s['日期'] >= today && (!s['開放時間'] || s['開放時間'] <= now);
  }).map(function (s) {
    var b = branches[s['分會編號']];
    var mine = speaker && s['認領人編號'] === person['人員編號'];
    var who = names[s['認領人編號']];
    var v = {
      id: s['場次編號'], joint: s['聯合場次編號'], jointNames: joint[s['聯合場次編號']] || [],
      assoc: b['區協會'], district: b['督導區'], temple: b['別分院'], branch: b['分會'],
      date: s['日期'], time: s['時間'], place: s['地點'], mine: mine, claimed: !!s['認領人編號'],
      speaker: who ? who['姓名'] : '', updatedAt: s['認領人編號'] ? s['更新時間'] : '',
      past: s['日期'] < today
    };
    // 宣講員認領之前，連資料都不送到手機，不是只在畫面隱藏。
    if (!speaker || mine) {
      // 今天以後的場次直接看名單，直接在「人員」分頁改電話也會立即反映。
      var c = s['日期'] >= today && chairs[s['分會編號']];
      v.chair = c ? c['姓名'] : s['會長姓名'];
      v.chairPhone = c ? c['手機'] : s['會長電話'];
    }
    if (!speaker) {
      v.speakerPhone = who ? who['手機'] : '';
      v.openAt = s['開放時間'] > now ? s['開放時間'] : '';
    }
    // 走到這裡的人都有權看：本人、該區法師、該分會會長、管理員。
    if (s['認領人編號']) {
      var res = resultView_(ix, groups[s['聯合場次編號']] || [s], person['人員編號'], names);
      v.record = res.record; v.reflection = res.reflection; v.feedback = res.feedback;
      v.started = started_(s);
      v.own = s['認領人編號'] === person['人員編號'];
    }
    v.canCancel = mine && daysTo_(s['日期']) >= CANCEL_DAYS;
    return v;
  });
  items.sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); });
  return { items: items };
}

/** 認領：在鎖裡面重新讀資料再判斷，兩個人同時按只有一位成功。 */
function claim_(req) {
  return withLock_(function () {
    var person = requirePerson_(req.token);
    requireRole_(person, req.roleId, [ROLE.SPEAKER]);
    var group = groupOf_(req.id), now = now_();
    group.forEach(function (s) {
      if (s['認領人編號'] === person['人員編號']) throw appError_('DONE', '您已經認領這一場了。');
      if (s['認領人編號']) throw appError_('TAKEN', '這一場剛剛被其他宣講員認領了，請選其他場次。');
      if (s['日期'] < today_()) throw appError_('GONE', '這一場的日期已經過了。');
      if (s['開放時間'] > now) throw appError_('GONE', '這一場還沒有開放認領。');
    });
    assertFree_(person, group);
    syncChairs_();
    setSpeaker_(group, person['人員編號']);
    notify_(chairsOf_(group), person['姓名'] + ' 已認領：' + groupText_(group), group[0]);
    return {};
  });
}

function assertFree_(person, group) {
  var clash = activeSessions_().some(function (s) {
    return s['認領人編號'] === person['人員編號'] && s['日期'] === group[0]['日期'] && s['時間'] === group[0]['時間'] && group.indexOf(s) < 0;
  });
  if (clash) throw appError_('CLASH', '同一天同一時間已經認領了另一場。');
}

function setSpeaker_(group, personId) {
  group.forEach(function (s) { update_('場次', s, { '認領人編號': personId, '認領時間': personId ? now_() : '', '更新時間': '' }); });
}

function logCancel_(group, actorId, reason) {
  insertMany_('取消紀錄', group.map(function (s) {
    return { '場次編號': s['場次編號'], '宣講員編號': s['認領人編號'], '取消人編號': actorId, '原因': reason, '取消時間': now_() };
  }));
}

/** 取消：宣講員 7 天前可自行取消；法師與管理員隨時可以。取消後立即重新開放。 */
function cancel_(req) {
  var mails = withLock_(function () {
    var actor = requirePerson_(req.token);
    var role = requireRole_(actor, req.roleId, [ROLE.SPEAKER, ROLE.MASTER, ROLE.ADMIN]);
    var group = groupOf_(req.id), old = group[0]['認領人編號'];
    if (role['身分'] === ROLE.SPEAKER) {
      if (old !== actor['人員編號']) throw appError_('FORBIDDEN', '這不是您認領的場次。');
      if (daysTo_(group[0]['日期']) < CANCEL_DAYS) throw appError_('LATE', '距離宣講不到 ' + CANCEL_DAYS + ' 天，請聯絡輔導法師協助取消或改派。');
    } else {
      assertManage_(role, group);
      if (!old) throw appError_('DONE', '這一場目前沒有人認領。');
    }
    var reason = String(req.reason || '').trim().slice(0, 200);
    logCancel_(group, actor['人員編號'], reason);
    setSpeaker_(group, '');
    var name = find_('人員', '人員編號', old)['姓名'];
    var text = name + ' 已取消宣講，場次重新開放認領：' + groupText_(group) + (reason ? '（原因：' + reason + '）' : '');
    var to = mastersOf_(group).concat(chairsOf_(group));
    notify_(to, text, group[0]);
    if (old !== actor['人員編號']) notify_([old], '法師已取消您的宣講：' + groupText_(group), group[0]);
    var assocs = {};
    group.forEach(function (s) { assocs[branchOf_(s)['區協會']] = 1; });
    notify_(Object.keys(assocs).map(function (a) { return ALL + a; }), '有場次重新開放認領：' + groupText_(group), group[0]);
    return mailsFor_(to, '宣講取消通知', text);
  });
  return { mailed: sendMails_(mails) };
}

function assertManage_(role, group) {
  if (!group.every(function (s) { return covers_(role, branchOf_(s)); })) throw appError_('FORBIDDEN', '這個場次不在您負責的區域。');
  if (group[0]['日期'] < today_()) throw appError_('GONE', '這一場的日期已經過了，不能再更改。');
  if (recordOf_(group)) throw appError_('GONE', '宣講員已填寫紀錄，不能再更改。');
}

/** 改派或直接指派宣講員。 */
function assign_(req) {
  var mails = withLock_(function () {
    var actor = requirePerson_(req.token);
    var role = requireRole_(actor, req.roleId, [ROLE.MASTER, ROLE.ADMIN]);
    var group = groupOf_(req.id), old = group[0]['認領人編號'];
    assertManage_(role, group);
    var next = speakersIn_(role).filter(function (p) { return p['人員編號'] === req.personId; })[0];
    if (!next) throw appError_('INPUT', '請選擇您區域內的宣講員。');
    if (old === next['人員編號']) throw appError_('DONE', '這一場已經是這位宣講員。');
    assertFree_(next, group);
    if (old) {
      logCancel_(group, actor['人員編號'], '改派給 ' + next['姓名']);
      notify_([old], '您的宣講已由法師改派給其他宣講員：' + groupText_(group), group[0]);
    }
    setSpeaker_(group, next['人員編號']);
    notify_([next['人員編號']], '法師已將這一場指派給您：' + groupText_(group), group[0]);
    var text = '宣講員已' + (old ? '改派' : '指派') + '為 ' + next['姓名'] + '：' + groupText_(group);
    var to = mastersOf_(group).concat(chairsOf_(group));
    notify_(to, text, group[0]);
    return mailsFor_(to, '宣講員異動通知', text);
  });
  return { mailed: sendMails_(mails) };
}

function speakersIn_(role) {
  var ids = {};
  rows_('身分').forEach(function (r) {
    if (r['身分'] === ROLE.SPEAKER && r['核准狀態'] === APPROVED && covers_(role, r)) ids[r['人員編號']] = 1;
  });
  return rows_('人員').filter(function (p) { return ids[p['人員編號']] && p['啟用'] === '是'; });
}

function findSpeakers_(req) {
  var role = requireRole_(requirePerson_(req.token), req.roleId, [ROLE.MASTER, ROLE.ADMIN]);
  var q = normName_(req.search);
  if (!q) throw appError_('INPUT', '請輸入姓名。');
  return {
    items: speakersIn_(role).filter(function (p) { return normName_(p['姓名']).indexOf(q) >= 0; }).slice(0, 20).map(function (p) {
      return { id: p['人員編號'], name: p['姓名'], phone: p['手機'], district: p['督導區'], joined: !!p['LINE編號'] };
    })
  };
}

/** 修改日期、時間、地點。聯合宣講整組一起改。 */
function editSession_(req) {
  var mails = withLock_(function () {
    var role = requireRole_(requirePerson_(req.token), req.roleId, [ROLE.MASTER, ROLE.ADMIN]);
    var group = groupOf_(req.id);
    assertManage_(role, group);
    var before = groupText_(group);
    var next = { '日期': normDate_(req.date), '時間': normTime_(req.time), '地點': String(req.place || '').trim().slice(0, 100) };
    if (!next['日期'] || next['日期'] < today_()) throw appError_('INPUT', '請填寫今天以後的日期。');
    if (!next['時間']) throw appError_('INPUT', '請填寫時間，例如 19:00。');
    if (!next['地點']) throw appError_('INPUT', '請填寫地點。');
    var same = group.every(function (s) { return Object.keys(next).every(function (k) { return s[k] === next[k]; }); });
    if (same) return [];
    activeSessions_().forEach(function (s) {
      if (group.indexOf(s) < 0 && s['日期'] === next['日期'] && s['時間'] === next['時間'] &&
        group.some(function (g) { return g['分會編號'] === s['分會編號']; })) throw appError_('INPUT', '這個分會同一時間已經有另一場。');
    });
    var who = group[0]['認領人編號'];
    group.forEach(function (s) {
      update_('場次', s, { '日期': next['日期'], '時間': next['時間'], '地點': next['地點'], '更新時間': who ? now_() : '' });
    });
    if (!who) return [];
    var text = '場次資料已更新。原本：' + before + '；現在：' + groupText_(group) + '，地點：' + next['地點'];
    var to = [who].concat(chairsOf_(group));
    notify_(to, text, group[0]);
    return mailsFor_(to, '宣講場次更新通知', text);
  });
  return { mailed: sendMails_(mails) };
}

/** 撤下上傳錯誤的場次；資料保留在試算表，只標示狀態。 */
function removeSession_(req) {
  return withLock_(function () {
    var role = requireRole_(requirePerson_(req.token), req.roleId, [ROLE.MASTER, ROLE.ADMIN]);
    var group = groupOf_(req.id);
    assertManage_(role, group);
    if (group[0]['認領人編號']) throw appError_('INPUT', '已經有人認領，請先取消認領再撤下。');
    group.forEach(function (s) { update_('場次', s, { '狀態': REMOVED }); });
    return {};
  });
}
