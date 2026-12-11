// 競合・業界タブのデータ窓口。書くのはClaudeの定期実行（supabase/migrations/0006_weekly_report.sql の
// put_weekly_report）で、画面は読むだけ。1回分は app_setting の watch:YYYY-MM-DD / news:YYYY-MM-DD、
// 日付の一覧は watch_index / news_index（新しい順）。
import { repo } from "../../core/repo.js";
import { state } from "../../core/state.js";

const get = async (key) => {
  const rows = await repo.select("app_setting", { eq: { store_id: state.storeId, key } });
  return rows[0]?.value ?? null;
};

export const KINDS = ["watch", "news"];

// 結果のある日付（新しい順）。一覧が壊れていても画面は出す
export async function loadIndex(kind) {
  const v = await get(kind + "_index");
  return Array.isArray(v) ? v.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse() : [];
}

export const loadReport = (kind, day) => get(`${kind}:${day}`);

// 画面確認・試験用。本番の書き込みは定期実行が関数経由で行う
export async function saveReport(kind, day, body) {
  const idx = await loadIndex(kind);
  const next = [...new Set([day, ...idx])].sort().reverse().slice(0, 60);
  await repo.upsert("app_setting", { store_id: state.storeId, key: `${kind}:${day}`, value: body }, { onConflict: ["store_id", "key"] });
  await repo.upsert("app_setting", { store_id: state.storeId, key: kind + "_index", value: next }, { onConflict: ["store_id", "key"] });
}

// 定期実行が止まっても誰も気づけない（新台タブと同じ事情）。最後の回が古ければ画面の上に赤で出す。
// どちらも毎週月曜（祝日なら火曜）に動くので、9日より古ければ1回抜けている。
export const STALE_DAYS = 9;
export function staleness(day, now = new Date()) {
  if (!day) return null;
  const d = new Date(day + "T00:00:00");
  const days = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - d) / 86400000);
  return { days, stale: days > STALE_DAYS };
}
