// 自動產生，請勿直接修改。來源：apps-script/*.gs

/** 全平台共用的設定。LINE 的 Channel ID 與簽章密鑰放在「指令碼屬性」，不寫在程式裡。 */
var ROLE = { SPEAKER: '宣講員', CHAIR: '分會會長', MASTER: '輔導法師', ADMIN: '管理員' };
var APPROVED = '已核准';
var PENDING = '待核准';
var REJECTED = '已拒絕';

var SESSION_DAYS = 30;        // 登入後多久要重新登入
var TICKET_MINUTES = 30;      // 第一次登入填資料的時限
var MAX_FAILS = 5;            // 姓名手機連續填錯次數
var LOCK_SECONDS = 3600;      // 填錯太多次後暫停多久

/** 分頁名稱與欄位。程式依欄位名稱讀寫，所以欄位順序可以調整，但名稱不可更改。 */
var TABLES = {
  '人員': ['人員編號', '姓名', '手機', '職稱', 'Email', '區協會', '督導區', '啟用', 'LINE編號', '綁定時間', '憑證版本'],
  '身分': ['身分編號', '人員編號', '身分', '區協會', '督導區', '分會編號', '核准狀態', '核准人', '核准時間'],
  '分會': ['分會編號', '區協會', '督導區', '別分院', '分會'],
  '場次': ['場次編號', '聯合場次編號', '分會編號', '日期', '時間', '地點', '會長姓名', '會長電話', '開放時間', '認領人編號', '認領時間', '更新時間'],
  '宣講紀錄': ['場次編號', '聯合場次編號', '宣講員編號', '篇名', '聽眾人數', '填寫時間'],
  '宣講心得': ['場次編號', '宣講員編號', '心得', '填寫時間', '更新時間'],
  '回饋': ['場次編號', '回饋人編號', '身分', '內容', '填寫時間', '更新時間'],
  '取消紀錄': ['場次編號', '宣講員編號', '取消人編號', '原因', '取消時間'],
  '通知': ['通知編號', '收件人編號', '內容', '時間'],
  '題庫': ['關卡', '情境', '選項', '建議答案', '回饋語'],
  '遊戲進度': ['人員編號', '種子數', '已種下數', '最後遊玩日'],
  '登入申請': ['申請編號', 'LINE編號', '姓名', '手機', '申請身分', '區協會', '督導區', '分會編號', '人員編號', '狀態', '申請時間', '處理人', '處理時間'],
  '名單匯入': ['身分', '姓名', '手機', '職稱', 'Email', '區協會', '督導區', '別分院', '分會', '匯入結果']
};

/** 試算表讀寫。每次請求只讀一次同一分頁，寫入後同步更新記憶體內容。 */
var _tables = {};

function resetDb_() { _tables = {}; }

function table_(name) {
  if (_tables[name]) return _tables[name];
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('找不到分頁：' + name + '，請先執行「建立分頁」');
  var values = sheet.getDataRange().getValues();
  var head = values[0].map(String);
  TABLES[name].forEach(function (h) {
    if (head.indexOf(h) < 0) throw new Error('分頁「' + name + '」缺少欄位：' + h);
  });
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var o = { _row: r + 1 };
    var any = false;
    head.forEach(function (h, c) {
      o[h] = String(values[r][c]).trim();
      if (o[h]) any = true;
    });
    if (any) rows.push(o);
  }
  return (_tables[name] = { sheet: sheet, head: head, rows: rows, last: values.length });
}

function rows_(name) { return table_(name).rows; }

function find_(name, key, value) {
  if (!value) return null;
  return rows_(name).filter(function (r) { return r[key] === String(value); })[0] || null;
}

