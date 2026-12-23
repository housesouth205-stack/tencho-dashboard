# 機種データベース `pachislot-db/`

## 絶対のルール: 推測しない

- 範囲表記（`97.0〜113.0%`）からは**設定1と設定6だけ**記録。設定2〜5は空欄のまま。内挿しない
- 出典URLの無い数値は記録しない
- 情報源が食い違ったら平均も選択もせず、両方の出典を残して「要確認」
- 規則区分はP-WORLDのタイプ欄、現行判定は設置店舗数。導入年から推定しない

## 外部依存は `requests` のみ

パッケージレジストリが遮断された環境だったため、`pandas`/`openpyxl`/`beautifulsoup4`/`lxml` は
標準ライブラリ実装（`minihtml.py`／`minixlsx.py`）に置き換えてある。**元に戻さない。**

## 派生物の作り直しを忘れない

原本 `data/machines.json` を変えたら、ダッシュボードが読む `src/data/payout-db.json` も作り直す:

```bash
python3 pachislot-db/scripts/export_for_dashboard.py
```

（以前ここに書いてあった `check_all.py`・`readme_stats.py` はリポジトリに無い。READMEの実績値は手で合わせる）

## スクレイピング

robots.txt を必ず確認し、同一ホストへ**最低2.5秒間隔・並列なし**。取得したHTMLは `cache/` に
残るので再実行してもサイトに再アクセスしない（`cache/` は追跡しない、`candidates/` は追跡する）。
