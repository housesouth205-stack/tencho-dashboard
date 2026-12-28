# 店長ダッシュボード — 作業の前提

パチンコ・パチスロ店の店長向け業務ダッシュボード。素のHTML/CSS/JS（ESモジュール、ビルド工程なし）＋
Supabase（PostgreSQL + 認証 + Edge Functions）、GitHub Pagesで配信。

`python -m http.server 8000` で `index.html` を開けば動く。トランスパイルもバンドルも無いので、
書いたコードがそのままブラウザで動く前提でよい。

---

## まず守ること

### 返答の最後に「今どうなっているか」を書く

コードを直しただけなのか、mainに入って本番（GitHub Pages）に出ているのかは、
店長側からは見分けがつかない。毎回、返答の最後に現状をまとめる:

- 何を変えたか（画面のどこが変わるか）
- 今どこにあるか（ブランチ止まり／PR作成済み／mainにマージ済み＝本番反映）
- 確認したこと・していないこと
- こちらから頼みたいこと（あれば）

### 作業を始める前にPRとmainの位置を確認する

このリポジトリでは追加要望が連続して来る。**前回のPRが既にマージされていることがある。**
マージ済みブランチにコミットを足しても永久に反映されない（実際に2回起きた）。

```bash
git fetch origin main && git log --oneline -1 origin/main
# 直前のPRがマージ済みなら、mainから作り直してから作業する
git checkout -B <branch> origin/main
```

「PRを更新しました」と報告する前に、そのPRが本当にopenかを確認する。

### 一括置換はアンカーの一致を確認する

`sed` 相当の文字列置換は、対象が無くても**黙って何もしない**。存在しない目印を頼りに定義行を
挿入しようとして失敗し、未定義参照で実行中の処理が落ちたことがある。
Edit ツール（一致しなければ失敗する）を優先し、スクリプトで置換したら必ず grep で結果を確認する。

### プロセスを止めるときのパターンに注意

`pkill -f collect.py` のようなパターンは**自分のシェルのコマンドラインにも一致**して、
自分ごと落ちる。PIDを特定して kill する。

---

## コードの書き方

### コメントは「なぜ」を日本語で書く

このリポジトリのコメントは、何をしているかではなく**なぜそうしたか**を書いている。
既存のコードを読めば分かる: 「0で描くと未入力日が売上ゼロの日に見える」「2本並べると1本3px未満になる」。
同じ密度・同じ調子で書く。英語のコメントは既存コードに無い。

### 文字の大きさと色は theme.css の変数だけを使う

文字は `--fs-title`(24) / `--fs-head`(17) / `--fs-body`(16) / `--fs-table`(15) / `--fs-note`(14) / `--fs-num`(38) /
`--fs-num-sub`(20) の中から選ぶ（`--fs-tiny`(12) はスマホの出玉率表だけ。1機種1行に詰めるため店長が小さい文字を選んだ）。**`font-size:12px` のような直書きを足さない**（以前は約20種類あり、タブごとに
大きさがばらばらだった）。島図のマスの中だけは例外。PCで見る前提で大きめにしてあり、余白を空けるより文字を大きくする。

主色は青 `--primary`（選択中のタブ・主ボタン `.btn.primary`・選択中の切替 `.btn.on`・入力中の枠）。
**赤 `--accent` / `--bad` は未達・警告・消す操作だけ**。選択中に赤を使うと警告と見分けがつかない。
共通の部品は `components.css`：要点の数字 `.kpis/.kpi`、達成のバッジ `.rate.ok/.warn/.bad`、進み具合のバー `.prog-*`、
数字を大きく読ませる表 `table.sum`、タイトル行 `.view-head`。新しい画面はこれを使い、インラインの style で作り直さない。
見た目は1種類（ドラクエ風テーマは廃止した）。

### 色の使い分け（全画面で統一）

| 用途 | 色 |
|---|---|
| 売上 | 青 `#4f8ff7` |
| 粗利 | 緑 `#2fb888` |
| 計画（グループ） | 鋼青 `#6b7f9e` |
| 実績（グループ） | 深緑 `#1f9d70` |
| 前年（参考） | グレー `#8a91a3` |
| 達成: 100%以上／90%以上／未満 | 緑 `#43b483`／黄 `#e0a52e`／赤 `#e35d6a` |

区分（20スロ/5スロ/2スロ）の色は `util/colors.js` の `sectionColor()`。

### 表とスマホ