/** 防公式注入：可能被當成公式的文字，前面加單引號（試算表不會顯示它）。 */
function safeCell_(v) {
  var s = v === null || v === undefined ? '' : String(v);
  return /^[=+\-@'\t\r\n]/.test(s) ? "'" + s : s;
}

function insertMany_(name, list) {
  if (!list.length) return;
  var t = table_(name);
  var start = t.last + 1;
  var need = start + list.length - 1 - t.sheet.getMaxRows();
  if (need > 0) t.sheet.insertRowsAfter(t.sheet.getMaxRows(), need);
  t.sheet.getRange(start, 1, list.length, t.head.length)
    .setNumberFormat('@')
    .setValues(list.map(function (o) { return t.head.map(function (h) { return safeCell_(o[h]); }); }));
  list.forEach(function (o, i) {
    t.head.forEach(function (h) { o[h] = o[h] === null || o[h] === undefined ? '' : String(o[h]); });
    o._row = start + i;
    t.rows.push(o);
  });
  t.last += list.length;
}

function insert_(name, o) { insertMany_(name, [o]); return o; }

function update_(name, row, changes) {
  var t = table_(name);
  Object.keys(changes).forEach(function (h) {
    var c = t.head.indexOf(h);
    if (c < 0) throw new Error('沒有欄位：' + h);
    t.sheet.getRange(row._row, c + 1).setNumberFormat('@').setValue(safeCell_(changes[h]));
    row[h] = String(changes[h]);
  });
}

/** 取得鎖之後才重新讀取資料，避免兩個人同時改同一筆。 */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw appError_('BUSY', '現在使用的人較多，請稍後再試一次。');
  try {
    resetDb_();
    var out = fn();
    SpreadsheetApp.flush();
    return out;
  } finally {
    lock.releaseLock();
  }
}

function newId_(prefix) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 12); }
function now_() { return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm'); }

function normName_(s) { return String(s || '').normalize('NFKC').replace(/\s+/g, ''); }

/** 手機統一成 0912345678；容許連字號、全形、+886，以及 Excel 掉了開頭的 0。 */
function normPhone_(s) {
  var d = String(s || '').normalize('NFKC').replace(/\D/g, '');
  if (/^886\d{8,9}$/.test(d)) d = '0' + d.slice(3);
  if (/^9\d{8}$/.test(d)) d = '0' + d;
  return d;
}

/** 身分驗證：LINE ID token 驗證、登入憑證簽發與檢查。 */
function appError_(code, message) {
  var e = new Error(message);
  e.appCode = code;
  return e;
}

function prop_(key) { return PropertiesService.getScriptProperties().getProperty(key); }

function sign_(text) {
  var secret = prop_('TOKEN_SECRET');
  if (!secret) throw new Error('尚未設定 TOKEN_SECRET，請執行「建立分頁」');
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, secret)).replace(/=+$/, '');
}

function issue_(payload, seconds) {
  payload.exp = Math.floor(Date.now() / 1000) + seconds;
  var body = Utilities.base64EncodeWebSafe(JSON.stringify(payload)).replace(/=+$/, '');
  return body + '.' + sign_(body);
}

function open_(token, kind) {
  var expired = appError_('LOGIN', '登入已過期，請重新登入。');
  var parts = String(token || '').split('.');
  if (parts.length !== 2) throw expired;
  var good = sign_(parts[0]);
  var diff = good.length ^ parts[1].length;
  for (var i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ (parts[1].charCodeAt(i) || 0);
  if (diff) throw expired;
  var pad = parts[0] + '==='.slice((parts[0].length + 3) % 4);
  var p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(pad)).getDataAsString());
  if (p.k !== kind || p.exp < Date.now() / 1000) throw expired;
  return p;
}

/** 向 LINE 官方驗證 ID token，回傳 LINE 使用者編號。不相信前端自己報的編號。 */
function verifyLine_(idToken) {
  var channel = prop_('LINE_CHANNEL_ID');
  if (!channel) throw appError_('SETUP', 'LINE 登入尚未設定完成，請聯絡管理員。');
  if (!idToken) throw appError_('LINE', 'LINE 登入沒有完成，請再試一次。');
  var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post',
    payload: { id_token: String(idToken), client_id: channel },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw appError_('LINE', 'LINE 登入已過期，請再登入一次。');
  var d = JSON.parse(res.getContentText());
  if (d.iss !== 'https://access.line.me' || String(d.aud) !== channel || !(d.exp > Date.now() / 1000) || !d.sub) {
    throw appError_('LINE', 'LINE 登入驗證失敗，請再登入一次。');
  }
  return d.sub;
}

function sessionFor_(person) {
  return issue_({ k: 'session', p: person['人員編號'], v: person['憑證版本'] || '1' }, SESSION_DAYS * 86400);
}

/** 每個請求都重新確認：帳號啟用、仍有綁定、憑證未作廢。 */
function requirePerson_(token) {
  var t = open_(token, 'session');
  var person = find_('人員', '人員編號', t.p);
  if (!person || !person['LINE編號'] || (person['憑證版本'] || '1') !== t.v) {
    throw appError_('LOGIN', '登入已失效，請重新登入。');
  }
  if (person['啟用'] !== '是') throw appError_('DISABLED', '您的帳號目前停用，請聯絡管理員。');
  return person;
}

