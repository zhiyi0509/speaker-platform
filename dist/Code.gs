// 自動產生，請勿直接修改。來源：apps-script/*.gs

/** 全平台共用的設定。LINE、Google 的編號與簽章密鑰放在「指令碼屬性」，不寫在程式裡。 */
var ROLE = { SPEAKER: '宣講員', CHAIR: '分會會長', MASTER: '輔導法師', ADMIN: '管理員' };
var APPROVED = '已核准';
var PENDING = '待核准';
var REJECTED = '已拒絕';
var WAITING = '待填會長姓名和手機';
var RETIRED = '已卸任';   // 換會長後，原會長的會長身分

/** 登入方式 → 欄位名稱。「人員」與「登入申請」用相同的欄位名稱。 */
var LOGIN_COL = { LINE: 'LINE編號', Google: 'Google編號', Email: '登入信箱', Phone: '帳號手機' };
var LOGIN_NAME = { LINE: 'LINE', Google: 'Google', Email: 'Email', Phone: '手機號碼和密碼' };
var PASS_MIN = 8;             // 平台帳號的密碼最少幾個字
var TEMP_HOURS = 24;          // 法師或管理員重設的臨時密碼，幾小時內有效

var CODE_MINUTES = 10;        // Email 驗證碼的有效時間
var CODE_TRIES = 5;           // 每組驗證碼最多試幾次
var CODES_PER_EMAIL = 5;      // 同一信箱每小時最多寄幾次
var CODES_PER_HOUR = 300;     // 全平台每小時最多寄幾封驗證碼，避免有人惡意耗光額度
var MAIL_RESERVE = 20;        // 每天保留給取消、異動通知的寄信額度
var WAIT_DAYS = 7;            // 等候核准時，不用重新登入就能查看結果的天數

var MERGED = '已合併';     // 同一位法師的多個督導區合併成一列後，多出來的那幾列

var SESSION_DAYS = 30;        // 登入後多久要重新登入
var TICKET_MINUTES = 30;      // 第一次登入填資料的時限
var MAX_FAILS = 5;            // 姓名手機連續填錯次數
var LOCK_SECONDS = 3600;      // 填錯太多次後暫停多久

/** 分頁名稱與欄位。程式依欄位名稱讀寫，所以欄位順序可以調整，但名稱不可更改。 */
var TABLES = {
  '人員': ['人員編號', '姓名', '手機', '職稱', 'Email', '區協會', '督導區', '啟用', 'LINE編號', '綁定時間', '憑證版本', 'Google編號', '登入信箱', '帳號手機', '密碼雜湊'],
  '身分': ['身分編號', '人員編號', '身分', '區協會', '督導區', '分會編號', '核准狀態', '核准人', '核准時間'],
  '分會': ['分會編號', '區協會', '督導區', '別分院', '分會'],
  '場次': ['場次編號', '聯合場次編號', '分會編號', '日期', '時間', '地點', '會長姓名', '會長電話', '開放時間', '認領人編號', '認領時間', '更新時間', '狀態', '上傳人編號'],
  '宣講紀錄': ['場次編號', '聯合場次編號', '宣講員編號', '篇名', '聽眾人數', '填寫時間'],
  '宣講心得': ['場次編號', '宣講員編號', '心得', '填寫時間', '更新時間'],
  '回饋': ['場次編號', '回饋人編號', '身分', '內容', '填寫時間', '更新時間'],
  '取消紀錄': ['場次編號', '宣講員編號', '取消人編號', '原因', '取消時間'],
  '通知': ['通知編號', '收件人編號', '內容', '時間', '場次編號'],
  '題庫': ['關卡', '情境', '選項', '建議答案', '回饋語'],
  '遊戲進度': ['人員編號', '種子數', '已種下數', '最後遊玩日'],
  '登入申請': ['申請編號', 'LINE編號', '姓名', '手機', '申請身分', '區協會', '督導區', '分會編號', '人員編號', '狀態', '申請時間', '處理人', '處理時間', 'Google編號', '登入信箱', '帳號手機', '密碼雜湊'],
  '名單匯入': ['身分', '姓名', '手機', '職稱', 'Email', '區協會', '督導區', '別分院', '分會', '匯入結果']
};

/** 試算表讀寫。每次請求只讀一次同一分頁，寫入後同步更新記憶體內容。 */
var _tables = {};

/** 程式更新後還沒補上分頁或欄位。告訴管理員該做什麼，不要只說系統忙碌。 */
function needSetup_(detail) {
  console.error(detail);
  return appError_('SETUP', '平台剛更新，還差一個步驟。請管理員到試算表，點「宣講平台」→「1. 建立或更新分頁」。');
}

function resetDb_() { _tables = {}; }

