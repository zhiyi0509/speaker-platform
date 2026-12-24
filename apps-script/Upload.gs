/** 法師上傳場次：沿用上月、Excel、單場新增都走同一套檢查與發布。 */
var MAX_ROWS = 300;

function pad_(n) { return ('0' + n).slice(-2); }

/** 接受 2027/1/5、2027-01-05、民國 116/1/5、1/5（用所選月份的年）、Excel 日期數字。 */
function normDate_(v, month) {
  var s = String(v === undefined || v === null ? '' : v).normalize('NFKC').trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Math.round((Math.floor(Number(s)) - 25569) * 86400000)).toISOString().slice(0, 10);
  var p = s.replace(/[年月\/.]/g, '-').replace(/日.*$/, '').replace(/[ T(].*$/, '').split('-').map(Number);
  if (p.length === 2 && month) p.unshift(Number(String(month).slice(0, 4)));
  if (p.length !== 3 || p.some(isNaN)) return '';
  if (p[0] > 0 && p[0] < 1000) p[0] += 1911;
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  if (d.getUTCFullYear() !== p[0] || d.getUTCMonth() !== p[1] - 1 || d.getUTCDate() !== p[2]) return '';
  return p[0] + '-' + pad_(p[1]) + '-' + pad_(p[2]);
}

/** 接受 19:00、19:00:00、下午7:00、7:00 PM、Excel 時間小數。 */
function normTime_(v) {
  var s = String(v === undefined || v === null ? '' : v).normalize('NFKC').trim();
  var h, m;
  if (/^0?\.\d+$/.test(s)) { var t = Math.round(Number(s) * 1440); h = Math.floor(t / 60); m = t % 60; }
  else {
    var x = /^(上午|早上|中午|下午|晚上)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i.exec(s);
    if (!x) return '';
    h = Number(x[2]); m = Number(x[3]);
    if ((/下午|晚上|中午/.test(x[1] || '') || /pm/i.test(x[4] || '')) && h < 12 && !(x[1] === '中午' && h === 11)) h += 12;
    if ((/上午|早上/.test(x[1] || '') || /am/i.test(x[4] || '')) && h === 12) h = 0;
  }
  return h < 24 && m < 60 ? pad_(h) + ':' + pad_(m) : '';
}

function uploadRole_(req) { return requireRole_(requirePerson_(req.token), req.roleId, [ROLE.MASTER, ROLE.ADMIN]); }

function uploadStart_(req) {
  uploadRole_(req);
  if (rows_('分會').some(function (b) { return b['分會'] && !b['分會編號']; })) withLock_(fillBranchIds_);
  var role = uploadRole_(req);
  return { branches: rows_('分會').filter(function (b) { return covers_(role, b); }).map(branchView_) };
}

/** 沿用上月：依「第幾個星期幾」推算新日期。 */
function copyMonth_(req) {
  var role = uploadRole_(req);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(req.month || '')) throw appError_('INPUT', '請選擇月份。');
  var y = Number(req.month.slice(0, 4)), m = Number(req.month.slice(5));
  var prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  var rows = activeSessions_().filter(function (s) {
    var b = branchOf_(s);
    return s['日期'].slice(0, 7) === prev && b && covers_(role, b);
  }).map(function (s) {
    var day = Number(s['日期'].slice(8));
    var week = new Date(s['日期'] + 'T00:00:00Z').getUTCDay();
    var first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    var d = 1 + (week - first + 7) % 7 + Math.floor((day - 1) / 7) * 7;
    var ok = d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { branchId: s['分會編號'], date: ok ? req.month + '-' + pad_(d) : '', time: s['時間'], place: s['地點'], joint: s['聯合場次編號'] };
  });
  if (!rows.length) throw appError_('INPUT', prev.replace('-', ' 年 ') + ' 月沒有您區域的場次可以沿用，請改用其他方式。');
  return { items: checkRows_(role, rows, req.month) };
}