function rolesOf_(personId, status) {
  return rows_('身分').filter(function (r) {
    return r['人員編號'] === personId && r['核准狀態'] === status;
  });
}

/** 前端只傳身分編號；是否真的屬於本人、是否已核准，由這裡決定。 */
function requireRole_(person, roleId, allowed) {
  var role = rolesOf_(person['人員編號'], APPROVED).filter(function (r) { return r['身分編號'] === roleId; })[0];
  if (!role || (allowed && allowed.indexOf(role['身分']) < 0)) throw appError_('FORBIDDEN', '您沒有這項權限。');
  return role;
}

/** 法師的負責範圍：督導區空白代表整個區協會。 */
function covers_(role, area) {
  if (role['身分'] === ROLE.ADMIN) return true;
  if (role['身分'] === ROLE.CHAIR) return !!role['分會編號'] && role['分會編號'] === area['分會編號'];
  if (role['身分'] !== ROLE.MASTER) return false;
  return !!role['區協會'] && role['區協會'] === area['區協會'] &&
    (!role['督導區'] || role['督導區'] === area['督導區']);
}

/** 第一次登入的名單核對，以及法師、管理員的核准。 */
function login_(req) {
  var line = verifyLine_(req.idToken);
  var person = find_('人員', 'LINE編號', line);
  if (person) {
    if (person['啟用'] !== '是') throw appError_('DISABLED', '您的帳號目前停用，請聯絡管理員。');
    return { state: 'ok', token: sessionFor_(person), me: me_(person) };
  }
  var mine = rows_('登入申請').filter(function (a) { return a['LINE編號'] === line; });
  var last = mine[mine.length - 1];
  if (last && last['狀態'] === PENDING) return { state: 'pending', role: last['申請身分'] };
  return {
    state: 'new',
    rejected: !!last && last['狀態'] === REJECTED,
    ticket: issue_({ k: 'ticket', l: line }, TICKET_MINUTES * 60),
    branches: rows_('分會').map(branchView_)
  };
}

function branchView_(b) {
  return { id: b['分會編號'], assoc: b['區協會'], district: b['督導區'], name: b['分會'] };
}

function failKey_(line) { return 'fail_' + line; }

function checkFails_(line) {
  if (Number(CacheService.getScriptCache().get(failKey_(line)) || 0) >= MAX_FAILS) {
    throw appError_('LOCKED', '填寫次數太多，請一小時後再試，或按「請法師協助確認」。');
  }
}

function addFail_(line) {
  var c = CacheService.getScriptCache();
  c.put(failKey_(line), String(Number(c.get(failKey_(line)) || 0) + 1), LOCK_SECONDS);
}

/** 名單比對：姓名與手機都要相符，而且只能有一筆。 */
function matchPerson_(name, phone, role) {
  if (!name || !phone) return null;
  var hits = rows_('人員').filter(function (p) {
    return p['啟用'] === '是' && normName_(p['姓名']) === name && normPhone_(p['手機']) === phone &&
      rows_('身分').some(function (r) { return r['人員編號'] === p['人員編號'] && r['身分'] === role; });
  });
  return hits.length === 1 ? hits[0] : null;
}

/**
 * req.help = true 代表「請法師協助確認」。
 * 宣講員姓名手機相符就直接綁定；會長、法師、管理員一律建立申請等候核准。
 */
function register_(req) {
  var line = open_(req.ticket, 'ticket').l;
  var name = normName_(req.name).slice(0, 40);
  var phone = normPhone_(req.phone).slice(0, 15);
  var role = req.role;
  if ([ROLE.SPEAKER, ROLE.CHAIR, ROLE.MASTER, ROLE.ADMIN].indexOf(role) < 0) throw appError_('INPUT', '請選擇身分。');
  if (!name) throw appError_('INPUT', '請填寫姓名。');
  if (phone.length < 9) throw appError_('INPUT', '請填寫完整的手機號碼。');
  if (!req.help) checkFails_(line);

  return withLock_(function () {
    if (find_('人員', 'LINE編號', line)) throw appError_('LOGIN', '您已完成登入設定，請重新登入。');
    var person = matchPerson_(name, phone, role);

    if (!req.help && role !== ROLE.ADMIN && !person) {
      addFail_(line);
      return { state: 'nomatch' };
    }
    if (person && person['LINE編號']) {
      checkFails_(line);
      addFail_(line);
      notifyAdmins_('「' + name + '」的名單已綁定其他 LINE，又有人用相同的姓名手機登入，請確認。');
      return { state: 'taken' };
    }
    if (role === ROLE.SPEAKER && person && !req.help) {
      bind_(person, line);
      return { state: 'ok', token: sessionFor_(person), me: me_(person) };
    }

    var area = applyArea_(req, role, person);
    rows_('登入申請').forEach(function (a) {
      if (a['LINE編號'] === line && a['狀態'] === PENDING) update_('登入申請', a, { '狀態': '已取代' });
    });
    insert_('登入申請', {
      '申請編號': newId_('A'), 'LINE編號': line, '姓名': name, '手機': phone, '申請身分': role,
      '區協會': area['區協會'], '督導區': area['督導區'], '分會編號': area['分會編號'],
      '人員編號': person ? person['人員編號'] : '', '狀態': PENDING, '申請時間': now_()
    });
    return { state: 'pending', role: role };
  });
}

