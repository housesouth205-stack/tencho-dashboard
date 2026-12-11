// 見積タブ：業者に正式な見積を取る前の概算。デスクトップの試作Excel（見積計算ツール）を画面にしたもの。
//
// 画面を切り替える:
//   スマスロ増台 … 台数を入れると北電子スマートユニット＋HC-BOX＋旧ユニット買取の税込総額と1台あたり
//   品目から計算 … 単価表の品目を選んで数量を入れる（空調・カメラ・トイレなどスマスロ以外）
//   稟議書 … 増台する台番から稟議書（表紙・詳細・島図）のExcelを作る（src/features/ringi/）
//   単価表 … 単価を直して保存する。計算はすべてここの単価を使う
//   過去見積との照合 … 過去の北電子の見積を今の単価表で計算し直し、見積書の小計と比べる
//
// 入力の途中で別のタブへ移っても消えないよう、入力と未保存の単価表はこのモジュールの変数に持つ。
import { el, clear } from "../../util/dom.js";
import { num } from "../../util/format.js";
import { toast, errorToast, setSaveState } from "../../core/errors.js";
import { DEFAULT_ITEMS, DEFAULT_RULES, SLOT_IDS, PAST_QUOTES, PAST_HCBOX, ISLAND_REF } from "./defaults.js";
import { calcSlot, calcPicked, recheckPast, recheckHcbox, median, indexItems } from "./calc.js";
import { loadPrices, savePrices } from "./data.js";
import { QUOTES, QUOTE_CATS, QUOTES_LEFT_OUT, verifyQuote, perUnit } from "./quotes.js";
import { renderRingi } from "../ringi/view.js";

const MODES = [["slot", "スマスロ増台"], ["ringi", "稟議書"], ["list", "見積一覧"], ["pick", "品目から計算"], ["prices", "単価表"], ["check", "過去見積との照合"]];
let mode = "slot";
let book = null;      // { items, rules, savedAt } 画面で編集中のもの
let dirty = false;    // 単価表・決めごとに未保存の変更がある
// スマスロ増台の入力。remove/hc/buyback は空欄＝増台台数と同じ
const slotIn = { n: 13, remove: "", hc: "", buyback: "", rateChange: false, extra: 0, discountPct: null, shipThreshold: null, taxRate: null };
let pickLines = [{ id: "", qty: 1, price: "" }];
let priceFilter = { cat: "", q: "" };
// 見積一覧で選んだ見積（まとめて足す）と、割る台数（空欄＝選んだ遊技台の見積の台数）
const listSel = new Set();
let listCat = "";
let listDiv = "";

// 単価表を直したまま閉じると消えるので、未保存の変更があるときは閉じる前に確認する
window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

const yen = (v) => (v == null || isNaN(v) ? "—" : Math.round(v).toLocaleString("ja-JP"));
const CORE_IDS = new Set(Object.values(SLOT_IDS));

export async function mount(host) {
  clear(host);
  if (!book) {
    book = await loadPrices();
    dirty = false;
  }
  const head = el("div", { class: "view-head" }, [
    el("h1", { text: "見積" }),
    el("span", { class: "sub", text: "業者に正式な見積を取る前の概算。単価は過去の見積書から" }),
  ]);
  const ops = el("div", { class: "ops" }, MODES.map(([id, label]) =>
    el("button", { class: "btn sm" + (mode === id ? " on" : ""), dataset: { mode: id }, text: label + (id === "prices" && dirty ? "（未保存）" : ""), onclick: () => { mode = id; mount(host); } })));
  head.appendChild(ops);
  host.appendChild(head);
  const body = el("div");
  host.appendChild(body);
  if (mode === "slot") renderSlot(body, () => mount(host));
  else if (mode === "pick") renderPick(body);
  else if (mode === "ringi") renderRingi(body);
  else if (mode === "list") renderList(body);
  else if (mode === "prices") renderPrices(body, () => mount(host));
  else renderCheck(body);
}

// 入力欄。label と説明を縦に並べる
function field(label, input, hint) {
  return el("div", { class: "mq-field" }, [el("label", { class: "lbl", text: label }), input, hint ? el("div", { class: "hint", text: hint }) : null]);
}
const numInput = (value, onInput, attrs = {}) => el("input", { type: "number", inputmode: "decimal", value: value ?? "", oninput: (e) => onInput(e.target.value), ...attrs });

