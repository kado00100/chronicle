import { describe, expect, it } from 'vitest';
import { bracketParts, phraseBreak, phraseBreakAll, useBreaks, useWords, withoutFullStop } from './literals';

const seams = (text: string) => phraseBreak(text).split('\u200b');

describe('phraseBreak', () => {
  it('breaks between phrases, not inside words', () => {
    expect(seams('箱から知識を取り出す。')).toEqual(['箱から', '知識を', '取り出す。']);
  });

  it('keeps この and set phrases with the word they belong to', () => {
    expect(seams('私はこの部屋で待つ。')).toEqual(['私は', 'この部屋で', '待つ。']);
    expect(phraseBreak('それ以上の話はない。')).not.toContain('それ\u200b以上');
  });

  it('reads the pieces of a line as one sentence', () => {
    const [before, bold] = phraseBreakAll(['直ちに', '3VPを得る', '。']);
    expect(`${before}${bold}`).toContain('直ちに\u200b3VPを');
  });

  it('keeps an icon with the text after it', () => {
    expect(phraseBreakAll(['箱から', null, 'トークンを取り出す。'])).toEqual([
      '箱から\u200b',
      null,
      'トークンを\u200b取り出す。',
    ]);
  });

  it('keeps a letter with the name it numbers', () => {
    expect(phraseBreak('物語帳をプレイヤーAに渡す')).toContain('プレイヤーAに');
  });

  it('does not split a polite いただく from its verb', () => {
    expect(phraseBreak('どうかお許しいただきたい。')).not.toContain('お許し\u200bいただ');
  });

  it('splits a long phrase before its helper verb, but not である', () => {
    expect(seams('拝見させていただきたい')).toEqual(['拝見させて', 'いただきたい']);
    expect(phraseBreak('見事なものであった。')).not.toContain('で\u200bあった');
  });

  it('keeps a short bracketed name in one piece', () => {
    const text = phraseBreak('シナリオ箱から「いかがわしい取引」カードを取り出す。');
    expect(text).not.toContain('「\u200b');
    expect(bracketParts(text, true)).toEqual([
      { text: 'シナリオ箱から\u200b', hold: '' },
      { text: '「いかがわしい取引」', hold: 'phrase' },
      { text: '\u200bカードを\u200b取り出', hold: '' },
      { text: 'す。', hold: 'head' },
    ]);
  });

  it('holds an opening bracket to the first letter of a longer phrase', () => {
    expect(bracketParts('香った。\u200b「聞くところによれば、\u200bあなたは', false)).toEqual([
      { text: '香っ', hold: '' },
      { text: 'た。', hold: 'head' },
      { text: '\u200b', hold: '' },
      { text: '「聞', hold: 'head' },
      { text: 'くところによれ', hold: '' },
      { text: 'ば、', hold: 'head' },
      { text: '\u200bあなたは', hold: '' },
    ]);
  });

  it('breaks after a particle before a word in kana', () => {
    expect(seams('村人たちはざわめいた。')).toEqual(['村人たちは', 'ざわめいた。']);
  });

  it('breaks a long aside in brackets like any other text', () => {
    expect(seams('遂げると（その前の三人もまた同じであったが）、町は')[2]).toBe('三人もまた');
  });

  it('breaks before set turns, never inside a katakana word', () => {
    expect(seams('この件について、')).toEqual(['この件に', 'ついて、']);
    expect(phraseBreak('トランシルヴァニアの')).toBe('トランシルヴァニアの');
  });

  it('uses the seams found beforehand for a text it knows', () => {
    // The key is the FNV-1a hash of the text.
    let h = 0x811c9dc5;
    for (const c of 'あいうえお') h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
    useBreaks({ [(h >>> 0).toString(36)]: '21' });
    expect(seams('あいうえお')).toEqual(['あい', 'う', 'えお']);
    useBreaks(undefined);
  });

  it('drops only the full stop that ends a choice', () => {
    expect(withoutFullStop('加わろう。力を捧げる。')).toBe('加わろう。力を捧げる');
    expect(withoutFullStop('**儀式。**')).toBe('**儀式**');
    expect(withoutFullStop('「はい。」')).toBe('「はい。」');
  });

  it('never leaves この at the end of a line', () => {
    expect(phraseBreak('この実験カードを取り出します。')).not.toContain('この\u200b');
  });

  it('leaves other languages alone', () => {
    expect(phraseBreak('Turn to page 3.')).toBe('Turn to page 3.');
  });
});

describe('useWords', () => {
  it('breaks rows of hiragana with its own words, whatever the browser knows', () => {
    useWords('の は が た で ある ない だろう かも しれ もの まで ここ それ から あった');
    expect(seams('箱はここまでである。')).toEqual(['箱は', 'ここまでである。']);
    expect(seams('ヴラド・ドラキュラの箱')).toEqual(['ヴラド・', 'ドラキュラの', '箱']);
    expect(seams('箱が光ったのかもしれないが、')).toEqual([
      '箱が',
      '光ったの',
      'かも',
      'しれないが、',
    ]);
  });
});