/** 申請要送給哪一區：以分會名單裡真實存在的區域為準。 */
function applyArea_(req, role, person) {
  if (role === ROLE.ADMIN) return { '區協會': '', '督導區': '', '分會編號': '' };
  if (role === ROLE.CHAIR) {
    var b = find_('分會', '分會編號', req.branchId);
    if (!b) throw appError_('INPUT', '請選擇分會。');
    return b;
  }
  var hit = rows_('分會').filter(function (x) {
    return x['區協會'] === req.assoc && (x['督導區'] === req.district || (role === ROLE.MASTER && !req.district));
  })[0];
  if (!hit) throw appError_('INPUT', '請選擇區域。');
  return { '區協會': hit['區協會'], '督導區': req.district || '', '分會編號': '' };
}

function bind_(person, line) {
  update_('人員', person, { 'LINE編號': line, '綁定時間': now_(), '憑證版本': String(Number(person['憑證版本'] || 0) + 1) });
}

function roleView_(r) {
  var b = r['分會編號'] ? find_('分會', '分會編號', r['分會編號']) : null;
  var scope = r['身分'] === ROLE.ADMIN ? '全平台' : b ? b['分會'] : r['督導區'] || r['區協會'];
  return { id: r['身分編號'], role: r['身分'], scope: scope };
}

function me_(person) {
  var id = person['人員編號'];
  var asked = rows_('登入申請').filter(function (a) { return a['人員編號'] === id && a['狀態'] === PENDING; })
    .map(function (a) { return a['申請身分']; });
  return {
    name: person['姓名'], title: person['職稱'], assoc: person['區協會'], district: person['督導區'],
    roles: rolesOf_(id, APPROVED).map(roleView_),
    waiting: rolesOf_(id, PENDING).map(function (r) {
      var v = roleView_(r);
      v.asked = asked.indexOf(r['身分']) >= 0;
      return v;
    }),
    notices: rows_('通知').filter(function (n) { return n['收件人編號'] === id; }).slice(-5).reverse()
      .map(function (n) { return { text: n['內容'], at: n['時間'] }; })
  };
}

/** 已登入的人，為名單上另一個待核准的身分送出申請（例如宣講員同時是會長）。 */
function askRole_(req) {
  requirePerson_(req.token);
  return withLock_(function () {
    var person = requirePerson_(req.token);
    var r = rolesOf_(person['人員編號'], PENDING).filter(function (x) { return x['身分編號'] === req.askId; })[0];
    if (!r) throw appError_('INPUT', '找不到這個身分。');
    var dup = rows_('登入申請').some(function (a) {
      return a['人員編號'] === person['人員編號'] && a['申請身分'] === r['身分'] && a['狀態'] === PENDING;
    });
    if (!dup) {
      insert_('登入申請', {
        '申請編號': newId_('A'), 'LINE編號': person['LINE編號'], '姓名': normName_(person['姓名']), '手機': normPhone_(person['手機']),
        '申請身分': r['身分'], '區協會': r['區協會'], '督導區': r['督導區'], '分會編號': r['分會編號'],
        '人員編號': person['人員編號'], '狀態': PENDING, '申請時間': now_()
      });
    }
    return { me: me_(person) };
  });
}

/** 誰能處理：宣講員與會長由該區法師或管理員；法師只能由管理員；管理員只能由試算表選單。 */
function canHandle_(role, app) {
  if (app['申請身分'] === ROLE.ADMIN) return false;
  if (role['身分'] === ROLE.ADMIN) return true;
  return role['身分'] === ROLE.MASTER && app['申請身分'] !== ROLE.MASTER && covers_(role, app);
}

