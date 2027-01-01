import { escapeMarkup } from '@chronicle/engine';

/**
 * Translations of the English words that the scenarios write straight into their texts
 * (random phrases, building names, month names, …). The scenario logic keeps the English
 * values; only what is shown is translated.
 *
 * - `exact`: the whole value
 * - `regex`: [pattern, replacement]; `%1`, `%2` … stand for the captured parts, which are
 *   translated in turn
 * - `sub`: pieces inside a longer value (longest first)
 * - `words`: the words of the Japanese texts, most frequent first (see {@link useWords})
 * - `answers`: translated ways to type a word the story asks for (prompt variable → typed → expected)
 */
export interface Literals {
  exact?: Record<string, string>;
  regex?: [string, string][];
  sub?: Record<string, string>;
  words?: string;
  answers?: Record<string, Record<string, string>>;
  /** Where lines may break, per text (see `withBreaks`). */
  breaks?: Record<string, string>;
}

/** The original app's Unity and Harlowe tags, as string-table markup. */
export function normalizeTags(s: string): string {
  return s
    .replace(/<sprite="([^"]+)"\s*index=\d+>/g, '{icon:$1}')
    .replace(/<\/?b>/g, '**')
    .replace(/<\/?i>/g, '*')
    .replace(/''/g, '**');
}

const JA = '[\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef]';
const JA_SPACE = new RegExp(`(?<=${JA}) +| +(?=${JA})`, 'g');

/** Prepared form of a {@link Literals} table. */
export class LiteralTranslator {
  private readonly exact: Map<string, string>;
  private readonly rules: [RegExp, string][];
  private readonly subs: [string, string][];

  constructor(table: Literals) {
    this.exact = new Map(
      Object.entries(table.exact ?? {}).map(([k, v]) => [normalizeTags(k).trim(), v]),
    );
    this.rules = (table.regex ?? []).map(([p, r]) => [new RegExp(p), r]);
    this.subs = Object.entries(table.sub ?? {})
      .map(([k, v]) => [normalizeTags(k), v] as [string, string])
      .sort((a, b) => b[0].length - a[0].length);
    this.whole = new Map(this.subs.map(([k, v]) => [k.trim(), v]));
  }
  private readonly whole: Map<string, string>;

  /** The value translated, or undefined when nothing in the table matches it. */
  translate(value: string, depth = 0): string | undefined {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const hit = this.lookup(trimmed);
    if (hit !== undefined) return hit;
    if (depth < 3) {
      for (const [re, rep] of this.rules) {
        const m = re.exec(trimmed);
        if (!m) continue;
        return rep.replace(/%(\d)/g, (_, n: string) => {
          const part = m[Number(n)] ?? '';
          return this.translate(part, depth + 1) ?? part;
        });
      }
    }
    let out = trimmed;
    let changed = false;
    for (const [from, to] of this.subs) {
      if (out.includes(from)) {
        out = out.split(from).join(to);
        changed = true;
      }
    }
    return changed ? out : undefined;
  }

