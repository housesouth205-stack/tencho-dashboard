// 見積タブの「稟議書」：スマスロ増台の稟議書（表紙・詳細（社内用）・詳細（北電子用）・島図）をExcelで作る。
//
// 以前は「YYYY.MM.スマスロ増.xlsx」に台数を手で打ち、表紙の（　）を手で埋めていた。前回の文字の消し忘れが
// 社内用・北電子用に残って計算と食い違っていたので、台番を入れれば全部の文言と島図が決まるようにした。
// 計画４年のシートは店長の判断で作らない（2026-12-11）。
//
// 設置済みの台番は app_setting の ringi_smart に置く（本番でSQLを流さずに使えるように）。
// 保存が無ければ、ひな形を作ったときの島図のピンク（2027.01.スマスロ増.xlsx の増台前、125台）を使う。
import { el, clear } from "../../util/dom.js";
import { toast, errorToast } from "../../core/errors.js";
import { repo } from "../../core/repo.js";
import { state } from "../../core/state.js";
import { getXLSX } from "../../util/sheetjs.js";
import { QUOTES } from "../mitsumori/quotes.js";
import { buildRingi, parseNumbers, rangesText, pct } from "./calc.js";
import { fillTemplate } from "./xlsx.js";

const KEY = "ringi_smart";
const TPL_JSON = new URL("./template.json", import.meta.url).href;
const TPL_XLSX = new URL("./template.xlsx", import.meta.url).href;

let tpl = null;
let saved = null;   // { installed, planner, tokyo, savedAt }
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
// 入力は別のタブへ移っても消えないようモジュールの変数に持つ
const inp = { numbers: "", made: "", constructionDate: "", constructionTime: "閉店後23：00～", rate: "無し", fill: "", tokyo: "", unitTotal: "", hcTotal: "", hcQty: "", planner: "" };

async function loadAll() {
  if (!tpl) {
    const res = await fetch(TPL_JSON);
    if (!res.ok) throw new Error("稟議書のひな形を読めませんでした");
    tpl = await res.json();
  }
  const v = (await repo.select("app_setting", { eq: { store_id: state.storeId, key: KEY } }))[0]?.value;
  saved = { installed: Array.isArray(v?.installed) ? v.installed : tpl.installed, planner: v?.planner ?? "", tokyo: v?.tokyo ?? "", savedAt: v?.savedAt || null };
  if (!inp.made) inp.made = today();
  if (!inp.planner) inp.planner = saved.planner;
  if (inp.tokyo === "") inp.tokyo = saved.tokyo;
}

async function saveSetting(patch) {
  const value = { ...saved, ...patch, savedAt: new Date().toISOString() };
  await repo.upsert("app_setting", { store_id: state.storeId, key: KEY, value }, { onConflict: ["store_id", "key"] });
  saved = value;
}

const yen = (v) => (v == null || isNaN(v) ? "—" : Math.round(v).toLocaleString("ja-JP"));
const field = (label, input, hint) => el("div", { class: "mq-field" }, [el("label", { class: "lbl", text: label }), input, hint ? el("div", { class: "hint", text: hint }) : null]);

