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
