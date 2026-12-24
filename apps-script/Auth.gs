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