列の多い表は `.table-wrap` で表の中だけ横スクロールさせる。
`window.matchMedia("(max-width: 700px)")` が真のときはカード表示に切り替える実装が
`yojitsu/view.js` と `yojitsu/dailyTable.js` にあるので、それに倣う。

### 欠損は0で埋めない

**未入力と0は別物。** 実績が無い日を0として描くと「売上ゼロの日」に見える。
設定の空欄は「その機種にその設定が無い」という意味で、シミュレーターはこれを見て
存在しない設定を割り当てないようにしている。空欄には意味があるので勝手に埋めない。

---

## 画面ごとの要点

各機能のフォルダの `CLAUDE.md` に分けてある（全部をここに書くと、どの作業でも毎回読み込まれるため）。
そのフォルダの外から触るときは自動では読まれないので、**直す前に該当するファイルを自分で開いて読む。**

| 触るもの | 先に読む |
|---|---|
| 設定投入シミュレーター | `src/features/simulator/CLAUDE.md` |
| 取込・島図の取込、`src/import/`、`tools/pdfscan/` | `src/features/import/CLAUDE.md` |
| 出玉率管理、`src/import/payoutTable.js` | `src/features/payout/CLAUDE.md` |
| 機種分析（新台の印） | `src/features/analysis/CLAUDE.md` |
| 新台、`supabase/functions/shindai-fetch/`（mainに入れても本番に出ない） | `src/features/shindai/CLAUDE.md` |
| 競合・業界、週次の定期実行 | `src/features/watch/CLAUDE.md` |
| 景品、`src/import/prizeLedger.js` | `src/features/prize/CLAUDE.md` |
| 予実管理、月計画表の取込、`tools/plan-auto/` | `src/features/yojitsu/CLAUDE.md` |
| 見積 | `src/features/mitsumori/CLAUDE.md` |
| 稟議書、`tools/ringi/` | `src/features/ringi/CLAUDE.md` |

画面の決まりを足すときは、このファイルではなく各フォルダの `CLAUDE.md` に書く。

---

## 機種データベース `pachislot-db/`

スマスロ・6号機の出玉率を出典付きで集めたもの。詳細は `pachislot-db/README.md`。
**数値は推測しない・出典の無い値は入れない。** 触る前に `pachislot-db/CLAUDE.md` を読む
（取得の間隔、`src/data/payout-db.json` の作り直しもそこに書いてある）。

---

## 検証のやり方

CIは無い。コミット前に必ず通す:

```bash
sh tools/check/run.sh
```

中身は8つ。どれかが落ちたらコミットしない。

1. `node --check`（構文）
2. `tools/check/imports.mjs` — import した名前が相手に export されているか、どこからも読まれないファイルが無いか。
   **関数を消したまま呼び出しが残り、会議サマリーの取込が本番で止まったことがある**（構文チェックでは見つからない）
3. 機種DBのテスト（`pachislot-db/scripts/test_extract.py`・`test_merge.py`）
4. `tools/check/smoke.mjs` — Supabaseの代わりにブラウザ内保存で動かし、全タブを「空／仮データ × PC幅／スマホ幅」で
   描画して、エラー・空の画面・横はみ出しが無いことを見る
5. `tools/check/mitsumori.mjs` — 見積タブの計算を過去の北電子の見積（スマートユニット7件・HC-BOX5件）と照合する
6. `tools/check/shindai.mjs` — 新台タブの取り込み（`shindai-fetch` の `parseShop`）と差分を、過去に数え間違えた形のページで確かめる
7. `tools/check/ringi.mjs` — 稟議書の計算とExcelの組み立てを、2026-08工事の13台（元のExcelの分割払い・島図の帯）と照合する
8. `tools/check/watch.mjs` — 競合タブのレートの読み分け（`rates.js`）を、過去に保存された書き方で確かめる

**画面を変えたら、その操作そのものもChromiumで動かして確かめる**（smoke は開くだけ）。Playwrightは
`npm root -g` の下、Chromiumは `/opt/pw-browsers/` にある（版は環境で変わるので smoke.mjs の探し方に倣う）。
本番のSupabaseには開発環境から繋がらない。保存まで含めた確認はマージ後に本番で行う。

仕様の全体像は `docs/仕様書.md`。機能を足したり決まりを変えたら、そちらも直す。

---

## Git

- 作業ブランチは指定されたものを使う。mainへ直接コミットしない
- PRは明示的に頼まれるまで作らない
- コミットメッセージは英語、本文で**なぜ・何を検証したか**を書く。既存のログに倣う
- 生成物（`output/`・`src/data/payout-db.json`）はコミットに含める。実行環境の都合で
  再生成できないことがあるため
