// 経費の昨対比・過去対比。取り込み済みの月次会議サマリー（app_setting の meeting:YYYY-MM）を全部並べて、
// 選んだ月を「前年同月・2年前同月・直前12か月の平均・年度累計」と科目ごとに比べる。
// 会議サマリー1枚には前年の数字しか無く、2年前や平均と比べるには紙を何枚もめくる必要があったため。
// 新しい取込は要らない（サマリーを取り込めばここにも並ぶ）。数字は資料のまま千円。
import { el } from "../../util/dom.js";

const ymOf = (ym) => String(ym).slice(0, 7);
const idx = (ym) => { const [y, m] = ymOf(ym).split("-").map(Number); return y * 12 + m - 1; };
const ymAt = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
const SALARY = ["従業員給料", "外注給与"];
const SALARY_LABEL = "（参考）給与計＝従業員給料＋外注給与";
const PL_ITEMS = [
  { name: "総売上高", up: true },
  { name: "売上総利益", up: true },
  { name: "一般管理費", up: false },
  { name: "営業利益", up: true },
];

/**
 * 月ごとの科目の数字をそろえる。その月のサマリーを優先し、無い月は1年後のサマリーの「前年実績」欄で埋める
 * （令和5年分や、サマリーの抜けた月が埋まる）。どちらにも無い月は入れない＝0として扱わない。
 * @returns Map<"YYYY-MM", {acc: Map<科目, 千円>, pl: Map<項目, 千円>, src}>
 */
export function buildSeries(meetings) {
  const out = new Map();
  const put = (ym, S, pick, src) => {
    const acc = new Map(), pl = new Map();
    for (const r of S.sga || []) {
      const v = r[pick];
      // 明細の空欄は「その月は計上なし」。月そのものが無いのとは違うので0で持つ
      acc.set(r.name, v ?? 0);
    }
    for (const r of S.pl?.month || []) if (r[pick] != null) pl.set(r.item, r[pick]);
    // 合計が読めない月は、比べる土台が無いので入れない
    if (![...(S.sga || [])].some((r) => r.kind === "合計" && r[pick] != null)) return;
    out.set(ym, { acc, pl, src });
  };
  const own = [...meetings].sort((a, b) => (a.ym < b.ym ? -1 : 1));
  for (const S of own) put(ymOf(S.ym), S, "actual", `${ymOf(S.ym)} のサマリー`);
  for (const S of own) {
    const p = ymAt(idx(S.ym) - 12);
    if (!out.has(p)) put(p, S, "prev", `${ymOf(S.ym)} のサマリーの前年欄`);
  }
  return out;
}

// 表に出す科目の並び。いちばん新しいサマリーの並び（会議の紙と同じ）にして、
// 全期間で一度も金額が無い科目は出さない（空の行が20行並ぶと読めない）
function accountRows(meetings, series) {
  const latest = [...meetings].sort((a, b) => (a.ym < b.ym ? 1 : -1))[0];
  const used = new Set();
  for (const m of series.values()) for (const [k, v] of m.acc) if (v) used.add(k);
  const rows = (latest?.sga || []).filter((r) => r.kind !== "明細" || used.has(r.name))
    .map((r) => ({ kind: r.kind, group: r.group, name: r.name }));
  // 給与は年度によって「従業員給料」と「外注給与」に入れ替わる（令和6年度は外注給与）。
  // 片方だけの前年比は意味が無いので、足した行を人件費小計の前に置く
  const at = rows.findIndex((r) => r.kind === "小計" && r.group === "人件費");
  if (at >= 0 && SALARY.every((n) => used.has(n))) rows.splice(at, 0, { kind: "参考", group: "人件費", name: SALARY_LABEL });
  return rows;
}

const valOf = (m, name, from = "acc") => {
  if (!m) return null;
  if (name === SALARY_LABEL) return SALARY.reduce((a, n) => a + (m.acc.get(n) || 0), 0);
  const v = m[from].get(name);
  return v == null ? (from === "acc" ? 0 : null) : v;
};

/** 選んだ月の比較。表に出す数字をまとめて返す（画面とテストで同じものを使う） */
export function compareFor(series, ym, name, from = "acc") {
  const n = idx(ym);
  const at = (i) => series.get(ymAt(i));
  const cur = valOf(at(n), name, from), prev = valOf(at(n - 12), name, from), prev2 = valOf(at(n - 24), name, from);
  // 直前12か月の平均：資料のある月だけで割る（無い月を0として数えると平均が下がる）
  let sum = 0, cnt = 0;
  for (let i = n - 12; i <= n - 1; i++) { const v = valOf(at(i), name, from); if (v != null) { sum += v; cnt++; } }
  // 年度累計：4月から選んだ月まで、当年と前年の両方に資料がある月だけを足す。
  // 片方だけ月が抜けていると累計の前年比が大きく狂う（令和8年4月度が無いので実際に起きる）
  const fyStart = n - ((n % 12) + 9) % 12;
  let cum = 0, cumPrev = 0, cumN = 0;
  for (let i = fyStart; i <= n; i++) {
    const a = valOf(at(i), name, from), b = valOf(at(i - 12), name, from);
    if (a == null || b == null) continue;
    cum += a; cumPrev += b; cumN++;
  }
  return {
    cur, prev, prev2, avg: cnt ? sum / cnt : null, avgN: cnt,
    cum: cumN ? cum : null, cumPrev: cumN ? cumPrev : null, cumN,
  };
}

