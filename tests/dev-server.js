// 本機預覽：node tests/dev-server.js，再開 http://localhost:8080/?u=U1 （u 是假的 LINE 使用者：ADM 管理員、MM 法師、CC 會長、其他為新使用者）
const http = require('http'), fs = require('fs'), path = require('path');
const a = require('./gas-mock')();
a.fresh(g => { // 預先放好管理員，方便預覽
  g.insert_('登入申請', { '申請編號': 'A0', 'LINE編號': 'ADM', '姓名': '管理員示範', '手機': '0900000099', '申請身分': '管理員', '狀態': '待核准' });
  g.approveAdmin_('A0');
  if (process.env.FIRST_LOGIN) return; // 設定後可預覽法師、會長第一次登入的流程
  const w = g.rows_('人員').find(p => p['姓名'] === '王示範')['人員編號'], b = g.rows_('分會').find(x => x['分會'] === '蓮花分會')['分會編號'];
  g.insert_('場次', { '場次編號': 'SP', '分會編號': b, '日期': g.Utilities.formatDate(new Date(Date.now() - 864e5), '', 'yyyy-MM-dd'), '時間': '19:00', '地點': '昨天的講堂', '會長姓名': '陳示範', '會長電話': '0900000011', '認領人編號': w });
  g.rows_('身分').forEach(r => { if (r['核准狀態'] !== '已核准') g.update_('身分', r, { '核准狀態': '已核准' }); });
  [['陳示範', 'CC'], ['示範法師甲', 'MM']].forEach(([n, l]) => g.bind_(g.rows_('人員').find(p => p['姓名'] === n), { kind: 'LINE', id: l })); // 已登入過的會長與法師
});
const config = `window.APP_CONFIG={API_URL:'/api',LIFF_ID:'dev',GOOGLE_CLIENT_ID:'dev',EMAIL_LOGIN:true};
window.google={accounts:{id:{initialize:function(o){this.cb=o.callback},renderButton:function(el){var b=document.createElement('button');b.textContent='使用 Google 帳戶登入（預覽）';b.onclick=()=>fetch('/google?sub='+(new URLSearchParams(location.search).get('g')||'G1')).then(r=>r.text()).then(t=>this.cb({credential:t}));el.appendChild(b)}}}};
window.liff={init:()=>Promise.resolve(),isLoggedIn:()=>!new URLSearchParams(location.search).get('g')||!!sessionStorage.getItem('l'),isInClient:()=>false,login(){sessionStorage.setItem('l','1');location.reload()},logout(){},
getIDToken:()=>'fake:'+(new URLSearchParams(location.search).get('u')||'U1')};`;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
http.createServer((q, s) => {
  const p = new URL(q.url, 'http://x').pathname;
  if (p === '/api') {
    let b = ''; q.on('data', d => (b += d)); q.on('end', () => s.end(a.g.doPost({ postData: { contents: b } }).text));
    return;
  }
  if (p === '/google') return s.end(a.google(new URL(q.url, 'http://x').searchParams.get('sub')));
  if (p === '/lastcode') return s.end(a.code()); // 預覽用：看最後寄出的驗證碼
  if (p === '/config.js') return s.end(config);
  const f = path.join(__dirname, '..', 'docs', p === '/' ? 'index.html' : path.basename(p));
  if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); }
  s.setHeader('Content-Type', (types[path.extname(f)] || 'text/plain') + ';charset=utf-8');
  s.setHeader('Cache-Control', 'max-age=600'); // 和 GitHub Pages 相同
  s.end(fs.readFileSync(f));
}).listen(process.env.PORT || 8080, '127.0.0.1');
