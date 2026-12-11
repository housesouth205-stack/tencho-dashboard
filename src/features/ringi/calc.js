// スマスロ増台の稟議書の中身を、増台する台番から組み立てる（画面にもExcelにも依存しない計算だけ）。
//
// 区分は台番で決まる（店長確認 2026-12-11）: 20スロ 1〜144／2スロ 145〜192／5スロ 193〜304。
// 範囲は template.json の sections に持つ。島図を描き直したらそちらと一緒に直す。
//
// 現在の台数は島図のピンク（設置済み）を数える。以前は「増台数と数値」に手で打っていて、
// 社内用・北電子用には前回の稟議の文字（「２０スロ １３台 ５９～７１番台」など）が残ったまま出ていた。

const FW = "０１２３４５６７８９";
const toHalf = (s) => String(s).replace(/[０-９]/g, (d) => String(FW.indexOf(d)));
const toFull = (s) => String(s).replace(/[0-9]/g, (d) => FW[d]);

// 「196-208, 210」「１９６～２０８、２１０」などを台番の配列にする。読めなかった部分は errors に入れる（黙って捨てない）
export function parseNumbers(text) {
  const nums = [], errors = [];
  const src = toHalf(text || "").replace(/[〜～~ー−―‐]/g, "-");
  for (const part of src.split(/[,、，\s・]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) { errors.push(`「${part}」は台番として読めません`); continue; }
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (b < a) { errors.push(`「${part}」は範囲が逆です`); continue; }
    if (b - a > 304) { errors.push(`「${part}」は範囲が広すぎます`); continue; }
    for (let n = a; n <= b; n++) nums.push(n);
  }
  return { nums, errors };
}

// 連続した台番を「196～208」にまとめる
export function rangesText(nums) {
  const s = [...nums].sort((a, b) => a - b), out = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(i === j ? `${s[i]}` : `${s[i]}～${s[j]}`);
    i = j;
  }
  return out.join("・");
}

export const pct = (v) => (v == null || !isFinite(v) ? "—" : (Math.round(v * 1000) / 10).toFixed(1));
const signed = (v) => (v > 0 ? "+" : v < 0 ? "−" : "±") + pct(Math.abs(v));
const yenText = (v) => Math.round(v).toLocaleString("ja-JP");

// ユニットは初月1/3、残り2/3を5回（前回までと同じ払い方）。2/3を5で割り切れないときの端数は初月に寄せる
// （2026-08の3,069,000円は初月1,023,000＋409,200×5で割り切れていた）
export function splitPayment(unitTotal) {
  const t = Math.round(Number(unitTotal) || 0);
  const rest = Math.floor((t * 2) / 3 / 5);
  return { first: t - rest * 5, rest, times: 5 };
}

const md = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || "");
  return m ? `${Number(m[2])}月${Number(m[3])}日` : "（　）";
};
const blank = (v) => (v == null || String(v).trim() === "" ? "（　）" : String(v).trim());

