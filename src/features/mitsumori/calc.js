// 見積の計算（画面に依存しない。tools/check/mitsumori.mjs が過去の見積と照合するときもこれを呼ぶ）。
//
// 端数は試作Excelと同じにする: 特別値引は千円未満を切り捨て、消費税は1円未満を切り捨て。
// 掛け算の結果が 113289.99999 のようになって1円ずれないよう、切り捨ての前にわずかに足している。
import { SLOT_IDS } from "./defaults.js";

const floor = (v) => Math.floor(v + 1e-6);
const floorK = (v) => Math.floor(v / 1000 + 1e-9) * 1000;

export const taxOf = (amount, taxRate) => floor(amount * taxRate / 100);

/** 品目の一覧を ID で引けるようにする */
export const indexItems = (items) => new Map(items.map((it) => [it.id, it]));

/**
 * スマスロ増台の見積。
 * input: { n: 増台台数, remove: 撤去・改造の台数, hc: HC-BOXの個数, buyback: 買取に出す台数,
 *          rateChange: レート変更あり, discountPct, shipThreshold, taxRate, extra: 別見積（税抜） }
 * remove / hc / buyback が null なら増台台数と同じ（空欄＝同じ、0＝無し）。
 */
export function calcSlot(input, items) {
  const by = items instanceof Map ? items : indexItems(items);
  const price = (key) => Number(by.get(SLOT_IDS[key])?.price) || 0;
  const name = (key, fallback) => by.get(SLOT_IDS[key])?.name || fallback;
  const n = Math.max(0, Number(input.n) || 0);
  const same = (v) => (v == null || v === "" ? n : Math.max(0, Number(v) || 0));
  const remove = same(input.remove), hc = same(input.hc), buyback = same(input.buyback);
  const taxRate = Number(input.taxRate ?? 10);
  const once = remove > 0 ? 1 : 0;
  const big = n > 0 && n >= Number(input.shipThreshold);

  const line = (key, qty, unit, fallback, why) => ({ id: SLOT_IDS[key], name: name(key, fallback), qty, unit, price: price(key), amount: qty * price(key), why });
  const aLines = [
    line("unit", n, "台", "MC本体差替", "1台ごと"),
    line("remove", remove, "台", "撤去費", "1台ごと"),
    line("modify", remove, "台", "改造費", "1台ごと"),
    line("setup", once, "式", "設定費", "1回ごと"),
    line("commTest", once, "式", "通信テスト費", "1回ごと"),
    line(big ? "shipBig" : "shipSmall", n > 0 ? 1 : 0, "式", "運送費", big ? `${input.shipThreshold}台以上` : `${input.shipThreshold}台未満`),
    line("misc", once, "式", "諸経費", "1回ごと"),
    line("rateChange", input.rateChange ? 1 : 0, "式", "単価変更費", "レート変更があるときだけ"),
  ];
  const aSub = aLines.reduce((s, l) => s + l.amount, 0);
  const discount = floorK(aSub * (Number(input.discountPct) || 0) / 100);
  const aMid = aSub - discount;
  const aTax = taxOf(aMid, taxRate);

  const bLines = [
    line("hcBody", hc, "個", "HC-BOX本体", "1個ごと"),
    line("hcHarnessS", hc, "本", "接点出力ハーネスS", "1個ごと"),
    line("hcHarness3", hc, "本", "接点出力3ハーネス", "1個ごと"),
    line("hcShip", hc > 0 ? 1 : 0, "式", "HC-BOX運送費", "1回の注文ごと"),
  ];
  const bSub = bLines.reduce((s, l) => s + l.amount, 0);
  const bTax = taxOf(bSub, taxRate);

  const cLine = line("buyback", buyback, "台", "旧CRユニット部 買取", "1台ごと");
  const cTax = taxOf(cLine.amount, taxRate);

  const extra = Math.max(0, Number(input.extra) || 0);
  const dTotal = extra + taxOf(extra, taxRate);

  const A = { lines: aLines, sub: aSub, discount, mid: aMid, tax: aTax, total: aMid + aTax };
  const B = { lines: bLines, sub: bSub, tax: bTax, total: bSub + bTax };
  const C = { line: cLine, sub: cLine.amount, tax: cTax, total: cLine.amount + cTax };
  const pay = A.total + B.total + dTotal;
  const net = pay - C.total;
  return {
    n, remove, hc, buyback, taxRate, A, B, C, D: { sub: extra, total: dTotal },
    pay, back: C.total, net, perUnit: n > 0 ? net / n : null,
    // 値引が無かったら幾らか（交渉の目安）
    payNoDiscount: aSub + taxOf(aSub, taxRate) + B.total + dTotal,
  };
}

/**
 * 品目を選んで足す。lines: [{ id, qty, price(上書き。null なら単価表) }]
 * 税込の品目はそのまま、税抜と「参考」の品目は合計してから消費税を足す
 * （「参考」は業者連絡先のメモの値で税区分が書かれていない。試作Excelと同じく税抜として扱う＝推測）。
 */
export function calcPicked(lines, items, taxRate = 10) {
  const by = items instanceof Map ? items : indexItems(items);
  const rows = lines.map((l) => {
    const it = by.get(l.id);
    const price = l.price != null && l.price !== "" ? Number(l.price) : Number(it?.price) || 0;
    const qty = Number(l.qty) || 0;
    return { ...l, item: it, unitPrice: price, amount: it ? qty * price : 0, taxIn: it?.tax === "税込" };
  });
  const exSum = rows.filter((r) => r.item && !r.taxIn).reduce((s, r) => s + r.amount, 0);
  const inSum = rows.filter((r) => r.item && r.taxIn).reduce((s, r) => s + r.amount, 0);
  const exTax = taxOf(exSum, taxRate);
  return { rows, exSum, exTax, inSum, total: exSum + exTax + inSum };
}

export function median(values) {
  const v = values.filter((x) => x != null && !isNaN(x)).slice().sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * 過去の見積を今の単価表で計算し直す。std は標準の計算、adj はその見積だけの違い（adjust）を入れたもの。
 * 値引は見積に書かれた額をそのまま使う（値引の率は毎回違うので、ここで確かめるのは小計まで）。
 */
export function recheckPast(quotes, items, rules) {
  return quotes.map((q) => {
    const base = { n: q.n, hc: 0, buyback: 0, rateChange: q.rateChange, discountPct: 0, shipThreshold: rules.shipThreshold, taxRate: rules.taxRate };
    const std = calcSlot(base, items).A.sub;
    const adj = q.adjust ? calcSlot({ ...base, remove: q.adjust.remove ?? null }, items).A.sub + (q.adjust.plus || 0) : std;
    return { ...q, std, adj, discRate: q.disc / q.sub, mid: q.sub - q.disc };
  });
}

export function recheckHcbox(quotes, items, rules) {
  return quotes.map((q) => ({ ...q, calc: calcSlot({ n: 0, hc: q.count, buyback: 0, discountPct: 0, shipThreshold: rules.shipThreshold, taxRate: rules.taxRate }, items).B.sub }));
}