export async function renderRingi(host) {
  clear(host);
  host.appendChild(el("div", { class: "hint", text: "読み込み中…" }));
  try { await loadAll(); } catch (e) { clear(host); errorToast(e); host.appendChild(el("div", { class: "card", text: String(e.message || e) })); return; }
  clear(host);
  const installed = () => new Set(saved.installed);
  const out = el("div");
  const redraw = () => { clear(out); out.appendChild(result(buildRingi(inp, tpl, installed()), redraw, () => renderRingi(host))); };
  const txt = (k, attrs = {}) => el("input", { type: "text", value: inp[k] ?? "", oninput: (e) => { inp[k] = e.target.value; redraw(); }, ...attrs });
  const dt = (k) => el("input", { type: "date", value: inp[k] || "", onchange: (e) => { inp[k] = e.target.value; redraw(); } });
  const nm = (k, attrs = {}) => el("input", { type: "number", inputmode: "decimal", value: inp[k] ?? "", oninput: (e) => { inp[k] = e.target.value; redraw(); }, ...attrs });

  // 見積一覧から選ぶと金額が入る（同じ内容の再発行は除く）。選んだ後に手で直してもよい
  const pick = (cat, onPick) => el("select", { class: "rg-pick", onchange: (e) => { const q = QUOTES.find((x) => x.id === e.target.value); if (q) { onPick(q); renderRingi(host); } } }, [
    el("option", { value: "", text: "見積一覧から選ぶ…" }),
    ...QUOTES.filter((q) => q.cat === cat && !q.dup).slice().reverse().map((q) => el("option", { value: q.id, text: `${q.date} ${q.title}（税込${yen(q.total)}）` })),
  ]);

  const s = installed();
  const cnt = tpl.sections.map((sec) => `${sec.short} ${[...s].filter((n) => n >= sec.from && n <= sec.to).length}台`).join("・");
  host.appendChild(el("div", { class: "card", style: "margin-bottom:12px" }, [
    el("div", { class: "mq-form" }, [
      field("増台する台番", txt("numbers", { placeholder: "例 196-208", class: "rg-nums" }), "「196-208, 210」のように入れる。下の島図のマスを押しても入る"),
      field("作成日", dt("made")),
      field("工事日", dt("constructionDate")),
      field("工事の時間", txt("constructionTime"), "工事日の後ろに付く（例 閉店後23：00～）"),
      field("レート変更等", txt("rate"), "「レート変更等は○○となります」の○○"),
      field("埋め方", txt("fill", { placeholder: "例 新台9台と倉庫のヴァルヴレイヴ4台で埋める予定" }), "詳細（社内用）に1行で入る。空欄なら入れない"),
      field("東京都のスマスロ設置比率（%）", nm("tokyo", { step: "any" }), "表紙の目的に入る。空欄なら（　）のまま"),
      field("立案者", txt("planner")),
    ]),
    el("div", { class: "mq-form", style: "margin-top:12px" }, [
      field("スマスロユニットの見積（税込・円）", el("div", { class: "rg-stack" }, [nm("unitTotal", { min: 0 }), pick("スマートユニット", (q) => { inp.unitTotal = q.total; })])),
      field("HC-BOXの見積（税込・円）", el("div", { class: "rg-stack" }, [nm("hcTotal", { min: 0 }), pick("HC-BOX", (q) => { inp.hcTotal = q.total; inp.hcQty = q.qty ?? ""; })]),
        "入れないなら空欄。支払いの文言からも消える"),
      field("HC-BOXの個数", nm("hcQty", { min: 0 })),
    ]),
    el("div", { class: "hint", style: "margin-top:10px" }, [`設置済み（島図のピンク）: ${saved.installed.length}台（${cnt}）`,
      saved.savedAt ? `　${saved.savedAt.slice(0, 10)} に保存` : "　2027.01.スマスロ増.xlsx の島図から"]),
  ]));
  host.appendChild(out);
  redraw();
  host.appendChild(installedEditor(() => renderRingi(host)));
}

