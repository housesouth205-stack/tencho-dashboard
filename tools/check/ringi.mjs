// 見積タブ「稟議書」の計算とExcelの組み立てを、2026-08工事（5スロ196〜208番台の13台）の稟議で確かめる。
// 元の「2027.01.スマスロ増.xlsx」の分割払い（初月1,219,900／以降409,200）と島図の黄色の帯（AG61:AS61）に合うこと。
//   node tools/check/ringi.mjs
import fs from "fs";
import path from "path";
import { createRequire } from "module";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const XLSX = createRequire(import.meta.url)(path.join(ROOT, "src/lib/xlsx.full.min.js"));
const { buildRingi, parseNumbers, splitPayment } = await import(path.join(ROOT, "src/features/ringi/calc.js"));
const { fillTemplate } = await import(path.join(ROOT, "src/features/ringi/xlsx.js"));
const tpl = JSON.parse(fs.readFileSync(path.join(ROOT, "src/features/ringi/template.json"), "utf8"));
const bytes = new Uint8Array(fs.readFileSync(path.join(ROOT, "src/features/ringi/template.xlsx")));
const errs = [];
const eq = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) errs.push(`${what}: ${JSON.stringify(got)}（期待 ${JSON.stringify(want)}）`); };

const inst = new Set(tpl.installed);
eq("ひな形の設置済み", tpl.installed.length, 125);
eq("台番の読み", parseNumbers("１９６～１９８、200").nums, [196, 197, 198, 200]);
eq("分割払い 3,069,000", splitPayment(3069000), { first: 1023000, rest: 409200, times: 5 });
const p = splitPayment(3223000);
eq("分割払いの合計 3,223,000", p.first + p.rest * 5, 3223000);

const input = { numbers: "196-208", made: "2026-12-11", constructionDate: "2026-08-03", constructionTime: "閉店後23：00～", rate: "無し", fill: "", tokyo: "66", unitTotal: 3069000, hcTotal: 196900, hcQty: 10, planner: "立案者" };
const r = buildRingi(input, tpl, inst);
eq("エラー", r.errors, []);
eq("区分ごとの現在→増台後", r.secs.map((s) => [s.short, s.cur, s.after]), [["20スロ", 81, 81], ["5スロ", 28, 41], ["2スロ", 16, 16]]);
eq("初月の支払い", r.pay.first + r.hc, 1219900);
eq("内容（5スロ）", r.cover.B7, "５スロ　　現在スマスロ28台　196～208番台（13台増台）設置比率25.0％→36.6％");
eq("島図の並び", r.runs, [{ r1: 22, c1: 33, r2: 22, c2: 45, count: 13 }]);
eq("設置済みの台番は止める", buildRingi({ ...input, numbers: "1" }, tpl, inst).errors.length, 1);

const out = fillTemplate(XLSX, bytes, tpl, r, input, inst);
const wb = XLSX.read(out, { type: "array" });
eq("シート", wb.SheetNames, ["稟議書", "詳細（社内用）", "詳細（北電子用）", "島図"]);
const isl = wb.Sheets["島図"];
eq("黄色の帯", isl.AG61?.v, "13台増台");
eq("結合", (isl["!merges"] || []).some((m) => XLSX.utils.encode_range(m) === "AG61:AS61"), true);
eq("表紙の総計", wb.Sheets["稟議書"].H26?.v, 3265900);
const det = wb.Sheets["詳細（社内用）"];
eq("詳細の支払い", Object.keys(det).filter((k) => /^B\d+$/.test(k)).map((k) => det[k].v).includes("支払い金額は初月1,219,900円、以降5ヵ月（毎月）409,200円の支払いとなります。"), true);

for (const e of errs) console.log("エラー " + e);
console.log(`稟議書の計算とExcelの組み立て: エラー ${errs.length}件`);
process.exit(errs.length ? 1 : 0);