/** 可對應的名單：同身分、同區、啟用中；尚未綁定，或已綁定的就是申請人本人。 */
function candidates_(role, app) {
  return rows_('身分').filter(function (r) {
    if (r['身分'] !== app['申請身分']) return false;
    if (role['身分'] !== ROLE.ADMIN && !covers_(role, r)) return false;
    var p = find_('人員', '人員編號', r['人員編號']);
    return p && p['啟用'] === '是' && (!p['LINE編號'] || p['LINE編號'] === app['LINE編號']);
  }).map(function (r) {
    var p = find_('人員', '人員編號', r['人員編號']);
    return { person: p, role: r, sameName: normName_(p['姓名']) === app['姓名'], samePhone: !!app['手機'] && normPhone_(p['手機']) === app['手機'] };
  });
}

function listApplications_(req) {
  var role = requireRole_(requirePerson_(req.token), req.roleId, [ROLE.MASTER, ROLE.ADMIN]);
  return {
    items: rows_('登入申請').filter(function (a) { return a['狀態'] === PENDING && canHandle_(role, a); })
      .slice(0, 50).map(function (a) {
        var q = normName_(req.appId === a['申請編號'] ? req.search : '');
        var list = candidates_(role, a).filter(function (c) {
          if (a['人員編號']) return c.person['人員編號'] === a['人員編號'];
          return c.sameName || c.samePhone || (q && normName_(c.person['姓名']).indexOf(q) >= 0);
        });
        var b = find_('分會', '分會編號', a['分會編號']);
        return {
          id: a['申請編號'], name: a['姓名'], phone: a['手機'], role: a['申請身分'], at: a['申請時間'],
          area: [a['區協會'], a['督導區'], b ? b['分會'] : ''].filter(String).join('・'),
          matched: !!a['人員編號'],
          candidates: list.slice(0, 10).map(function (c) {
            return { roleId: c.role['身分編號'], name: c.person['姓名'], phone: c.person['手機'], scope: roleView_(c.role).scope, sameName: c.sameName, samePhone: c.samePhone };
          })
        };
      })
  };
}

function decide_(req) {
  requirePerson_(req.token);
  return withLock_(function () {
    var actor = requirePerson_(req.token);
    var role = requireRole_(actor, req.roleId, [ROLE.MASTER, ROLE.ADMIN]);
    var app = find_('登入申請', '申請編號', req.appId);
    if (!app || !canHandle_(role, app)) throw appError_('FORBIDDEN', '您不能處理這筆申請。');
    if (app['狀態'] !== PENDING) throw appError_('DONE', '這筆申請已經處理過了。');
    if (req.approve !== true) {
      finish_(app, REJECTED, actor['人員編號']);
      return {};
    }
    var c = candidates_(role, app).filter(function (x) { return x.role['身分編號'] === req.candidateId; })[0];
    if (!c || (app['人員編號'] && app['人員編號'] !== c.person['人員編號'])) {
      throw appError_('INPUT', '請先選擇名單上的人。');
    }
    approve_(app, c.person, c.role, actor['人員編號']);
    return {};
  });
}

function approve_(app, person, role, actorId) {
  var owner = find_('人員', 'LINE編號', app['LINE編號']);
  if (owner && owner['人員編號'] !== person['人員編號']) throw appError_('DONE', '這個 LINE 已綁定名單上的另一位。');
  if (!person['LINE編號']) bind_(person, app['LINE編號']);
  if (role['核准狀態'] !== APPROVED) {
    update_('身分', role, { '核准狀態': APPROVED, '核准人': actorId, '核准時間': now_() });
  }
  update_('登入申請', app, { '人員編號': person['人員編號'] });
  finish_(app, APPROVED, actorId);
}

function finish_(app, status, actorId) {
  update_('登入申請', app, { '狀態': status, '處理人': actorId, '處理時間': now_() });
}

function notifyAdmins_(text) {
  insertMany_('通知', rows_('身分').filter(function (r) { return r['身分'] === ROLE.ADMIN && r['核准狀態'] === APPROVED; })
    .map(function (r) { return { '通知編號': newId_('N'), '收件人編號': r['人員編號'], '內容': text, '時間': now_() }; }));
}