function result(r, redraw, rerender) {
  const wrap = el("div");
  if (r.errors.length) {
    wrap.appendChild(el("div", { class: "card", style: "margin-bottom:12px;border-color:var(--bad)" },
      r.errors.map((m) => el("div", {}, [el("span", { class: "rate bad", text: "確認" }), " ", m]))));
  }
  // 区分ごとの台数と設置比率
  // スマホは総台数を外し、比率を詰めて書く（設置比率の列が横スクロールの外に出ないように）
  const sp = window.matchMedia("(max-width: 700px)").matches;
  const row = (label, s) => el("tr", {}, [
    el("td", { class: "txt", text: label }), sp ? null : el("td", { text: String(s.total) }), el("td", { text: String(s.cur) }),
    el("td", { text: String(s.after - s.cur || "—") }), el("td", { text: String(s.after) }),
    el("td", { text: sp ? `${pct(s.before)}→${pct(s.afterPct)}%` : `${pct(s.before)}% → ${pct(s.afterPct)}%` }),
  ]);
  wrap.appendChild(el("div", { class: "card", style: "margin-bottom:12px;padding:12px" }, [
    el("h2", { text: `${r.n}台増台` + (r.n ? `（${rangesText(r.adds)}番台）` : "") }),
    el("div", { class: "table-wrap" }, el("table", { class: "grid sum mq-fit" }, [
      el("thead", {}, el("tr", {}, (sp ? ["区分", "現在", "増台", "増台後", "設置比率"] : ["区分", "総台数", "現在", "増台", "増台後", "設置比率"]).map((h, i) => el("th", { class: i === 0 ? "txt" : "", text: h })))),
      el("tbody", {}, [...r.secs.map((s) => row(s.short, s)), row("全体", r.all)]),
    ])),
  ]));
  wrap.appendChild(el("div", { class: "kpis", style: "margin-bottom:12px" }, [
    el("div", { class: "card kpi" }, [el("div", { class: "kpi-lbl", text: "初月の支払い（税込）" }), el("div", { class: "kpi-num", style: "color:var(--primary)", text: yen(r.pay.first + r.hc) }),
      el("div", { class: "kpi-cmp" }, [el("span", { text: r.hc ? `ユニットの1/3 ${yen(r.pay.first)}＋HC-BOX ${yen(r.hc)}` : "ユニットの1/3" })])]),
    el("div", { class: "card kpi" }, [el("div", { class: "kpi-lbl", text: "2か月目から毎月（5回）" }), el("div", { class: "kpi-num", text: yen(r.pay.rest) }),
      el("div", { class: "kpi-cmp" }, [el("span", { text: "ユニットの残り2/3を5で割る（端数は初月）" })])]),
    el("div", { class: "card kpi" }, [el("div", { class: "kpi-lbl", text: "総計（税込）" }), el("div", { class: "kpi-num", text: yen(r.total) }), el("div", { class: "kpi-cmp" })]),
  ]));

  const go = el("button", { class: "btn primary", text: "Excelを作る", onclick: async () => {
    try {
      go.disabled = true;
      const [XLSX, res] = await Promise.all([getXLSX(), fetch(TPL_XLSX)]);
      if (!res.ok) throw new Error("稟議書のひな形を読めませんでした");
      const bytes = fillTemplate(XLSX, new Uint8Array(await res.arrayBuffer()), tpl, r, inp, new Set(saved.installed));
      const ym = (inp.constructionDate || inp.made || today()).slice(0, 7).replace("-", ".");
      const a = el("a", { href: URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })), download: `${ym}.スマスロ増_稟議書.xlsx` });
      document.body.appendChild(a); a.click(); a.remove();
      // 立案者と東京都の比率は次回も同じことが多いので覚えておく
      if (inp.planner !== saved.planner || String(inp.tokyo) !== String(saved.tokyo)) await saveSetting({ planner: inp.planner, tokyo: inp.tokyo });
      toast("Excelを作りました");
    } catch (e) { errorToast(e); } finally { go.disabled = false; }
  } });
  const hasBlocking = r.errors.some((m) => !m.startsWith("同じ台番"));
  if (!r.n || hasBlocking) go.disabled = true;
  const done = el("button", { class: "btn", text: "工事が終わった：この台番を設置済みにする", onclick: async () => {
    if (!confirm(`${rangesText(r.adds)}番台（${r.n}台）を設置済み（ピンク）にします。次の稟議の「現在」に入ります。よろしいですか？`)) return;
    try { await saveSetting({ installed: [...new Set([...saved.installed, ...r.adds])].sort((a, b) => a - b) }); inp.numbers = ""; toast("設置済みにしました"); rerender(); } catch (e) { errorToast(e); }
  } });
  if (!r.n) done.disabled = true;
  wrap.appendChild(el("div", { class: "row", style: "gap:8px;flex-wrap:wrap;margin-bottom:12px" }, [go, done,
    el("span", { class: "hint", text: "Excelは表紙・詳細（社内用）・詳細（北電子用）・島図の4シート。計画４年は作らない" })]));

  wrap.appendChild(islandPreview(r, redraw));
  wrap.appendChild(textPreview(r));
  return wrap;
}

