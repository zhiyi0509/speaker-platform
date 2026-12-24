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