  /** A whole-value match, also without a closing full stop. */
  private lookup(s: string): string | undefined {
    const bare = s.replace(/\.$/, '');
    for (const key of [s, bare]) {
      const hit = this.exact.get(key) ?? this.whole.get(key);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
}

/**
 * Fills the placeholders of a string-table text with its arguments. Arguments keep their
 * meaning as plain text (markup characters escaped), except where the original wrote tags
 * into them, which become markup; with a translator they are translated first.
 */
export function fillArgs(
  text: string,
  args: readonly string[],
  translator?: LiteralTranslator,
  seams: (value: string) => string = (value) => value,
): string {
  const filled = text.replace(/\{(\d+)\}/g, (whole, n: string) => {
    const raw = args[Number(n)];
    if (raw === undefined) return '';
    const value = String(raw);
    const tagged = normalizeTags(value);
    const translated = translator?.translate(tagged);
    if (translated !== undefined) return seams(translated);
    if (tagged !== value) return tagged;
    return escapeMarkup(value);
  });
  return translator ? filled.replace(JA_SPACE, '') : filled;
}

/** A filled title as plain words, without markup. */
export function plainTitle(
  text: string,
  args: readonly string[],
  translator?: LiteralTranslator,
): string {
  return fillArgs(text, args, translator)
    .replace(/\\(.)|\*/g, '$1')
    .trim();
}

const KANJI = /[\u3400-\u9fff\u3005\u3006\u30f6]/;
const KATAKANA = /[\u30a0-\u30ff\uff66-\uff9f]/;
const HIRAGANA = /[\u3040-\u309f]/;
const CLOSING = /[、。，．！？!?）」』】〕〉》…‥ー・：；:;,.)\]\u2014\u2015\u30fc]/;
const OPENING = /[「『（【〔〈《(\[]/;
const LATIN = /[0-9A-Za-z０-９Ａ-Ｚａ-ｚ$＄]/;

/** Splits a Japanese text into words. */
interface WordSegmenter {
  segment(text: string): Iterable<{ segment: string }>;
}
let segmenter: WordSegmenter | undefined =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('ja', { granularity: 'word' })
    : undefined;

/** What the word list can't split: kanji or katakana in a row; a letter or number; any other sign. */
const RUN = /[ぁ-ゟァ-ヺー-ヿ㐀-鿿々]+|[0-9A-Za-z０-９Ａ-Ｚａ-ｚ]+|./gsu;
const SAME_SCRIPT = /^(?:[㐀-鿿々]+|[ァ-ヺー-ヿ]+)/;

/**
 * Uses a list of words, most frequent first, instead of the browser's own segmenter: Chrome on
 * Android ships without the Japanese dictionary and takes any row of hiragana for one word, so
 * its lines had far fewer places to break. The split with the most frequent words wins.
 */
export function useWords(list: string | undefined): void {
  if (!list) return;
  const cost = new Map(list.split(' ').map((word, rank) => [word, Math.log(rank + 20)]));
  const longest = Math.max(...[...cost.keys()].map((word) => word.length));
  const split = (run: string): string[] => {
    // best[i]: the cheapest split of the first i letters, and where its last word starts.
    const best: { cost: number; from: number }[] = [{ cost: 0, from: 0 }];
    const offer = (from: number, to: number, price: number) => {
      const total = best[from]!.cost + price;
      if (!best[to] || total < best[to].cost) best[to] = { cost: total, from };
    };
    for (let at = 0; at < run.length; at++) {
      if (!best[at]) continue;
      for (let to = at + 1; to <= Math.min(run.length, at + longest); to++) {
        const price = cost.get(run.slice(at, to));
        if (price !== undefined) offer(at, to, price);
      }
      const row = SAME_SCRIPT.exec(run.slice(at))?.[0].length ?? 0;
      if (row) offer(at, at + row, 9);
      else offer(at, at + 1, 14);
    }
    const words: string[] = [];
    for (let to = run.length; to > 0; to = best[to]!.from)
      words.unshift(run.slice(best[to]!.from, to));
    return words;
  };
  segmenter = {
    segment: (text) =>
      [...text.matchAll(RUN)].flatMap(([run]) => split(run).map((segment) => ({ segment }))),
  };
}

/** Marks a seam found beforehand; only between {@link withBreaks} and {@link phraseBreakAll}. */
const SEAM = '\ue000';
let seamsOf: Record<string, string> = {};

/** The seams of all texts (`breaks.ja.json`, made by tools/ja-breaks). */
export function useBreaks(table: Record<string, string> | undefined): void {
  seamsOf = table ?? {};
}

/** FNV-1a of a text, as in tools/ja-breaks: the key of its seams. */
function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * A text with its seams marked, when they were found beforehand with a full dictionary: each
 * letter of the code is the distance to the next seam (base 36, `~` for 35 more). A text
 * changed since then has none and is split by the rules below.
 */
export function withBreaks(text: string): string {
  const code = seamsOf[hashOf(text)];
  if (!code) return text;
  let out = '';
  let from = 0;
  let to = 0;
  for (const c of code) {
    to += c === '~' ? 35 : parseInt(c, 36);
    if (c === '~') continue;
    out += text.slice(from, to) + SEAM;
    from = to;
  }
  return out + text.slice(from);
}

/** Stands for an icon among the text. */
const ICON = '\ufffc';
const ZWSP = '\u200b';

/** Words that belong to the one after them: この|世代, 我が|一族. */
const ATTACHED = /^[「『（]?(この|その|あの|どの|ある|ここ|もう|こんな|そんな|どんな|我が|わが)$/;
/** Such a word left at the end of the phrase before: 私はこの|部屋. */
const TRAILING =
  /^(.*[はがをにでとものへ]|.*[^そどこあ](?=この)|.*[^こ](?=その))((?:この|その|あの|どの|こんな|そんな|どんな|我が|わが))$/;
/** First halves of set phrases and compound verbs in kana: それ|以上, 目の|前, やり|遂げた. */
const FIRST_HALF =
  /(それ|これ|目の|手の|(^|[^\u3040-\u309f])(やり|かき|のぞき|うろつき|ふり|つかみ|もぎ|ねじ|しがみ|よじ)|変わり|乗っ|させ)$/;
const SECOND_HALF =
  /^(以上|以外|以来|以降|前[のにでをは、]|当たり|ひら|届|遂|立て|込|回|果て|取|方[にはがをで])/;
/** Helper words that finish the phrase before them. */
const HELPER =
  /^(ある|あった|あろう|ない|なかった|いる|いた|いない|なる|なった|しまった)(だろう)?[。、！？」』）]/;
/** Kana words a long run of kana can break before. */
const KANA_WORD =
  /^(こと|もの|とき|ところ|ため|よう(?=[なにだで])|わけ|はず|いる|いた(?![だすっ])|いない|しまう|しまっ|くださ|ある|あっ|(?<![ァ-ヶー])でき|(?<=[にくとうもば])な[るっ]|(?<=ば)なら|(?<=ば)なり|はじめ|かつて|どん[など]|どう[しやも]|なぜ|なんと|くれ|おく|いく|くる|そう(?![とだな])|いう|わか|たくさん|まったく|かも|だろう|でしょう|でござ|あり|かまい|つもり|すべて|ずっと|ついに|ほか|まま|あいだ|あまり|いくら|いくつ|たしか|おそらく|すっかり|ますます|あらゆる|ついて|かどうか|という|ひとつ|ふたり|それ|これ|その|この|もっと|よい|よく|うえ|なか(?!っ)|まま|やって|ひそか|ふさわ|こっそり|そっと|はっきり|ほとんど|もたら|めったに|たちまち|いとこ|かなり|とりわけ|すでに|やはり|わずか|さまざま|さらに|きっと|もちろん|おぞまし|いつ[もか]|とどま|いっそう|いまだ|ひとり|あなた|どちら|どれほど|みな|みんな)/;

/** Helper verbs after て: 拝見させて|いただきたい, 知れ渡って|おります. */
const AFTER_TE_MORE =
  /^(いただ|頂|おり|おっ|くださ|下さ|ほし|もら|しま|いる|いた|いな|いっ|いく|いき|くれ|くる|きた|おく|おい|ある|あっ|みせ|みる|みた|やる|やっ|やろ)/;
/** The end of a て form, also with は or も: 上げては|いた. */
const TE_FORM = /[\u3040-\u309f\u3400-\u9fff][てで][はも]?$/;
/** The helper verbs that are clear by their first letters. */
const AFTER_TE =
  /^(いただ|いた[^だすっ]|いる|いな[いかけ]|おいて|おいた|おく|おり|おらず|くださ|くれ|しまう|しまっ|しまい|もらう|もらっ|もらえ|もらい|ほしい|みせ)/;

/** A noun with its particle, before a word written in kana: 村人たちは|ざわめいた. */
const NOUN_PARTICLE =
  /([\u3400-\u9fff々ァ-ヶー]|たち|ども|こと|もの|それ|これ|[るたいう](?=に$))(?:[はがをにでともへ]|から)$/;
/** Kana that starts a word of its own, not another particle, an ending or an auxiliary. */
const KANA_CONTENT =
  /^(?!は|も|の|が|を|に|へ|と|から|まで|など|だ|で|し[かたてな]|さ[えせれね]|す|たれ|こそ|ほど|より|な[いかくけらるっり]|[らりるれろっんばせぬねむめ]|や(?!が)|あ[るっり]|い[るたいう]|お[りい]|き[たて]|く[るれ])[ぁ-ん]{3}/;

/** Places inside a phrase that are seams by their letters alone, at the `|`. */
const SET_TURN =
  /(に\|(ついて|よって|とって|わたって|わたり|よれば|よると|かかわらず|すぎな|ちがいな)|[にと]\|(なって|なった|なっ|なりま)|[るたいな]\|(もので|ものと|ものを|ことに|ことが|ことを|ことは|ことで|ために|ための|ような|ように|ようで|ほうが|ときに|ときは)|ば\|(なりません|ならな))/;

/** Words that never end a line: この|実験, こんな|時. */
const STICKS = /(この|その|あの|どの|こんな|そんな|どんな|我が|わが)$/;

/** である is one word: もので|あった would tear it. */
const COPULA = /であ.?$/;

/**
 * Seams for a phrase that has none of the better ones and is still wide, at the `|`: before the
 * auxiliaries that end a sentence (なれなかった|だろう), after a clause (せずには|いられない) and
 * between the parts of a name (ヴラド・|ドラキュラ).
 */
const SOFT_TURN =
  /(かも\|しれ|[ただ]\|なら[）、]|[たるいなぬんう]\|(だろう|でしょう|らし[いくか]|かもしれ|のであ|のだ(?!が)|のです|のでは|ばかり|べき|はず|ほど|など|からで|からこ)|[^\u3040-\u309f、。]\|(である|であっ|であろ|であり|ではな|でしかな)|[^っん]なの\|(である|であっ|だろう|では)|う(と|とは|とも)\|し|[うくたるいど]と(は|も)?\|(い[うわっ]|思|し[てた])|ずに(は|も)?\|(?![はも])|ては\||(なければ|ければ|れば|なら|(?<!も)たら|だら)\|(?!な[いらかけ]|ず|ぬ|ん|ねば|[、。])|(だけ|ばかり)[でに](は|も)?\||[ァ-ヶー]{2}[・＝]\|[ァ-ヶー]{2}|^[「『（]?(もし|まだ|ただ|もう|また)\|)/;
/** What a phrase is not torn before, even at such a seam. */
const NOT_SOFT = /^([ぁぃぅぇぉっゃゅょゎんー]|[はがをにへもと](?![ぁ-ん]{2})|[、。！？])/;
/** The particle that ends a wide phrase's first half, before another word of the segmenter. */
const SOFT_PARTICLE =
  /([\u3400-\u9fff々ァ-ヶー][はがをにとものでへ]|[ぁ-ん](には|では|とは|にも|でも|への|との|から|まで|こそ|さえ|の|に|が|を|(?<!も)て))$/;
const SOFT_WORD =
  /^(?!(みつ|めさ|めか|えら|まし|まれ|つれ|たれ|たう|うち[^にはの]|じん|やりと|どな|さね|こし|ぞ|ぼ|わせ|た[かくいがり]|つか[ぬなず]|なく|の|は|が|を|に|へ|と|も|か|よ|ね|な[いくけかんのら]|だ|で|し[かま]|さ[えせれ]|す|たち|れ|ら|る|ん|い[るたいけな]|お[りいか]|ござ|ほ[どし]|き|く[るれくいかり]|け|ば|ま[でいすせ]|や[らす]|ぶ))[ぁ-ん]{2}/;

/** Width in full-width characters. */
const widthOf = (s: string) => [...s].reduce((n, c) => n + (c.charCodeAt(0) < 0x250 ? 0.5 : 1), 0);

/** Phrases wider than this are split where they can be. */
const LONG = 5;
/** Phrases wider than this are split even at a seam that is less good. */
const TOO_LONG = 6;

/**
 * Splits a phrase that would leave much of a phone's line empty at its best inner seam: the
 * wider the phrases, the more ragged the lines.
 */
function splitLong(phrase: string): string[] {
  const total = widthOf(phrase);
  // A short aside in brackets reads best in one piece.
  if (total <= (OPENING.test(phrase[0] ?? '') ? 11 : LONG) || !segmenter) return [phrase];
  const words = new Set<number>();
  let end = 0;
  for (const { segment } of segmenter.segment(phrase)) words.add((end += segment.length));
  // The last bit of a sentence should not stand alone on a line.
  const least = CLOSING.test(phrase.at(-1)!) && total < 7 ? 4 : 3;
  let best = -1;
  let bestScore = Infinity;
  let soft = -1;
  let softScore = Infinity;
  for (let at = 1; at < phrase.length; at++) {
    const before = phrase.slice(0, at);
    const after = phrase.slice(at);
    const left = widthOf(before);
    const right = total - left;
    const bracket = after[0] === '（' && left >= 2;
    if (!bracket && !(left >= 2 && right >= (KANJI.test(after[0]!) ? 3 : least))) continue;
    if (OPENING.test(before.at(-1)!) || STICKS.test(before) || CLOSING.test(after[0]!)) continue;
    const seam =
      bracket ||
      // Before a helper verb the segmenter's word ends don't matter: it reads は|いた as はい|た.
      (left >= 3 && TE_FORM.test(before) && AFTER_TE.test(after)) ||
      // Set turns after に and と, nouns like こと after a verb: 効果に|ついて, 隠れ蓑と|なって.
      (left >= 2 && SET_TURN.test(before + '|' + after)) ||
      // Two nouns, the second a common one of the game: 開始プレイヤー|マーカーは.
      (total >= 8 &&
        right >= 4 &&
        /[\u3400-\u9fffァ-ヶー]$/.test(before) &&
        !/[全各]$/.test(before) &&
        /^(トークン|カード|マーカー|プレイヤー|タイル|トラック|キューブ|スペース|プログラム)/.test(
          after,
        )) ||
      // を ends its phrase wherever it stands: 影響力を|もって.
      (before.endsWith('を') && !/^([はば]|も(?!って)|こそ|[^ぁ-んァ-ヶー一-龥々])/.test(after)) ||
      (words.has(at) &&
        ((KANA_WORD.test(after) &&
          !/[でか]$/.test(before) &&
          !(/^い[るたな]/.test(after) && !/[てでにがはも]$/.test(before))) ||
          (/[てで]$/.test(before) &&
            AFTER_TE_MORE.test(after) &&
            !COPULA.test(before + after.slice(0, 2))) ||
          (/[、。！？]\s*$/.test(before) && !/^\s/.test(after)) ||
          (NOUN_PARTICLE.test(before) &&
            KANA_CONTENT.test(after) &&
            !(before.endsWith('で') && /^[あい]/.test(after))) ||
          (/[はがをにともでてばのな]$/.test(before) &&
            (KANJI.test(after[0]!) || KATAKANA.test(after[0]!) || LATIN.test(after[0]!)))));
    const score = bracket ? -1 : Math.abs(left - right);
    if (seam && score < bestScore) {
      best = at;
      bestScore = score;
    }
    const softSeam =
      total > TOO_LONG &&
      right >= (CLOSING.test(phrase.at(-1)!) ? 4 : 3) &&
      (words.has(at) || /^(だろう|でしょう|しれ[なまぬ]|なら[）、])/.test(after)) &&
      !NOT_SOFT.test(after) &&
      !COPULA.test(before + after.slice(0, 2)) &&
      (SOFT_TURN.test(before + '|' + after) ||
        (SOFT_PARTICLE.test(before) && SOFT_WORD.test(after)));
    if (softSeam && score < softScore) {
      soft = at;
      softScore = score;
    }
  }
  if (best < 0) best = soft;
  if (best < 0) return [phrase];
  return [...splitLong(phrase.slice(0, best)), ...splitLong(phrase.slice(best))];
}

function phrasesOf(text: string): string[] {
  const phrases: string[] = [];
  let current = '';
  let openPending = false;
  let depth = 0;
  let shortAside = false;
  let at = 0;
  let previous = '';
  for (const { segment } of segmenter!.segment(text)) {
    const first = segment[0]!;
    const last = current.at(-1) ?? '';
    const startsContent =
      KANJI.test(first) ||
      KATAKANA.test(first) ||
      LATIN.test(first) ||
      OPENING.test(first) ||
      first === ICON;
    const afterPunct = /[、。，．！？!?…‥：；]/.test(last);
    const afterBracket = /[）」』】〕〉》)\]]/.test(last);
    const compound =
      (KANJI.test(last) && KANJI.test(first)) ||
      (KATAKANA.test(last) && (KATAKANA.test(first) || LATIN.test(first))) ||
      (LATIN.test(last) && (LATIN.test(first) || KANJI.test(first)));
    // A verb stem before another verb (魅了し|続ける, 押し|広げる) or an honorific お/ご
    // belongs to the word after it.
    const joined =
      (KANJI.test(first) &&
        /[\u3400-\u9fff][しりきみちびいえけげせねべめれじぎぢ]$/.test(current)) ||
      /^[おご]$/.test(previous);
    let breakHere = false;
    if (
      !current ||
      openPending ||
      joined ||
      last === ICON ||
      (depth > 0 && shortAside && OPENING.test(current))
    )
      breakHere = false;
    else if (/^\s+$/.test(segment) || CLOSING.test(first)) breakHere = false;
    else if (afterPunct) breakHere = true;
    else if (afterBracket) breakHere = startsContent;
    else if (startsContent && !compound) breakHere = HIRAGANA.test(last) || CLOSING.test(last);
    else if (
      HIRAGANA.test(first) &&
      !/^[をにがはへとでもののやかよねぞ]/.test(segment) &&
      current.length >= 12 &&
      /[をにがはへでもの]$/.test(current)
    )
      breakHere = true;
    if (breakHere) {
      phrases.push(current);
      current = '';
    }
    current += segment;
    previous = segment;
    openPending = OPENING.test(segment.at(-1) ?? '');
    at += segment.length;
    for (const c of segment) {
      if (OPENING.test(c)) {
        depth++;
        const inside = text.slice(at).search(/[）」』】〕〉》)\]]/);
        shortAside = inside >= 0 && widthOf(text.slice(at, at + inside)) <= 11;
      } else if (/[）」』】〕〉》)\]]/.test(c)) depth = Math.max(0, depth - 1);
    }
  }
  if (current) phrases.push(current);

  const merged: string[] = [];
  const loose = phrases.flatMap((phrase) => TRAILING.exec(phrase)?.slice(1) ?? [phrase]);
  for (const phrase of loose) {
    const before = merged.at(-1);
    const together =
      before !== undefined &&
      (STICKS.test(before) ||
        (widthOf(before) + widthOf(phrase) <= 13 &&
          (ATTACHED.test(before) || (FIRST_HALF.test(before) && SECOND_HALF.test(phrase)))) ||
        (widthOf(before) + widthOf(phrase) <= 16 &&
          HIRAGANA.test(before.at(-1)!) &&
          HELPER.test(phrase)));
    if (together) merged[merged.length - 1] = before + phrase;
    else merged.push(phrase);
  }
  return merged.flatMap(splitLong);
}

