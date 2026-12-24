// 在電腦上執行真正的 .gs 程式：用記憶體模擬試算表與 Google 服務。
const vm = require('vm'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const dir = path.join(__dirname, '..', 'apps-script');

const rsa = kid => ({ kid, ...crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }) });

class Range {
  constructor(s, r, c, nr = 1, nc = 1) { Object.assign(this, { s, r, c, nr, nc }); }
  setNumberFormat() { return this; } setFontWeight() { return this; } setBackground() { return this; }
  setValue(v) { return this.setValues([[v]]); }
  setValues(v) {
    if (v.length !== this.nr || v.some(x => x.length !== this.nc)) throw new Error('範圍大小不符');
    if (this.r + this.nr - 1 > this.s.max) throw new Error('超出列數');
    v.forEach((row, i) => row.forEach((x, j) => {
      x = String(x);
      if (/^[=+]/.test(x)) throw new Error('公式注入：' + x);
      const R = this.r + i - 1;
      while (this.s.data.length <= R) this.s.data.push([]);
      this.s.data[R][this.c + j - 1] = x.replace(/^'/, '');
    }));
    return this;
  }
}
class Sheet {
  constructor() { this.data = []; this.max = 1000; }
  getMaxColumns() { return 26; }
  insertColumnAfter() {}
  getMaxRows() { return this.max; }
  insertRowsAfter(_, n) { this.max += n; }
  setFrozenRows() {}
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr, nc); }
  getDataRange() { return { getValues: () => { const w = Math.max(...this.data.map(r => r.length)); return this.data.map(r => Array.from({ length: w }, (_, i) => r[i] ?? '')); } }; }
}

module.exports = create;
create.rsa = rsa;
function create() {
  const sheets = {}, props = {}, cache = {}, errors = [], mails = [];
  const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet()) };
  const buf = x => Array.isArray(x) ? Buffer.from(x.map(b => b & 255)) : Buffer.from(x, 'utf8');
  const g = {
    MailApp: { getRemainingDailyQuota: () => api.quota - mails.length, sendEmail: (to, subject, body) => { if (api.mailDown) throw new Error('寄信失敗'); mails.push({ to, subject, body }); } },
    console: { error: m => errors.push(m) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz, f) => { const s = new Date(d.getTime() + 8 * 3600e3).toISOString(); return f === 'yyyy-MM-dd' ? s.slice(0, 10) : s.slice(0, 16).replace('T', ' '); },
      computeHmacSha256Signature: (t, k) => [...crypto.createHmac('sha256', k).update(t).digest()].map(b => b > 127 ? b - 256 : b),
      Charset: { UTF_8: 'utf8' },
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (a, t) => [...crypto.createHash(a).update(t).digest()].map(b => b > 127 ? b - 256 : b),
      base64EncodeWebSafe: x => buf(x).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: s => [...Buffer.from(s, 'base64url')].map(b => b > 127 ? b - 256 : b), // 和 Apps Script 一樣是有號數
      newBlob: b => ({ getDataAsString: () => buf(b).toString('utf8') })
    },
    // 測試用 ID token 格式為 fake:使用者編號；其他一律視為 LINE 驗證失敗。
    UrlFetchApp: { fetch: (url, o) => {
      if (/certs$/.test(url)) { api.certFetches++; return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ keys: api.keys.map(k => ({ ...k.publicKey.export({ format: 'jwk' }), kid: k.kid, alg: 'RS256', use: 'sig' })) }) }; }
      const m = /^fake:(\w+)$/.exec(o.payload.id_token);
      return { getResponseCode: () => m ? 200 : 400, getContentText: () => JSON.stringify(m ? { iss: 'https://access.line.me', aud: api.aud, sub: m[1], exp: Date.now() / 1000 + 600 } : { error_description: 'Invalid IdToken.' }) };
    } }
  };
  vm.createContext(g);
  fs.readdirSync(dir).filter(f => f.endsWith('.gs')).forEach(f => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), g, { filename: f }));
  const api = { g, sheets, props, cache, errors, mails, aud: '123', quota: 1500, certFetches: 0, keys: [rsa('k1')] };
  // 用真正的 RSA 金鑰簽出和 Google 相同格式的 ID token
  api.google = (sub, x = {}, key = api.keys[0], head = {}) => {
    const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
    const t = enc({ alg: 'RS256', kid: key.kid, ...head }) + '.' + enc({ iss: 'https://accounts.google.com', aud: 'g.apps.googleusercontent.com', sub, name: '測試', nonce: 'n1', exp: Math.floor(Date.now() / 1000) + 3600, ...x });
    return t + '.' + crypto.sign('sha256', Buffer.from(t), key.privateKey).toString('base64url');
  };
  api.code = () => /：(\d{6})/.exec(mails[mails.length - 1].body)[1];
  api.raw = body => JSON.parse(g.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  api.fresh = fn => { g.resetDb_(); return fn(g); };
  g.setup_();
  props.LINE_CHANNEL_ID = '123'; props.GOOGLE_CLIENT_ID = 'g.apps.googleusercontent.com';
  g.withLock_(g.fakeData_);
  return api;
}
