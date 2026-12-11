"""スマスロ増台の稟議書ひな形（src/features/ringi/template.xlsx と template.json）を作る。

元にするのは店長のデスクトップにある2つのファイル（リポジトリには入れない）:
  詳細と島図 … 2027.01.スマスロ増.xlsx（島図シートの書式・セル結合をそのまま使う）
  表紙       … 06_稟議・認定・法令書類/稟議書/池袋店_稟議書_20261210.xlsx（シート「スマスロサンド」）

  python3 tools/ringi/build_template.py <2027.01.スマスロ増.xlsx> <池袋店_稟議書_20261210.xlsx>

画面（src/features/ringi/）は出来上がったひな形のセルに値を入れ、島図のマスの書式番号を差し替えるだけにしている。
書式やセル結合を画面側で作り直すと、Excelで開いたときの崩れを画面の確認では見つけられないため。
島図を店の配置換えで描き直したら、元のExcelを直してからこれを流し直す。
"""
import copy
import json
import re
import sys
import zipfile

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

SRC, COVER = sys.argv[1], sys.argv[2]
OUT_X = "src/features/ringi/template.xlsx"
OUT_J = "src/features/ringi/template.json"
SHIFT = 39  # 増台後の島図は増台前のちょうど39行下に同じ形で描いてある

wb = openpyxl.load_workbook(SRC)
for name in ["増台数と数値", "計画４年", "社内用", "北電子用"]:
    del wb[name]
isl = wb["島図"]

# A2/A41 の「=A2:AU33」は画像ではなく #VALUE! を出しているだけの数式。消す
for ref in ["A2", "A41"]:
    isl[ref].value = None

# 島図: 台番のマス（灰色）と、その隣のユニットのマス（細い枠の空きマス）を対応付ける。
# 1台に隣の空きマスがちょうど1つになることを2027.01で確かめてある（304台すべて）
def is_num(c):
    return isinstance(c.value, (int, float)) or (isinstance(c.value, str) and c.value.isdigit())

def thin_box(c):
    b = c.border
    return all(getattr(b, s).style == "thin" for s in ("left", "right", "top", "bottom"))

machines = {}
for row in isl.iter_rows(min_row=1, max_row=38):
    for c in row:
        if not is_num(c) or c.fill.fgColor.rgb in ("FFFFCCCC", "FFFFFF00"):
            continue
        n = int(c.value)
        cand = []
        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            r2, c2 = c.row + dr, c.column + dc
            if r2 < 1 or c2 < 1:
                continue
            q = isl.cell(r2, c2)
            if q.value is None and thin_box(q):
                cand.append((r2, c2))
        if len(cand) != 1:
            sys.exit(f"台番 {n} の隣のマスが {len(cand)} 個ある（島図の形が変わった？）")
        machines[n] = {"num": c.coordinate, "unit": cand[0]}
if sorted(machines) != list(range(1, 305)):
    sys.exit(f"台番が1〜304そろっていない: {len(machines)}台")

PINK = "FFFFCCCC"
installed = sorted(n for n, m in machines.items() if isl.cell(*m["unit"]).fill.fgColor.rgb == PINK)

# 増台後の黄色の帯（AG61:AS61）と区分ラベル（R64）を外して、増台後も増台前と同じ色に戻す。
# 黄色・結合は画面が台番から付け直す
isl.unmerge_cells("AG61:AS61")
isl["AG61"].value = None
isl["R64"].value = None
yellow_src = copy.copy(isl["AG61"]._style)
for m in machines.values():
    r, c = m["unit"]
    isl.cell(r + SHIFT, c)._style = copy.copy(isl.cell(r, c)._style)

# 増台の黄色の帯の書式。画面が書式番号を拾えるよう、印刷範囲の外（AY3）に見本のマスを置く
isl["AY3"]._style = copy.copy(yellow_src)
isl["AY3"].font = Font(name=isl["AY3"].font.name, sz=16, b=True)
isl["AY3"].fill = PatternFill("solid", fgColor="FFFFFF00")
isl["AY3"].alignment = Alignment(horizontal="center", vertical="center", shrink_to_fit=True)
thin = Side(style="thin")
isl["AY3"].border = Border(left=thin, right=thin, top=thin, bottom=thin)
isl["R64"].alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

# ---------------------------------------------------------------- 表紙（別ファイルから写す）
cw = openpyxl.load_workbook(COVER)["スマスロサンド"]
cov = wb.create_sheet("稟議書", 0)
for row in cw.iter_rows():
    for c in row:
        d = cov.cell(c.row, c.column, c.value)
        if c.has_style:
            d.font = copy.copy(c.font); d.border = copy.copy(c.border); d.fill = copy.copy(c.fill)
            d.number_format = c.number_format; d.alignment = copy.copy(c.alignment); d.protection = copy.copy(c.protection)
for rng in cw.merged_cells.ranges:
    cov.merge_cells(str(rng))
for k, dim in cw.column_dimensions.items():
    cov.column_dimensions[k].width = dim.width
for k, dim in cw.row_dimensions.items():
    cov.row_dimensions[k].height = dim.height
