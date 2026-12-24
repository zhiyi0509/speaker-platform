// 本機預覽：node tests/dev-server.js，再開 http://localhost:8080/?u=U1 （u 是假的 LINE 使用者）
const http = require('http'), fs = require('fs'), path = require('path');
const a = require('./gas-mock')();
a.fresh(g => { // 預先放好管理員，方便預覽
  g.insert_('登入申請', { '申請編號': 'A0', 'LINE編號': 'ADM', '姓名': '管理員示範', '手機': '0900000099', '申請身分': '管理員', '狀態': '待核准' });
  g.approveAdmin_('A0');
});
const config = `window.APP_CONFIG={API_URL:'/api',LIFF_ID:'dev'};
window.liff={init:()=>Promise.resolve(),isLoggedIn:()=>true,isInClient:()=>false,login(){},logout(){},
getIDToken:()=>'fake:'+(new URLSearchParams(location.search).get('u')||'U1')};`;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
http.createServer((q, s) => {
  const p = new URL(q.url, 'http://x').pathname;
  if (p === '/api') {
    let b = ''; q.on('data', d => (b += d)); q.on('end', () => s.end(a.g.doPost({ postData: { contents: b } }).text));
    return;
  }
  if (p === '/config.js') return s.end(config);
  const f = path.join(__dirname, '..', 'docs', p === '/' ? 'index.html' : path.basename(p));
  if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); }
  s.setHeader('Content-Type', (types[path.extname(f)] || 'text/plain') + ';charset=utf-8');
  s.end(fs.readFileSync(f));
}).listen(process.env.PORT || 8080, '127.0.0.1');