// ---------------------------------------------------------------- スマスロ増台
function renderSlot(host, rerender) {
  const rules = book.rules;
  const val = (k) => (slotIn[k] == null ? rules[k] : slotIn[k]);
  const out = el("div");
  const redraw = () => { clear(out); out.appendChild(slotResult(calcSlot({ ...slotIn, discountPct: val("discountPct"), shipThreshold: val("shipThreshold"), taxRate: val("taxRate") }, book.items))); };
  const set = (k) => (v) => { slotIn[k] = v; redraw(); };
  // 決めごと（値引率・運送費の境目・税率）は単価表と一緒に保存できる。ここで変えた値はこの画面の計算だけ
  const ruleIn = (k) => numInput(val(k), (v) => { slotIn[k] = v === "" ? null : Number(v); redraw(); }, { step: "any" });

  host.appendChild(el("div", { class: "card", style: "margin-bottom:12px" }, [
    el("div", { class: "mq-form" }, [
      field("増台する台数（スマートユニット）", numInput(slotIn.n, set("n"), { min: 0 }), "本体・撤去・改造の数量になる"),
      field("撤去・改造する台数", numInput(slotIn.remove, set("remove"), { min: 0, placeholder: "増台と同じ" }), "空欄＝増台と同じ。本体だけなら0"),
      field("HC-BOX の個数", numInput(slotIn.hc, set("hc"), { min: 0, placeholder: "増台と同じ" }), "空欄＝増台と同じ。入れないなら0"),
      field("旧CRユニットを買取に出す台数", numInput(slotIn.buyback, set("buyback"), { min: 0, placeholder: "増台と同じ" }), "コスモ・イーシーの買取。空欄＝増台と同じ"),
      field("島工事など別見積（税抜・円）", numInput(slotIn.extra, set("extra"), { min: 0 }), ISLAND_REF),
      field("レート変更（単価変更費）", el("label", { class: "mq-check" }, [
        el("input", { type: "checkbox", checked: slotIn.rateChange ? "" : null, onchange: (e) => set("rateChange")(e.target.checked) }), " あり"]), "2024年の22台・20台の見積に入っていた"),
    ]),
    el("div", { class: "mq-rules" }, [
      el("div", { class: "mq-rules-head" }, [el("b", { text: "仮置きの決めごと" }), el("span", { class: "hint", text: "見積書に書かれた規則ではなく、過去の見積から読み取った値（推測）。交渉後の値で上書きしてよい" })]),
      el("div", { class: "mq-form" }, [
        field("特別値引率（%）", ruleIn("discountPct"), `過去7件の中央値 ${(median(PAST_QUOTES.map((q) => q.disc / q.sub)) * 100).toFixed(1)}%（26台だけ6.0%）。実際は中計を切りよくする値引`),
        field("運送費が55,000円になる台数（以上）", ruleIn("shipThreshold"), "7台以下＝35,000、13台以上＝55,000の実績。8〜12台の見積が無く境目は不明"),
        field("消費税率（%）", ruleIn("taxRate")),
      ]),
      el("div", { class: "row", style: "gap:8px;flex-wrap:wrap;margin-top:8px" }, [
        el("button", { class: "btn sm", text: "この値を初期値として保存", onclick: async () => {
          // 単価表と同じ所に丸ごと保存するので、単価表の未保存の変更も一緒に書かれる。黙って書かない
          if (dirty && !confirm("単価表に未保存の変更があります。決めごとと一緒に保存されますが、よろしいですか？")) return;
          book.rules = { shipThreshold: Number(val("shipThreshold")), discountPct: Number(val("discountPct")), taxRate: Number(val("taxRate")) };
          slotIn.discountPct = slotIn.shipThreshold = slotIn.taxRate = null;
          await doSave("決めごとを保存しました");
          rerender();
        } }),
        el("span", { class: "hint", text: `保存済み: 値引${book.rules.discountPct}%／${book.rules.shipThreshold}台以上で55,000／税${book.rules.taxRate}%` }),
      ]),
    ]),
  ]));
  host.appendChild(out);
  redraw();
}