/** 管理員查名單。 */
function searchPeople_(req) {
  requireRole_(requirePerson_(req.token), req.roleId, [ROLE.ADMIN]);
  var q = normName_(req.search);
  if (!q) throw appError_('INPUT', '請輸入姓名。');
  return {
    items: rows_('人員').filter(function (p) { return normName_(p['姓名']).indexOf(q) >= 0; }).slice(0, 20).map(function (p) {
      return {
        id: p['人員編號'], name: p['姓名'], phone: p['手機'], area: [p['區協會'], p['督導區']].filter(String).join('・'),
        roles: rows_('身分').filter(function (r) { return r['人員編號'] === p['人員編號']; }).map(function (r) { return r['身分']; }),
        bound: !!p['LINE編號'], active: p['啟用'] === '是'
      };
    })
  };
}

/** 解除綁定：舊的登入立即失效；會長、法師身分要重新核准。 */
function unbind_(req) {
  requirePerson_(req.token);
  return withLock_(function () {
    var actor = requirePerson_(req.token);
    requireRole_(actor, req.roleId, [ROLE.ADMIN]);
    var p = find_('人員', '人員編號', req.personId);
    if (!p) throw appError_('INPUT', '找不到這個人。');
    if (p['人員編號'] === actor['人員編號']) throw appError_('INPUT', '不能解除自己的綁定。');
    update_('人員', p, { 'LINE編號': '', '綁定時間': '', '憑證版本': String(Number(p['憑證版本'] || 1) + 1) });
    rolesOf_(p['人員編號'], APPROVED).forEach(function (r) {
      if (r['身分'] !== ROLE.SPEAKER) update_('身分', r, { '核准狀態': PENDING, '核准人': '', '核准時間': '' });
    });
    rows_('登入申請').forEach(function (a) {
      if (a['人員編號'] === p['人員編號'] && a['狀態'] === PENDING) finish_(a, REJECTED, actor['人員編號']);
    });
    return {};
  });
}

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

/** 網頁呼叫的唯一入口。前端以 text/plain 傳 JSON，避免瀏覽器先送 OPTIONS（Apps Script 不支援）。 */
function doPost(e) {
  var out;
  try {
    resetDb_();
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var routes = {
      login: login_, register: register_, askRole: askRole_,
      me: function (r) { return { me: me_(requirePerson_(r.token)) }; },
      sessions: listSessions_, applications: listApplications_, decide: decide_,
      searchPeople: searchPeople_, unbind: unbind_
    };
    if (!Object.prototype.hasOwnProperty.call(routes, req.action)) throw appError_('INPUT', '沒有這項功能。');
    out = { ok: true, data: routes[req.action](req) };
  } catch (err) {
    if (!err.appCode) console.error(err.stack || String(err));
    out = { ok: false, code: err.appCode || 'ERROR', message: err.appCode ? err.message : '系統忙碌或發生錯誤，請稍後再試。' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() { return ContentService.createTextOutput('宣講平台後端運作中'); }

/** 試算表上方「宣講平台」選單。只有能開啟試算表的人看得到。 */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('宣講平台')
    .addItem('1. 建立分頁', 'menuSetup')
    .addItem('2. 設定 LINE Channel ID', 'menuLine')
    .addItem('3. 匯入名單', 'menuImport')
    .addItem('4. 核准管理員', 'menuApproveAdmin')
    .addSeparator()
    .addItem('載入假資料（測試用）', 'menuFakeData')
    .addToUi();
}

function menuSetup() { setup_(); SpreadsheetApp.getUi().alert('分頁已建立完成。'); }

function menuLine() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('請貼上 LINE Login 的 Channel ID（純數字）', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var id = r.getResponseText().trim();
  if (!/^\d+$/.test(id)) { ui.alert('Channel ID 應該是純數字，請再確認。'); return; }
  PropertiesService.getScriptProperties().setProperty('LINE_CHANNEL_ID', id);
  ui.alert('已設定完成。');
}

function menuImport() {
  var r = withLock_(importRoster_);
  SpreadsheetApp.getUi().alert('匯入完成：成功 ' + r.done + ' 筆，有問題 ' + r.bad + ' 筆。\n請看「名單匯入」分頁最後一欄。');
}

function menuFakeData() {
  var ui = SpreadsheetApp.getUi();
  resetDb_();
  if (rows_('人員').length) { ui.alert('「人員」分頁已有資料，為避免混入假資料，沒有執行。'); return; }
  withLock_(fakeData_);
  ui.alert('假資料已載入。正式使用前，請另建一份新的試算表。');
}

function menuApproveAdmin() {
  var ui = SpreadsheetApp.getUi();
  resetDb_();
  var list = rows_('登入申請').filter(function (a) { return a['申請身分'] === ROLE.ADMIN && a['狀態'] === PENDING; });
  if (!list.length) { ui.alert('目前沒有管理員申請。請先在網頁登入，並選「我是管理員」。'); return; }
  list.forEach(function (a) {
    var ok = ui.alert('核准管理員？', a['姓名'] + '　' + a['手機'] + '\n申請時間：' + a['申請時間'], ui.ButtonSet.YES_NO);
    if (ok === ui.Button.YES) withLock_(function () { approveAdmin_(a['申請編號']); });
  });
  ui.alert('處理完成，請回到網頁重新整理。');
}

function approveAdmin_(appId) {
  var app = find_('登入申請', '申請編號', appId);
  if (!app || app['狀態'] !== PENDING || app['申請身分'] !== ROLE.ADMIN) return;
  var person = rows_('人員').filter(function (p) {
    return !p['LINE編號'] && p['啟用'] === '是' && normName_(p['姓名']) === app['姓名'] && normPhone_(p['手機']) === app['手機'];
  })[0] || insert_('人員', { '人員編號': newId_('P'), '姓名': app['姓名'], '手機': app['手機'], '啟用': '是', '憑證版本': '1' });
  var role = rows_('身分').filter(function (r) { return r['人員編號'] === person['人員編號'] && r['身分'] === ROLE.ADMIN; })[0] ||
    insert_('身分', { '身分編號': newId_('R'), '人員編號': person['人員編號'], '身分': ROLE.ADMIN, '核准狀態': PENDING });
  approve_(app, person, role, '試算表選單');
}

function setup_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABLES).forEach(function (name) {
    if (ss.getSheetByName(name)) return;
    var sheet = ss.insertSheet(name);
    var head = TABLES[name];
    // 全部設為純文字，電話才不會掉開頭的 0，日期也不會被改格式。
    sheet.getRange(1, 1, sheet.getMaxRows(), head.length).setNumberFormat('@');
    sheet.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#e3efe9');
    sheet.setFrozenRows(1);
  });
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TOKEN_SECRET')) {
    props.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
  }
  resetDb_();
}

