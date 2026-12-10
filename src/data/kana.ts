export type KanaScript = 'hiragana' | 'katakana';
export type KanaVariant = 'basic' | 'dakuten';

export interface KanaEntry {
  readonly char: string;
  readonly romaji: string;
  readonly row: string;
  readonly script: KanaScript;
  readonly variant?: KanaVariant;
}

type RawKana = readonly [string, string, string, KanaVariant];

function buildKanaList(
  script: KanaScript,
  rows: readonly RawKana[],
): readonly KanaEntry[] {
  return rows.map(([char, romaji, row, variant]) => ({
    char,
    romaji,
    row,
    script,
    variant,
  }));
}

const RAW_HIRAGANA: readonly RawKana[] = [
  // Базовая годзюон (46 знаков)
  ['あ', 'a', 'あ-行', 'basic'],
  ['い', 'i', 'あ-行', 'basic'],
  ['う', 'u', 'あ-行', 'basic'],
  ['え', 'e', 'あ-行', 'basic'],
  ['お', 'o', 'あ-行', 'basic'],

  ['か', 'ka', 'か-行', 'basic'],
  ['き', 'ki', 'か-行', 'basic'],
  ['く', 'ku', 'か-行', 'basic'],
  ['け', 'ke', 'か-行', 'basic'],
  ['こ', 'ko', 'か-行', 'basic'],

  ['さ', 'sa', 'さ-行', 'basic'],
  ['し', 'shi', 'さ-行', 'basic'],
  ['す', 'su', 'さ-行', 'basic'],
  ['せ', 'se', 'さ-行', 'basic'],
  ['そ', 'so', 'さ-行', 'basic'],

  ['た', 'ta', 'た-行', 'basic'],
  ['ち', 'chi', 'た-行', 'basic'],
  ['つ', 'tsu', 'た-行', 'basic'],
  ['て', 'te', 'た-行', 'basic'],
  ['と', 'to', 'た-行', 'basic'],

  ['な', 'na', 'な-行', 'basic'],
  ['に', 'ni', 'な-行', 'basic'],
  ['ぬ', 'nu', 'な-行', 'basic'],
  ['ね', 'ne', 'な-行', 'basic'],
  ['の', 'no', 'な-行', 'basic'],

  ['は', 'ha', 'は-行', 'basic'],
  ['ひ', 'hi', 'は-行', 'basic'],
  ['ふ', 'fu', 'は-行', 'basic'],
  ['へ', 'he', 'は-行', 'basic'],
  ['ほ', 'ho', 'は-行', 'basic'],

  ['ま', 'ma', 'ま-行', 'basic'],
  ['み', 'mi', 'ま-行', 'basic'],
  ['む', 'mu', 'ま-行', 'basic'],
  ['め', 'me', 'ま-行', 'basic'],
  ['も', 'mo', 'ま-行', 'basic'],

  ['や', 'ya', 'や-行', 'basic'],
  ['ゆ', 'yu', 'や-行', 'basic'],
  ['よ', 'yo', 'や-行', 'basic'],

  ['ら', 'ra', 'ら-行', 'basic'],
  ['り', 'ri', 'ら-行', 'basic'],
  ['る', 'ru', 'ら-行', 'basic'],
  ['れ', 're', 'ら-行', 'basic'],
  ['ろ', 'ro', 'ら-行', 'basic'],

  ['わ', 'wa', 'わ-行', 'basic'],
  ['を', 'wo', 'わ-行', 'basic'],
  ['ん', 'n', 'わ-行', 'basic'],

  // Дакутэн и хандакутэн (25 знаков)
  ['が', 'ga', 'が-行', 'dakuten'],
  ['ぎ', 'gi', 'が-行', 'dakuten'],
  ['ぐ', 'gu', 'が-行', 'dakuten'],
  ['げ', 'ge', 'が-行', 'dakuten'],
  ['ご', 'go', 'が-行', 'dakuten'],

  ['ざ', 'za', 'ざ-行', 'dakuten'],
  ['じ', 'ji', 'ざ-行', 'dakuten'],
  ['ず', 'zu', 'ざ-行', 'dakuten'],
  ['ぜ', 'ze', 'ざ-行', 'dakuten'],
  ['ぞ', 'zo', 'ざ-行', 'dakuten'],

  ['だ', 'da', 'だ-行', 'dakuten'],
  ['ぢ', 'ji', 'だ-行', 'dakuten'],
  ['づ', 'zu', 'だ-行', 'dakuten'],
  ['で', 'de', 'だ-行', 'dakuten'],
  ['ど', 'do', 'だ-行', 'dakuten'],

  ['ば', 'ba', 'ば-行', 'dakuten'],
  ['び', 'bi', 'ば-行', 'dakuten'],
  ['ぶ', 'bu', 'ば-行', 'dakuten'],
  ['べ', 'be', 'ば-行', 'dakuten'],
  ['ぼ', 'bo', 'ば-行', 'dakuten'],

  ['ぱ', 'pa', 'ぱ-行', 'dakuten'],
  ['ぴ', 'pi', 'ぱ-行', 'dakuten'],
  ['ぷ', 'pu', 'ぱ-行', 'dakuten'],
  ['ぺ', 'pe', 'ぱ-行', 'dakuten'],
  ['ぽ', 'po', 'ぱ-行', 'dakuten'],
];

