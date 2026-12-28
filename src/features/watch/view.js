// 競合・業界タブ：Claudeの定期実行が毎週調べた2つの結果を読む画面。
//   競合店の変化 … 池袋近隣店のレート・レート別台数・総台数・フロア・喫煙環境・リニューアル等（P-WORLDの告知画像まで見る）
//   業界ニュース … 規制・団体／ホール経営・市場／稼働・評判のニュースを信頼度A〜D付きで
// 新台の入替は新台タブ（DMMから機械的に取る）が受け持つので、ここには出さない。
// 調べものはWeb検索と画像の読み取りが要り、ダッシュボードの中では動かせない。画面は保存された結果を出すだけ。
import { el, clear } from "../../util/dom.js";
import { loadIndex, loadReport, staleness, STALE_DAYS } from "./data.js";
import { parseRates, RATES } from "./rates.js";

const SUBS = [["watch", "競合店の変化"], ["news", "業界ニュース"]];
const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem("watch:" + k); localStorage.setItem("watch:" + k, v); } catch { return null; } };
const NEWS_THEMES = ["規制・団体", "ホール経営・市場", "稼働・評判"];

let sub = LS("sub") === "news" ? "news" : "watch";
const sel = { watch: null, news: null }; // 表示中の日付（null＝最新）
let theme = "";

const WD = ["日", "月", "火", "水", "木", "金", "土"];
const md = (d) => { const x = new Date(String(d).slice(0, 10) + "T00:00:00"); return isNaN(x) ? String(d || "") : `${x.getMonth() + 1}/${x.getDate()}(${WD[x.getDay()]})`; };
// 外から来た文字列のURLだけをリンクにする（javascript: などを埋め込ませない）
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? String(u) : null);
const link = (u, text) => { const h = safeUrl(u); return h ? el("a", { href: h, target: "_blank", rel: "noopener", text: text || h }) : (u ? el("span", { class: "hint", text: String(u) }) : null); };
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);

// 確度・信頼度のバッジ。赤は警告にだけ使う決まりなので、確かさの低いものは灰色にする
const CONF = { "確認済み": "ok", "有力": "info", "未確認": "none" };
const REL = { A: "ok", B: "info", C: "warn", D: "none" };
const badge = (text, cls) => el("span", { class: "wt-badge " + (cls || "none"), text });

export async function mount(host) {
  clear(host);
  host.appendChild(el("div", { class: "view-title" }, [el("h1", { text: "競合・業界" }),
    el("small", { text: "池袋近隣店の変化と業界ニュース（Claudeの定期実行が毎週月曜に調べて保存）" })]));
  const bar = el("div", { class: "wt-bar" });
  const health = el("div");
  const body = el("div", {}, el("div", { class: "hint", text: "読み込み中…" }));
  host.append(bar, health, body);

  const idx = {};
  try {
    const [w, n] = await Promise.all([loadIndex("watch"), loadIndex("news")]);
    idx.watch = w; idx.news = n;
  } catch (e) {
    clear(body); body.appendChild(el("div", { class: "placeholder", text: "読み込みに失敗しました：" + (e.message || e) })); return;
  }

  const draw = async () => {
    clear(bar);
    for (const [id, label] of SUBS) {
      bar.appendChild(el("button", { class: "btn sm" + (sub === id ? " on" : ""), text: label, onclick: () => { sub = id; LS("sub", id); draw(); } }));
    }
    bar.appendChild(el("div", { class: "grow" }));
    const days = idx[sub];
    if (days.length) {
      const s = el("select", { class: "inp wt-day", onchange: (e) => { sel[sub] = e.target.value; draw(); } },
        days.map((d, i) => el("option", { value: d, text: md(d) + (i === 0 ? " 最新" : ""), selected: (sel[sub] || days[0]) === d ? "selected" : null })));
      bar.append(el("span", { class: "hint", text: "調べた日" }), s);
    }
    drawHealth(health, days[0]);
    clear(body);
    if (!days.length) { body.appendChild(emptyNote()); return; }
    const day = sel[sub] || days[0];
    body.appendChild(el("div", { class: "hint", text: "読み込み中…" }));
    let r;
    try { r = await loadReport(sub, day); } catch (e) { clear(body); body.appendChild(el("div", { class: "placeholder", text: "読み込みに失敗しました：" + (e.message || e) })); return; }
    clear(body);
    if (!r) { body.appendChild(el("div", { class: "placeholder", text: `${md(day)}の結果が見つかりません。` })); return; }
    (sub === "news" ? renderNews : renderWatch)(body, r, day);
  };
  await draw();
}

function emptyNote() {
  const what = sub === "news" ? "業界ニュース" : "競合店の変化チェック";
  return el("div", { class: "placeholder" }, [
    el("div", { style: "font-weight:700;color:var(--fg)", text: `${what}の結果はまだありません` }),
    el("div", { style: "margin-top:6px", text: "Claudeの定期実行が毎週月曜（祝日なら火曜）の朝に調べて、ここに保存します。" }),
  ]);
}

