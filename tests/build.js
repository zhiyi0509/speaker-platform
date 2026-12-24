// 把 apps-script/*.gs 合成一個檔，方便整份貼到 Apps Script。
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
exports.build = () => '// 自動產生，請勿直接修改。來源：apps-script/*.gs\n\n' + ['Config', 'Db', 'Auth', 'Login', 'Notify', 'Sessions', 'Upload', 'Records', 'Api', 'Setup']
  .map(f => fs.readFileSync(path.join(root, 'apps-script', f + '.gs'), 'utf8')).join('\n');
if (require.main === module) { fs.mkdirSync(path.join(root, 'dist'), { recursive: true }); fs.writeFileSync(path.join(root, 'dist', 'Code.gs'), exports.build()); }
