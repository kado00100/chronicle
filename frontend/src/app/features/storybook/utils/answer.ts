/** Prompts whose answer the story compares with a word printed on a component. */
const CODE_WORDS: ReadonlySet<string> = new Set(['password']);

/** Translated ways to write such an answer (`answers` in `literals.<lang>.json`). */
export type AnswerAliases = Record<string, Record<string, string>>;

/**
 * A typed answer as the story expects it. Every text loses the spaces around it (phone keyboards
 * add one after a suggested word). A code word also matches in capitals, in full-width letters
 * and in the translated forms of `aliases`; any other text stays as typed.
 */
export function normalizeAnswer(variable: string, value: string, aliases?: AnswerAliases): string {
  const typed = value.trim();
  if (!CODE_WORDS.has(variable)) return typed;
  const word = typed
    .normalize('NFKC')
    .replace(/^[\s「『"'“”]+|[\s」』"'“”。.!！]+$/g, '')
    .toLowerCase();
  return aliases?.[variable]?.[word] ?? word;
}