// 最後の回が古いと、定期実行が止まっているか保存に失敗している。黙っていると古い結果を最新と思って読むので赤で出す
function drawHealth(box, last) {
  clear(box);
  const s = staleness(last);
  box.className = "wt-health" + (s?.stale ? " bad" : "");
  if (!s) return;
  if (s.stale) {
    box.append(el("div", { text: `⚠ 最後に保存されたのは${md(last)}（${s.days}日前）。今週の定期実行が動いていないか、保存に失敗しています` }),
      el("div", { class: "hint", text: `毎週月曜に保存されるので、${STALE_DAYS}日より古いときはClaudeの定期実行の履歴を確認してください` }));
  } else box.appendChild(el("span", { text: `最新 ${md(last)}（${s.days ? s.days + "日前" : "今日"}）` }));
}

const period = (r) => (r.period?.from || r.period?.to ? `対象 ${md(r.period.from)}〜${md(r.period.to)}` : "");

function head(r, title) {
  const lines = arr(r.headline || r.highlights);
  const box = el("div", { class: "card wt-head" }, [el("div", { class: "wt-h" }, [el("b", { text: title }), el("span", { class: "hint", text: period(r) })])]);
  if (lines.length) box.appendChild(el("ul", { class: "wt-lines" }, lines.map((t) => el("li", { text: String(t) }))));
  else box.appendChild(el("div", { class: "hint", text: "要点の記載なし" }));
  return box;
}

// ---------------------------------------------------------------- 競合店の変化
function renderWatch(body, r) {
  const changes = arr(r.changes);
  body.appendChild(head(r, `今回の要点（変化 ${changes.length}件）`));

  // 店ごとにまとめる。並びは調べた店の順（無ければ出てきた順）
  const order = arr(r.shops).map((s) => s.shop);
  const by = new Map();
  for (const c of changes) { const k = c.shop || "（店舗不明）"; if (!by.has(k)) by.set(k, []); by.get(k).push(c); }
  const keys = [...by.keys()].sort((a, b) => ((order.indexOf(a) + 1) || 999) - ((order.indexOf(b) + 1) || 999));
  const sec = el("div", { class: "wt-sec" }, el("h2", { text: "変化があった店" }));
  if (!keys.length) sec.appendChild(el("div", { class: "hint", text: "確認できる変更情報なし（「変更なし」と断定するものではありません）" }));
  for (const k of keys) {
    const card = el("div", { class: "card wt-shop" }, el("div", { class: "wt-shopname", text: k }));
    for (const c of by.get(k)) card.appendChild(changeRow(c));
    sec.appendChild(card);
  }
  body.appendChild(sec);

  const ev = arr(r.events);
  if (ev.length) {
    body.appendChild(el("div", { class: "wt-sec" }, [el("h2", { text: "イベント・取材・周年" }),
      el("div", { class: "card" }, el("ul", { class: "wt-ev" }, ev.map((e) => el("li", {}, [
        el("b", { text: e.shop || "" }), " ", e.date ? el("span", { class: "hint", text: md(e.date) + " " }) : null, String(e.what || ""), " ", link(e.url, "出典"),
      ]))))]));
  }

  const shops = arr(r.shops);
  if (shops.length) {
    body.appendChild(el("div", { class: "wt-sec" }, [el("h2", { text: "店舗ごとの確認状況" }),
      el("div", { class: "hint", text: "今回の調査時点の掲載情報。次回の比較の基準になります。印の無い店は「確認できる変更情報なし」" }),
      el("div", { class: "hint", text: "丸＝パチンコ、四角＝スロット。店を押すと掲載の書き方のまま読めます" }),
      el("div", { class: "wt-rates" }, shops.map(rateRow))]));
  }
  notes(body, r);
}

// 1店ぶん。表にすると、いちばん長いレートの列がスマホの画面の外に切れて読めなかったので、店名の下に折り返して並べる
function rateRow(s) {
  const p = parseRates(s.rates, s.total);
  const fmt = (n) => n.toLocaleString("ja-JP");
  const line = el("div", { class: "wt-rline" }, p.ok
    ? p.items.map((i) => el("span", { class: "wt-rate" }, [el("span", { class: `wt-ric ${i.key}${RATES[i.key].pachi ? " pachi" : ""}`, text: RATES[i.key].label }),
      // 台数の記載が無いレートはアイコンだけ。0と書くと撤去に見える
      i.count != null ? (i.about ? "約" : "") + fmt(i.count) : null]))
    : el("span", { class: s.rates ? "" : "hint", text: s.rates || "レートの記載なし" }));
  // 機種別に数えた合計が掲載の総台数と合わない店がある。黙っていると足し算が合わず、画面の誤りに見える
  if (p.ok && p.sum != null && p.total != null && p.sum !== p.total) line.appendChild(el("span", { class: "hint", text: `内訳計 ${fmt(p.sum)}` }));
  return el("details", { class: "wt-rrow" + (/^TOHO池袋/.test(s.shop || "") ? " me" : "") }, [
    el("summary", {}, [
      el("b", { class: "wt-rname", text: s.shop || "" }),
      el("span", { class: "wt-rst" }, statusBadge(s.status)),
      el("b", { class: "wt-rtot", text: p.totalText ? p.totalText + "台" : "—" }),
      line]),
    el("div", { class: "wt-rraw" }, [
      el("div", { text: `掲載：${[s.rates, s.total].filter(Boolean).join(" / ") || "記載なし"}` }),
      el("div", {}, ["確認先：", link(s.checked_url, "P-WORLD等") || "—"])]),
  ]);
}

