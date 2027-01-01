import { computed, effect, inject, Injectable, signal } from '@angular/core';
import {
  resolveEntry,
  type AssetManifest,
  type GeneratedVoices,
  type ReadingMode,
  type UiText,
} from '@chronicle/engine';
import { Settings } from './settings';
import { LiteralTranslator, type Literals, useBreaks, useWords } from './literals';

const BASE = 'content';

/** The narrator that reads the Japanese text with the device's own speech (no recordings). */
export const JA_DEVICE_VOICE = 'ja-device';
const JA_DEVICE_AVAILABLE = typeof window !== 'undefined' && 'speechSynthesis' in window;

/**
 * The original app's voices, named by its screen texts. They only read the original English
 * text; with another version or language the generated `standIn` takes over.
 */
const ORIGINAL_VOICES = [
  {
    value: 'female',
    key: 'UI/VoiceTrack/Viewarea/Prompt/Female/Lable',
    fallback: 'Feminine',
    standIn: 'emma',
  },
  {
    value: 'male',
    key: 'UI/VoiceTrack/Viewarea/Prompt/Male/Lable',
    fallback: 'Masculine',
    standIn: 'george',
  },
];

/**
 * Content shared by all scenarios: the original app's screen texts and the asset manifest
 * (icons, pictures, UI art, audio). Loaded once at start-up.
 */
@Injectable({ providedIn: 'root' })
export class Library {
  private readonly settings = inject(Settings);
  readonly texts = signal<UiText>({});
  /** Display-time translations of the English words written into the scenarios (literals.<lang>.json). */
  readonly literals = signal<Literals | undefined>(undefined);
  /** {@link literals} prepared for use; undefined in English. */
  readonly translator = computed(() => {
    const table = this.literals();
    return table ? new LiteralTranslator(table) : undefined;
  });
  readonly assets = signal<AssetManifest | undefined>(undefined);
  private readonly generated = signal<GeneratedVoices>({ voices: {}, clips: {} });
  private loading?: Promise<void>;

  constructor() {
    // The screen texts follow the chosen language (after the first load).
    effect(() => {
      const language = this.settings.language();
      if (this.loading) void this.loading.then(() => this.loadLanguage(language));
    });
    // An original narrator chosen while the text is not the original: its stand-in reads instead.
    effect(() => {
      const voice = this.settings.voice();
      const original = ORIGINAL_VOICES.find((v) => v.value === voice);
      const voices = this.generated().voices;
      if (original && !this.originalText() && Object.keys(voices).length)
        this.settings.voice.set(
          original.standIn in voices ? original.standIn : Object.keys(voices)[0]!,
        );
    });
  }

  /**
   * True while the original recordings can be chosen: the original version, in English or in
   * Japanese (the Japanese text is a translation of the original, so the English voice still
   * follows it).
   */
  private readonly originalText = computed(
    () =>
      ['en', 'ja'].includes(this.settings.language()) && this.settings.readingMode() === 'full',
  );

  /** Every voice: the original recordings, then the generated voices. */
  readonly allVoices = computed(() => [
    ...ORIGINAL_VOICES.map((v) => ({
      value: v.value,
      label: `${this.text(v.key, v.fallback)}（オリジナル・英語）`,
      original: true,
    })),
    ...Object.entries(this.generated().voices).map(([value, name]) => ({
      value,
      label: `${name}（合成音声・英語）`,
      original: false,
    })),
  ]);

  /**
   * Voice choices: the original recordings only with the original text; in Japanese, also the
   * device's own Japanese voice, which reads every story page (`ja-device`).
   */
  readonly voices = computed(() => [
    ...(this.settings.language() === 'ja' && JA_DEVICE_AVAILABLE
      ? [{ value: JA_DEVICE_VOICE, label: '日本語（端末の読み上げ）', original: false }]
      : []),
    ...this.allVoices().filter((v) => this.originalText() || !v.original),
  ]);