// 島図（増台後）の見た目をそのまま縮めて出す。マスを押すと台番の入力に足す／外す
function islandPreview(r, redraw) {
  const inst = new Set(saved.installed), add = new Set(r.adds);
  const grid = el("div", { class: "rg-isl" });
  for (const [no, m] of Object.entries(tpl.machines)) {
    const n = Number(no);
    const toggle = () => {
      if (inst.has(n)) { toast(`${n}番台は設置済みです`); return; }
      const cur = new Set(parseNumbers(inp.numbers).nums);
      cur.has(n) ? cur.delete(n) : cur.add(n);
      inp.numbers = rangesText([...cur]).replace(/～/g, "-").replace(/・/g, ", ");
      const box = document.querySelector("input.rg-nums");
      if (box) box.value = inp.numbers;
      redraw();
    };
    grid.appendChild(el("div", { class: "rg-num", style: `grid-row:${m.rc[0]};grid-column:${m.rc[1]}`, text: no, onclick: toggle }));
    grid.appendChild(el("div", { class: "rg-unit" + (add.has(n) ? " add" : inst.has(n) ? " on" : ""), style: `grid-row:${m.urc[0]};grid-column:${m.urc[1]}`, onclick: toggle }));
  }
  return el("div", { class: "card", style: "margin-bottom:12px;padding:12px" }, [
    el("h2", { text: "島図（増台後）" }),
    el("div", { class: "hint", text: "ピンク＝設置済み、黄色＝今回の増台。Excelでは黄色を並びごとに結合して「○台増台」と書く" }),
    el("div", { class: "table-wrap" }, grid),
  ]);
}

function textPreview(r) {
  const c = r.cover;
  const lines = (title, arr) => el("div", { style: "margin-bottom:10px" }, [el("h3", { text: title }), el("div", { class: "rg-lines" }, arr.map((l) => el("div", { text: l || "　" })))]);
  return el("details", { class: "card", style: "margin-bottom:12px;padding:12px" }, [
    el("summary", { text: "Excelに入る文言を見る" }),
    lines("表紙", [c.B5, c.B6, c.B7, c.B8, c.B9, c.B10, c.B11, c.B15, c.B17, ...r.costs.map((x) => `${x[0]}　${yen(x[2])}円`), `総計　${yen(r.total)}円`]),
    lines("詳細（社内用）", r.internal),
    lines("詳細（北電子用）", r.kita),
  ]);
}

// 設置済みの台番を直す。工事の後に「設置済みにする」を押し忘れた、撤去した、など
function installedEditor(rerender) {
  const ta = el("textarea", { rows: "3", style: "width:100%" });
  ta.value = rangesText(saved.installed).replace(/～/g, "-").replace(/・/g, ", ");
  return el("details", { class: "card", style: "padding:12px" }, [
    el("summary", { text: "設置済み（ピンク）の台番を直す" }),
    el("div", { class: "hint", style: "margin:6px 0", text: "島図のピンクのマスと同じにする。ここが「現在」の台数と設置比率になる" }),
    ta,
    el("div", { class: "row", style: "gap:8px;margin-top:8px;flex-wrap:wrap" }, [
      el("button", { class: "btn primary sm", text: "保存", onclick: async () => {
        const { nums, errors } = parseNumbers(ta.value);
        const bad = nums.filter((n) => !tpl.machines[String(n)]);
        if (errors.length || bad.length) { toast([...errors, bad.length ? `島図に無い台番: ${rangesText(bad)}` : ""].filter(Boolean).join(" / "), "err"); return; }
        try { await saveSetting({ installed: [...new Set(nums)].sort((a, b) => a - b) }); toast("保存しました"); rerender(); } catch (e) { errorToast(e); }
      } }),
      el("button", { class: "btn sm", text: "ひな形の島図（125台）に戻す", onclick: () => { ta.value = rangesText(tpl.installed).replace(/～/g, "-").replace(/・/g, ", "); } }),
    ]),
  ]);
}
