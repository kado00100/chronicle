import { describe, expect, it } from 'vitest';
import { normalizeAnswer } from './answer';

const aliases = { password: { 合図: 'signal' } };

describe('normalizeAnswer', () => {
  it('accepts a code word in capitals, full-width letters, quotes and with spaces', () => {
    const ways = ['signal', 'SIGNAL ', 'Ｓｉｇｎａｌ', '　signal　', '「signal」', 'signal。'];
    for (const typed of ways)
      expect(normalizeAnswer('password', typed)).toBe('signal');
  });

  it('accepts the translated form of a code word', () => {
    expect(normalizeAnswer('password', '合図 ', aliases)).toBe('signal');
  });

  it('leaves names as typed, apart from the spaces around them', () => {
    expect(normalizeAnswer('title', ' Ｄｒ．Moreau ', aliases)).toBe('Ｄｒ．Moreau');
  });
});