// input: { numbers, made, constructionDate, constructionTime, rate, fill, tokyo, unitTotal, hcTotal, hcQty, planner }
// installed: 設置済みの台番の Set
export function buildRingi(input, tpl, installed) {
  const { nums, errors } = parseNumbers(input.numbers);
  const uniq = [...new Set(nums)].sort((a, b) => a - b);
  if (uniq.length !== nums.length) errors.push("同じ台番が2回入っています（1台として数えます）");
  const outside = uniq.filter((n) => !tpl.machines[String(n)]);
  if (outside.length) errors.push(`島図に無い台番です: ${rangesText(outside)}`);
  const already = uniq.filter((n) => installed.has(n));
  if (already.length) errors.push(`もう設置済みの台番です: ${rangesText(already)}`);
  const adds = uniq.filter((n) => tpl.machines[String(n)] && !installed.has(n));

  const secs = tpl.sections.map((s) => {
    const total = s.to - s.from + 1;
    const inSec = (n) => n >= s.from && n <= s.to;
    const cur = [...installed].filter(inSec).length;
    const add = adds.filter(inSec);
    return { ...s, total, cur, add, after: cur + add.length, before: cur / total, afterPct: (cur + add.length) / total };
  });
  const all = secs.reduce((a, s) => ({ total: a.total + s.total, cur: a.cur + s.cur, after: a.after + s.after }), { total: 0, cur: 0, after: 0 });
  all.before = all.cur / all.total; all.afterPct = all.after / all.total;
  const n = adds.length;
  const rate = blank(input.rate);
  const pad = (s) => (s.label.length === 4 ? s.label + "　" : s.label + "　　"); // 「２０スロ」と「５スロ」の後ろをそろえる（元の稟議書と同じ）
  const unit = Math.round(Number(input.unitTotal) || 0);
  const hc = Math.round(Number(input.hcTotal) || 0);
  const hcQty = Number(input.hcQty) || 0;
  const pay = splitPayment(unit);
  const when = `${md(input.constructionDate)}${(input.constructionTime || "").trim()}`;
  const ratioList = (key) => secs.map((s) => `${s.short}${pct(s[key])}％`).join("・");

  // ---- 表紙（池袋店_稟議書_YYYYMMDD.xlsx と同じ書式のセルに入れる）
  const cover = {
    B5: `スマスロサンド${toFull(n)}台増設と工事の件`,
    B9: `合計${toFull(n)}台増台　レート変更等は${rate}となります。`,
    // 1行に収まる長さにする（B〜H列の結合。長いと縮小されて読めない）
    B10: `現状の設置比率は東京都${blank(input.tokyo)}％、池袋店は${ratioList("before")}（平均${pct(all.before)}％）で、`,
    B11: `${toFull(n)}台増台により${ratioList("afterPct")}（平均${pct(all.afterPct)}％）となります。`,
    B15: `${when}予定しております。`,
    B17: hc > 0
      ? "支払いはHCBOXは一括、スマスロユニットは６回払い（初月1/3、残り2/3を５分割）の予定です。"
      : "支払いはスマスロユニットの６回払い（初月1/3、残り2/3を５分割）の予定です。",
  };
  ["B6", "B7", "B8"].forEach((ref, i) => {
    const s = secs[i];
    cover[ref] = s.add.length
      ? `${pad(s)}現在スマスロ${s.cur}台　${rangesText(s.add)}番台（${s.add.length}台増台）設置比率${pct(s.before)}％→${pct(s.afterPct)}％`
      : `${pad(s)}現在スマスロ${s.cur}台　増台なし　設置比率${pct(s.before)}％（変わらず）`;
  });
  const costs = [["北電子（スマスロ本体）", "詳細は見積書参照", unit]];
  if (hc > 0) costs.push(["北電子（HCBOX）", "詳細は見積書参照", hc]);

  // ---- 詳細（社内用）
  const secLine = (s, withNo) => (s.add.length
    ? `${pad(s)}${s.add.length}台増台${withNo ? `　${rangesText(s.add)}番台` : ""}`
    : `${pad(s)}増台なし`);
  const ratioLine = (label, s) => `${label}設置比率 ${pct(s.before)}％ → ${pct(s.afterPct)}％（${signed(s.afterPct - s.before)}％）`;
  const internal = [
    `合計　${n}台増台　レート変更等は${rate}`,
    ...secs.map((s) => secLine(s, true)),
    "",
    ...secs.map((s) => ratioLine(pad(s), s)),
    ratioLine("全体　　　", all),
    "",
    `工事日は${when}予定`,
    input.fill ? String(input.fill).trim() : null,
    hcQty > 0 ? `HCBOX${toFull(hcQty)}個購入` : null,
    `スマスロユニット${toFull(n)}個購入`,
    hc > 0 ? "支払いはHCBOXは一括、ユニットに関しては前回同様初月1/3払い残り５分割となります。" : "支払いはユニットは前回同様初月1/3払い残り５分割となります。",
    `金額はユニット${yenText(unit)}円${hc > 0 ? `、HCBOX${yenText(hc)}円` : ""}（税込）`,
    `支払い金額は初月${yenText(pay.first + hc)}円、以降5ヵ月（毎月）${yenText(pay.rest)}円の支払いとなります。`,
  ].filter((l) => l != null);

  // ---- 詳細（北電子用）。社内の比率や支払額は出さない（元の北電子用と同じ）
  const kita = [
    `合計　${n}台増台　レート変更等は${rate}`,
    ...secs.map((s) => secLine(s, true)),
    "",
    `工事日は${when}予定`,
    hcQty > 0 ? `HCBOX${toFull(hcQty)}個購入` : null,
    `スマスロユニット${toFull(n)}個購入`,
    "支払いは前回同様分割でお願いいたします。",
  ].filter((l) => l != null);

  // ---- 島図の増台後: 増台するマスを、横または縦に続く並びごとに結合して黄色にする
  const runs = unitRuns(adds.map((x) => tpl.machines[String(x)]));
  const label = secs.filter((s) => s.add.length).map((s) => `${s.label}　${toFull(s.add.length)}台`).join("\n");

  return { adds, errors, secs, all, n, cover, costs, total: unit + hc, internal, kita, runs, label, pay, hc, unit };
}

// ユニットのマス（urc=[行,列]、増台前の位置）を、同じ行で列が続くもの／同じ列で行が続くものにまとめる。
// 1台だけのマスは単独の並びにする（結合はしない）
export function unitRuns(ms) {
  const cells = ms.map((m) => ({ r: m.urc[0], c: m.urc[1] }));
  const key = (p) => p.r * 1000 + p.c;
  const left = new Map(cells.map((p) => [key(p), p]));
  const runs = [];
  const take = (p) => left.delete(key(p));
  for (const p of [...cells].sort((a, b) => a.r - b.r || a.c - b.c)) {
    if (!left.has(key(p))) continue;
    let h = [p];
    while (left.has(key({ r: p.r, c: h[h.length - 1].c + 1 }))) h.push(left.get(key({ r: p.r, c: h[h.length - 1].c + 1 })));
    let v = [p];
    while (left.has(key({ r: v[v.length - 1].r + 1, c: p.c }))) v.push(left.get(key({ r: v[v.length - 1].r + 1, c: p.c })));
    const run = h.length >= v.length ? h : v;
    run.forEach(take);
    runs.push({ r1: run[0].r, c1: run[0].c, r2: run[run.length - 1].r, c2: run[run.length - 1].c, count: run.length });
  }
  return runs;
}
