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
