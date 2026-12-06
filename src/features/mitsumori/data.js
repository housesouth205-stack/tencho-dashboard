// 単価表と見積の決めごとの保存。
//
// 景品と同じく新しいテーブルは作らず app_setting の mitsumori_prices に丸ごと置く（本番でSQLを流さずに使えるように）。
// 102品目ほどで小さい。保存が無ければ試作Excelの単価表（defaults.js）を使う。
// 保存は丸ごと書き換え。品目ごとに分けると、途中で通信が切れたとき単価表が半端に残る。
import { repo } from "../../core/repo.js";
import { state } from "../../core/state.js";
import { DEFAULT_ITEMS, DEFAULT_RULES } from "./defaults.js";

const KEY = "mitsumori_prices";

export async function loadPrices() {
  const v = (await repo.select("app_setting", { eq: { store_id: state.storeId, key: KEY } }))[0]?.value;
  if (!v || !Array.isArray(v.items)) return { items: DEFAULT_ITEMS.map((it) => ({ ...it })), rules: { ...DEFAULT_RULES }, savedAt: null };
  return { items: v.items, rules: { ...DEFAULT_RULES, ...(v.rules || {}) }, savedAt: v.savedAt || null };
}

export async function savePrices(items, rules) {
  const value = { items, rules, savedAt: new Date().toISOString() };
  await repo.upsert("app_setting", { store_id: state.storeId, key: KEY, value }, { onConflict: ["store_id", "key"] });
  return value;
}