cov.print_area = "A1:H30"
cov.page_setup.paperSize = cw.page_setup.paperSize
cov.page_setup.orientation = "portrait"
cov.sheet_properties.pageSetUpPr.fitToPage = True
cov.page_setup.fitToHeight = 1
cov.page_setup.fitToWidth = 1
cov.page_margins = copy.copy(cw.page_margins)
# 作成日は=TODAY()だと開くたびに変わり、出した日が残らない。画面で入れた日付を値で入れる
cov["B3"].number_format = 'yyyy"年"m"月"d"日"'
cov["H26"].value = None
# リポジトリは公開なので、立案者の名前はひな形に残さない（画面で入れ、端末ではなく app_setting に覚える）
cov["F4"].value = None  # 総計も値で入れる（数式の結果がExcelで開くまで空に見えないように）

# ---------------------------------------------------------------- 詳細（社内用・北電子用）
# 元の社内用・北電子用は前回の文字が手打ちで残り、計算結果と食い違っていた（5スロの増台なのに「２０スロ 13台 59〜71番台」）。
# 1行1文にして、全部画面が書く
FONT = cw["B6"].font.name or "游ゴシック"
DETAIL_ROWS = 20

def detail_sheet(title):
    ws = wb.create_sheet(title)
    ws.column_dimensions["A"].width = 3
    ws.column_dimensions["B"].width = 72
    ws["B1"].value = "■詳細■"
    ws["B1"].font = Font(name=FONT, sz=20, b=True)
    ws.row_dimensions[1].height = 36
    for i in range(DETAIL_ROWS):
        r = i + 2
        ws.cell(r, 1).font = Font(name=FONT, sz=14)
        ws.cell(r, 2).font = Font(name=FONT, sz=14)
        ws.cell(r, 2).alignment = Alignment(vertical="center", shrink_to_fit=True)
        ws.row_dimensions[r].height = 26
    ws.print_area = f"A1:B{DETAIL_ROWS + 1}"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToHeight = 1
    ws.page_setup.fitToWidth = 1
    ws.page_setup.paperSize = 9
    return ws

detail_sheet("詳細（社内用）")
detail_sheet("詳細（北電子用）")
wb.move_sheet("島図", offset=len(wb.sheetnames))
wb.active = 0
for ws in wb.worksheets:
    ws.sheet_view.tabSelected = ws.title == "稟議書"

# 作成者・最終更新者にも元のExcelの持ち主の名前が入っているので消す
wb.properties.creator = None
wb.properties.lastModifiedBy = None
wb.save(OUT_X)

# 保存後の書式番号（s=）を読む。openpyxlは保存のたびに番号を振り直すので、保存した後の中身から拾う
z = zipfile.ZipFile(OUT_X)
wbx = z.read("xl/workbook.xml").decode()
rels = z.read("xl/_rels/workbook.xml.rels").decode()
sheets = {}
for tag in re.findall(r"<sheet [^>]*>", wbx):
    name = re.search(r'name="([^"]+)"', tag).group(1)
    rid = re.search(r'r:id="(rId\d+)"', tag).group(1)
    rel = next(t for t in re.findall(r"<Relationship [^>]*>", rels) if 'Id="%s"' % rid in t)
    t = re.search(r'Target="([^"]+)"', rel).group(1).lstrip("/")
    sheets[name] = t if t.startswith("xl/") else "xl/" + t
isx = z.read(sheets["島図"]).decode()
def sid(ref):
    m = re.search(r'<c r="%s"[^>]*?s="(\d+)"' % ref, isx)
    return int(m.group(1))

stx = z.read("xl/styles.xml").decode()
fills = re.findall(r"<fill>.*?</fill>|<fill/>", re.search(r"<fills[^>]*>(.*?)</fills>", stx, re.S).group(1), re.S)
def fill_id(rgb):
    return next(i for i, f in enumerate(fills) if rgb in f)

ref = lambda rc: get_column_letter(rc[1]) + str(rc[0])
out = {
    "sheets": sheets,
    "sections": [
        {"key": "20", "label": "２０スロ", "short": "20スロ", "from": 1, "to": 144},
        {"key": "5", "label": "５スロ", "short": "5スロ", "from": 193, "to": 304},
        {"key": "2", "label": "２スロ", "short": "2スロ", "from": 145, "to": 192},
    ],
    "installed": installed,
    # 設置済みを付け外しするときは、マスごとの枠線（島の端は太線）を残すため書式を丸ごと替えず塗りだけ替える
    "style": {"yellow": sid("AY3")},
    "fill": {"pink": fill_id(PINK), "none": 0},
    "labelCell": "R64",
    "shift": SHIFT,
    "machines": {
        str(n): {
            "num": m["num"],
            "unitBefore": ref(m["unit"]),
            "unitAfter": ref((m["unit"][0] + SHIFT, m["unit"][1])),
            "rc": [isl[m["num"]].row, isl[m["num"]].column],
            "urc": list(m["unit"]),
        }
        for n, m in sorted(machines.items())
    },
    "detailRows": DETAIL_ROWS,
}
json.dump(out, open(OUT_J, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
cnt = {s["short"]: sum(s["from"] <= n <= s["to"] for n in installed) for s in out["sections"]}
print("設置済み", len(installed), cnt, "書式", out["style"], "シート", sheets)
