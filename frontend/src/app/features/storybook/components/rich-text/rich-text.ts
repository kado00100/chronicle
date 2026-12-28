import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { parseMarkup } from '@chronicle/engine';

type Span = ReturnType<typeof parseMarkup>[number];
import { Library } from '../../../../core/services/library';
import { bracketParts, fillArgs, phraseBreakAll } from '../../../../core/services/literals';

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

  /**
   * What follows an icon without a seam (punctuation; in Japanese the rest of the phrase, as in
   * "{icon}トークンを") moves into the icon's span (`tail`), so it can't wrap away.
   */
  protected readonly spans = computed(() => {
    const translator = this.library.translator();
    let spans: (Span & { tail?: Extract<Span, { t: 'text' }> })[] = parseMarkup(
      fillArgs(this.text(), this.args() ?? [], translator),
    );
    if (translator) {
      const pieces = phraseBreakAll(
        spans.map((s) => (s.t === 'text' ? s.text : s.t === 'newline' ? '\n' : null)),
      );
      spans = spans.map((s, i) => (s.t === 'text' ? { ...s, text: pieces[i]! } : s));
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

  /** The text of a span in runs; those with `keep` stay on one line. */
  protected parts(index: number, text: string): { text: string; keep: boolean }[] {
    if (!this.library.translator()) return [{ text, keep: false }];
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