// 比率はマイナスや0を分母にすると意味が無い（営業利益の赤字月など）ので出さない
const ratio = (a, b) => (a == null || b == null || b <= 0 || a < 0 ? null : a / b);
const kfmt = (v) => (v == null ? "" : (v < 0 ? "▲" : "") + Math.abs(Math.round(v)).toLocaleString("ja-JP"));
const pfmt = (v) => (v == null ? "" : (v * 100).toFixed(1) + "%");

// 前年比の色。経費は「増えた」が警告（赤）、売上・利益は逆。
// 小さい科目の振れで赤だらけにならないよう、金額の差が100千円以上のときだけ色を付ける
function tone(r, diff, upIsGood) {
  if (r == null || diff == null || Math.abs(diff) < 100) return "none";
  const up = r >= 1.1, down = r <= 0.9;
  if (!up && !down) return "none";
  return up === upIsGood ? "ok" : "bad";
}
const rateCell = (r, diff, upIsGood) => el("td", {}, r == null ? "" : el("span", { class: "rate " + tone(r, diff, upIsGood), text: pfmt(r) }));

export function compareCard(meetings, ym, { narrow } = {}) {
  const series = buildSeries(meetings);
  const box = el("section", { class: "card col cmp-card", style: "gap:8px" });
  box.appendChild(el("h2", { class: "cmp-h", text: "経費の昨対比・過去対比（千円・税抜）" }));
  if (!series.has(ymOf(ym))) {
    box.appendChild(el("div", { class: "hint", text: "この月の会議サマリーがありません。" }));
    return box;
  }
  const n = idx(ym);
  const total = compareFor(series, ym, "一般管理費合計");
  const missing = [];
  for (let i = n - 24; i <= n; i++) if (!series.has(ymAt(i))) missing.push(ymAt(i));
  const wa = (s) => { const [y, m] = s.split("-").map(Number); return `R${y - 2018}.${m}`; };
  box.appendChild(el("div", { class: "hint", text:
    `前年同月＝${wa(ymAt(n - 12))}　2年前同月＝${wa(ymAt(n - 24))}　直前12か月の平均は資料のある${total.avgN}か月で計算　` +
    `年度累計は当年・前年とも資料のある${total.cumN}か月を足して比較` }));
  if (missing.length) box.appendChild(el("div", { class: "hint", text: `資料の無い月（0にせず空欄）: ${missing.map(wa).join("・")}` }));

  const cols = narrow
    ? [["科目", "txt"], ["当月"], ["前年比"], ["2年前比"], ["12か月平均との差"], ["累計前年比"]]
    : [["区分", "txt"], ["科目", "txt"], ["当月"], ["前年同月"], ["前年差"], ["前年比"], ["2年前同月"], ["2年前比"],
       ["直前12か月平均"], ["平均との差"], ["年度累計"], ["前年同期累計"], ["累計前年比"]];
  const line = (c, label, group, upIsGood, cls) => {
    const diff = c.cur != null && c.prev != null ? c.cur - c.prev : null;
    const avgDiff = c.cur != null && c.avg != null ? c.cur - c.avg : null;
    const r1 = ratio(c.cur, c.prev), r2 = ratio(c.cur, c.prev2), r3 = ratio(c.cum, c.cumPrev);
    const cumDiff = c.cum != null && c.cumPrev != null ? c.cum - c.cumPrev : null;
    const tds = narrow
      ? [el("td", { class: "txt", text: label }), el("td", { text: kfmt(c.cur) }), rateCell(r1, diff, upIsGood),
         rateCell(r2, c.cur != null && c.prev2 != null ? c.cur - c.prev2 : null, upIsGood), el("td", { text: kfmt(avgDiff) }), rateCell(r3, cumDiff, upIsGood)]
      : [el("td", { class: "txt", text: group }), el("td", { class: "txt", text: label }),
         el("td", { text: kfmt(c.cur) }), el("td", { text: kfmt(c.prev) }), el("td", { text: kfmt(diff) }), rateCell(r1, diff, upIsGood),
         el("td", { text: kfmt(c.prev2) }), rateCell(r2, c.cur != null && c.prev2 != null ? c.cur - c.prev2 : null, upIsGood),
         el("td", { text: kfmt(c.avg) }), el("td", { text: kfmt(avgDiff) }),
         el("td", { text: kfmt(c.cum) }), el("td", { text: kfmt(c.cumPrev) }), rateCell(r3, cumDiff, upIsGood)];
    return el("tr", { class: cls || "" }, tds);
  };
  const body = [];
  for (const r of accountRows(meetings, series)) {
    const cls = r.kind === "合計" ? "mt-total" : r.kind === "小計" ? "mt-subtotal" : r.kind === "参考" ? "cmp-ref" : "";
    body.push(line(compareFor(series, ym, r.name), r.name, r.group === "合計" ? "" : r.group, false, cls));
  }
  body.push(el("tr", { class: "mt-group" }, el("td", { class: "txt", colspan: cols.length, text: "損益（参考）" })));
  for (const p of PL_ITEMS) body.push(line(compareFor(series, ym, p.name, "pl"), p.name, "損益", p.up));

  box.appendChild(el("div", { class: "table-wrap" }, el("table", { class: "grid compact cmp-table" }, [
    el("thead", {}, el("tr", {}, cols.map(([h, c]) => el("th", { class: c || "", text: h })))),
    el("tbody", {}, body),
  ])));
  box.appendChild(el("div", { class: "hint", text:
    "色：経費は前年比110%以上かつ100千円以上増えた科目が赤、90%以下かつ100千円以上減った科目が緑（売上・利益は逆）。" +
    "消耗器具費（入替代）は月の振れが大きいので年度累計で見る。令和6年9月度の地代家賃は更新料を含む。" }));
  return box;
}
