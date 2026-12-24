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