/**
 * Japanese text with a zero-width space between its phrases (文節), so that, with
 * `word-break: keep-all`, lines break at the seams of meaning rather than mid-word. Words come
 * from the browser's own segmenter; particles, endings and punctuation join the word before
 * them, an opening bracket the word after it. The pieces of a line (bold, italic, icons as
 * `null`) are read as one sentence, so a phrase may start or end where the style changes.
 * Text without Japanese comes back unchanged.
 */
export function phraseBreakAll(broken: readonly (string | null)[]): (string | null)[] {
  // Texts broken before (e.g. put together from several) are broken anew.
  const marked = broken.map((p) => p?.replaceAll(ZWSP, '') ?? null);
  const pieces = marked.map((p) => p?.replaceAll(SEAM, '') ?? null);
  const text = pieces.map((p) => p ?? ICON).join('');
  const known = marked.some((p) => p?.includes(SEAM));
  if ((!segmenter && !known) || !/[\u3040-\u30ff\u3400-\u9fff]/.test(text)) return [...pieces];
  const cuts = new Set<number>();
  let at = 0;
  const phrases = known
    ? marked
        .map((p) => p ?? ICON)
        .join('')
        .split(SEAM)
    : phrasesOf(text);
  for (const phrase of phrases) {
    // Whatever the browser's segmenter says: never right after an opening bracket.
    let cut = at;
    while (cut > 0 && OPENING.test(text[cut - 1]!)) cut--;
    if (cut) cuts.add(cut);
    at += phrase.length;
  }
  const out: (string | null)[] = [];
  let start = 0;
  for (const piece of pieces) {
    const length = piece === null ? 1 : piece.length;
    if (piece === null) {
      const before = out.at(-1);
      if (cuts.has(start) && typeof before === 'string') out[out.length - 1] = before + ZWSP;
      out.push(null);
    } else {
      let s = '';
      for (let i = 0; i < length; i++) s += (cuts.has(start + i) ? ZWSP : '') + piece[i];
      out.push(s);
    }
    start += length;
  }
  return out;
}

