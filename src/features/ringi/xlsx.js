// 稟議書のひな形（template.xlsx）に値を入れてExcelを作る。
//
// SheetJS の書き出しでは罫線・塗り・セル結合の見た目が残らないので、表は作らない。
// ひな形のXMLの決まったセルに値を入れ、島図のマスの書式番号を差し替え、結合を足すだけにしている。
// ひな形は tools/ringi/build_template.py が店長のExcelから作る（書式はそちらで直す）。
// 入れる先のセルがひな形に無ければ止める。置換は対象が無くても黙って通るので、抜けたままのExcelができてしまう。

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (c) => { let s = ""; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
export const refOf = (r, c) => colName(c) + r;

// セル1つを書き換える。v: 文字列 / 数値 / null（空にする）。style を渡すと書式番号も替える
export function setCell(xml, ref, v, style) {
  const re = new RegExp(`<c r="${ref}"(?=[ />])([^>]*?)(/>|>[\\s\\S]*?</c>)`);
  const m = re.exec(xml);
  if (!m) throw new Error(`ひな形にセル ${ref} がありません`);
  let attrs = m[1].replace(/\s+t="[^"]*"/, "");
  if (style != null) attrs = /\ss="\d+"/.test(attrs) ? attrs.replace(/\ss="\d+"/, ` s="${style}"`) : `${attrs} s="${style}"`;
  let cell;
  if (v == null || v === "") cell = `<c r="${ref}"${attrs}/>`;
  else if (typeof v === "number") cell = `<c r="${ref}"${attrs}><v>${v}</v></c>`;
  else cell = `<c r="${ref}"${attrs} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  return xml.slice(0, m.index) + cell + xml.slice(m.index + m[0].length);
}

export function cellStyle(xml, ref) {
  const m = new RegExp(`<c r="${ref}"(?=[ />])[^>]*?\\ss="(\\d+)"`).exec(xml);
  return m ? Number(m[1]) : 0;
}

export function addMerges(xml, refs) {
  if (!refs.length) return xml;
  const add = refs.map((r) => `<mergeCell ref="${r}"/>`).join("");
  if (/<mergeCells[^>]*>/.test(xml)) {
    return xml.replace(/<mergeCells count="(\d+)">/, (_, c) => `<mergeCells count="${Number(c) + refs.length}">`).replace("</mergeCells>", add + "</mergeCells>");
  }
  return xml.replace("</sheetData>", `</sheetData><mergeCells count="${refs.length}">${add}</mergeCells>`);
}

// 書式番号 s の塗りだけを fillId に替えた書式を styles.xml に足し、その番号を返す。
// 島の端のマスは太線なので、書式を丸ごと別のマスのものに替えると枠が崩れる
export function makeFillVariant(stylesXml, s, fillId, cache) {
  const k = `${s}:${fillId}`;
  if (cache.has(k)) return { xml: stylesXml, id: cache.get(k) };
  const m = /<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
  const xfs = m[2].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g);
  let xf = xfs[s].replace(/\sfillId="\d+"/, ` fillId="${fillId}"`);
  if (!/applyFill=/.test(xf)) xf = xf.replace("<xf ", '<xf applyFill="1" ');
  const id = xfs.length;
  const body = m[2] + xf;
  const xml = stylesXml.slice(0, m.index) + `<cellXfs count="${id + 1}">${body}</cellXfs>` + stylesXml.slice(m.index + m[0].length);
  cache.set(k, id);
  return { xml, id };
}

const excelDate = (ymd) => {
  const [y, mo, d] = ymd.split("-").map(Number);
  return Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
};

// zip の中身を { パス: 文字列 } で読み書きする（SheetJS 同梱の CFB を使う。ほかに部品を足さない）
function openZip(XLSX, bytes) {
  const cfb = XLSX.CFB.read(bytes, { type: "array" });
  const entry = (p) => {
    const i = cfb.FullPaths.findIndex((fp) => fp.endsWith("/" + p));
    if (i < 0) throw new Error(`ひな形に ${p} がありません`);
    return cfb.FileIndex[i];
  };
  return {
    get: (p) => new TextDecoder().decode(entry(p).content),
    set: (p, s) => { const e = entry(p); e.content = new TextEncoder().encode(s); e.size = e.content.length; },
    write: () => XLSX.CFB.write(cfb, { fileType: "zip", type: "array", compression: true }),
  };
}

// r: buildRingi の結果 / input: 画面の入力 / installed: 設置済みの Set
export function fillTemplate(XLSX, bytes, tpl, r, input, installed) {
  const z = openZip(XLSX, bytes);
  const sh = tpl.sheets;

  // ---- 表紙
  let x = z.get(sh["稟議書"]);
  if (input.made) x = setCell(x, "B3", excelDate(input.made));
  if (input.planner != null) x = setCell(x, "F4", input.planner);
  for (const [ref, v] of Object.entries(r.cover)) x = setCell(x, ref, v);
  for (let i = 0; i < 7; i++) {
    const row = 19 + i, c = r.costs[i];
    x = setCell(x, `B${row}`, c ? c[0] : null);
    x = setCell(x, `D${row}`, c ? c[1] : null);
    x = setCell(x, `H${row}`, c ? c[2] : null);
  }
  x = setCell(x, "H26", r.total);
  z.set(sh["稟議書"], x);

  // ---- 詳細（社内用・北電子用）
  const detail = (name, lines) => {
    if (lines.length > tpl.detailRows) throw new Error(`${name} の行がひな形の${tpl.detailRows}行を超えました`);
    let d = z.get(sh[name]);
    for (let i = 0; i < tpl.detailRows; i++) {
      const line = lines[i];
      d = setCell(d, `A${i + 2}`, line ? "・" : null);
      d = setCell(d, `B${i + 2}`, line || null);
    }
    z.set(sh[name], d);
  };
  detail("詳細（社内用）", r.internal);
  detail("詳細（北電子用）", r.kita);

  // ---- 島図
  let isl = z.get(sh["島図"]);
  let styles = z.get("xl/styles.xml");
  const cache = new Map();
  const tplInstalled = new Set(tpl.installed);
  // 設置済みが ひな形を作ったとき と変わっていたら、増台前・増台後の両方のマスの塗りを付け外しする
  for (const [no, m] of Object.entries(tpl.machines)) {
    const n = Number(no), want = installed.has(n);
    if (want === tplInstalled.has(n)) continue;
    for (const ref of [m.unitBefore, m.unitAfter]) {
      const v = makeFillVariant(styles, cellStyle(isl, ref), want ? tpl.fill.pink : tpl.fill.none, cache);
      styles = v.xml;
      isl = setCell(isl, ref, null, v.id);
    }
  }
  // 増台後: 増台するマスを黄色にして、続く並びごとに結合し「○台増台」と書く
  const shift = tpl.shift;
  const merges = [];
  for (const run of r.runs) {
    for (let rr = run.r1; rr <= run.r2; rr++) for (let cc = run.c1; cc <= run.c2; cc++) isl = setCell(isl, refOf(rr + shift, cc), null, tpl.style.yellow);
    const first = refOf(run.r1 + shift, run.c1);
    isl = setCell(isl, first, `${run.count}台増台`, tpl.style.yellow);
    if (run.count > 1) merges.push(`${first}:${refOf(run.r2 + shift, run.c2)}`);
  }
  isl = addMerges(isl, merges);
  isl = setCell(isl, tpl.labelCell, r.label || null);
  z.set(sh["島図"], isl);
  z.set("xl/styles.xml", styles);
  return z.write();
}