function slotResult(r) {
  const wrap = el("div");
  const kpi = (label, value, cmps, color) => el("div", { class: "card kpi" }, [
    el("div", { class: "kpi-lbl", text: label }), el("div", { class: "kpi-num", style: color ? `color:${color}` : "", text: value }),
    el("div", { class: "kpi-cmp" }, cmps.filter(Boolean)),
  ]);
  wrap.appendChild(el("div", { class: "kpis", style: "margin-bottom:12px" }, [
    kpi("支払う総額（税込）", yen(r.pay), [el("span", {}, ["値引なしなら ", el("b", { text: yen(r.payNoDiscount) })])], "var(--primary)"),
    kpi("実質の負担（税込）", yen(r.net), [el("span", {}, ["買取で戻る ", el("b", { text: yen(r.back) })])]),
    kpi("1台あたり（税込）", r.perUnit == null ? "—" : yen(r.perUnit), [el("span", { text: "実質の負担÷増台台数" })]),
  ]));

  // スマホは「品目・数量・金額」だけにして金額が横スクロールの外に出ないようにする（単価は品目の下に添える）
  const sp = window.matchMedia("(max-width: 700px)").matches;
  const head = sp ? ["品目", "数量", "金額（税抜）"] : ["品目", "数量", "単位", "単価", "金額（税抜）", "根拠"];
  const lineRow = (l) => el("tr", { class: l.qty ? "" : "mq-zero" }, sp ? [
    el("td", { class: "txt", style: "white-space:normal" }, [l.name, el("div", { class: "hint", text: `@${yen(l.price)}／${l.unit}・${l.why}` })]),
    el("td", { text: num(l.qty) }), el("td", { text: yen(l.amount) }),
  ] : [
    el("td", { class: "txt", text: l.name }), el("td", { text: num(l.qty) }), el("td", { class: "txt", text: l.unit }),
    el("td", { text: yen(l.price) }), el("td", { text: yen(l.amount) }), el("td", { class: "txt hint", text: l.why }),
  ]);
  const sumRow = (label, value, cls = "") => el("tr", { class: "mq-sum " + cls }, [el("td", { class: "txt", style: "white-space:normal", colspan: sp ? "2" : "4", text: label }), el("td", { text: yen(value) }), sp ? null : el("td")]);
  const block = (title, rows) => el("div", { class: "card", style: "margin-bottom:12px;padding:12px" }, [
    el("h2", { text: title }),
    el("div", { class: "table-wrap" }, el("table", { class: "grid mq-table" + (sp ? " mq-fit" : "") }, [
      el("thead", {}, el("tr", {}, head.map((h, i) => el("th", { class: i === 0 || (!sp && (i === 2 || i === 5)) ? "txt" : "", text: h })))),
      el("tbody", {}, rows),
    ])),
  ]);
  wrap.appendChild(block("A. スマートユニット（北電子）", [
    ...r.A.lines.map(lineRow),
    sumRow("小計", r.A.sub),
    sumRow(`特別値引（小計×${(r.A.sub ? r.A.discount / r.A.sub * 100 : 0).toFixed(1)}%、千円未満切り捨て）`, -r.A.discount),
    sumRow("中計（税抜）", r.A.mid),
    sumRow(`消費税（${r.taxRate}%）`, r.A.tax),
    sumRow("A 合計（税込）", r.A.total, "tot"),
  ]));
  wrap.appendChild(block("B. HC-BOX（北電子）", [
    ...r.B.lines.map(lineRow),
    sumRow("小計（2025/12以降の見積は値引なし）", r.B.sub),
    sumRow(`消費税（${r.taxRate}%）`, r.B.tax),
    sumRow("B 合計（税込）", r.B.total, "tot"),
  ]));
  wrap.appendChild(block("C. 旧CRユニット買取（コスモ・イーシー）… 支払から差し引く", [
    lineRow(r.C.line),
    sumRow(`消費税（${r.taxRate}%）`, r.C.tax),
    sumRow("C 買取額（税込・受取）", r.C.total, "tot"),
  ]));
  if (r.D.sub) wrap.appendChild(el("div", { class: "card", style: "margin-bottom:12px" }, [el("b", { text: "D. 島工事など別見積（税込） " }), yen(r.D.total)]));

  wrap.appendChild(el("div", { class: "row", style: "gap:8px;flex-wrap:wrap;align-items:center" }, [
    el("button", { class: "btn sm", text: "内訳をコピー（Excelに貼れる）", onclick: () => copyTsv(slotTsv(r)) }),
    el("span", { class: "hint", text: "単価は見積書の時点のもの。稟議・発注の前に業者の正式な見積を取る" }),
  ]));
  return wrap;
}

function slotTsv(r) {
  const rows = [["品目", "数量", "単位", "単価", "金額"]];
  const add = (l) => rows.push([l.name, l.qty, l.unit, l.price, l.amount]);
  rows.push(["A. スマートユニット（北電子）"]); r.A.lines.filter((l) => l.qty).forEach(add);
  rows.push(["小計", "", "", "", r.A.sub], ["特別値引", "", "", "", -r.A.discount], ["中計（税抜）", "", "", "", r.A.mid], ["消費税", "", "", "", r.A.tax], ["A 合計（税込）", "", "", "", r.A.total]);
  rows.push(["B. HC-BOX（北電子）"]); r.B.lines.filter((l) => l.qty).forEach(add);
  rows.push(["小計", "", "", "", r.B.sub], ["消費税", "", "", "", r.B.tax], ["B 合計（税込）", "", "", "", r.B.total]);
  rows.push(["C. 旧CRユニット買取（受取）"]); add(r.C.line); rows.push(["C 買取額（税込）", "", "", "", r.C.total]);
  if (r.D.sub) rows.push(["D. 島工事など別見積（税込）", "", "", "", r.D.total]);
  rows.push([], ["支払う総額（税込）", "", "", "", r.pay], ["実質の負担（税込）", "", "", "", r.net], ["1台あたり（税込）", "", "", "", r.perUnit == null ? "" : Math.round(r.perUnit)]);
  return rows.map((x) => x.join("\t")).join("\n");
}

async function copyTsv(text) {
  try { await navigator.clipboard.writeText(text); toast("コピーしました。Excelに貼り付けてください", "ok"); }
  catch { toast("コピーできませんでした（ブラウザがクリップボードを許可していません）", "err"); }
}