function checkRows_(role, rows, month) {
  if (!Array.isArray(rows) || !rows.length) throw appError_('INPUT', '沒有可以上傳的場次。');
  if (rows.length > MAX_ROWS) throw appError_('INPUT', '一次最多 ' + MAX_ROWS + ' 筆，請分次上傳。');
  var mine = rows_('分會').filter(function (b) { return covers_(role, b); });
  var exist = {}, groups = {}, today = today_(), chairs = chairMap_();
  activeSessions_().forEach(function (s) { exist[[s['分會編號'], s['日期'], s['時間']].join('|')] = 1; });

  var out = rows.map(function (r) {
    r = r || {};
    function t(k) { return String(r[k] === undefined || r[k] === null ? '' : r[k]).trim().slice(0, 100); }
    var hits = mine.filter(function (b) {
      if (t('branchId')) return b['分會編號'] === t('branchId');
      return normPlace_(b['分會']) === normPlace_(t('branch')) && (!t('district') || normPlace_(b['督導區']) === normPlace_(t('district'))) &&
        (!t('assoc') || normPlace_(b['區協會']) === normPlace_(t('assoc')));
    });
    var b = hits.length === 1 ? hits[0] : null;
    var v = {
      branchId: b ? b['分會編號'] : '', branch: b ? b['分會'] : t('branch'), district: b ? b['督導區'] : t('district'),
      date: normDate_(r.date, month), time: normTime_(r.time), place: t('place'), joint: t('joint'), errors: [], warn: '', dup: false
    };
    if (!b) v.errors.push(hits.length ? '有同名的分會，請選擇' : '您負責的名單裡沒有這個分會，請選擇');
    else if (!v.branchId) v.errors.push('這個分會還沒有編號，請管理員在試算表點「1. 建立或更新分頁」');
    if (!v.date) v.errors.push('請填寫日期'); else if (v.date < today) v.errors.push('日期已經過了');
    if (!v.time) v.errors.push('請填寫時間');
    if (!v.place) v.errors.push('請填寫地點');
    if (b) { var c = chairs[b['分會編號']]; v.chair = c ? c['姓名'] : ''; if (!c) v.warn = '名單上還沒有這個分會的會長'; }
    if (!v.errors.length) {
      var k = [v.branchId, v.date, v.time].join('|');
      v.dup = !!exist[k];
      exist[k] = 1;
    }
    if (v.joint) (groups[v.joint] = groups[v.joint] || []).push(v);
    return v;
  });
  Object.keys(groups).forEach(function (j) {
    var g = groups[j], msg = '';
    var ids = {};
    g.forEach(function (v) { ids[v.branchId || v.branch] = 1; });
    var dups = g.filter(function (v) { return v.dup; }).length;
    if (Object.keys(ids).length < 2) msg = '聯合宣講至少要有兩個分會';
    else if (g.some(function (v) { return v.date !== g[0].date || v.time !== g[0].time; })) msg = '同一組聯合宣講的日期和時間要相同';
    else if (dups && dups < g.length) msg = '同一組聯合宣講有部分場次已經上傳過';
    if (msg) g.forEach(function (v) { v.errors.push(msg); });
  });
  return out;
}

/** 每個分會目前的會長。以名單為準；已卸任或停用的不算。 */
function chairMap_() {
  var people = {}, map = {};
  rows_('人員').forEach(function (p) { if (p['啟用'] === '是') people[p['人員編號']] = p; });
  rows_('身分').forEach(function (r) {
    if (r['身分'] === ROLE.CHAIR && r['核准狀態'] !== RETIRED && people[r['人員編號']]) map[r['分會編號']] = people[r['人員編號']];
  });
  return map;
}

/**
 * 換會長或會長換手機後，更新今天以後的場次，並通知已認領的宣講員。
 * 已過日期的場次保留當時的會長；沒有新會長時也先保留原本的資料。
 */
function syncChairs_() {
  var chairs = chairMap_(), today = today_(), told = {};
  activeSessions_().forEach(function (s) {
    var c = chairs[s['分會編號']];
    if (!c || s['日期'] < today || (s['會長姓名'] === c['姓名'] && s['會長電話'] === c['手機'])) return;
    var who = s['認領人編號'], changed = { '會長姓名': c['姓名'], '會長電話': c['手機'] };
    if (who) changed['更新時間'] = now_();
    update_('場次', s, changed);
    if (who && !told[who + s['分會編號']]) {
      told[who + s['分會編號']] = 1;
      notify_([who], branchOf_(s)['分會'] + '的會長聯絡資料已更新，現在的會長是 ' + c['姓名'] + '，請到「我的認領」查看電話。', s);
    }
  });
}

function checkUpload_(req) { return { items: checkRows_(uploadRole_(req), req.rows, req.month) }; }

function publish_(req) {
  return withLock_(function () {
    var actor = requirePerson_(req.token);
    var role = uploadRole_(req);
    var items = checkRows_(role, req.rows, req.month);
    if (items.some(function (v) { return v.errors.length; })) return { published: 0, items: items };
    var openAt = String(req.openAt || '').replace('T', ' ').slice(0, 16);
    if (openAt && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(openAt)) throw appError_('INPUT', '開放時間格式不正確。');
    var joint = {}, chairs = chairMap_();
    var add = items.filter(function (v) { return !v.dup; });
    insertMany_('場次', add.map(function (v) {
      var c = chairs[v.branchId] || {};
      if (v.joint && !joint[v.joint]) joint[v.joint] = newId_('J');
      return {
        '場次編號': newId_('S'), '聯合場次編號': v.joint ? joint[v.joint] : '', '分會編號': v.branchId,
        '日期': v.date, '時間': v.time, '地點': v.place, '會長姓名': c['姓名'], '會長電話': c['手機'],
        '開放時間': openAt, '上傳人編號': actor['人員編號']
      };
    }));
    return { published: add.length, skipped: items.length - add.length };
  });
}
