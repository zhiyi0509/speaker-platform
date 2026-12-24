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
