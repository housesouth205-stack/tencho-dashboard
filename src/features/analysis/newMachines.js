// 当店の新台（直近1カ月に入れた機種）。
//
// 以前は島図の入替履歴（取込前の控え island_backups）と今の島図を台番ごとに見比べて導入日を出していた。
// ところが控えの中身が今の島図と書き方ごと違う（機種が空の控え、全角/半角の直し前に取り込んだ控えなど）と、
// 全部の台番で「機種が変わった＝入替」と判定され、全台が新台になってしまった（2026-11-30 店長から報告）。
//
// いまは新台タブが毎週月曜に DMMぱちタウンから当店（ＴＯＨＯ池袋店）の機種一覧も取っているので、
// その記録の差分（前回に無かった機種＝新台）をそのまま使う。新台タブで「新台」と出た機種と、
// 機種分析で「新台」と出る機種が同じになる。
import { repo } from "../../core/repo.js";
import { state } from "../../core/state.js";
import { shopHistory } from "../shindai/diff.js";
import { matchKey, dbCandidates } from "../payout/localdb.js";

export const NEW_DAYS = 30; // 「直近1カ月の新台」の範囲（導入日を1日目として30日目まで）
const OWN_SHOP_KEY = "tokyo/467"; // DMMぱちタウンでの当店の番号。店名で見つからなかったときの予備

// 新台タブに登録された店の中から当店を探す（店名の全角/半角の違いは吸収する）
export function findOwnShop(shops) {
  const norm = (s) => String(s || "").normalize("NFKC").toUpperCase().replace(/\s/g, "");
  return shops.find((s) => norm(s.name).includes("TOHO池袋")) || shops.find((s) => s.key === OWN_SHOP_KEY) || null;
}

/**
 * 当店の記録の差分から、直近の新台機種を出す。
 * @param snaps 当店のスナップショット（day昇順）
 * @returns [{name, ymd, days}]  ymd＝導入日（DMMの更新日。分からなければ取得した日）
 */
export function recentNewModels(snaps, today = new Date()) {
  const out = [];
  for (const e of shopHistory(snaps)) {
    // DMMの更新日が前回の取得より後なら、それを導入日とみなす（月曜の取得より前、木曜入替などに近い日になる）
    const cur = snaps.find((s) => s.day === e.date);
    const upd = cur?.dmm_updated;
    const ymd = upd && upd > e.prev_date && upd <= e.date ? upd : e.date;
    const days = dayCount(ymd, today);
    if (days > NEW_DAYS) continue;
    for (const m of e.new) out.push({ name: m.name, type: m.type || "", ymd, days });
  }
  return out;
}