// ---------------------------------------------------------------- 品目から計算
function renderPick(host) {
  const by = indexItems(book.items);
  const taxRate = Number(book.rules.taxRate);
  const cats = [...new Set(book.items.map((it) => it.cat || "その他"))];
  const tbody = el("tbody");
  const foot = el("div");
  const redrawTotals = () => {
    const r = calcPicked(pickLines.filter((l) => l.id), by, taxRate);
    clear(foot);
    foot.appendChild(el("div", { class: "card table-wrap", style: "padding:0;margin-top:12px" }, el("table", { class: "sum" }, el("tbody", {}, [
      el("tr", {}, [el("td", { text: "税抜（と「参考」）の品目の合計" }), el("td", { text: yen(r.exSum) })]),
      el("tr", {}, [el("td", { text: `　その消費税（${taxRate}%）` }), el("td", { text: yen(r.exTax) })]),
      el("tr", {}, [el("td", { text: "税込の品目の合計" }), el("td", { text: yen(r.inSum) })]),
      el("tr", { class: "tot" }, [el("td", { text: "合計（税込）" }), el("td", { text: yen(r.total) })]),
    ]))));
    foot.appendChild(el("div", { class: "hint", style: "margin-top:6px", text: "「参考」の品目（業者連絡先のメモの値）は税区分が分からないので税抜として扱う（推測）。「一式」の品目はその時の見積全体の金額" }));
    return r;
  };
  const drawRows = () => {
    clear(tbody);
    pickLines.forEach((l, i) => {
      const it = by.get(l.id);
      const amountCell = el("td");
      const setAmount = () => {
        const p = l.price !== "" && l.price != null ? Number(l.price) : Number(it?.price) || 0;
        amountCell.textContent = it ? yen((Number(l.qty) || 0) * p) : "";
      };
      const sel = el("select", { class: "inp", onchange: (e) => { l.id = e.target.value; l.price = ""; if (i === pickLines.length - 1 && l.id) pickLines.push({ id: "", qty: 1, price: "" }); drawRows(); redrawTotals(); } }, [
        el("option", { value: "", text: "品目を選ぶ" }),
        ...cats.map((c) => el("optgroup", { label: c }, book.items.filter((x) => (x.cat || "その他") === c).map((x) =>
          el("option", { value: x.id, selected: x.id === l.id ? "" : null, text: `${x.id} ${x.name}（${yen(x.price)}/${x.unit}）` })))),
      ]);
      setAmount();
      tbody.appendChild(el("tr", {}, [
        el("td", { class: "txt mq-pick-sel" }, sel),
        el("td", {}, numInput(l.qty, (v) => { l.qty = v; setAmount(); redrawTotals(); }, { min: 0, class: "mq-num" })),
        el("td", { class: "txt", text: it?.unit || "" }),
        el("td", {}, it ? numInput(l.price, (v) => { l.price = v; setAmount(); redrawTotals(); }, { class: "mq-num", placeholder: yen(it.price) }) : ""),
        el("td", { class: "txt", text: it?.tax || "" }),
        amountCell,
        el("td", { class: "txt hint", text: it ? `${it.vendor || ""} ${it.date || ""}` : "" }),
        el("td", {}, pickLines.length > 1 && l.id ? el("button", { class: "btn sm ghost", title: "この行を消す", text: "✕", onclick: () => { pickLines.splice(i, 1); drawRows(); redrawTotals(); } }) : ""),
      ]));
    });
  };
  host.appendChild(el("div", { class: "hint", style: "margin:-6px 0 10px", text: "品目を選ぶと次の行が増える。単価の欄に数字を入れるとその行だけ単価を変えられる（単価表は変わらない）" }));
  host.appendChild(el("div", { class: "card table-wrap", style: "padding:0" }, el("table", { class: "grid mq-table" }, [
    el("thead", {}, el("tr", {}, ["品目", "数量", "単位", "単価", "税", "金額", "会社・日付", ""].map((h, i) => el("th", { class: [0, 2, 4, 6].includes(i) ? "txt" : "", text: h })))),
    tbody,
  ])));
  host.appendChild(foot);
  drawRows();
  redrawTotals();
}

