/** 平台內通知與 Email。 */
var ALL = '全體宣講員:';   // 後面接區協會；只存一筆，不必替幾百人各寫一筆

function notify_(ids, text, session) {
  var seen = {};
  insertMany_('通知', ids.filter(function (id) { return id && !seen[id] && (seen[id] = 1); }).map(function (id) {
    return { '通知編號': newId_('N'), '收件人編號': id, '內容': text, '時間': now_(), '場次編號': session ? session['場次編號'] : '' };
  }));
}

function notifyAdmins_(text) {
  notify_(rows_('身分').filter(function (r) { return r['身分'] === ROLE.ADMIN && r['核准狀態'] === APPROVED; })
    .map(function (r) { return r['人員編號']; }), text);
}

function holders_(group, roleName) {
  return rows_('身分').filter(function (r) {
    return r['身分'] === roleName && r['核准狀態'] === APPROVED && group.some(function (s) { return covers_(r, branchOf_(s)); });
  }).map(function (r) { return r['人員編號']; });
}
function mastersOf_(group) { return holders_(group, ROLE.MASTER); }
function chairsOf_(group) { return holders_(group, ROLE.CHAIR); }

function noticesFor_(person) {
  var id = person['人員編號'];
  var mine = {};
  rolesOf_(id, APPROVED).forEach(function (r) { if (r['身分'] === ROLE.SPEAKER) mine[ALL + r['區協會']] = 1; });
  var open = {}, today = today_();
  activeSessions_().forEach(function (s) { if (!s['認領人編號'] && s['日期'] >= today) open[s['場次編號']] = 1; });
  return rows_('通知').filter(function (n) {
    if (n['收件人編號'] === id) return true;
    // 重新開放的通知，在有人認領之後就不再顯示。
    return mine[n['收件人編號']] && open[n['場次編號']];
  }).slice(-8).reverse().map(function (n) { return { text: n['內容'], at: n['時間'] }; });
}

function mailsFor_(ids, subject, text) {
  var seen = {};
  return ids.map(function (id) { return find_('人員', '人員編號', id); })
    .filter(function (p) { return p && p['啟用'] === '是' && isEmail_(p['Email']) && !seen[p['Email']] && (seen[p['Email']] = 1); })
    .map(function (p) { return { to: p['Email'], subject: '【宣講平台】' + subject, body: p['姓名'] + ' 您好：\n\n' + text + '\n\n請登入宣講平台查看。這是系統自動寄出的信件。' }; });
}

/** 在鎖外面寄信。寄信失敗不影響已完成的取消或改派，平台內仍有通知。 */
function sendMails_(mails) {
  var sent = 0;
  mails.forEach(function (m) {
    try {
      if (MailApp.getRemainingDailyQuota() < 1) throw new Error('今日寄信額度已用完');
      MailApp.sendEmail(m.to, m.subject, m.body);
      sent++;
    } catch (e) { console.error('寄信失敗：' + e.message); }
  });
  return sent;
}

function isEmail_(s) { return /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/.test(s || '') && s.length <= 120; }

function saveEmail_(req) {
  requirePerson_(req.token);
  return withLock_(function () {
    var person = requirePerson_(req.token);
    var email = String(req.email || '').normalize('NFKC').trim();
    if (email && !isEmail_(email)) throw appError_('INPUT', 'Email 格式不正確，請再檢查一次。');
    update_('人員', person, { 'Email': email });
    return { me: me_(person) };
  });
}