const RAW_KATAKANA: readonly RawKana[] = [
  // Базовая годзюон (46 знаков)
  ['ア', 'a', 'ア-行', 'basic'],
  ['イ', 'i', 'ア-行', 'basic'],
  ['ウ', 'u', 'ア-行', 'basic'],
  ['エ', 'e', 'ア-行', 'basic'],
  ['オ', 'o', 'ア-行', 'basic'],

  ['カ', 'ka', 'カ-行', 'basic'],
  ['キ', 'ki', 'カ-行', 'basic'],
  ['ク', 'ku', 'カ-行', 'basic'],
  ['ケ', 'ke', 'カ-行', 'basic'],
  ['コ', 'ko', 'カ-行', 'basic'],

  ['サ', 'sa', 'サ-行', 'basic'],
  ['シ', 'shi', 'サ-行', 'basic'],
  ['ス', 'su', 'サ-行', 'basic'],
  ['セ', 'se', 'サ-行', 'basic'],
  ['ソ', 'so', 'サ-行', 'basic'],

  ['タ', 'ta', 'タ-行', 'basic'],
  ['チ', 'chi', 'タ-行', 'basic'],
  ['ツ', 'tsu', 'タ-行', 'basic'],
  ['テ', 'te', 'タ-行', 'basic'],
  ['ト', 'to', 'タ-行', 'basic'],

  ['ナ', 'na', 'ナ-行', 'basic'],
  ['ニ', 'ni', 'ナ-行', 'basic'],
  ['ヌ', 'nu', 'ナ-行', 'basic'],
  ['ネ', 'ne', 'ナ-行', 'basic'],
  ['ノ', 'no', 'ナ-行', 'basic'],

  ['ハ', 'ha', 'ハ-行', 'basic'],
  ['ヒ', 'hi', 'ハ-行', 'basic'],
  ['フ', 'fu', 'ハ-行', 'basic'],
  ['ヘ', 'he', 'ハ-行', 'basic'],
  ['ホ', 'ho', 'ハ-行', 'basic'],

  ['マ', 'ma', 'マ-行', 'basic'],
  ['ミ', 'mi', 'マ-行', 'basic'],
  ['ム', 'mu', 'マ-行', 'basic'],
  ['メ', 'me', 'マ-行', 'basic'],
  ['モ', 'mo', 'マ-行', 'basic'],

  ['ヤ', 'ya', 'ヤ-行', 'basic'],
  ['ユ', 'yu', 'ヤ-行', 'basic'],
  ['ヨ', 'yo', 'ヤ-行', 'basic'],

  ['ラ', 'ra', 'ラ-行', 'basic'],
  ['リ', 'ri', 'ラ-行', 'basic'],
  ['ル', 'ru', 'ラ-行', 'basic'],
  ['レ', 're', 'ラ-行', 'basic'],
  ['ロ', 'ro', 'ラ-行', 'basic'],

  ['ワ', 'wa', 'ワ-行', 'basic'],
  ['ヲ', 'wo', 'ワ-行', 'basic'],
  ['ン', 'n', 'ワ-行', 'basic'],

  // Дакутэн и хандакутэн (25 знаков)
  ['ガ', 'ga', 'ガ-行', 'dakuten'],
  ['ギ', 'gi', 'ガ-行', 'dakuten'],
  ['グ', 'gu', 'ガ-行', 'dakuten'],
  ['ゲ', 'ge', 'ガ-行', 'dakuten'],
  ['ゴ', 'go', 'ガ-行', 'dakuten'],

  ['ザ', 'za', 'ザ-行', 'dakuten'],
  ['ジ', 'ji', 'ザ-行', 'dakuten'],
  ['ズ', 'zu', 'ザ-行', 'dakuten'],
  ['ゼ', 'ze', 'ザ-行', 'dakuten'],
  ['ゾ', 'zo', 'ザ-行', 'dakuten'],

  ['ダ', 'da', 'ダ-行', 'dakuten'],
  ['ヂ', 'ji', 'ダ-行', 'dakuten'],
  ['ヅ', 'zu', 'ダ-行', 'dakuten'],
  ['デ', 'de', 'ダ-行', 'dakuten'],
  ['ド', 'do', 'ダ-行', 'dakuten'],

  ['バ', 'ba', 'バ-行', 'dakuten'],
  ['ビ', 'bi', 'バ-行', 'dakuten'],
  ['ブ', 'bu', 'バ-行', 'dakuten'],
  ['ベ', 'be', 'バ-行', 'dakuten'],
  ['ボ', 'bo', 'バ-行', 'dakuten'],

  ['パ', 'pa', 'パ-行', 'dakuten'],
  ['ピ', 'pi', 'パ-行', 'dakuten'],
  ['プ', 'pu', 'パ-行', 'dakuten'],
  ['ペ', 'pe', 'パ-行', 'dakuten'],
  ['ポ', 'po', 'パ-行', 'dakuten'],
];

export const HIRAGANA_SEED: readonly KanaEntry[] = buildKanaList('hiragana', RAW_HIRAGANA);
export const KATAKANA_SEED: readonly KanaEntry[] = buildKanaList('katakana', RAW_KATAKANA);
