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
 */
export interface Literals {
  exact?: Record<string, string>;
  regex?: [string, string][];
  sub?: Record<string, string>;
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
): string {
  const filled = text.replace(/\{(\d+)\}/g, (whole, n: string) => {
    const raw = args[Number(n)];
    if (raw === undefined) return '';
    const value = String(raw);
    const tagged = normalizeTags(value);
    const translated = translator?.translate(tagged);
    if (translated !== undefined) return translated;
    if (tagged !== value) return tagged;
    return escapeMarkup(value);
  });
  return translator ? filled.replace(JA_SPACE, '') : filled;
}