/** 把「名單匯入」分頁轉成人員、身分、分會。已匯入的列會略過，可以重複執行。 */
function importRoster_() {
  var done = 0, bad = 0;
  var people = {}, roles = {}, branches = {};
  function personKey(name, phone, assoc, district) {
    return phone ? name + '|' + phone : name + '|' + assoc + '|' + district;
  }
  function roleKey(pid, r) { return [pid, r['身分'], r['區協會'], r['督導區'], r['分會編號']].join('|'); }
  rows_('人員').forEach(function (p) {
    people[personKey(normName_(p['姓名']), normPhone_(p['手機']), p['區協會'], p['督導區'])] = p;
  });
  rows_('身分').forEach(function (r) { roles[roleKey(r['人員編號'], r)] = r; });
  rows_('分會').forEach(function (b) { branches[[b['區協會'], b['督導區'], b['分會']].join('|')] = b; });

  var newPeople = [], newRoles = [], newBranches = [], results = [];
  rows_('名單匯入').forEach(function (x) {
    if (x['匯入結果'].indexOf('完成') === 0) return;
    var name = normName_(x['姓名']), phone = normPhone_(x['手機']), role = x['身分'];
    var err = [ROLE.SPEAKER, ROLE.CHAIR, ROLE.MASTER].indexOf(role) < 0 ? '身分須為宣講員、分會會長或輔導法師'
      : !name ? '缺少姓名'
      : !x['區協會'] ? '缺少區協會'
      : role !== ROLE.MASTER && !x['督導區'] ? '缺少督導區'
      : role === ROLE.CHAIR && !x['分會'] ? '缺少分會'
      : role === ROLE.CHAIR && !phone ? '會長需要電話' : '';
    if (err) { bad++; results.push([x, '問題：' + err]); return; }

    var branchId = '';
    if (role === ROLE.CHAIR) {
      var bk = [x['區協會'], x['督導區'], x['分會']].join('|');
      if (!branches[bk]) {
        branches[bk] = { '分會編號': newId_('B'), '區協會': x['區協會'], '督導區': x['督導區'], '別分院': x['別分院'], '分會': x['分會'] };
        newBranches.push(branches[bk]);
      }
      branchId = branches[bk]['分會編號'];
    }
    var pk = personKey(name, phone, x['區協會'], x['督導區']);
    var p = people[pk];
    if (!p) {
      p = people[pk] = {
        '人員編號': newId_('P'), '姓名': name, '手機': phone, '職稱': x['職稱'], 'Email': x['Email'],
        '區協會': x['區協會'], '督導區': x['督導區'], '啟用': '是', '憑證版本': '1'
      };
      newPeople.push(p);
    }
    var r = {
      '身分編號': newId_('R'), '人員編號': p['人員編號'], '身分': role, '區協會': x['區協會'], '督導區': x['督導區'], '分會編號': branchId,
      '核准狀態': role === ROLE.SPEAKER ? APPROVED : PENDING
    };
    var rk = roleKey(p['人員編號'], r);
    if (roles[rk]) { results.push([x, '完成（名單上已有，略過）']); }
    else { roles[rk] = r; newRoles.push(r); results.push([x, phone ? '完成' : '完成（沒有手機，登入時需法師確認）']); }
    done++;
  });
  insertMany_('分會', newBranches);
  insertMany_('人員', newPeople);
  insertMany_('身分', newRoles);
  writeResults_(results);
  return { done: done, bad: bad };
}

