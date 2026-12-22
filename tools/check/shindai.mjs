// 新台タブの取り込み（Edge Function の parseShop）と差分（diff.js）を、数え間違いが起きた形で確かめる。
//   node tools/check/shindai.mjs
// parseShop は Deno で動く index.ts の中にあるので、「parse start〜end」の間だけを取り出して node で動かす。
import { readFileSync } from "node:fs";
import { compute } from "../../src/features/shindai/diff.js";

const src = readFileSync(new URL("../../supabase/functions/shindai-fetch/index.ts", import.meta.url), "utf8");
const block = src.slice(src.indexOf("// ---- parse start"), src.indexOf("// ---- parse end"));
const { parseShop } = new Function(block + "\nreturn { parseShop };")();

let errors = 0;
const eq = (label, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { errors++; console.log(`エラー: ${label}\n  期待 ${w}\n  結果 ${g}`); }
};

// DMMの実際のページ（2026-12-07時点の当店・スマートプレゴ池袋）と同じ作り
const item = (id, name, n, isNew) => `<li class="item"> ${isNew ? '<i class="new"><img alt="NEW!"></i>' : ""} <div class="text"> `
  + (id ? `<a class="link" href="/machines/${id}" referrerpolicy="no-referrer-when-downgrade">${name}</a>` : name) + ` </div> <div class="number">${n} 台 </div> </li>`;
const page = (units, info) => `<span class="shop-name -with-seo">ＴＯＨＯ池袋店</span>`
  + (info ? `<tr class="tr"> <th class="th"><h3>遊技金額・台数</h3></th> <td class="td"> <p class="text">${info}</p> </td> </tr>` : "")
  + `<h2 class="title">ＴＯＨＯ池袋店の機種情報</h2> <div class="lead update-date">更新日: 12/07 （月）</div> <ul class="list-machinesettings">`
  + units.map(([label, rows]) => `<li class="unit"> <h4 class="title" id="x"> ${label} </h4> <ul class="list"> ${rows.join(" ")} </ul> </li>`).join(" ")
  + `</ul> <li class="unit" data-index="1"><a href="/machines/5109" class="link"><img></a></li>`;

// 1) 増台分が NEW! 付きの別の行になる（ネオアイム 既存7台＋NEW!2台）→ 足して9台
const before = parseShop(page([["[20] スロ", [item(4801, "ネオアイムジャグラーEX", 7), item(4375, "ゴーゴージャグラー3", 8)]]]), "2026-12-08");
const after = parseShop(page([["[20] スロ", [item(4801, "ネオアイムジャグラーEX", 2, true), item(4375, "ゴーゴージャグラー3", 8), item(4801, "ネオアイムジャグラーEX", 7)]],
  ["[5] スロ", [item(4801, "ネオアイムジャグラーEX", 1)]]], "1000円/46枚スロ:17台 1000円/180枚スロ:1台"), "2026-12-08");
eq("分かれた行の合計", after.machines["4801|20円"].count, 9);
eq("総台数", after.total, 18);
eq("店舗情報の台数", after.check.dmm_total, 18);
eq("更新日", after.dmm_updated, "2026-12-07");
eq("画像だけの枠は数えない", after.check.items, 4);
const d1 = compute(after, before);
eq("増台として出る", d1.up.map((x) => [x.name, x.rate, x.dai]), [["ネオアイムジャグラーEX", "20円・5円", 3]]);
eq("新台・減台は無い", [d1.new.length, d1.removed.length], [0, 0]);

// 2) DMMに機種ページの無い機種（リンク無し）も名前で数える
const unl = parseShop(page([["[1000円/46枚] スロ", [item(4983, "真打 吉宗", 5), item(null, "Ｌ海人", 5)]]]), "2026-12-08");
eq("リンク無しも数える", unl.total, 10);
eq("リンク無しの一覧", unl.check.unlinked, ["Ｌ海人"]);
// 後から機種ページができてIDが付いても、全撤去＋新台にしない
const linked = parseShop(page([["[1000円/46枚] スロ", [item(4983, "真打 吉宗", 5), item(5200, "L海人", 6)]]]), "2026-12-08");
const d2 = compute(linked, unl);
eq("IDが付いた週は増台だけ", [d2.new.length, d2.removed.length, d2.up.map((x) => x.dai)], [0, 0, [1]]);