function table_(name) {
  if (_tables[name]) return _tables[name];
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw needSetup_('找不到分頁：' + name);
  var values = sheet.getDataRange().getValues();
  var head = values[0].map(String);
  TABLES[name].forEach(function (h) {
    if (head.indexOf(h) < 0) throw needSetup_('分頁「' + name + '」缺少欄位：' + h);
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

/** 比對地名用：忽略空格與「臺／台」的差別。 */
function normPlace_(s) { return normName_(s).replace(/臺/g, '台'); }

/** 直接在「分會」分頁手填的分會沒有編號，在這裡補上。沒有編號會讓不同分會混在一起。 */
function fillBranchIds_() {
  var seen = {};
  rows_('分會').forEach(function (b) {
    if (b['分會'] && (!b['分會編號'] || seen[b['分會編號']])) update_('分會', b, { '分會編號': newId_('B') });
    seen[b['分會編號']] = 1;
  });
}

/** 手機統一成 0912345678；容許連字號、全形、+886，以及 Excel 掉了開頭的 0。+886 後面多打一個 0 也可以。 */
function normPhone_(s) {
  var d = String(s || '').normalize('NFKC').replace(/\D/g, '');
  d = d.replace(/^(?:00)?8860?(\d{8,9})$/, '0$1');
  if (/^9\d{8}$/.test(d)) d = '0' + d;
  return d;
}

/** 身分驗證：LINE、Google、Email 驗證碼、平台帳號，以及登入憑證的簽發與檢查。 */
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
  var p = JSON.parse(Utilities.newBlob(unb64_(parts[0])).getDataAsString());
  if (p.k !== kind || p.exp < Date.now() / 1000) throw expired;
  return p;
}

/** 確認登入的人是誰，回傳 { kind: 登入方式, id: 編號 }。不可在 withLock_ 裡面呼叫。 */
function identity_(req) {
  var kind = req.method || 'LINE';
  if (kind === 'LINE') return { kind: kind, id: verifyLine_(req.idToken) };
  if (kind === 'Google') return { kind: kind, id: verifyGoogle_(req.credential, req.nonce) };
  if (kind === 'Email') return { kind: kind, id: verifyCode_(req.email, req.code) };
  if (kind === 'Phone') return verifyPassword_(req.phone, req.password);
  throw appError_('INPUT', '沒有這種登入方式。');
}
function tokenFor_(k, who, seconds) { return issue_({ k: k, t: who.kind, l: who.id, h: who.hash }, seconds); }
function whoFrom_(token, k) { var p = open_(token, k); return { kind: p.t || 'LINE', id: p.l, hash: p.h }; }

/** 網頁用來決定要顯示哪些登入方式。用戶端 ID 本來就是公開的。 */
function options_() { return { google: prop_('GOOGLE_CLIENT_ID') || '', phone: true }; }

/** 這個人（或這筆申請）用哪些方式登入。 */
function idsOf_(row) {
  var out = {};
  Object.keys(LOGIN_COL).forEach(function (k) { if (row[LOGIN_COL[k]]) out[LOGIN_COL[k]] = row[LOGIN_COL[k]]; });
  return out;
}
function kindsOf_(row) { return Object.keys(LOGIN_COL).filter(function (k) { return !!row[LOGIN_COL[k]]; }); }
function bound_(row) { return kindsOf_(row).length > 0; }

function unb64_(s) { return Utilities.base64DecodeWebSafe(s + '==='.slice((s.length + 3) % 4)); }
function hex_(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }

/** Google 簽章用的公開金鑰，會定期更換。快取一小時；遇到沒看過的金鑰才重新下載。 */
function googleKey_(kid) {
  var c = CacheService.getScriptCache();
  function pick(text) { return (JSON.parse(text || '{"keys":[]}').keys || []).filter(function (k) { return k.kid === kid && k.kty === 'RSA'; })[0]; }
  var key = pick(c.get('google_keys'));
  if (key || c.get('google_keys_new')) return key;
  var res = UrlFetchApp.fetch('https://www.googleapis.com/oauth2/v3/certs', { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw appError_('GOOGLE', '目前連不到 Google，請稍後再試，或改用其他方式登入。');
  c.put('google_keys', res.getContentText(), 3600);
  c.put('google_keys_new', '1', 60);
  return pick(res.getContentText());
}

/** RS256（RSASSA-PKCS1-v1_5）。把簽章還原後，與應有的完整內容逐字比對。 */
function rsaOk_(text, sig, key) {
  var n = BigInt('0x' + hex_(unb64_(key.n))), s = BigInt('0x' + (hex_(sig) || '0')), size = n.toString(16).length;
  if (s >= n || hex_(unb64_(key.e)) !== '010001') return false;
  var m = s;
  for (var i = 0; i < 16; i++) m = m * m % n;   // 65537 = 2^16 + 1
  m = m * s % n;
  var tail = '003031300d060960864801650304020105000420' + hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text));
  var want = '0001' + new Array(size - 4 - tail.length + 1).join('f') + tail;
  return m.toString(16).padStart(size, '0') === want;
}

/** 驗證 Google ID token，回傳 Google 使用者編號（sub）。信箱可能更換，所以不用信箱辨認。 */
function verifyGoogle_(credential, nonce) {
  var client = prop_('GOOGLE_CLIENT_ID');
  if (!client) throw appError_('SETUP', 'Google 登入尚未設定完成，請先用其他方式登入。');
  var bad = appError_('GOOGLE', 'Google 登入沒有完成，請再試一次。');
  var p = String(credential || '').split('.');
  if (p.length !== 3 || p[0].length + p[1].length > 6000) throw bad;
  var head, d, sig;
  try {
    head = JSON.parse(Utilities.newBlob(unb64_(p[0])).getDataAsString());
    d = JSON.parse(Utilities.newBlob(unb64_(p[1])).getDataAsString());
    sig = unb64_(p[2]);
  } catch (e) { throw bad; }
  if (head.alg !== 'RS256' || d.aud !== client || ['https://accounts.google.com', 'accounts.google.com'].indexOf(d.iss) < 0 || !d.sub) throw bad;
  if (!nonce || d.nonce !== String(nonce)) throw bad;   // 防止別處取得的憑證被拿來重複使用
  if (!(Number(d.exp) > Date.now() / 1000)) throw appError_('GOOGLE', 'Google 登入已過期，請再登入一次。');
  var key = googleKey_(head.kid);
  if (!key || !rsaOk_(p[0] + '.' + p[1], sig, key)) throw bad;
  return String(d.sub);
}

function loginEmail_(v) {
  var email = String(v || '').normalize('NFKC').trim().toLowerCase();
  if (!isEmail_(email)) throw appError_('INPUT', 'Email 格式不正確，請再檢查一次。');
  return email;
}
function codeHash_(email, code) { return sign_('code|' + email + '|' + code); }

/** 寄出 6 位數驗證碼。任何人都能呼叫，所以要限制次數。試算表與記錄都不保存驗證碼。 */
function sendCode_(req) {
  var email = loginEmail_(req.email);
  var c = CacheService.getScriptCache(), key = sign_('mail|' + email), hour = now_().slice(0, 13);
  var code = withLock_(function () {
    rows_('人員'); rows_('登入申請');   // 先確認試算表可用，再寄信
    if (c.get('cool_' + key)) throw appError_('WAIT', '驗證碼剛剛寄出，請等一分鐘再重新寄送。');
    var mine = Number(c.get('sent_' + hour + key) || 0), all = Number(c.get('codes_' + hour) || 0);
    if (mine >= CODES_PER_EMAIL) throw appError_('WAIT', '這個信箱寄送次數太多，請一小時後再試，或改用其他方式登入。');
    if (all >= CODES_PER_HOUR || MailApp.getRemainingDailyQuota() <= MAIL_RESERVE) {
      throw appError_('WAIT', '目前寄信量較大，請改用 LINE 或 Google 登入，或晚一點再試。');
    }
    var n = ('00000' + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 1000000).slice(-6);
    c.put('cool_' + key, '1', 60);
    c.put('sent_' + hour + key, String(mine + 1), 3600);
    c.put('codes_' + hour, String(all + 1), 3600);
    c.put('code_' + key, JSON.stringify({ h: codeHash_(email, n), n: 0, exp: Date.now() + CODE_MINUTES * 60000 }), CODE_MINUTES * 60);
    return n;
  });
  var sent = sendMails_([{ to: email, subject: '【宣講平台】登入驗證碼 ' + code, body: '您的登入驗證碼是：' + code + '\n\n' + CODE_MINUTES + ' 分鐘內有效。請不要把驗證碼告訴任何人。\n如果不是您本人要登入，請不用理會這封信。\n\n這是系統自動寄出的信件。' }]);
  if (!sent) {
    c.remove('code_' + key); c.remove('cool_' + key);
    throw appError_('MAIL', '驗證碼寄不出去，請檢查 Email，或改用其他方式登入。');
  }
  return {};
}

/** 驗證碼只能用一次；試錯太多次就作廢。 */
function verifyCode_(rawEmail, rawCode) {
  var email = loginEmail_(rawEmail), key = 'code_' + sign_('mail|' + email);
  var code = String(rawCode || '').normalize('NFKC').replace(/\D/g, '');
  return withLock_(function () {
    var c = CacheService.getScriptCache(), v = JSON.parse(c.get(key) || 'null');
    if (!v || v.exp < Date.now()) throw appError_('CODE', '驗證碼已過期，請重新寄送。');
    if (codeHash_(email, code) === v.h) { c.remove(key); return email; }
    v.n++;
    if (v.n >= CODE_TRIES) { c.remove(key); throw appError_('CODE', '驗證碼錯誤太多次，請重新寄送。'); }
    c.put(key, JSON.stringify(v), Math.max(1, Math.ceil((v.exp - Date.now()) / 1000)));
    throw appError_('CODE', '驗證碼不正確，請再看一次信件。');
  });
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
  if (!person || !bound_(person) || (person['憑證版本'] || '1') !== t.v) {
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

/** 不再有效的身分：已卸任，或已合併到另一列。 */
function live_(r) { return r['核准狀態'] !== RETIRED && r['核准狀態'] !== MERGED; }

/** 法師可負責多個督導區，同一格用「、」分開。 */
function districts_(text) {
  var seen = {};
  return String(text || '').split(/[、,，;；\/\s]+/).filter(function (d) { var k = normPlace_(d); return k && !seen[k] && (seen[k] = 1); });
}

/** 法師的負責範圍：督導區空白代表整個區協會。 */
function covers_(role, area) {
  if (role['身分'] === ROLE.ADMIN) return true;
  if (role['身分'] === ROLE.CHAIR) return !!role['分會編號'] && role['分會編號'] === area['分會編號'];
  if (role['身分'] !== ROLE.MASTER) return false;
  if (!role['區協會'] || normPlace_(role['區協會']) !== normPlace_(area['區協會'])) return false;
  return !role['督導區'] || districts_(role['督導區']).map(normPlace_).indexOf(normPlace_(area['督導區'])) >= 0;
}

/** 平台帳號：手機號碼＋密碼，給沒有 LINE、Google、Email 的人使用。 */

/**
 * 密碼不可還原。雜湊混入「指令碼屬性」裡的密鑰，所以只拿到試算表的人無法用猜的方式算出密碼。
 * 換一份指令碼（密鑰不同）時，舊密碼會全部失效，要重新設定。
 */
function passHash_(password, salt) {
  var secret = prop_('TOKEN_SECRET');
  if (!secret) throw needSetup_('尚未設定 TOKEN_SECRET');
  var x = 'pw|' + salt + '|' + String(password).normalize('NFKC');
  for (var i = 0; i < 100; i++) x = 'pw|' + Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(x, secret, Utilities.Charset.UTF_8));
  return x.slice(3);
}
function newHash_(password) { var salt = Utilities.getUuid(); return 'v1$' + salt + '$' + passHash_(password, salt); }
/** 臨時密碼：格式為 tmp$期限$salt$雜湊 */
function tempHash_(password) { return newHash_(password).replace('v1', 'tmp$' + (Date.now() + TEMP_HOURS * 3600000)); }
function passOk_(password, stored) {
  var p = String(stored || 'v1$none$none').split('$');
  var same = passHash_(password, p[p.length - 2]) === p[p.length - 1];   // 沒有帳號時也照算，回應時間才不會不同
  return same && !!stored;
}

function accountPhone_(v) {
  var phone = normPhone_(v);
  if (phone.length < 9 || phone.length > 15) throw appError_('INPUT', '請填寫完整的手機號碼。');
  return phone;
}
function checkNewPassword_(password, phone) {
  var s = String(password || '').normalize('NFKC');
  if (s.length < PASS_MIN || s.length > 100) throw appError_('INPUT', '密碼至少要 ' + PASS_MIN + ' 個字。');
  if (/^(.)\1+$/.test(s) || s.replace(/\D/g, '') === phone || '01234567890123456789'.indexOf(s) >= 0 || '98765432109876543210'.indexOf(s) >= 0) {
    throw appError_('INPUT', '這個密碼太容易猜到，請不要用手機號碼、連續數字或相同的字。');
  }
}

/** 註冊或加上平台帳號時使用：確認手機沒有被別人註冊過。 */
function newAccount_(req) {
  var phone = accountPhone_(req.phone);
  checkNewPassword_(req.password, phone);
  assertNewAccount_({ kind: 'Phone', id: phone });
  return { kind: 'Phone', id: phone, hash: newHash_(req.password) };
}
function assertNewAccount_(who) {
  var used = find_('人員', LOGIN_COL.Phone, who.id) || appsOf_(who).some(function (a) { return a['狀態'] === PENDING && a['密碼雜湊'] !== who.hash; });
  if (used) throw appError_('USED', '這個手機號碼已經註冊過，請直接登入。忘記密碼請聯絡該區輔導法師或管理員。');
}

/** 註冊的第一步。這時還沒有寫入任何資料，核對名單成功後才會建立帳號。 */
function signup_(req) {
  var who = newAccount_(req);
  return { state: 'new', ticket: tokenFor_('ticket', who, TICKET_MINUTES * 60), branches: rows_('分會').map(branchView_), phone: who.id };
}

/** 先記一次再比對，同時送出很多次也不會超過次數。 */
function verifyPassword_(rawPhone, password) {
  var phone = accountPhone_(rawPhone), who = { kind: 'Phone', id: phone }, key = 'pw_' + phone, c = CacheService.getScriptCache();
  withLock_(function () {
    var n = Number(c.get(key) || 0);
    if (n >= MAX_FAILS) throw appError_('LOCKED', '密碼錯誤太多次，請一小時後再試，或請該區輔導法師、管理員重設密碼。');
    c.put(key, String(n + 1), LOCK_SECONDS);
  });
  var person = find_('人員', LOGIN_COL.Phone, phone), app = appsOf_(who).pop();
  who.hash = person ? person['密碼雜湊'] : app && [PENDING, REJECTED].indexOf(app['狀態']) >= 0 ? app['密碼雜湊'] : '';
  if (!passOk_(password, who.hash)) throw appError_('PASSWORD', '手機號碼或密碼不正確。連續錯 ' + MAX_FAILS + ' 次會暫停一小時。');
  c.remove(key);
  if (who.hash.indexOf('tmp$') === 0) {
    if (Number(who.hash.split('$')[1]) < Date.now()) throw appError_('PASSWORD', '臨時密碼已過期，請再請法師或管理員重設一次。');
    who.temp = true;
  }
  return who;
}

function changePassword_(person, password) {
  checkNewPassword_(password, person[LOGIN_COL.Phone]);
  if (passOk_(password, person['密碼雜湊'])) throw appError_('INPUT', '新密碼不能和原本的相同。');
  // 憑證版本加一：其他手機或電腦上的登入都會失效。
  update_('人員', person, { '密碼雜湊': newHash_(password), '憑證版本': String(Number(person['憑證版本'] || 1) + 1) });
  return { state: 'ok', token: sessionFor_(person), me: me_(person) };
}

/** 設定新密碼：用臨時密碼登入後（ticket），或本人登入後輸入目前的密碼（old）。 */
function setPassword_(req) {
  if (req.ticket) {
    var t = open_(req.ticket, 'pw');
    return withLock_(function () {
      var p = find_('人員', '人員編號', t.p);
      if (!p || p['啟用'] !== '是' || p['憑證版本'] !== t.v || p['密碼雜湊'].indexOf('tmp$') !== 0) throw appError_('LOGIN', '請重新登入。');
      return changePassword_(p, req.password);
    });
  }
  var me = requirePerson_(req.token);
  if (!me[LOGIN_COL.Phone]) throw appError_('INPUT', '您還沒有設定平台帳號。');
  verifyPassword_(me[LOGIN_COL.Phone], req.old);
  return withLock_(function () { return changePassword_(requirePerson_(req.token), req.password); });
}

/**
 * 誰能重設：管理員可以重設所有人；法師只能重設自己區的宣講員和會長。
 * 對方只要還有法師、管理員或其他區的身分，法師就不能重設，避免藉此進入權限更大的帳號。
 */
function canReset_(role, person) {
  if (!person[LOGIN_COL.Phone] || person['啟用'] !== '是') return false;
  if (role['身分'] === ROLE.ADMIN) return true;
  var all = rows_('身分').filter(function (r) { return r['人員編號'] === person['人員編號'] && live_(r); });
  return all.length > 0 && all.every(function (r) { return [ROLE.SPEAKER, ROLE.CHAIR].indexOf(r['身分']) >= 0 && covers_(role, r); });
}

function resetPassword_(req) {
  requirePerson_(req.token);
  return withLock_(function () {
    var actor = requirePerson_(req.token), role = requireRole_(actor, req.roleId, [ROLE.MASTER, ROLE.ADMIN]);
    var p = find_('人員', '人員編號', req.personId);
    if (!p || !canReset_(role, p)) throw appError_('FORBIDDEN', '您不能重設這個人的密碼，請聯絡管理員。');
    if (p['人員編號'] === actor['人員編號']) throw appError_('INPUT', '請到「登入方式」更改自己的密碼。');
    var temp = ('0000000' + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 100000000).slice(-8);
    update_('人員', p, { '密碼雜湊': tempHash_(temp) });
    CacheService.getScriptCache().remove('pw_' + p[LOGIN_COL.Phone]);
    notify_([p['人員編號']], actor['姓名'] + '（' + role['身分'] + '）已幫您重設平台密碼。如果不是您要求的，請立刻聯絡管理員。');
    return { password: temp, hours: TEMP_HOURS };
  });
}

/** 第一次登入的名單核對，以及法師、管理員的核准。 */
function login_(req) {
  var who = req.wait ? whoFrom_(req.wait, 'wait') : identity_(req);
  var person = find_('人員', LOGIN_COL[who.kind], who.id);
  if (person) {
    if (person['啟用'] !== '是') throw appError_('DISABLED', '您的帳號目前停用，請聯絡管理員。');
    if (who.temp) return { state: 'password', ticket: issue_({ k: 'pw', p: person['人員編號'], v: person['憑證版本'] }, TICKET_MINUTES * 60) };
    return { state: 'ok', token: sessionFor_(person), me: me_(person) };
  }
  var last = appsOf_(who).pop();
  if (last && last['狀態'] === PENDING) return pendingView_(who, last['申請身分']);
  if (who.kind === 'Phone') {
    who.hash = last && last['狀態'] === REJECTED ? last['密碼雜湊'] : '';
    if (!who.hash) throw appError_('LOGIN', '請重新登入。');
  }
  return {
    state: 'new',
    phone: who.kind === 'Phone' ? who.id : '',
    rejected: !!last && last['狀態'] === REJECTED,
    ticket: tokenFor_('ticket', who, TICKET_MINUTES * 60),
    branches: rows_('分會').map(branchView_)
  };
}

function appsOf_(who) {
  return rows_('登入申請').filter(function (a) { return a[LOGIN_COL[who.kind]] === who.id; });
}
/** wait：等候期間查看結果用，Google 和 Email 不必每次重新登入。 */
function pendingView_(who, role) {
  return { state: 'pending', role: role, wait: tokenFor_('wait', who, WAIT_DAYS * 86400) };
}

/** 已登入的本人，再加一種登入方式。 */
function addLogin_(req) {
  requirePerson_(req.token);
  var who = req.method === 'Phone' ? newAccount_(req) : identity_(req), col = LOGIN_COL[who.kind], label = LOGIN_NAME[who.kind];
  return withLock_(function () {
    var person = requirePerson_(req.token), owner = find_('人員', col, who.id);
    if (owner && owner['人員編號'] !== person['人員編號']) throw appError_('USED', '這個 ' + label + ' 帳號已經是另一位使用者的登入方式。');
    if (!owner) {
      if (person[col]) throw appError_('USED', '您已經設定過 ' + label + ' 登入。要更換請聯絡管理員。');
      if (who.kind === 'Phone' && person['手機'] && normPhone_(person['手機']) !== who.id) throw appError_('INPUT', '請用名單上登記的手機號碼。號碼有更換的話，請聯絡管理員。');
      var change = who.hash ? { '密碼雜湊': who.hash } : {};
      change[col] = who.id;
      update_('人員', person, change);
      appsOf_(who).forEach(function (a) { if (a['狀態'] === PENDING) update_('登入申請', a, { '狀態': '已取代' }); });
      notify_([person['人員編號']], '您的帳號已加上「' + label + '」登入。如果不是您本人操作，請立刻聯絡管理員。');
    }
    return { me: me_(person) };
  });
}

function branchView_(b) {
  return { id: b['分會編號'], assoc: b['區協會'], district: b['督導區'], name: b['分會'] };
}

function failKey_(who) { return 'fail_' + who.kind + '_' + who.id; }

function checkFails_(who) {
  if (Number(CacheService.getScriptCache().get(failKey_(who)) || 0) >= MAX_FAILS) {
    throw appError_('LOCKED', '填寫次數太多，請一小時後再試，或按「請法師協助確認」。');
  }
}

function addFail_(who) {
  var c = CacheService.getScriptCache();
  c.put(failKey_(who), String(Number(c.get(failKey_(who)) || 0) + 1), LOCK_SECONDS);
}

/** 法師的姓名忽略開頭的「釋」和結尾的「法師」，手機仍要完全相符。 */
function nameKey_(name, role) {
  var s = normName_(name);
  return role === ROLE.MASTER ? s.replace(/法師$/, '').replace(/^釋(?=.)/, '') || s : s;
}

/** 名單比對：姓名與手機都要相符，而且只能有一筆。 */
function matchPerson_(name, phone, role) {
  if (!name || !phone) return null;
  var hits = rows_('人員').filter(function (p) {
    return p['啟用'] === '是' && nameKey_(p['姓名'], role) === nameKey_(name, role) && normPhone_(p['手機']) === phone &&
      rows_('身分').some(function (r) { return r['人員編號'] === p['人員編號'] && r['身分'] === role && live_(r); });
  });
  return hits.length === 1 ? hits[0] : null;
}

/**
 * req.help = true 代表「請法師協助確認」。
 * 宣講員姓名手機相符就直接綁定；會長、法師、管理員一律建立申請等候核准。
 */
function register_(req) {
  var who = whoFrom_(req.ticket, 'ticket');
  var name = normName_(req.name).slice(0, 40);
  var phone = who.kind === 'Phone' ? who.id : normPhone_(req.phone).slice(0, 15);   // 平台帳號的手機就是帳號，不能另外填
  var role = req.role;
  if ([ROLE.SPEAKER, ROLE.CHAIR, ROLE.MASTER, ROLE.ADMIN].indexOf(role) < 0) throw appError_('INPUT', '請選擇身分。');
  if (!name) throw appError_('INPUT', '請填寫姓名。');
  if (phone.length < 9) throw appError_('INPUT', '請填寫完整的手機號碼。');
  if (!req.help) checkFails_(who);

  return withLock_(function () {
    if (find_('人員', LOGIN_COL[who.kind], who.id)) throw appError_('LOGIN', '您已完成登入設定，請重新登入。');
    if (who.kind === 'Phone') assertNewAccount_(who);
    var person = matchPerson_(name, phone, role);

    if (!req.help && role !== ROLE.ADMIN && !person) {
      addFail_(who);
      return { state: 'nomatch' };
    }
    if (person && bound_(person)) {
      checkFails_(who);
      addFail_(who);
      notifyAdmins_('「' + name + '」的名單已經有人使用，又有人改用' + LOGIN_NAME[who.kind] + '填相同的姓名手機。可能是本人換了登入方式，也可能是別人，請確認。');
      return { state: 'taken', used: kindsOf_(person), via: who.kind };
    }
    if (role === ROLE.SPEAKER && person && !req.help) {
      bind_(person, who);
      return { state: 'ok', token: sessionFor_(person), me: me_(person) };
    }

    var area = applyArea_(req, role, person);
    appsOf_(who).forEach(function (a) {
      if (a['狀態'] === PENDING) update_('登入申請', a, { '狀態': '已取代' });
    });
    var row = {
      '申請編號': newId_('A'), '姓名': name, '手機': phone, '申請身分': role,
      '區協會': area['區協會'], '督導區': area['督導區'], '分會編號': area['分會編號'],
      '人員編號': person ? person['人員編號'] : '', '狀態': PENDING, '申請時間': now_()
    };
    row[LOGIN_COL[who.kind]] = who.id;
    if (who.hash) row['密碼雜湊'] = who.hash;
    insert_('登入申請', row);
    return pendingView_(who, role);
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
  if (role === ROLE.MASTER) return masterArea_(req);
  var hit = rows_('分會').filter(function (x) { return x['區協會'] === req.assoc && x['督導區'] === req.district; })[0];
  if (!hit) throw appError_('INPUT', '請選擇區域。');
  return { '區協會': hit['區協會'], '督導區': hit['督導區'], '分會編號': '' };
}

/** 法師勾選負責的督導區；whole 代表整個區協會。只接受分會名單裡真實存在的督導區。 */
function masterArea_(req) {
  var all = districtsIn_(req.assoc);
  if (!all.length) throw appError_('INPUT', '請選擇區域。');
  var want = Array.isArray(req.districts) ? req.districts.map(String) : req.district ? [String(req.district)] : [];
  if (req.whole === true || (!req.districts && !req.district)) return { '區協會': req.assoc, '督導區': '', '分會編號': '' };
  var picked = all.filter(function (d) { return want.indexOf(d) >= 0; });
  if (!picked.length || picked.length !== want.length) throw appError_('INPUT', '請勾選您負責的督導區。');
  return { '區協會': req.assoc, '督導區': picked.join('、'), '分會編號': '' };
}
function districtsIn_(assoc) {
  var seen = {};
  return rows_('分會').filter(function (b) { return assoc && normPlace_(b['區協會']) === normPlace_(assoc) && b['督導區']; })
    .map(function (b) { return b['督導區']; }).filter(function (d) { return !seen[d] && (seen[d] = 1); }).sort();
}

/** 已核准的法師：查看、申請調整負責的督導區。要由管理員核准後才會改變權限。 */
function myArea_(req) {
  var person = requirePerson_(req.token), role = requireRole_(person, req.roleId, [ROLE.MASTER]);
  var mine = districts_(role['督導區']).map(normPlace_);
  return {
    assoc: role['區協會'], whole: !role['督導區'],
    all: districtsIn_(role['區協會']).map(function (d) { return { name: d, mine: mine.indexOf(normPlace_(d)) >= 0 }; }),
    asked: rows_('登入申請').filter(function (a) { return a['人員編號'] === person['人員編號'] && a['申請身分'] === ROLE.MASTER && a['狀態'] === PENDING && normPlace_(a['區協會']) === normPlace_(role['區協會']); })
      .map(function (a) { return areaText_(a); })[0] || ''
  };
}
function areaText_(r) { return r['區協會'] + '・' + (r['督導區'] || '整個區協會'); }

function askArea_(req) {
  requirePerson_(req.token);
  return withLock_(function () {
    var person = requirePerson_(req.token), role = requireRole_(person, req.roleId, [ROLE.MASTER]);
    var area = masterArea_({ assoc: role['區協會'], districts: req.districts || [], whole: req.whole });
    var same = districts_(area['督導區']).map(normPlace_).sort().join() === districts_(role['督導區']).map(normPlace_).sort().join();
    rows_('登入申請').forEach(function (a) {   // 只保留最新的一筆
      if (a['人員編號'] === person['人員編號'] && a['申請身分'] === ROLE.MASTER && a['狀態'] === PENDING && normPlace_(a['區協會']) === normPlace_(role['區協會'])) update_('登入申請', a, { '狀態': '已取代' });
    });
    if (same) return { same: true };
    insert_('登入申請', Object.assign(idsOf_(person), {
      '申請編號': newId_('A'), '姓名': normName_(person['姓名']), '手機': normPhone_(person['手機']), '申請身分': ROLE.MASTER,
      '區協會': area['區協會'], '督導區': area['督導區'], '人員編號': person['人員編號'], '狀態': PENDING, '申請時間': now_()
    }));
    notifyAdmins_(person['姓名'] + ' 申請調整負責區域：' + areaText_(area) + '。請到「登入申請」處理。');
    return {};
  });
}

/** 核准法師後，負責範圍就是申請時勾選的督導區；同一個區協會只留一列，登入後不必切換身分。 */
function grantArea_(app, person, role, actorId) {
  var rows = rows_('身分').filter(function (r) { return r['人員編號'] === person['人員編號'] && r['身分'] === ROLE.MASTER && live_(r) && normPlace_(r['區協會']) === normPlace_(app['區協會']); });
  var keep = rows.filter(function (r) { return r['核准狀態'] === APPROVED; })[0] || rows[0] || role;
  var had = keep['核准狀態'] === APPROVED;
  rows.forEach(function (r) { if (r !== keep) update_('身分', r, { '核准狀態': MERGED }); });
  update_('身分', keep, { '區協會': app['區協會'], '督導區': app['督導區'], '核准狀態': APPROVED, '核准人': actorId, '核准時間': now_() });
  if (had) notify_([person['人員編號']], '您負責的區域已更新：' + areaText_(app));
}

/** 名單上同一位法師、同一個區協會有好幾列時合併成一列。任何一列空白（整個區協會）就以整個區協會為準。 */
function mergeMasters_() {
  var groups = {};
  rows_('身分').forEach(function (r) {
    if (r['身分'] !== ROLE.MASTER || !live_(r) || !r['人員編號']) return;
    var k = r['人員編號'] + '|' + normPlace_(r['區協會']);
    (groups[k] = groups[k] || []).push(r);
  });
  Object.keys(groups).forEach(function (k) {
    var g = groups[k];
    if (g.length < 2) return;
    var keep = g.filter(function (r) { return r['核准狀態'] === APPROVED; })[0] || g[0];
    var whole = g.some(function (r) { return !r['督導區']; });
    update_('身分', keep, { '督導區': whole ? '' : districts_(g.map(function (r) { return r['督導區']; }).join('、')).join('、') });
    g.forEach(function (r) { if (r !== keep) update_('身分', r, { '核准狀態': MERGED }); });
  });
}

function bind_(person, who) {
  var change = { '綁定時間': now_(), '憑證版本': String(Number(person['憑證版本'] || 0) + 1) };
  change[LOGIN_COL[who.kind]] = who.id;
  if (who.hash) change['密碼雜湊'] = who.hash;
  update_('人員', person, change);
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
    logins: { LINE: !!person['LINE編號'], Google: !!person['Google編號'], Email: person['登入信箱'], Phone: person['帳號手機'] },
    phone: normPhone_(person['手機']),
    email: person['Email'], unfilled: unfilled_(id),
    notices: noticesFor_(person)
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
      insert_('登入申請', Object.assign(idsOf_(person), {
        '申請編號': newId_('A'), '姓名': normName_(person['姓名']), '手機': normPhone_(person['手機']),
        '申請身分': r['身分'], '區協會': r['區協會'], '督導區': r['督導區'], '分會編號': r['分會編號'],
        '人員編號': person['人員編號'], '狀態': PENDING, '申請時間': now_()
      }));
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

function sameLogin_(a, b) {
  return kindsOf_(a).some(function (k) { return a[LOGIN_COL[k]] === b[LOGIN_COL[k]]; });
}

/** 可對應的名單：同身分、同區、啟用中；尚未綁定，或已綁定的就是申請人本人。 */
function candidates_(role, app) {
  return rows_('身分').filter(function (r) {
    if (r['身分'] !== app['申請身分'] || !live_(r)) return false;
    if (role['身分'] !== ROLE.ADMIN && !covers_(role, r)) return false;
    var p = find_('人員', '人員編號', r['人員編號']);
    return p && p['啟用'] === '是' && (!bound_(p) || sameLogin_(p, app));
  }).map(function (r) {
    var p = find_('人員', '人員編號', r['人員編號']);
    return { person: p, role: r, sameName: nameKey_(p['姓名'], app['申請身分']) === nameKey_(app['姓名'], app['申請身分']), samePhone: !!app['手機'] && normPhone_(p['手機']) === app['手機'] };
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
          id: a['申請編號'], name: a['姓名'], phone: a['手機'], role: a['申請身分'], via: kindsOf_(a), at: a['申請時間'],
          area: [a['區協會'], a['督導區'], b ? b['分會'] : ''].filter(String).join('・'),
          matched: !!a['人員編號'], grant: a['申請身分'] === ROLE.MASTER ? areaText_(a) : '',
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
  kindsOf_(app).forEach(function (k) {
    var owner = find_('人員', LOGIN_COL[k], app[LOGIN_COL[k]]);
    if (owner && owner['人員編號'] !== person['人員編號']) throw appError_('DONE', '這個 ' + LOGIN_NAME[k] + ' 帳號已綁定名單上的另一位。');
  });
  if (!bound_(person)) kindsOf_(app).forEach(function (k) { bind_(person, { kind: k, id: app[LOGIN_COL[k]], hash: k === 'Phone' ? app['密碼雜湊'] : '' }); });
  if (app['密碼雜湊']) update_('登入申請', app, { '密碼雜湊': '' });
  if (app['申請身分'] === ROLE.MASTER) grantArea_(app, person, role, actorId);
  else if (role['核准狀態'] !== APPROVED) {
    update_('身分', role, { '核准狀態': APPROVED, '核准人': actorId, '核准時間': now_() });
  }
  update_('登入申請', app, { '人員編號': person['人員編號'] });
  finish_(app, APPROVED, actorId);
}

function finish_(app, status, actorId) {
  update_('登入申請', app, { '狀態': status, '處理人': actorId, '處理時間': now_() });
}

/** 查名單。管理員看得到所有人；法師只看得到自己區的宣講員和會長，用來重設密碼。 */
function searchPeople_(req) {
  var role = requireRole_(requirePerson_(req.token), req.roleId, [ROLE.MASTER, ROLE.ADMIN]), admin = role['身分'] === ROLE.ADMIN;
  var near = {};
  if (!admin) rows_('身分').forEach(function (r) { if ([ROLE.SPEAKER, ROLE.CHAIR].indexOf(r['身分']) >= 0 && live_(r) && covers_(role, r)) near[r['人員編號']] = 1; });
  var q = normName_(req.search);
  if (!q) throw appError_('INPUT', '請輸入姓名。');
  return {
    items: rows_('人員').filter(function (p) { return (admin || near[p['人員編號']]) && normName_(p['姓名']).indexOf(q) >= 0; }).slice(0, 20).map(function (p) {
      return {
        canReset: canReset_(role, p), canUnbind: admin && bound_(p),
        id: p['人員編號'], name: p['姓名'], phone: p['手機'], area: [p['區協會'], p['督導區']].filter(String).join('・'),
        roles: rows_('身分').filter(function (r) { return r['人員編號'] === p['人員編號'] && r['核准狀態'] !== MERGED; }).map(function (r) { return r['身分'] + (r['核准狀態'] === RETIRED ? '（已卸任）' : r['身分'] === ROLE.MASTER ? '（' + (r['督導區'] || '整個區協會') + '）' : ''); }),
        logins: kindsOf_(p), bound: bound_(p), active: p['啟用'] === '是'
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
    update_('人員', p, { 'LINE編號': '', 'Google編號': '', '登入信箱': '', '帳號手機': '', '密碼雜湊': '', '綁定時間': '', '憑證版本': String(Number(p['憑證版本'] || 1) + 1) });
    rolesOf_(p['人員編號'], APPROVED).forEach(function (r) {
      if (r['身分'] !== ROLE.SPEAKER) update_('身分', r, { '核准狀態': PENDING, '核准人': '', '核准時間': '' });
    });
    rows_('登入申請').forEach(function (a) {
      if (a['人員編號'] === p['人員編號'] && a['狀態'] === PENDING) finish_(a, REJECTED, actor['人員編號']);
    });
    return {};
  });
}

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
  var open = {};
  activeSessions_().forEach(function (s) { if (!s['認領人編號'] && !started_(s)) open[s['場次編號']] = 1; });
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
      MailApp.sendEmail(m.to, m.subject, m.body, { name: '宣講平台' });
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

/** 場次：查看、認領、取消、改派、修改。聯合宣講整組一起處理。 */
var REMOVED = '已撤下';

function today_() { return now_().slice(0, 10); }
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
    return !started_(s) && (!s['開放時間'] || s['開放時間'] <= now);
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
    v.canCancel = mine && !started_(s);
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
      if (started_(s)) throw appError_('GONE', '這一場已經開始，不能再認領。');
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

/** 取消：宣講員在開講前隨時可自行取消；法師與管理員也可以。會長與法師會收到通知。取消後立即重新開放。 */
function cancel_(req) {
  var mails = withLock_(function () {
    var actor = requirePerson_(req.token);
    var role = requireRole_(actor, req.roleId, [ROLE.SPEAKER, ROLE.MASTER, ROLE.ADMIN]);
    var group = groupOf_(req.id), old = group[0]['認領人編號'];
    if (role['身分'] === ROLE.SPEAKER) {
      if (old !== actor['人員編號']) throw appError_('FORBIDDEN', '這不是您認領的場次。');
      if (started_(group[0])) throw appError_('GONE', '宣講時間已經開始，不能取消。');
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
      return { id: p['人員編號'], name: p['姓名'], phone: p['手機'], district: p['督導區'], joined: bound_(p) };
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
    if (r['身分'] === ROLE.CHAIR && live_(r) && people[r['人員編號']]) map[r['分會編號']] = people[r['人員編號']];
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

/** 小遊戲：只給宣講員，只看自己的成長，不和別人比較。 */
var FLOWER_PER = 50;   // 每幾位聽眾開一朵花

function games_(req) {
  var person = requirePerson_(req.token);
  requireRole_(person, req.roleId, [ROLE.SPEAKER]);
  return { garden: garden_(person['人員編號']), stages: stages_(), branches: matchBranches_(req, person) };
}

/** 花園只計算真實紀錄。次數與「宣講次數」的算法相同，聯合宣講算 1 次。 */
function garden_(id) {
  var live = {};
  activeSessions_().forEach(function (s) { live[s['場次編號']] = 1; });
  var records = rows_('宣講紀錄').filter(function (r) { return r['宣講員編號'] === id && live[r['場次編號']]; });
  var audience = records.reduce(function (a, r) { return a + (Number(r['聽眾人數']) || 0); }, 0);
  var p = find_('遊戲進度', '人員編號', id) || {};
  var planted = Number(p['已種下數']) || 0;
  return {
    talks: records.length, audience: audience, per: FLOWER_PER,
    flowers: Math.floor(audience / FLOWER_PER) + planted,
    lanterns: rows_('宣講心得').filter(function (r) { return r['宣講員編號'] === id && live[r['場次編號']]; }).length,
    seeds: Number(p['種子數']) || 0
  };
}

/**
 * 題庫：每個選項一列，相同「關卡」為同一題；情境只要填在第一列。
 * 「建議答案」填「是」的就是比較圓融的做法。沒填完整的關卡會略過。
 */
function stages_() {
  var order = [], map = {};
  rows_('題庫').forEach(function (r) {
    var k = r['關卡'];
    if (!k || !r['選項']) return;
    if (!map[k]) { map[k] = { text: '', options: [] }; order.push(k); }
    if (r['情境'] && !map[k].text) map[k].text = r['情境'];
    map[k].options.push({ text: r['選項'], best: r['建議答案'] === '是', reply: r['回饋語'] });
  });
  return order.sort(function (a, b) { return Number(a) - Number(b) || 0; }).map(function (k) { return map[k]; })
    .filter(function (q) { return q.text && q.options.length > 1 && q.options.some(function (o) { return o.best; }); });
}

/** 認識分會：優先用自己區協會的分會。 */
function matchBranches_(req, person) {
  var role = requireRole_(person, req.roleId, [ROLE.SPEAKER]);
  var all = rows_('分會').filter(function (b) { return b['分會'] && b['督導區']; });
  var near = all.filter(function (b) { return b['區協會'] === role['區協會']; });
  return (near.length >= 3 ? near : all).map(function (b) { return { name: b['分會'], district: b['督導區'] }; });
}

function progress_(req, fn) {
  return withLock_(function () {
    var person = requirePerson_(req.token);
    requireRole_(person, req.roleId, [ROLE.SPEAKER]);
    var id = person['人員編號'];
    var p = find_('遊戲進度', '人員編號', id) || insert_('遊戲進度', { '人員編號': id, '種子數': '0', '已種下數': '0' });
    fn(p);
    return { garden: garden_(id) };
  });
}

/** 走完一日行得到一顆種子，不限次數。 */
function finishStages_(req) {
  return progress_(req, function (p) {
    update_('遊戲進度', p, { '種子數': String(Number(p['種子數'] || 0) + 1), '最後遊玩日': today_() });
  });
}

function plantSeed_(req) {
  return progress_(req, function (p) {
    var n = Number(p['種子數'] || 0);
    if (n < 1) throw appError_('INPUT', '目前沒有種子。走完「宣講一日行」可以得到一顆。');
    update_('遊戲進度', p, { '種子數': String(n - 1), '已種下數': String(Number(p['已種下數'] || 0) + 1) });
  });
}

/** 題庫是空的才放入預設題目；之後由管理員在試算表自行增修。 */
function defaultStages_() {
  if (rows_('題庫').length) return;
  var Q = [
    ['您剛在平台認領了本月的分會宣講。接下來最好先做什麼？',
      ['直接等到當天再說', '', '沒關係，不過提早聯絡，會長會更安心。'],
      ['提早與會長聯絡，確認時間、地點與聽眾對象', '是', '很圓融！先了解對象，講題才準備得貼切。'],
      ['請法師代為轉達', '', '法師很忙，宣講員與會長直接聯絡更順暢。']],
    ['對象是社區關懷據點的長輩，您想怎麼準備講題？',
      ['挑生活化的主題，例如健康與樂齡，並設計互動', '是', '很好！長輩喜歡能分享自己經驗的課堂。'],
      ['準備很深的教理，一口氣講完', '', '內容珍貴，但分成小段、加入例子更容易吸收。'],
      ['照去年的講稿，不用改', '', '可以參考，但依對象微調會更貼心。']],
    ['宣講當天，您預計幾點到場？',
      ['提早 30 分鐘，試音、看場地', '是', '很周到！也能和會長先結個善緣。'],
      ['剛好開始前一刻', '', '有點趕，萬一設備出狀況會緊張。'],
      ['看交通狀況再說', '', '建議預留緩衝，心也比較安定。']],
    ['講到一半，看見幾位長輩有點倦了。您會？',
      ['帶大家做幾分鐘暖身氣功或提問互動', '是', '很圓融！動一動、聊一聊，氣氛馬上回來。'],
      ['加快速度，把內容講完', '', '時間雖掌握了，但大家可能更累。'],
      ['提高音量繼續講', '', '聲音大不等於聽進去，換個方式更好。']],
    ['宣講結束後，最合適的做法是？',
      ['盡快到平台填寫篇名、人數，再寫一段心得', '是', '太好了！記錄趁新鮮最完整，也讓法師與會長都能給您回饋。'],
      ['過幾週再補', '', '容易忘記細節，建議七日內完成。'],
      ['口頭告訴會長就好', '', '口頭很溫暖，但平台留下紀錄，大家才都看得到。']]
  ];
  var list = [];
  Q.forEach(function (q, i) {
    q.slice(1).forEach(function (o, j) {
      list.push({ '關卡': String(i + 1), '情境': j ? '' : q[0], '選項': o[0], '建議答案': o[1], '回饋語': o[2] });
    });
  });
  insertMany_('題庫', list);
}

/** 網頁呼叫的唯一入口。前端以 text/plain 傳 JSON，避免瀏覽器先送 OPTIONS（Apps Script 不支援）。 */
function doPost(e) {
  var out;
  try {
    resetDb_();
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var routes = {
      login: login_, sendCode: sendCode_, options: options_, myArea: myArea_, askArea: askArea_, signup: signup_, setPassword: setPassword_, resetPassword: resetPassword_, addLogin: addLogin_, register: register_, askRole: askRole_,
      me: function (r) { return { me: me_(requirePerson_(r.token)) }; },
      sessions: listSessions_, applications: listApplications_, decide: decide_,
      searchPeople: searchPeople_, unbind: unbind_, saveEmail: saveEmail_,
      claim: claim_, cancel: cancel_, assign: assign_, findSpeakers: findSpeakers_,
      saveRecord: saveRecord_, saveReflection: saveReflection_, saveFeedback: saveFeedback_, counts: counts_,
      games: games_, finishStages: finishStages_, plantSeed: plantSeed_,
      editSession: editSession_, removeSession: removeSession_,
      uploadStart: uploadStart_, copyMonth: copyMonth_, checkUpload: checkUpload_, publish: publish_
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
    .addItem('1. 建立或更新分頁', 'menuSetup')
    .addItem('2. 設定 LINE Channel ID', 'menuLine')
    .addItem('3. 匯入名單', 'menuImport')
    .addItem('4. 核准管理員', 'menuApproveAdmin')
    .addItem('5. 列出沒有會長的分會', 'menuNoChair')
    .addItem('6. 設定 Google 登入', 'menuGoogle')
    .addSeparator()
    .addItem('載入假資料（測試用）', 'menuFakeData')
    .addToUi();
}

function menuSetup() { setup_(); SpreadsheetApp.getUi().alert('分頁已建立完成，資料沒有被更動。'); }

function menuLine() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('請貼上 LINE Login 的 Channel ID（純數字）', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var id = r.getResponseText().trim();
  if (!/^\d+$/.test(id)) { ui.alert('Channel ID 應該是純數字，請再確認。'); return; }
  PropertiesService.getScriptProperties().setProperty('LINE_CHANNEL_ID', id);
  ui.alert('已設定完成。');
}

function menuGoogle() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('請貼上 Google 的「用戶端 ID」（結尾是 .apps.googleusercontent.com）', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var id = r.getResponseText().trim();
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) { ui.alert('格式不對。請複製「用戶端 ID」，不是「用戶端密鑰」。'); return; }
  PropertiesService.getScriptProperties().setProperty('GOOGLE_CLIENT_ID', id);
  ui.alert('已設定完成。');
}

function menuImport() {
  var r = withLock_(importRoster_);
  SpreadsheetApp.getUi().alert('匯入完成：成功 ' + r.done + ' 筆，有問題 ' + r.bad + ' 筆' + (r.waiting ? '，等候填寫會長 ' + r.waiting + ' 筆' : '') + '。\n請看「名單匯入」分頁最後一欄。');
}

function menuNoChair() {
  var n = withLock_(listNoChair_);
  SpreadsheetApp.getUi().alert(n ? '已在「名單匯入」最下面列出 ' + n + ' 個分會。\n請補上會長的姓名和手機，再點「3. 匯入名單」。' : '沒有需要新增的分會：每個分會都有會長，或已經列在「名單匯入」等候填寫。');
}

/** 把沒有會長的分會列到「名單匯入」，管理員只要補姓名和手機。 */
function listNoChair_() {
  fillBranchIds_();
  var chairs = chairMap_(), listed = {};
  function key(x) { return [x['區協會'], x['督導區'], x['分會']].map(normPlace_).join('|'); }
  rows_('名單匯入').forEach(function (x) { if (x['身分'] === ROLE.CHAIR && x['匯入結果'].indexOf('完成') !== 0) listed[key(x)] = 1; });
  var add = rows_('分會').filter(function (b) { return b['分會'] && !chairs[b['分會編號']] && !listed[key(b)]; });
  insertMany_('名單匯入', add.map(function (b) {
    return { '身分': ROLE.CHAIR, '區協會': b['區協會'], '督導區': b['督導區'], '別分院': b['別分院'], '分會': b['分會'], '匯入結果': WAITING };
  }));
  return add.length;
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
    return !bound_(p) && p['啟用'] === '是' && normName_(p['姓名']) === app['姓名'] && normPhone_(p['手機']) === app['手機'];
  })[0] || insert_('人員', { '人員編號': newId_('P'), '姓名': app['姓名'], '手機': app['手機'], '啟用': '是', '憑證版本': '1' });
  var role = rows_('身分').filter(function (r) { return r['人員編號'] === person['人員編號'] && r['身分'] === ROLE.ADMIN; })[0] ||
    insert_('身分', { '身分編號': newId_('R'), '人員編號': person['人員編號'], '身分': ROLE.ADMIN, '核准狀態': PENDING });
  approve_(app, person, role, '試算表選單');
}

function setup_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABLES).forEach(function (name) {
    var old = ss.getSheetByName(name);
    if (old) { addColumns_(old, TABLES[name]); return; }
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
  fillBranchIds_();
  mergeMasters_();
  defaultStages_();
}

/** 程式更新後補上新欄位，原有資料不動。 */
function addColumns_(sheet, wanted) {
  var head = sheet.getDataRange().getValues()[0].map(String);
  wanted.filter(function (h) { return head.indexOf(h) < 0; }).forEach(function (h) {
    head.push(h);
    if (sheet.getMaxColumns() < head.length) sheet.insertColumnAfter(sheet.getMaxColumns());
    sheet.getRange(1, head.length, sheet.getMaxRows(), 1).setNumberFormat('@');
    sheet.getRange(1, head.length, 1, 1).setValues([[h]]).setFontWeight('bold').setBackground('#e3efe9');
  });
}

/** 把「名單匯入」分頁轉成人員、身分、分會。已匯入的列會略過，可以重複執行。 */
function importRoster_() {
  fillBranchIds_();
  var done = 0, bad = 0, waiting = 0;
  var people = {}, roles = {}, branches = {};
  function personKey(name, phone, assoc, district) {
    return phone ? name + '|' + phone : name + '|' + assoc + '|' + district;
  }
  function roleKey(pid, r) { return [pid, r['身分'], r['區協會'], r['督導區'], r['分會編號']].join('|'); }
  rows_('人員').forEach(function (p) {
    people[personKey(normName_(p['姓名']), normPhone_(p['手機']), p['區協會'], p['督導區'])] = p;
  });
  rows_('身分').forEach(function (r) { if (r['核准狀態'] !== MERGED) roles[roleKey(r['人員編號'], r)] = r; });
  rows_('分會').forEach(function (b) { branches[[b['區協會'], b['督導區'], b['分會']].map(normPlace_).join('|')] = b; });

  var newPeople = [], newRoles = [], newBranches = [], results = [];
  var chairs = chairMap_(), named = {};   // named：這次匯入已指定會長的分會
  rows_('名單匯入').forEach(function (x) {
    if (x['匯入結果'].indexOf('完成') === 0) return;
    var name = normName_(x['姓名']), phone = normPhone_(x['手機']), role = x['身分'];
    if (role === ROLE.CHAIR && x['分會'] && !name && !phone) { waiting++; results.push([x, WAITING]); return; }
    var err = [ROLE.SPEAKER, ROLE.CHAIR, ROLE.MASTER].indexOf(role) < 0 ? '身分須為宣講員、分會會長或輔導法師'
      : !name ? '缺少姓名'
      : !x['區協會'] ? '缺少區協會'
      : role !== ROLE.MASTER && !x['督導區'] ? '缺少督導區'
      : role === ROLE.CHAIR && !x['分會'] ? '缺少分會'
      : role === ROLE.CHAIR && !phone ? '會長需要電話' : '';
    if (err) { bad++; results.push([x, '問題：' + err]); return; }
    if (role === ROLE.MASTER) x['督導區'] = districts_(x['督導區']).join('、');

    var branchId = '';
    if (role === ROLE.CHAIR) {
      var bk = [x['區協會'], x['督導區'], x['分會']].map(normPlace_).join('|');
      if (!branches[bk]) {
        branches[bk] = { '分會編號': newId_('B'), '區協會': x['區協會'], '督導區': x['督導區'], '別分院': x['別分院'], '分會': x['分會'] };
        newBranches.push(branches[bk]);
      }
      branchId = branches[bk]['分會編號'];
      x['區協會'] = branches[bk]['區協會'];   // 沿用分會分頁的寫法，「臺／台」不同也能對上
      x['督導區'] = branches[bk]['督導區'];
    }
    // 每個分會一位會長；同一次匯入出現兩位不同的人，可能是填錯，不自動判斷。
    var now = chairs[branchId];
    if (branchId && named[branchId] && named[branchId] !== name + '|' + phone) {
      bad++;
      results.push([x, '問題：這個分會在名單上有兩位會長，請只留一位']);
      return;
    }
    if (branchId) named[branchId] = name + '|' + phone;
    var note = '';
    var pk = personKey(name, phone, x['區協會'], x['督導區']);
    var p = people[pk];
    if (!p && now && normName_(now['姓名']) === name) {   // 同一位會長換手機
      p = people[pk] = now;
      update_('人員', now, { '手機': phone });
      note = '（已更新會長手機）';
    }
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
    if (branchId && now && now !== p) {   // 換會長：原會長不再看得到這個分會的資料
      Object.keys(roles).forEach(function (k) {
        var o = roles[k];
        if (o['分會編號'] === branchId && o['身分'] === ROLE.CHAIR && o['人員編號'] !== p['人員編號'] && live_(o)) {
          update_('身分', o, { '核准狀態': RETIRED });
        }
      });
      note = '（已取代原會長 ' + now['姓名'] + '）';
    }
    if (roles[rk] && roles[rk]['核准狀態'] === RETIRED) update_('身分', roles[rk], { '核准狀態': PENDING, '核准人': '', '核准時間': '' });
    if (roles[rk]) { results.push([x, '完成' + (note || '（名單上已有，略過）')]); }
    else { roles[rk] = r; newRoles.push(r); results.push([x, phone ? '完成' + note : '完成（沒有手機，登入時需法師確認）']); }
    done++;
  });
  insertMany_('分會', newBranches);
  insertMany_('人員', newPeople);
  insertMany_('身分', newRoles);
  mergeMasters_();
  syncChairs_();
  writeResults_(results);
  return { done: done, bad: bad, waiting: waiting };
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
