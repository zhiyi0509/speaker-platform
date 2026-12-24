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
    seeds: Number(p['種子數']) || 0, playedToday: p['最後遊玩日'] === today_()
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

/** 走完一日行得到一顆種子，每天一顆；同一天可以再玩，但不再給種子。 */
function finishStages_(req) {
  return progress_(req, function (p) {
    if (p['最後遊玩日'] === today_()) return;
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