// ほとんどの店が「確認できる変更情報なし」なので、それは印を付けない（全部に付けると変化のある店が埋もれる）
function statusBadge(s) {
  const t = String(s || "");
  if (/取得できず|失敗/.test(t)) return badge(t, "warn");
  if (/変更あり|変化あり/.test(t)) return badge(t, "info");
  return !t || t === "確認できる変更情報なし" ? null : el("span", { class: "hint", text: t });
}

function changeRow(c) {
  const ba = c.before || c.after ? el("div", { class: "wt-ba" }, [
    el("span", { text: c.before || "—" }), el("span", { class: "wt-arrow", text: "→" }), el("b", { text: c.after || "—" }),
    c.delta ? el("span", { class: "wt-delta", text: c.delta }) : null]) : null;
  const when = c.date ? `${c.date_type || "日付"} ${md(c.date)}` : "日付不明";
  return el("div", { class: "wt-item" }, [
    el("div", { class: "wt-meta" }, [badge(c.kind || "その他", "kind"), badge(c.confidence || "未確認", CONF[c.confidence] || "none"),
      c.from_image ? badge("告知画像から", "none") : null, el("span", { class: "hint", text: when })]),
    el("div", { class: "wt-what", text: c.what || "" }),
    ba,
    arr(c.sources).length ? el("div", { class: "wt-src" }, [el("span", { class: "hint", text: "根拠 " }),
      ...arr(c.sources).flatMap((s, i) => [i ? " ・ " : "", typeof s === "string" ? link(s) : link(s.url, s.label || "出典")])]) : null,
  ]);
}

function notes(body, r) {
  const n = arr(r.notes);
  if (n.length) body.appendChild(el("div", { class: "wt-sec" }, [el("h2", { text: "注記" }), el("ul", { class: "wt-lines hint" }, n.map((t) => el("li", { text: String(t) })))]));
}

// ---------------------------------------------------------------- 業界ニュース
function renderNews(body, r) {
  const items = arr(r.items);
  body.appendChild(head(r, `今週の要点（${items.length}件）`));
  const bar = el("div", { class: "wt-bar" });
  const list = el("div");
  const draw = () => {
    clear(bar);
    for (const t of ["", ...NEWS_THEMES]) {
      const n = t ? items.filter((x) => x.theme === t).length : items.length;
      bar.appendChild(el("button", { class: "btn sm" + (theme === t ? " on" : ""), text: `${t || "すべて"} ${n}`, onclick: () => { theme = t; draw(); } }));
    }
    clear(list);
    const shown = theme ? items.filter((x) => x.theme === theme) : items;
    if (!shown.length) list.appendChild(el("div", { class: "hint", text: "該当するニュースはありません。" }));
    for (const x of shown) list.appendChild(newsCard(x));
  };
  body.append(bar, list);
  draw();
  const todo = arr(r.todo);
  if (todo.length) body.appendChild(el("div", { class: "wt-sec" }, [el("h2", { text: "確認・検討したいこと" }),
    el("div", { class: "card" }, el("ul", { class: "wt-lines" }, todo.map((t) => el("li", { text: String(t) }))))]));
  notes(body, r);
}

function newsCard(x) {
  const views = [["経営者", x.owner], ["店長", x.manager], ["お客様", x.customer]].filter(([, v]) => v);
  return el("div", { class: "card wt-news" }, [
    el("div", { class: "wt-meta" }, [badge("信頼度 " + (x.reliability || "?"), REL[x.reliability] || "none"),
      x.theme ? badge(x.theme, "kind") : null, el("span", { class: "hint", text: [x.date ? md(x.date) : "", x.source || ""].filter(Boolean).join(" ") })]),
    el("div", { class: "wt-title" }, safeUrl(x.url) ? link(x.url, x.title || x.url) : (x.title || "")),
    x.summary ? el("div", { class: "wt-sum", text: x.summary }) : null,
    views.length ? el("dl", { class: "wt-views" }, views.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])) : null,
    x.ikebukuro ? el("div", { class: "wt-ike" }, [el("b", { text: "池袋への影響 " }), String(x.ikebukuro)]) : null,
  ]);
}
