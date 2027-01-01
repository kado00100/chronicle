import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { parseMarkup } from '@chronicle/engine';

type Span = ReturnType<typeof parseMarkup>[number];
import { Library } from '../../../../core/services/library';
import {
  bracketParts,
  fillArgs,
  withBreaks,
  leadingMarks,
  phraseBreakAll,
  type TextRun,
  trailingBrackets,
  withoutFullStop,
} from '../../../../core/services/literals';

type TextSpan = Extract<Span, { t: 'text' }>;

/** The last letter of a text and the closing marks after it, which are styled differently. */
interface Trail {
  letter: string;
  marks: TextSpan;
}

/** Renders string-table markup: **bold**, *italic*, {icon:NAME}, {0} placeholders. */
@Component({
  selector: 'cr-rich-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.ja]': '!!library.translator()' },
  templateUrl: './rich-text.html',
  styleUrl: './rich-text.css',
})
export class RichText {
  protected readonly library = inject(Library);
  readonly text = input.required<string>();
  readonly args = input<string[]>([]);
  /** A choice or button: shown without the Japanese full stop at its end. */
  readonly choice = input(false, { transform: booleanAttribute });

  /**
   * What follows an icon without a seam (punctuation; in Japanese the rest of the phrase, as in
   * "{icon}トークンを") moves into the icon's span (`tail`), so it can't wrap away. In the same
   * way an opening bracket before an icon or before bold text moves into that span (`lead`),
   * with the start of the bold text (`head`), and closing marks after bold text move to its
   * last letter (`trail`).
   */
  protected readonly spans = computed(() => {
    const translator = this.library.translator();
    const filled = translator
      ? fillArgs(withBreaks(this.text()), this.args() ?? [], translator, withBreaks)
      : fillArgs(this.text(), this.args() ?? []);
    let spans: (Span & { tail?: TextSpan; lead?: TextSpan; head?: string; trail?: Trail })[] =
      parseMarkup(this.choice() ? withoutFullStop(filled) : filled);
    if (translator) {
      const pieces = phraseBreakAll(
        spans.map((s) => (s.t === 'text' ? s.text : s.t === 'newline' ? '\n' : null)),
      );
      spans = spans.map((s, i) => (s.t === 'text' ? { ...s, text: pieces[i]! } : s));
      spans.forEach((span, i) => {
        const next = spans[i + 1];
        if (span.t !== 'text' || next?.t !== 'text') return;
        const [marks, rest] = leadingMarks(next.text);
        const letter = [...span.text].at(-1);
        if (!marks || !letter || letter === '\u200b') return;
        const trail = { letter, marks: { ...next, text: marks } };
        spans[i] = { ...span, text: span.text.slice(0, -letter.length), trail };
        spans[i + 1] = { ...next, text: rest };
      });
      spans.forEach((span, i) => {
        const next = spans[i + 1];
        if (span.t !== 'text' || !next || next.t === 'newline') return;
        const [text, brackets] = trailingBrackets(span.text);
        if (!brackets) return;
        const lead: TextSpan = { t: 'text', text: brackets, bold: span.bold, italic: span.italic };
        spans[i] = { ...span, text };
        if (next.t === 'icon') spans[i + 1] = { ...next, lead };
        else {
          const head = /^[^\u200b\s]{1,6}/.exec(next.text)?.[0] ?? '';
          spans[i + 1] = { ...next, lead, head, text: next.text.slice(head.length) };
        }
      });
    }
    return spans.map((span, i) => {
      const next = spans[i + 1];
      if (span.t !== 'icon' || next?.t !== 'text') return span;
      const tail =
        (translator && /^(?:[^\u200b\s]{1,8}(?=\u200b|$)|[ァ-ヴー]{1,6})/.exec(next.text)?.[0]) ??
        /^[.,;:!?)\]…。、！？）」』：]+/.exec(next.text)?.[0];
      if (!tail) return span;
      spans[i + 1] = { ...next, text: next.text.slice(tail.length) };
      return { ...span, tail: { ...next, text: tail } };
    });
  });

  /** The text of a span in runs; those with `hold` stay on one line. */
  protected parts(index: number, text: string): TextRun[] {
    if (!this.library.translator()) return [{ text, hold: '' }];
    const next = this.spans()[index + 1];
    return bracketParts(text, !next || next.t === 'newline');
  }

  protected iconLabel(name: string): string {
    return name
      .replace(/^S\d_/, '')
      .replace(/_?Icon$/i, '')
      .replace(/_/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2');
  }
}