// DMMの機種名と、台別データの機種名を突き合わせる。
// 書き方が違う（「スマスロ」「L」「e」などの頭文字、全角/半角、空白）ので、出玉率表の照合と同じ正規化をかけてから比べる。
// 店の名前は検定型式名（「S/新ﾊﾅﾋﾞR/HA」）のこともあるので、機種DBで完全一致した機種の通称・別表記も照合キーに足す
// （出玉率タブの tableSource.js と同じやり方）。
// 似ているだけで別機種（シリーズ違い）を新台にしないよう、一致か「片方がもう片方をほぼ丸ごと含む」ときだけ当たりにする。
const dmmKey = (s) => matchKey(String(s || "").normalize("NFKC").replace(/^\s*(e|PA|P|LB|L|S)(\s+|(?=[^\x00-\x7F]))/, ""));
// 「！」「？」「♪」は店の型式名では落ちていることがある（DMM「押忍！番長番付」、店「L/押忍番長番付/PA7」で、
// 12/21の入替が新台に出なかった。2026-12-22）。照合キーの正規化（normName）は出玉率表の照合と共用なので触らず、
// 新台の照合でだけ両側から落とす
export const bareKey = (k) => String(k || "").replace(/[!?♪]/g, "");
// DMMの機種名の照合キー。DMMは「～甲賀忍法帖～」のような副題付き、店の型式名は副題を省く（「L/ﾊﾞｼﾞﾘｽｸⅣXB」）ので、
// 副題を抜いた名前でも引く。抜くのは副題の後ろに名前が続くとき（「…～Ⅳ」）だけ。末尾の副題
// （「マジカルハロウィン〜Trick or Treat！〜」）を抜くと「マジカルハロウィン」だけになり、別のマジハロに当たる
export function dmmKeys(name) {
  const s = String(name || "").normalize("NFKC");
  const keys = [dmmKey(s)];
  const sub = s.match(/^(.*?)[~〜][^~〜]+[~〜](.+)$/);
  if (sub && sub[2].trim()) keys.push(dmmKey(`${sub[1]} ${sub[2]}`));
  return [...new Set(keys.map(bareKey).filter(Boolean))];
}
export function sameKey(x, y) {
  if (!x || !y) return false;
  if (x === y) return true;
  const [a, b] = x.length <= y.length ? [x, y] : [y, x];
  // 短い方が短すぎると「北斗」が全部の北斗シリーズに当たるので、5文字以上かつ長い方の6割以上のときだけ
  if (a.length < 5 || a.length < b.length * 0.6) return false;
  const i = b.indexOf(a);
  if (i < 0) return false;
  // 含んだ先のすぐ後ろ（前）が数字なら続編・別作品（「ゴジラ対エヴァンゲリオン」と「…2」）。当てない。
  // 2026-11-30、前からある「Lｺﾞｼﾞﾗ対ｴｳﾞｧﾝｹﾞﾘｵﾝjA」が、機種DBの通称「ゴジラ対エヴァンゲリオン」経由で
  // 新台「Ｌパチスロ ゴジラ対エヴァンゲリオン ２」に当たり、新台と出てしまった
  return !/\d/.test(b[i + a.length] || "") && !/\d/.test(b[i - 1] || "");
}
async function storeKeys(model) {
  const keys = new Set([matchKey(model)]);
  const db = await dbCandidates(model, 1).catch(() => []);
  if (db[0] && db[0].score >= 0.999) for (const k of db[0].keys) keys.add(k);
  return [...keys].filter(Boolean);
}

/**
 * 台別データの行に新台の導入日を付ける。
 * @returns { ownFound, byDai: Map<台番, 導入日>, unmatched: [DMMの機種名] }
 */
export async function loadIntroDates(rows, today = new Date()) {
  const shops = await repo.select("shindai_shop", { eq: { store_id: state.storeId } });
  const own = findOwnShop(shops);
  if (!own) return { ownFound: false, byDai: new Map(), unmatched: [] };
  const snaps = await repo.select("shindai_snapshot", { eq: { store_id: state.storeId, shop_key: own.key }, order: "day" });
  const news = recentNewModels(snaps, today);
  const byDai = new Map(), hit = new Set();
  if (!news.length) return { ownFound: true, byDai, unmatched: [] };
  const models = [...new Set(rows.map((r) => r.model_name).filter(Boolean))];
  // スロットかパチンコか（区分の設定 ptype S/P）。同じ作品名のパチンコとスロットを取り違えないように使う
  const ptypeById = new Map(state.sections.map((s) => [s.id, s.ptype]));
  const ptypeOf = new Map(rows.map((r) => [r.model_name, ptypeById.get(r.section_id) || ""]));
  const dmmPtype = (t) => (t.includes("スロ") ? "S" : t.includes("パチンコ") ? "P" : "");
  const match = (mKeys) => {
    for (const n of news) {
      const ks = dmmKeys(n.name), nt = dmmPtype(n.type);
      models.forEach((m, i) => {
        const mt = ptypeOf.get(m);
        if (nt && mt && nt !== mt) return;
        if (!mKeys[i].some((x) => ks.some((k) => sameKey(k, bareKey(x))))) return;
        hit.add(n.name);
        for (const r of rows) if (r.model_name === m && !byDai.has(r.dai_no)) byDai.set(r.dai_no, n.ymd);
      });
    }
  };
  match(models.map((m) => [matchKey(m)]));
  // 名前そのままで当たらない新台があるときだけ機種DB（型式名→通称）を読む。DBは大きく、読むと表が数秒遅れるため
  if (news.some((n) => !hit.has(n.name))) match(await Promise.all(models.map(storeKeys)));
  return { ownFound: true, byDai, unmatched: [...new Set(news.map((n) => n.name))].filter((n) => !hit.has(n)) };
}

// 導入日を1日目として、今日が何日目か
export function dayCount(introYmd, today = new Date()) {
  const [y, m, d] = introYmd.split("-").map(Number);
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((t - new Date(y, m - 1, d)) / 86400000) + 1;
}
