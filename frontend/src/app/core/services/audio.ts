import { effect, inject, Injectable } from '@angular/core';
import type { ReadingMode } from '@chronicle/engine';
import { Library } from './library';
import { Settings } from './settings';

/**
 * Music, sound effects and voice-over. Browsers only allow sound after a user gesture: music
 * and voice-over blocked that way (after a reload) start with the first tap or key press,
 * other failures to play are ignored. Nothing sounds while the app is closed or in the
 * background: music and voice-over wait there and go on when it is back.
 */
@Injectable({ providedIn: 'root' })
export class AudioPlayer {
  private readonly library = inject(Library);
  private readonly settings = inject(Settings);

  private music?: HTMLAudioElement;
  private musicSrc?: string;
  private voice?: HTMLAudioElement;
  /** Loaded effects, so short sounds like the click play without delay. */
  private readonly effects = new Map<string, HTMLAudioElement>();
  /** Effects still playing, so muting or the effects slider reaches them too. */
  private readonly playing = new Set<HTMLAudioElement>();

  /** Music and voice-over that were cut off when the app went to the background. */
  private readonly waiting = new Set<HTMLAudioElement>();

  constructor() {
    if (typeof document !== 'undefined') {
      const onVisibility = () => (document.hidden ? this.sleep() : this.wake());
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', () => this.sleep());
      window.addEventListener('pageshow', () => !document.hidden && this.wake());
    }
    effect(() => {
      const volume = this.settings.music();
      const muted = this.settings.muted();
      if (this.music) Object.assign(this.music, { volume, muted });
    });
    effect(() => {
      const volume = this.settings.effects();
      const muted = this.settings.muted();
      for (const a of this.playing) Object.assign(a, { volume, muted });
    });
    effect(() => {
      const volume = this.settings.voiceOver();
      const muted = this.settings.muted();
      if (this.voice) Object.assign(this.voice, { volume, muted });
      // The device's speech can't change volume mid-sentence: muting or silencing stops it.
      if ((muted || volume === 0) && this.speaking) this.stopSpeech();
    });
    // iOS only lets a page speak after it has spoken during a tap: an empty utterance on the
    // first tap unlocks it for the rest of the visit.
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const unlock = () => {
        for (const type of ['pointerdown', 'keydown'] as const)
          document.removeEventListener(type, unlock, true);
        try {
          const u = new SpeechSynthesisUtterance('');
          u.volume = 0;
          speechSynthesis.speak(u);
        } catch {
          // No speech on this device: the voice simply isn't offered.
        }
      };
      for (const type of ['pointerdown', 'keydown'] as const)
        document.addEventListener(type, unlock, { capture: true });
    }
  }

  private sleep(): void {
    for (const a of [this.music, this.voice]) {
      if (!a || a.paused) continue;
      a.pause();
      this.waiting.add(a);
    }
    // Effects are over in a moment: they don't come back later.
    for (const a of this.playing) a.pause();
    this.playing.clear();
    if (this.speaking) {
      this.speechRun++;
      speechSynthesis.cancel();
    }
  }

  private wake(): void {
    const waiting = [...this.waiting];
    this.waiting.clear();
    for (const a of waiting) {
      // Meanwhile replaced or stopped: stays quiet.
      const wanted = () => this.music === a || this.voice === a;
      if (wanted()) this.start(a, wanted);
    }
    if (this.speaking && !speechSynthesis.speaking) this.say();
  }

  private speaking = false;
  /** The sentences still to read aloud, the one being read first. */
  private sentences: string[] = [];
  /** Counts the runs of `say`, so events of a cancelled one are ignored. */
  private speechRun = 0;

  /** True where the device can read Japanese aloud (the `ja-device` narrator). */
  static canSpeak(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  /**
   * Reads `text` aloud with the device's Japanese voice (the `ja-device` narrator); stops any
   * voice-over still playing.
   */
  speak(text: string): void {
    this.stopVoice();
    const volume = this.settings.voiceOver();
    if (!AudioPlayer.canSpeak() || !text.trim() || volume === 0 || this.settings.muted()) return;
    // Long texts are read sentence by sentence: some devices stop a single long utterance.
    this.sentences = text.match(/[^。！？!?\n]+[。！？!?]*|\n/g)?.filter((t) => t.trim()) ?? [text];
    this.speaking = true;
    if (!document.hidden) this.say();
  }

  /** Reads the sentences that are left, from the start of the first one. */
  private say(): void {
    const run = ++this.speechRun;
    const voices = speechSynthesis
      .getVoices()
      .filter((v) => v.lang.replace('_', '-').startsWith('ja'));
    const voice = voices.find((v) => v.localService) ?? voices[0];
    for (const sentence of this.sentences) {
      const u = new SpeechSynthesisUtterance(sentence);
      u.lang = 'ja-JP';
      u.volume = this.settings.voiceOver();
      u.rate = 1;
      if (voice) u.voice = voice;
      u.onend = () => {
        if (run !== this.speechRun) return;
        this.sentences = this.sentences.slice(1);
        if (!this.sentences.length) this.speaking = false;
      };
      speechSynthesis.speak(u);
    }
  }

  private stopSpeech(): void {
    this.speechRun++;
    if (AudioPlayer.canSpeak()) speechSynthesis.cancel();
    this.sentences = [];
    this.speaking = false;
  }

  /** Loops the music of a scenario (or the title music); keeps playing if it's already on. */
  playMusic(scenario?: string): void {
    this.loop(this.library.music(scenario));
  }

  /** The original switches to its own music once an ending is reached. */
  playEndingMusic(): void {
    this.loop(this.library.endingMusic());
  }

  private loop(src: string | undefined): void {
    if (!src || src === this.musicSrc) return;
    this.music?.pause();
    this.musicSrc = src;
    this.music = new Audio(src);
    this.music.loop = true;
    this.music.volume = this.settings.music();
    this.music.muted = this.settings.muted();
    const music = this.music;
    this.start(music, () => this.music === music);
  }

  stopMusic(): void {
    this.music?.pause();
    this.music = undefined;
    this.musicSrc = undefined;
  }

  /** Loads effects ahead of time (the click should never lag). */
  preload(...names: string[]): void {
    for (const name of names) {
      const src = this.library.effect(name);
      if (src && !this.effects.has(src)) {
        const a = new Audio(src);
        a.preload = 'auto';
        this.effects.set(src, a);
      }
    }
  }

  effect(name: string): void {
    const src = this.library.effect(name);
    if (!src || this.settings.effects() === 0 || this.settings.muted() || document.hidden) return;
    let loaded = this.effects.get(src);
    if (!loaded) {
      loaded = new Audio(src);
      loaded.preload = 'auto';
      this.effects.set(src, loaded);
    }
    // A copy, so quick repeated clicks overlap instead of cutting each other off.
    const a = loaded.cloneNode() as HTMLAudioElement;
    a.volume = this.settings.effects();
    this.playing.add(a);
    a.addEventListener('ended', () => this.playing.delete(a), { once: true });
    void a.play().catch(() => this.playing.delete(a));
  }

  /**
   * Voice-over of a passage in the chosen voice, reading the text in `mode`; stops any
   * voice-over still playing.
   */
  playVoice(passage: string, mode: ReadingMode): void {
    this.stopVoice();
    const src = this.library.voiceOver(passage, this.settings.voice(), mode);
    if (!src || this.settings.voiceOver() === 0) return;
    this.voice = new Audio(src);
    this.voice.volume = this.settings.voiceOver();
    this.voice.muted = this.settings.muted();
    const voice = this.voice;
    this.start(voice, () => this.voice === voice);
  }

  /** Plays `a`; if the browser waits for a gesture, on the first one while `wanted` holds. */
  private start(a: HTMLAudioElement, wanted: () => boolean): void {
    if (document.hidden) {
      this.waiting.add(a);
      return;
    }
    a.play().catch((e: unknown) => {
      if ((e as Error).name !== 'NotAllowedError') return;
      const retry = () => {
        for (const type of ['pointerdown', 'keydown'] as const)
          document.removeEventListener(type, retry, true);
        // After the gesture's own handlers: a tap that opens another page replaces the sound.
        setTimeout(() => wanted() && void a.play().catch(() => undefined));
      };
      for (const type of ['pointerdown', 'keydown'] as const)
        document.addEventListener(type, retry, { capture: true });
    });
  }

  stopVoice(): void {
    this.voice?.pause();
    this.voice = undefined;
    if (this.speaking) this.stopSpeech();
  }
}