// ---------------------------------------------------------------- 単価表
function renderPrices(host, rerender) {
  const cats = [...new Set(book.items.map((it) => it.cat || "その他"))];
  // 打つたびに描き直すとカーソルが欄から外れるので、未保存の印だけ書き換える
  let saveBtn = null;
  const markDirty = () => {
    if (dirty) return;
    dirty = true;
    if (saveBtn) saveBtn.textContent = "保存する（未保存の変更あり）";
    const tabBtn = document.querySelector('.view-head [data-mode="prices"]');
    if (tabBtn) tabBtn.textContent = "単価表（未保存）";
  };
  const tbody = el("tbody");
  const draw = () => {
    clear(tbody);
    const q = priceFilter.q.trim();
    const list = book.items.filter((it) => (!priceFilter.cat || (it.cat || "その他") === priceFilter.cat)
      && (!q || [it.id, it.name, it.vendor, it.group, it.memo, it.src].join(" ").includes(q)));
    for (const it of list) {
      const txt = (k, w) => el("input", { type: "text", value: it[k] ?? "", style: w ? `min-width:${w}px` : "", oninput: (e) => { it[k] = e.target.value; markDirty(); } });
      const core = CORE_IDS.has(it.id);
      tbody.appendChild(el("tr", {}, [
        el("td", { class: "txt", text: it.id }),
        el("td", { class: "txt", text: it.cat || "" }),
        el("td", { class: "txt" }, txt("vendor", 140)),
        el("td", { class: "txt" }, txt("name", 260)),
        el("td", {}, numInput(it.price, (v) => { it.price = v === "" ? null : Number(v); markDirty(); }, { class: "mq-num" })),
        el("td", { class: "txt" }, txt("unit", 48)),
        el("td", { class: "txt" }, el("select", { class: "inp", onchange: (e) => { it.tax = e.target.value; markDirty(); } },
          ["税抜", "税込", "参考"].map((t) => el("option", { value: t, selected: it.tax === t ? "" : null, text: t })))),
        el("td", { class: "txt" }, txt("date", 90)),
        el("td", { class: "txt" }, txt("memo", 220)),
        el("td", { class: "txt hint", text: it.src || "" }),
        el("td", {}, core ? el("span", { class: "hint", title: "スマスロ増台の計算で使う品目なので消せない", text: "計算用" })
          : el("button", { class: "btn sm danger", text: "消す", onclick: () => {
            if (!confirm(`「${it.id} ${it.name}」を単価表から消します（保存するまでは元に戻せます）`)) return;
            book.items = book.items.filter((x) => x !== it); dirty = true; rerender();
          } })),
      ]));
    }
    if (!list.length) tbody.appendChild(el("tr", {}, el("td", { class: "txt hint", colspan: "11", text: "該当する品目がありません" })));
  };

  const saved = book.savedAt ? `保存 ${new Date(book.savedAt).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : "まだ保存していません（試作Excelの単価表を表示中）";
  host.appendChild(el("div", { class: "row", style: "gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px" }, [
    (saveBtn = el("button", { class: "btn primary", text: dirty ? "保存する（未保存の変更あり）" : "保存する", onclick: async () => { await doSave("単価表を保存しました"); rerender(); } })),
    el("button", { class: "btn", text: "変更を取り消す", onclick: async () => { if (!dirty) return; book = await loadPrices(); dirty = false; rerender(); } }),
    el("button", { class: "btn sm", text: "品目を足す", onclick: () => {
      const used = new Set(book.items.map((x) => x.id));
      let k = 1; while (used.has(`U${String(k).padStart(2, "0")}`)) k++;
      book.items.push({ id: `U${String(k).padStart(2, "0")}`, cat: priceFilter.cat || "その他設備", vendor: "", kind: "", group: "", name: "", price: null, unit: "式", tax: "税抜", date: "", src: "画面で追加", memo: "" });
      priceFilter.q = ""; dirty = true; rerender();
    } }),
    el("span", { class: "hint", text: saved }),
    el("button", { class: "btn sm danger", style: "margin-left:auto", text: "試作Excelの単価表に戻す", onclick: async () => {
      if (!confirm("単価表と決めごとを、試作Excelの初期値に戻して保存します。画面で直した単価・足した品目は消えます。よろしいですか？")) return;
      book = { items: DEFAULT_ITEMS.map((it) => ({ ...it })), rules: { ...DEFAULT_RULES }, savedAt: null };
      await doSave("単価表を初期値に戻しました"); rerender();
    } }),
  ]));
  const search = el("input", { type: "text", placeholder: "品目・会社・備考で探す", value: priceFilter.q, style: "max-width:260px", oninput: (e) => { priceFilter.q = e.target.value; draw(); } });
  host.appendChild(el("div", { class: "row", style: "gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px" }, [
    ...[["", "すべて"], ...cats.map((c) => [c, c])].map(([c, label]) => el("button", { class: "btn sm" + (priceFilter.cat === c ? " on" : ""), text: label, onclick: () => { priceFilter.cat = c; rerender(); } })),
    search,
  ]));
  host.appendChild(el("div", { class: "card table-wrap", style: "padding:0" }, el("table", { class: "grid mq-table mq-prices" }, [
    el("thead", {}, el("tr", {}, ["ID", "カテゴリ", "会社", "品目・仕様", "単価(円)", "単位", "税", "日付", "備考", "出典", ""].map((h, i) => el("th", { class: i === 4 ? "" : "txt", text: h })))),
    tbody,
  ])));
  host.appendChild(el("div", { class: "hint", style: "margin-top:6px", text: "単価は見積書の時点のもの。「計算用」の品目はスマスロ増台の計算に使うので消せない（単価は直せる）。保存はこの店の全端末で共有" }));
  draw();
}

async function doSave(msg) {
  try {
    setSaveState("saving");
    const v = await savePrices(book.items, book.rules);
    book.savedAt = v.savedAt;
    dirty = false;
    setSaveState("saved");
    toast(msg, "ok");
  } catch (e) {
    setSaveState("error");
    errorToast(e);
  }
}

// ---------------------------------------------------------------- 過去見積との照合
function renderCheck(host) {
  const rows = recheckPast(PAST_QUOTES, book.items, book.rules);
  const hc = recheckHcbox(PAST_HCBOX, book.items, book.rules);
  const med = median(rows.map((r) => r.discRate));
  const ok = (a, b) => el("span", { class: "rate " + (a === b ? "ok" : "bad"), text: a === b ? "一致" : `差 ${yen(a - b)}` });
  host.appendChild(el("div", { class: "hint", style: "margin:-6px 0 10px", text:
    "過去の北電子の見積を、今の単価表で計算し直して見積書の小計と比べる（税抜）。単価表を見積の時点から変えると、ここは合わなくなる（それで正常）" }));
  host.appendChild(el("h2", { text: "スマートユニット" }));
  host.appendChild(el("div", { class: "card table-wrap", style: "padding:0;margin-bottom:6px" }, el("table", { class: "grid mq-table" }, [
    el("thead", {}, el("tr", {}, ["見積", "日付", "台数", "見積書の小計", "ツールの小計", "照合", "値引", "値引率", "値引後の中計", "メモ"].map((h, i) => el("th", { class: [0, 1, 9].includes(i) ? "txt" : "", text: h })))),
    el("tbody", {}, rows.map((r) => el("tr", {}, [
      el("td", { class: "txt", style: "white-space:nowrap", text: r.label }), el("td", { class: "txt", style: "white-space:nowrap", text: r.date }), el("td", { text: num(r.n) }),
      el("td", { text: yen(r.sub) }), el("td", { text: yen(r.std) }),
      // 理由の分かっている差は黄にする（赤は「単価表が見積と合っていない」ときだけ）
      el("td", {}, r.adjust ? el("span", {}, [el("span", { class: "rate warn", text: `標準 ${yen(r.std - r.sub)}` }), " 特記を入れると ", ok(r.adj, r.sub)]) : ok(r.std, r.sub)),
      el("td", { text: yen(-r.disc) }), el("td", { text: (r.discRate * 100).toFixed(1) + "%" }), el("td", { text: yen(r.mid) }),
      el("td", { class: "txt hint", text: r.note || "" }),
    ]))),
  ])));
  host.appendChild(el("div", { class: "hint", style: "margin-bottom:16px", text:
    `値引率の中央値 ${(med * 100).toFixed(1)}%（スマスロ増台の値引率の初期値）。値引の額は毎回違い、決まった率は無い` }));
  host.appendChild(el("h2", { text: "HC-BOX" }));
  host.appendChild(el("div", { class: "card table-wrap", style: "padding:0;margin-bottom:6px" }, el("table", { class: "grid mq-table" }, [
    el("thead", {}, el("tr", {}, ["見積", "日付", "個数", "見積書の小計", "ツールの小計", "照合"].map((h, i) => el("th", { class: i < 2 ? "txt" : "", text: h })))),
    el("tbody", {}, hc.map((r) => el("tr", {}, [
      el("td", { class: "txt", text: r.label }), el("td", { class: "txt", text: r.date }), el("td", { text: num(r.count) }),
      el("td", { text: yen(r.sub) }), el("td", { text: yen(r.calc) }), el("td", {}, ok(r.calc, r.sub)),
    ]))),
  ])));
  host.appendChild(el("div", { class: "hint", text: "2025/12以降のHC-BOXの見積は 1個17,600円（本体15,000＋ハーネス1,300×2）＋運送3,000 で、値引なし" }));
}

// ---------------------------------------------------------------- 見積一覧
// 過去の見積を区分ごとに並べ、1台（1個・1脚）あたりを出す。選んだ見積を足して、増台1台あたりの総額も見る。
function renderList(host) {
  const sp = window.matchMedia("(max-width: 700px)").matches;
  const checked = QUOTES.map((q) => ({ q, errs: verifyQuote(q), pu: perUnit(q) }));
  const bad = checked.filter((c) => c.errs.length);
  const withIssues = checked.filter((c) => c.q.issues?.length);
  host.appendChild(el("div", { class: "hint", style: "margin:-6px 0 10px", text:
    `デスクトップの見積書（${QUOTES.length}件）の金額。明細−値引＝税抜、税抜×10%＝消費税、税抜＋消費税＝税込 を1件ずつ検算して、` +
    (bad.length ? `${bad.length}件が合わない（赤）。` : "全件合っている。") + `食い違い・注意のある見積は ${withIssues.length}件（黄の印）` }));

  // ---- 要点：区分ごとの最新の1単位あたり。「スマートユニットは1台いくら」を最初に答える
  const latest = QUOTE_CATS.map((cat) => {
    const list = checked.filter((c) => c.q.cat === cat && !c.q.dup).sort((a, b) => (a.q.date < b.q.date ? 1 : -1));
    const priced = list.filter((c) => c.pu && c.pu.total != null);
    const vals = priced.map((c) => c.pu.total);
    return { cat, n: list.length, last: list[0], lastPriced: priced[0], min: vals.length ? Math.min(...vals) : null, max: vals.length ? Math.max(...vals) : null };
  });
  host.appendChild(el("h2", { text: "区分ごとの1台あたり（税込）" }));
  host.appendChild(el("div", { class: "card table-wrap", style: "padding:0;margin-bottom:6px" }, el("table", { class: "grid mq-table" + (sp ? " mq-fit" : "") }, [
    el("thead", {}, el("tr", {}, (sp ? ["区分", "最新の1台あたり", "過去の幅"] : ["区分", "件数", "最新の見積", "最新の1台あたり", "何あたり", "過去の幅"]).map((h, i) => el("th", { class: i === 0 || (!sp && (i === 2 || i === 4)) ? "txt" : "", text: h })))),
    el("tbody", {}, latest.map((r) => {
      const lp = r.lastPriced;
      const range = r.min == null ? "—" : r.min === r.max ? yen(r.min) : `${yen(r.min)}〜${yen(r.max)}`;
      const lastTxt = lp ? yen(lp.pu.total) : "—";
      return el("tr", {}, sp ? [
        el("td", { class: "txt", style: "white-space:normal" }, [r.cat, el("div", { class: "hint", text: lp ? `${lp.q.date}・${lp.q.per}` : `${r.n}件（台数で割れない見積）` })]),
        el("td", { text: lastTxt }), el("td", { style: "white-space:normal", text: range }),
      ] : [
        el("td", { class: "txt", text: r.cat }), el("td", { text: num(r.n) }),
        el("td", { class: "txt", text: lp ? `${lp.q.date} ${lp.q.title}` : r.last ? `${r.last.q.date} ${r.last.q.title}` : "—" }),
        el("td", { text: lastTxt }), el("td", { class: "txt", text: lp ? lp.q.per : "台数で割れない見積" }), el("td", { text: range }),
      ]);
    })),
  ])));
  host.appendChild(el("div", { class: "hint", style: "margin-bottom:16px", text: "再発行・セット見積（同じ内容がほかにあるもの）は数えない。スマートユニットは本体だけの見積も含むので、過去の幅の下限は工事込みの金額ではない" }));

  // ---- 選んだ見積の合計
  const sumBox = el("div");
  // 割る台数の欄は作り直さず使い回す（打つたびに作り直すとカーソルが外れる）
  const divInput = numInput(listDiv, (v) => { listDiv = v; drawSum(); }, { min: 1, class: "mq-num" });
  const drawSum = () => {
    const typing = document.activeElement === divInput;
    clear(sumBox);
    const sel = checked.filter((c) => listSel.has(c.q.id));
    const pay = sel.filter((c) => !c.q.receive), back = sel.filter((c) => c.q.receive);
    const s = (arr, k) => arr.reduce((t, c) => t + (c.q[k] || 0), 0);
    const noTax = pay.filter((c) => c.q.total == null);
    const payTotal = s(pay, "total"), backTotal = s(back, "total");
    const net = payTotal - backTotal;
    // 割る台数の既定は、選んだ見積のうち遊技台の台数（増台・島工事）の最大
    const slotQty = Math.max(0, ...sel.filter((c) => /遊技台|増台/.test(c.q.per || "")).map((c) => c.q.qty));
    const div = Number(listDiv) || slotQty || null;
    const kpi = (label, value, cmps, color) => el("div", { class: "card kpi" }, [
      el("div", { class: "kpi-lbl", text: label }), el("div", { class: "kpi-num", style: color ? `color:${color}` : "", text: value }), el("div", { class: "kpi-cmp" }, cmps.filter(Boolean)),
    ]);
    sumBox.appendChild(el("div", { class: "kpis", style: "margin-bottom:8px" }, [
      kpi(`選んだ見積の支払（税込）`, sel.length ? yen(payTotal) : "—", [el("span", {}, [`${pay.length}件`, noTax.length ? `（税の記載が無い${noTax.length}件は入っていない）` : ""])], "var(--primary)"),
      kpi("買取を引いた実質（税込）", sel.length ? yen(net) : "—", [back.length ? el("span", {}, ["買取 ", el("b", { text: yen(backTotal) })]) : el("span", { text: "買取の見積は選んでいない" })]),
      kpi("1台あたり（税込）", div && sel.length ? yen(net / div) : "—", [el("span", { class: "mq-div" }, ["÷ ",
        (divInput.placeholder = slotQty ? String(slotQty) : "台数", divInput), " 台", slotQty && !listDiv ? "（選んだ増台・島工事の台数）" : ""])]),
    ]));
    sumBox.appendChild(el("div", { class: "row", style: "gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px" }, [
      el("span", { class: "hint", text: sel.length ? `選択中: ${sel.map((c) => `${c.q.date.slice(0, 7)} ${c.q.title.slice(0, 18)}`).join("／")}` : "下の一覧で見積を選ぶと、まとめた金額と1台あたりが出る（例: 島工事＋スマートユニット＋HC-BOX）" }),
      sel.length ? el("button", { class: "btn sm", text: "選択を外す", onclick: () => { listSel.clear(); listDiv = ""; divInput.value = ""; redrawAll(); } }) : null,
    ]));
    if (typing) divInput.focus();
  };

  // ---- 一覧
  const tableHost = el("div");
  const drawTable = () => {
    clear(tableHost);
    const list = checked.filter((c) => !listCat || c.q.cat === listCat).sort((a, b) => (a.q.cat === b.q.cat ? (a.q.date < b.q.date ? 1 : -1) : QUOTE_CATS.indexOf(a.q.cat) - QUOTE_CATS.indexOf(b.q.cat)));
    const check = (c) => c.q.dup ? el("span", { class: "hint", title: "同じ内容の見積がほかにあるので選べない（二重に足さないため）", text: "重複" })
      : el("input", { type: "checkbox", checked: listSel.has(c.q.id) ? "" : null, onchange: (e) => { if (e.target.checked) listSel.add(c.q.id); else listSel.delete(c.q.id); drawSum(); } });
    const verdict = (c) => c.errs.length ? el("span", { class: "rate bad", title: c.errs.join("\n"), text: "合わない" })
      : c.q.total == null ? el("span", { class: "rate none", text: "税の記載なし" }) : el("span", { class: "rate ok", text: "一致" });
    const issues = (c) => c.q.issues?.length ? el("div", { class: "mq-issues" }, c.q.issues.map((t) => el("div", {}, [el("span", { class: "rate warn", text: "!" }), " " + t]))) : null;
    const money = (v, recv) => (v == null ? "—" : (recv ? "▲" : "") + yen(v));
    if (sp) {
      tableHost.appendChild(el("div", { class: "col", style: "gap:8px" }, list.map((c) => el("label", { class: "card mq-qcard" }, [
        el("div", { class: "row", style: "gap:8px;align-items:flex-start" }, [check(c), el("div", { class: "grow" }, [
          el("div", { class: "hint", text: `${c.q.date}・${c.q.cat}・${c.q.vendor}` }),
          el("div", { style: "font-weight:700", text: c.q.title }),
          el("div", { class: "mq-qnums" }, [
            el("span", {}, ["税込 ", el("b", { text: money(c.q.total, c.q.receive) })]),
            el("span", {}, ["税抜 ", money(c.q.net, c.q.receive)]),
            c.pu ? el("span", {}, [`${c.q.per} `, el("b", { text: c.pu.total != null ? yen(c.pu.total) : yen(c.pu.net) + "（税抜）" })]) : null,
            verdict(c),
          ]),
          issues(c),
        ])]),
      ]))));
    } else {
      tableHost.appendChild(el("div", { class: "card table-wrap", style: "padding:0" }, el("table", { class: "grid mq-table mq-quotes" }, [
        el("thead", {}, el("tr", {}, ["", "日付", "区分", "業者", "内容", "値引", "税抜", "税込", "数量", "1台あたり（税込）", "検算"].map((h, i) => el("th", { class: [1, 2, 3, 4].includes(i) ? "txt" : "", text: h })))),
        el("tbody", {}, list.map((c) => el("tr", { class: c.q.dup ? "mq-zero" : "" }, [
          el("td", {}, check(c)),
          el("td", { class: "txt", text: c.q.date }), el("td", { class: "txt", text: c.q.cat }), el("td", { class: "txt", text: c.q.vendor.replace(/株式会社|合同会社/g, "").trim() }),
          el("td", { class: "txt mq-qtitle" }, [c.q.title, el("div", { class: "hint", text: c.q.src }), issues(c)]),
          el("td", { text: c.q.disc ? yen(-c.q.disc) : "" }), el("td", { text: money(c.q.net, c.q.receive) }), el("td", { text: money(c.q.total, c.q.receive) }),
          el("td", { text: c.q.qty ? `${num(c.q.qty)}` : "" }),
          el("td", {}, c.pu ? [c.pu.total != null ? yen(c.pu.total) : `${yen(c.pu.net)}（税抜）`, el("div", { class: "hint", text: c.q.per })] : el("span", { class: "hint", text: "一式" })),
          el("td", {}, verdict(c)),
        ]))),
      ])));
    }
  };
  const catBar = el("div", { class: "row", style: "gap:6px;flex-wrap:wrap;align-items:center;margin:6px 0 8px" });
  const drawCats = () => {
    clear(catBar);
    for (const [c, label] of [["", "すべて"], ...QUOTE_CATS.map((x) => [x, x])]) {
      const n = c ? QUOTES.filter((q) => q.cat === c).length : QUOTES.length;
      catBar.appendChild(el("button", { class: "btn sm" + (listCat === c ? " on" : ""), text: `${label}（${n}）`, onclick: () => { listCat = c; drawCats(); drawTable(); } }));
    }
  };
  const redrawAll = () => { drawSum(); drawCats(); drawTable(); };
  host.appendChild(el("h2", { text: "まとめて見る" }));
  host.appendChild(sumBox);
  host.appendChild(el("h2", { text: "見積の一覧" }));
  host.appendChild(catBar);
  host.appendChild(tableHost);
  host.appendChild(el("div", { class: "hint", style: "margin-top:10px" }, [
    el("div", { text: "金額は見積書のまま（交渉前の見積も含む）。1台あたりは税込÷数量。旧ユニット買取は受け取る額（▲）で、まとめたときは支払から引く。" }),
    el("div", { text: "一覧に入れていないもの: " + QUOTES_LEFT_OUT.join("／") }),
  ]));
  redrawAll();
}
