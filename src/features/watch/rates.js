// 「46枚171・5スロ7」「100円/25玉667・1円57パチンコ」のような掲載文を、レートごとの台数に読み分ける。
// 定期実行が書く自由文で、店によって貸し方の書き方が違う（同じ4円でも 4円／100円/25玉／500円/114玉）。
// 並べて比べられるよう1玉・1枚あたりの円に直し、呼び名を5つに揃える。
//
// 1か所でも読めない所があれば ok:false を返し、画面は元の文をそのまま出す。
// 読めた分だけ出すと、残りのレートが「無い」ように見えるため。

export const RATES = {
  P4: { label: "4円", pachi: true, from: 3.5, to: 4.6 },
  P1: { label: "1円", pachi: true, from: 0.8, to: 1.3 },
  S20: { label: "20スロ", from: 18, to: 23 },   // 46枚貸し＝21.7円
  S5: { label: "5スロ", from: 4.5, to: 6 },     // 180枚＝5.6円、200枚＝5円
  S2: { label: "2スロ", from: 1.8, to: 2.6 },   // 450枚＝2.2円
};
const keyOf = (yen, pachi) => Object.keys(RATES).find((k) => !!RATES[k].pachi === pachi && yen >= RATES[k].from && yen <= RATES[k].to);
const num = (s) => (s == null ? null : Number(s.replace(/,/g, "")));

// 円/玉 ・ 円 ・ 枚 ・ スロ のどれか＋（約）台数。台数の無い書き方もある
const TOKEN = /(?:(\d+)円\/(\d+)玉|(\d+)円|(\d+)枚|(\d+)スロ(?!ット))(?:貸し|相当)*\s*(約)?\s*([\d,]*\d)?台?/g;

export function parseRates(rates, total) {
  const totalText = (String(total ?? "").match(/約?[\d,]*\d(?=台)/) || [""])[0];
  const tot = totalText ? num(totalText.replace("約", "")) : null;
  // カッコの中（階別・集計のしかた）と「。」より後ろは補足。元の文は開けば読める
  const text = String(rates ?? "").replace(/（[^）]*）|\([^)]*\)/g, "").split("。")[0];
  const items = [];
  const rest = text.replace(TOKEN, (m, yen, balls, en, mai, slo, about, n) => {
    const pachi = !!(yen || en);
    const key = keyOf(yen ? yen / balls : en ? +en : mai ? 1000 / mai : +slo, pachi);
    if (!key) return m;
    items.push({ key, count: num(n), about: !!about });
    return "";
  }).replace(/パチンコ|スロット|のみ|[・、,\s]/g, "");
  // 「46枚のみ」は総台数がそのままそのレートの台数
  if (items.length === 1 && items[0].count == null && /のみ/.test(text) && tot != null) {
    items[0].count = tot; items[0].about = totalText.startsWith("約");
  }
  const sum = items.length && items.every((i) => i.count != null) ? items.reduce((a, i) => a + i.count, 0) : null;
  return { ok: items.length > 0 && !rest, items, total: tot, totalText, sum };
}
