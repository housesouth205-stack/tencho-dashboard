// 店の機種名（型式名）と、出玉率表の機種名の対応表。
//
// 型式名の末尾の記号（CJ・MD など）や表記の違いで、表にある機種なのに名前が当たらないことがある。
// 記号を機械的に落とすと別の機種に当たりかねないので、確かめた組だけをここに並べる。
// 「炎炎ノ消防隊」のように S と L で出玉率が違う機種は、照合キーが先頭の S/L を落とすため
// 取り違える。それもここで指定する。
const norm = (s) => String(s || "").normalize("NFKC").toUpperCase().replace(/[\s/]/g, "");

// [店の機種名, 出玉率表の機種名, 前方一致か]。前方一致は画面で名前の末尾まで確認できなかった機種だけ
const ALIASES = [
  ["L牙狼闇を照らす者 CJ", "L牙狼 闇を照らす者"],
  ["L/ Vivy /A5", "スロット Vivy -Fluorite Eye's Song-"],
  ["L MHRサンブレイク XA", "スマスロ モンスターハンターライズ：サンブレイク"],
  ["Lガンゲイル・オンライン MD", "L ソードアート・オンライン オルタナティブ ガンゲイル・オンライン"],
  ["L主役は銭形5 L2", "L主役は銭形5"],
  ["Lやじきた道中記 参る！ BG", "スマスロ やじきた道中記参る！"],
  ["LB不二子 M2", "L不二子BT"],
  ["LB/ スマスロサンダーV /VA", "スマスロ サンダーV"],
  ["Lラグナドール ZI", "スマスロ ラグナドール"],
  ["L魔法少女にあこがれて NP", "L魔法少女にあこがれて"],
  ["L/ヨシムネS/SC", "吉宗", true],
  ["L転生王女と天才令嬢の魔法", "L 転生王女と天才令嬢の魔法革命", true],
  ["S エウレカセブンHIEVO XS", "パチスロ交響詩篇エウレカセブン HI-EVOLUTION ZERO"],
  ["Lルパン三世大航海者の秘宝", "Lルパン三世 大航海者の秘宝", true],
  ["S戦国コレクション5PS", "戦国コレクション5"],
  ["S炎炎ノ消防隊jS", "パチスロ炎炎ノ消防隊"],
  ["L炎炎ノ消防隊 jG", "Lパチスロ炎炎ノ消防隊"],
  ["S／沖ドキ！DUO／DH", "沖ドキ！DUO"],
  ["S絶対衝撃Ⅲ SS", "絶対衝激Ⅲ"],
  ["Sガメラ2 XR", "パチスロ ガメラ2"],
].map(([store, table, prefix]) => ({ store: norm(store), table: norm(table), prefix: !!prefix }));

// 店の機種名に指定がある場合、表の該当行を返す。指定が無い・表から行が消えた場合は null（通常の照合に回す）
export function aliasEntry(model, entries) {
  const key = norm(model);
  const a = ALIASES.find((x) => (x.prefix ? key.startsWith(x.store) : key === x.store));
  return a ? entries.find((e) => norm(e.name) === a.table) || null : null;
}