/** Opening brackets with the first letter after them, closing marks with the letter before. */
const HELD =
  /([「『（【〔〈《([]+(?:[^\u200b\p{L}\p{N}]{0,3}[\p{L}\p{N}])?[、。，．！？」』）】〕〉》…]*|[\p{L}\p{N}][、。，．！？」』）】〕〉》…]+)/u;

/** A run of text: on one line as a whole box (`phrase`), as part of its line (`head`), or free. */
export interface TextRun {
  text: string;
  hold: '' | 'phrase' | 'head';
}

/**
 * The runs of a {@link phraseBreakAll} piece. Safari breaks next to punctuation – after an
 * opening bracket, before a full stop –, even with
 * `keep-all` and a word joiner, so the markup must hold a mark to its letter: a short phrase
 * that starts with a bracket stays whole, of any other the bracket and the first letter.
 * `last`: nothing follows this piece on its line.
 */
export function bracketParts(piece: string, last: boolean): TextRun[] {
  const runs: TextRun[] = [];
  const free = (text: string) => {
    const before = runs.at(-1);
    if (!text) return;
    if (before && !before.hold) before.text += text;
    else runs.push({ text, hold: '' });
  };
  const phrases = piece.split(ZWSP);
  phrases.forEach((phrase, i) => {
    const seamAfter = i < phrases.length - 1;
    if (i > 0 && (seamAfter || last) && OPENING.test(phrase[0] ?? '') && widthOf(phrase) <= 11)
      runs.push({ text: phrase, hold: 'phrase' });
    else
      phrase.split(HELD).forEach((text, k) => {
        if (k % 2) runs.push({ text, hold: 'head' });
        else free(text);
      });
    if (seamAfter) free(ZWSP);
  });
  return runs;
}

/** A choice's text without the 。 that ends it (one inside, between two sentences, stays). */
export function withoutFullStop(text: string): string {
  return text.replace(/。(\**)\s*$/, '$1');
}

/** Splits closing marks off the start of a text: they belong to what stands before it. */
export function leadingMarks(text: string): [string, string] {
  const marks = /^[、。，．！？」』）】〕〉》…]+/.exec(text)?.[0] ?? '';
  return [marks, text.slice(marks.length)];
}

/** Splits the opening brackets off the end of a text: they belong to what follows it. */
export function trailingBrackets(text: string): [string, string] {
  const brackets = /[「『（【〔〈《([]+$/.exec(text)?.[0] ?? '';
  return [text.slice(0, text.length - brackets.length), brackets];
}

/** {@link phraseBreakAll} for one text. */
export function phraseBreak(text: string): string {
  return phraseBreakAll([withBreaks(text)])[0]!;
}
