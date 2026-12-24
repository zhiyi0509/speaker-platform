// 在瀏覽器裡讀取 .xlsx 的第一個工作表，不需要外部套件，檔案也不會上傳到別的地方。
window.readXlsx = async function (file) {
  if (file.size > 5e6) throw new Error('檔案太大，請確認是不是場次範本。');
  const buf = await file.arrayBuffer(), dv = new DataView(buf), u8 = new Uint8Array(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && dv.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('這不是 .xlsx 檔案，請用 Excel 另存為 .xlsx 再上傳。');
  const files = {};
  for (let i = 0, p = dv.getUint32(end + 16, true); i < dv.getUint16(end + 10, true); i++) {
    const n = dv.getUint16(p + 28, true);
    files[new TextDecoder().decode(u8.subarray(p + 46, p + 46 + n))] = { m: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), at: dv.getUint32(p + 42, true) };
    p += 46 + n + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  async function xml(name) {
    const f = files[name];
    if (!f) return null;
    const s = f.at + 30 + dv.getUint16(f.at + 26, true) + dv.getUint16(f.at + 28, true), raw = u8.slice(s, s + f.size);
    if (f.m && !window.DecompressionStream) throw new Error('這個瀏覽器太舊，不能讀 Excel，請更新瀏覽器或改用電腦。');
    const text = f.m ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(raw);
    return new DOMParser().parseFromString(text, 'application/xml');
  }
  const tags = (n, t) => n ? [...n.getElementsByTagNameNS('*', t)] : [];
  // 略過注音標示（rPh），否則會混進姓名或地名
  const text = n => tags(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const book = await xml('xl/workbook.xml'), rels = await xml('xl/_rels/workbook.xml.rels');
  const first = tags(book, 'sheet')[0];
  const rid = first && first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const rel = tags(rels, 'Relationship').find(r => r.getAttribute('Id') === rid);
  if (!rel) throw new Error('讀不到工作表，請使用下載的範本。');
  const target = rel.getAttribute('Target');
  const sheet = await xml(target[0] === '/' ? target.slice(1) : 'xl/' + target);
  const shared = tags(await xml('xl/sharedStrings.xml'), 'si').map(text);
  return tags(sheet, 'row').map(r => {
    const out = [];
    tags(r, 'c').forEach((c, i) => {
      const ref = (c.getAttribute('r') || '').replace(/\d/g, '');
      const col = ref ? [...ref].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1 : i;
      const v = tags(c, 'v')[0], t = c.getAttribute('t');
      out[col] = (t === 'inlineStr' ? text(c) : !v ? '' : t === 's' ? shared[+v.textContent] : v.textContent || '').trim();
    });
    return Array.from(out, x => x || '');
  });
};