  /** Scenario id → its introduction's passage (voice test page). */
  readonly intros = computed(() => this.generated().intros ?? {});

  load(): Promise<void> {
    this.loading ??= (async () => {
      const [texts, assets, generated] = await Promise.all([
        fetch(`${BASE}/ui.en.json`).then((r) => (r.ok ? (r.json() as Promise<UiText>) : {})),
        fetch(`${BASE}/assets/manifest.json`).then((r) =>
          r.ok ? (r.json() as Promise<AssetManifest>) : undefined,
        ),
        fetch(`${BASE}/assets/voices.json`).then((r) =>
          r.ok ? (r.json() as Promise<GeneratedVoices>) : undefined,
        ),
      ]);
      this.englishTexts = texts;
      this.texts.set(texts);
      this.assets.set(assets);
      await this.loadLanguage(this.settings.language());
      if (generated) this.generated.set(generated);
    })();
    return this.loading;
  }

  /** Screen texts and literal translations in the chosen language; English where missing. */
  private async loadLanguage(language: string): Promise<void> {
    if (language === 'en') {
      this.literals.set(undefined);
      this.texts.set(this.englishTexts);
      return;
    }
    const [texts, literals] = await Promise.all([
      fetch(`${BASE}/ui.${language}.json`).then((r) => (r.ok ? (r.json() as Promise<UiText>) : {})),
      fetch(`${BASE}/literals.${language}.json`).then((r) =>
        r.ok ? (r.json() as Promise<Literals>) : undefined,
      ),
    ]);
    if (this.settings.language() !== language) return;
    useWords(literals?.words);
    useBreaks(literals?.breaks);
    this.texts.set({ ...this.englishTexts, ...texts });
    this.literals.set(literals);
  }
  private englishTexts: UiText = {};

  /**
   * A screen text by key; `fallback` while texts load or if the key is missing. Texts with
   * variants follow the reading mode.
   */
  text(key: string, fallback = ''): string {
    const v = this.texts()[key];
    if (typeof v === 'string') return v;
    return v && !Array.isArray(v) ? resolveEntry(v, this.settings.readingMode()) : fallback;
  }

  list(key: string): string[] {
    const v = this.texts()[key];
    return Array.isArray(v) ? v : [];
  }

  private url(path: string | undefined): string | undefined {
    return path ? `${BASE}/assets/${path}` : undefined;
  }

  /** An icon by name; the original's texts aren't consistent about case (`storybook`). */
  icon(name: string): string | undefined {
    const icons = this.assets()?.icons;
    if (!icons) return undefined;
    const key = name in icons ? name : this.iconKeys().get(name.toLowerCase());
    return this.url(key ? icons[key] : undefined);
  }

  private readonly iconKeys = computed(
    () => new Map(Object.keys(this.assets()?.icons ?? {}).map((k) => [k.toLowerCase(), k])),
  );

  setupImage(name: string): string | undefined {
    return this.url(this.assets()?.setup[name]);
  }

  /** UI art by its key in the manifest, e.g. `general/main-bg`. */
  ui(key: string): string | undefined {
    return this.url(this.assets()?.ui[key]);
  }

  music(scenario?: string): string | undefined {
    const m = this.assets()?.music;
    return this.url((scenario && m?.scenario[scenario]) || m?.title);
  }

  endingMusic(): string | undefined {
    return this.url(this.assets()?.music.ending);
  }

  effect(name: string): string | undefined {
    return this.url(this.assets()?.effects[name]);
  }

  /**
   * A passage's voice-over in `mode`: `full` unless the page shows easy or short text. The
   * original recordings only read the full text.
   */
  voiceOver(passage: string, voice: string, mode: ReadingMode): string | undefined {
    const generated = this.generated().clips[passage]?.[voice]?.[mode];
    const original =
      mode === 'full' && (voice === 'male' || voice === 'female')
        ? this.assets()?.voiceOver[passage]?.[voice]
        : undefined;
    return this.url(generated ?? original);
  }
}
