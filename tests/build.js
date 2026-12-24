// 把 apps-script/*.gs 合成一個檔，方便整份貼到 Apps Script。
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
exports.build = () => '// 自動產生，請勿直接修改。來源：apps-script/*.gs\n\n' + ['Config', 'Db', 'Auth', 'Account', 'Login', 'Notify', 'Sessions', 'Upload', 'Records', 'Games', 'Api', 'Setup']
  .map(f => fs.readFileSync(path.join(root, 'apps-script', f + '.gs'), 'utf8')).join('\n');
// 依內容產生版本號，寫進 docs/index.html
exports.version = () => {
  const c = require('crypto').createHash('sha256');
  ['app.js', 'games.js', 'xlsx.js', 'style.css', 'config.js'].forEach(f => c.update(fs.readFileSync(path.join(root, 'docs', f))));
  return c.digest('hex').slice(0, 6);
};
exports.index = () => fs.readFileSync(path.join(root, 'docs', 'index.html'), 'utf8').replace(/((?:src|href)="(?:app|games|xlsx|config|style)\.(?:js|css))(?:\?v=\w+)?"/g, `$1?v=${exports.version()}"`);
if (require.main === module) {
  fs.writeFileSync(path.join(root, 'docs', 'index.html'), exports.index());
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true }); fs.writeFileSync(path.join(root, 'dist', 'Code.gs'), exports.build());
}
