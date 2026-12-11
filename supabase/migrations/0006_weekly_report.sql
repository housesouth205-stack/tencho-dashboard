-- 週次の調べもの（競合店の変化チェック・業界ニュース）の保存口。
--
-- 調べるのはClaudeの定期実行（Web検索・P-WORLDの画像の読み取り）で、ダッシュボード単体では動かない。
-- 定期実行はSupabaseのコネクタからこの関数だけを呼んで結果を app_setting に書き、
-- 「競合・業界」タブ（src/features/watch/）が読む。
--
-- 書き込みを関数1つに絞るのは、Webの文章を読んだ定期実行に任意のSQLを書かせないため
-- （プロンプトにも「この2つ以外のSQLは実行しない」と書いてある）。中身は kind と日付で決まる
-- 決まったキーにしか書かないので、ほかの設定（出玉率表・島図など）を上書きすることはない。
--
--   app_setting  watch:YYYY-MM-DD / news:YYYY-MM-DD  … その回の結果（JSON）
--                watch_index / news_index             … 結果のある日付の一覧（新しい順、最大60件）
--
-- 新しいテーブルを作らないのは、景品と同じく本番で既存のRLS（ログイン中のみ）がそのまま効くため。
create or replace function put_weekly_report(p_kind text, p_day date, p_body jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  k text;
  idx jsonb;
begin
  if p_kind not in ('watch', 'news') then raise exception 'kind は watch か news'; end if;
  if p_body is null or jsonb_typeof(p_body) <> 'object' then raise exception '本文はJSONのオブジェクト'; end if;
  -- 1回分が大きすぎるのは書き方の誤り（画像の中身を丸ごと入れた等）。画面も重くなる
  if length(p_body::text) > 300000 then raise exception '本文が大きすぎる（30万文字まで）'; end if;
  k := p_kind || ':' || to_char(p_day, 'YYYY-MM-DD');
  insert into app_setting(store_id, key, value)
    values ('toho-ikebukuro', k, p_body || jsonb_build_object('saved_at', now()))
    on conflict (store_id, key) do update set value = excluded.value;
  select coalesce(value, '[]'::jsonb) into idx from app_setting where store_id = 'toho-ikebukuro' and key = p_kind || '_index';
  idx := (select coalesce(jsonb_agg(d order by d desc), '[]'::jsonb)
          from (select distinct d from (
            select jsonb_array_elements_text(coalesce(idx, '[]'::jsonb)) d
            union select to_char(p_day, 'YYYY-MM-DD')) a order by d desc limit 60) b);
  insert into app_setting(store_id, key, value) values ('toho-ikebukuro', p_kind || '_index', idx)
    on conflict (store_id, key) do update set value = excluded.value;
  return k;
end $$;

-- 前回の結果を読んで比べるため（変化チェックは「前回から何が変わったか」を探す）
create or replace function get_weekly_report(p_kind text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select value from app_setting
  where store_id = 'toho-ikebukuro'
    and key = p_kind || ':' || (select value->>0 from app_setting where store_id = 'toho-ikebukuro' and key = p_kind || '_index');
$$;

-- ブラウザ（anon/ログイン中）からは呼ばせない。画面は app_setting を普通に読むだけでよい
revoke all on function put_weekly_report(text, date, jsonb) from public, anon, authenticated;
revoke all on function get_weekly_report(text) from public, anon, authenticated;