// 3) 台数の読めない行は飛ばさずに記録する（見張り欄に出す）
const bad = parseShop(page([["[20] スロ", [item(4801, "ネオアイムジャグラーEX", 9), `<li class="item"> <div class="text"> <a class="link" href="/machines/1">謎の機種</a> </div> </li>`]]], "1000円/46枚スロ:10台"), "2026-12-08");
eq("読めなかった行", bad.check.skipped.length, 1);
eq("店舗情報と合わない", [bad.total, bad.check.dmm_total], [9, 10]);

// 小計（計N台）の付いた店舗情報は小計を足さない（マルハン池袋店の書き方）
const sub = parseShop(page([["[4] パチ", [item(1, "P1", 338)]], ["[1] パチ", [item(2, "P2", 140)]]],
  `<div class="machine-rate"><span>4円</span> <span>338台</span></div><div class="machine-rate"><span>1円</span> <span>140台</span></div><div class="machine-sum">計478台</div>`), "2026-12-08");
eq("小計を足さない", sub.check.dmm_total, 478);

// 4) 本当の新台・全撤去・レート移動は今まで通り
const a = { machines: { "1|20円": { name: "A", type: "スロット", rate: "20円", count: 10 }, "2|20円": { name: "B", type: "スロット", rate: "20円", count: 4 } } };
const b = { machines: { "1|5円": { name: "A", type: "スロット", rate: "5円", count: 3 }, "1|20円": { name: "A", type: "スロット", rate: "20円", count: 7 }, "3|20円": { name: "C", type: "スロット", rate: "20円", count: 6 } } };
const d3 = compute(b, a);
eq("新台", d3.new.map((x) => [x.name, x.count]), [["C", 6]]);
eq("全撤去", d3.removed.map((x) => [x.name, x.dai, x.full]), [["B", 4, true]]);
eq("レート移動", d3.moved.map((x) => [x.name, x.from_rate, x.to_rate, x.dai]), [["A", "20円", "5円", 3]]);
// 名前が同じでも両方の週にあるIDは寄せない（別機種のID違いを勝手に足さない）
const c1 = { machines: { "1|20円": { name: "X", type: "スロット", rate: "20円", count: 2 }, "9|20円": { name: "X", type: "スロット", rate: "20円", count: 1 } } };
const c2 = { machines: { "1|20円": { name: "X", type: "スロット", rate: "20円", count: 2 }, "9|20円": { name: "X", type: "スロット", rate: "20円", count: 1 } } };
eq("変化なし", compute(c2, c1).summary.net, 0);

// 機種分析の新台：DMMの機種名と店の型式名の照合（newMachines.js）。12/21の入替が当たらなかった形
const { matchKey } = await import("../../src/features/payout/localdb.js");
const { dmmKeys, bareKey, sameKey } = await import("../../src/features/analysis/newMachines.js");
const hits = (dmm, store) => dmmKeys(dmm).some((k) => sameKey(k, bareKey(matchKey(store))));
eq("「！」の有無", hits("押忍！番長番付", "L/押忍番長番付/PA7"), true);
eq("副題の省略", hits("スマスロ バジリスク～甲賀忍法帖～Ⅳ", "L/ﾊﾞｼﾞﾘｽｸⅣXB"), true);
eq("シリーズ違いは当てない", hits("スマスロ バジリスク～甲賀忍法帖～Ⅳ", "S/甲賀忍法帖/LL"), false);
eq("末尾の副題は抜かない", hits("マジカルハロウィン〜Trick or Treat！〜", "LBﾏｼﾞｶﾙﾊﾛｳｨﾝGS"), false);
eq("番号違いは当てない", hits("押忍！番長4", "S押忍!番長ZERO PC1"), false);

console.log(`新台タブの取り込みと差分の確認: エラー ${errors}件`);
process.exit(errors ? 1 : 0);
