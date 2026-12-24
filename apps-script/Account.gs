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
  var all = rows_('身分').filter(function (r) { return r['人員編號'] === person['人員編號'] && r['核准狀態'] !== RETIRED; });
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
