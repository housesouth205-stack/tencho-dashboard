// 見積計算が過去の見積と合うかを確かめる（単価表の初期値で計算し直す）。
//
// 北電子スマートユニット7件は小計、HC-BOX5件も小計で比べる。普段と違う点のある2件（撤去が1台多い・
// 諸経費が5,000高い）は、その違いを入れて一致すること、入れなければその額だけずれることの両方を見る。
// 値引の率は毎回違うので比べない（初期値の3.9%が過去7件の中央値になっていることだけ見る）。
//
//   node tools/check/mitsumori.mjs
import { DEFAULT_ITEMS, DEFAULT_RULES, PAST_QUOTES, PAST_HCBOX } from "../../src/features/mitsumori/defaults.js";
import { recheckPast, recheckHcbox, median, calcSlot, calcPicked } from "../../src/features/mitsumori/calc.js";
import { QUOTES, QUOTE_CATS, verifyQuote } from "../../src/features/mitsumori/quotes.js";

const fails = [];
const yen = (v) => Math.round(v).toLocaleString("ja-JP");
const expectEq = (label, got, want) => { if (got !== want) fails.push(`${label}: ${yen(got)}（見積は ${yen(want)}）`); };

for (const q of recheckPast(PAST_QUOTES, DEFAULT_ITEMS, DEFAULT_RULES)) {
  expectEq(`${q.label} 特記を反映した小計`, q.adj, q.sub);
  if (!q.adjust) expectEq(`${q.label} 標準の小計`, q.std, q.sub);
  else if (q.std === q.sub) fails.push(`${q.label}: 特記があるのに標準の計算でも一致している（特記の記録が誤り？）`);
  console.log(`${q.label.padEnd(14)} 小計 ${yen(q.sub).padStart(10)}  ツール ${yen(q.std).padStart(10)}${q.adjust ? `（特記を反映 ${yen(q.adj)}）` : ""}`);
}
for (const q of recheckHcbox(PAST_HCBOX, DEFAULT_ITEMS, DEFAULT_RULES)) {
  expectEq(`${q.label} 小計`, q.calc, q.sub);
  console.log(`${q.label.padEnd(14)} 小計 ${yen(q.sub).padStart(10)}  ツール ${yen(q.calc).padStart(10)}`);
}
const med = median(PAST_QUOTES.map((q) => q.disc / q.sub));
if (Math.round(med * 1000) / 10 !== DEFAULT_RULES.discountPct) fails.push(`値引率の初期値 ${DEFAULT_RULES.discountPct}% が過去7件の中央値 ${(med * 100).toFixed(2)}% と違う`);

// 試作Excelの例（13台・HC-BOX13個・買取13台・値引3.9%）: 支払3,322,000前後・1台あたり約25.5万
const ex = calcSlot({ n: 13, rateChange: false, ...DEFAULT_RULES }, DEFAULT_ITEMS);
// A: 2,903,290 − 値引113,000 = 2,790,290 → 税込 3,069,319。B: 17,600×13＋3,000 = 231,800 → 税込 254,980
expectEq("13台の例 A合計（税込）", ex.A.total, 3069319);
expectEq("13台の例 B合計（税込）", ex.B.total, 254980);
expectEq("13台の例 買取（税込）", ex.back, 14300);
expectEq("13台の例 実質負担", ex.net, 3069319 + 254980 - 14300);
// 7台なら運送費は35,000（境目11台未満）
expectEq("7台の運送費", calcSlot({ n: 7, ...DEFAULT_RULES }, DEFAULT_ITEMS).A.lines.find((l) => /運送/.test(l.name)).amount, 35000);
// 品目から計算: 税込の品目は税を足さない
const p = calcPicked([{ id: "V46", qty: 1 }, { id: "V64", qty: 1 }], DEFAULT_ITEMS, 10);
expectEq("品目から計算の合計", p.total, 30000 + 3000 + 93500);

// 見積一覧: 見積書に書かれた数字どうし（明細−値引＝税抜、×10%＝消費税、＋消費税＝税込）が合うか。
// 合わないものは画面で「要確認」と出すが、ここで落とすのは写し間違いを見つけるため
for (const q of QUOTES) for (const e of verifyQuote(q)) fails.push(`見積一覧 ${q.date} ${q.title}: ${e}`);
const ids = new Set(QUOTES.map((q) => q.id));
if (ids.size !== QUOTES.length) fails.push("見積一覧の id が重複しています");
for (const q of QUOTES) {
  if (!QUOTE_CATS.includes(q.cat)) fails.push(`見積一覧 ${q.id}: 区分「${q.cat}」が QUOTE_CATS に無い`);
  if (q.dup && !ids.has(q.dup)) fails.push(`見積一覧 ${q.id}: dup の相手 ${q.dup} が無い`);
}
// スマートユニットは見積計算の過去見積（PAST_QUOTES）と同じ小計のはず（2か所に写したので食い違いを見る）
for (const p of PAST_QUOTES) if (!QUOTES.some((q) => q.cat === "スマートユニット" && q.qty === p.n && q.parts[0][1] === p.sub && q.disc === p.disc)) fails.push(`見積一覧に ${p.label} が無い（小計・値引が一致する行が無い）`);
console.log(`見積一覧 ${QUOTES.length}件の検算`);

for (const f of fails) console.log("エラー " + f);
console.log(`見積計算の照合（過去の見積 ${PAST_QUOTES.length}件＋HC-BOX ${PAST_HCBOX.length}件、見積一覧 ${QUOTES.length}件）: エラー ${fails.length}件`);
process.exit(fails.length ? 1 : 0);