/** 一次寫回整欄結果，兩千多筆逐格寫會超過執行時間。 */
function writeResults_(results) {
  if (!results.length) return;
  var t = table_('名單匯入');
  var col = t.head.indexOf('匯入結果') + 1;
  results.forEach(function (r) { r[0]['匯入結果'] = r[1]; });
  var out = [];
  for (var i = 2; i <= t.last; i++) out.push(['']);
  t.rows.forEach(function (x) { out[x._row - 2] = [safeCell_(x['匯入結果'])]; });
  t.sheet.getRange(2, col, out.length, 1).setValues(out);
}

/** 全部為虛構資料。 */
function fakeData_() {
  var list = [
    ['輔導法師', '示範法師甲', '0900-000-001', '法師', '示範北區協會', '', '', ''],
    ['輔導法師', '示範法師乙', '0900-000-002', '法師', '示範中區協會', '中一督導區', '', ''],
    ['分會會長', '陳示範', '0900-000-011', '會長', '示範北區協會', '北一督導區', '示範道場甲', '蓮花分會'],
    ['分會會長', '林示範', '0900-000-012', '會長', '示範北區協會', '北二督導區', '示範道場甲', '清涼分會'],
    ['分會會長', '黃示範', '0900-000-013', '會長', '示範中區協會', '中一督導區', '示範道場乙', '菩提分會'],
    ['宣講員', '王示範', '0900-000-021', '宣講員', '示範北區協會', '北一督導區', '', ''],
    ['宣講員', '李示範', '', '宣講員', '示範北區協會', '北一督導區', '', ''],
    ['宣講員', '張示範', '0900-000-023', '宣講員', '示範中區協會', '中一督導區', '', ''],
    ['宣講員', '陳示範', '0900-000-011', '宣講員', '示範北區協會', '北一督導區', '', '']
  ];
  insertMany_('名單匯入', list.map(function (a) {
    return { '身分': a[0], '姓名': a[1], '手機': a[2], '職稱': a[3], '區協會': a[4], '督導區': a[5], '別分院': a[6], '分會': a[7] };
  }));
  importRoster_();
  var wang = rows_('人員').filter(function (p) { return p['姓名'] === '王示範'; })[0];
  function day(n) { return Utilities.formatDate(new Date(Date.now() + n * 86400000), 'Asia/Taipei', 'yyyy-MM-dd'); }
  function add(branch, days, time, place, who) {
    var b = rows_('分會').filter(function (x) { return x['分會'] === branch; })[0];
    var r = rows_('身分').filter(function (x) { return x['分會編號'] === b['分會編號']; })[0];
    var c = find_('人員', '人員編號', r['人員編號']);
    insert_('場次', {
      '場次編號': newId_('S'), '分會編號': b['分會編號'], '日期': day(days), '時間': time, '地點': place,
      '會長姓名': c['姓名'], '會長電話': c['手機'], '認領人編號': who || '', '認領時間': who ? now_() : ''
    });
  }
  add('蓮花分會', 10, '19:00', '蓮花講堂（虛構）', wang['人員編號']);
  add('蓮花分會', 24, '19:00', '蓮花講堂（虛構）');
  add('清涼分會', 15, '14:00', '清涼講堂（虛構）');
  add('菩提分會', 18, '19:30', '菩提會館（虛構）');
}
