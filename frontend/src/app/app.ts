import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AppErrors } from './core/services/app-errors';
import { AppUpdate } from './core/services/app-update';
import { AudioPlayer } from './core/services/audio';
import { bugReportUrl } from './core/utils/bug-report';
import { VERSION } from './version';
import { Game } from './core/services/game';
import { Library } from './core/services/library';
import { Settings } from './core/services/settings';

/** Images the styles use everywhere, by CSS variable. */
const THEME_IMAGES = {
  '--paper-image': 'popup-panels/weathered-paper',
  '--frame-image': 'general/mfw-borders/mfw-border-gold',
  '--button-image': 'general/buttons/blank-button-brown',
  '--button-selected-image': 'general/blank-button-brown-highlight',
  '--button-cancel-image': 'general/buttons/button-red',
  '--button-confirm-image': 'general/buttons/blank-button-green',
  '--checkbox-image': 'scoring-and-tie-breaker/checkbox',
  '--bullet-image': 'popup-panels/brass-stud',
  '--checkmark-image': 'scoring-and-tie-breaker/checkmark',
  '--bracket-left-image': 'general/brackets/bracket-left',
  '--bracket-right-image': 'general/brackets/bracket-right',
};

/**
 * Chrome only draws an image from these variables on elements created later (a dialog's
 * buttons and frame) if an element already used it when the variable was set; otherwise those
 * elements stay plain until their style changes. An invisible element in the shell uses them
 * all, so it doesn't matter which page was opened first.
 */
const THEME_IMAGE_LIST = Object.keys(THEME_IMAGES)
  .map((name) => `var(${name})`)
  .join(', ');

const TITLE_PICTURES = [
  'main-menu/sky-dome',
  'main-menu/mountain',
  'main-menu/village',
  'main-menu/myfathersworklogofinal',
  'general/main-border',
  'general/vignette',
];

/** The storybook's backdrop per scenario, as in the original (ViewGenerationEnding). */
const STORYBOOK_ILLUSTRATIONS: Record<string, string> = {
  'cost-of-disease': 'generation-ending/bgs/b-illustration1-oj-v004',
  'fear-of-the-unknown': 'generation-ending/bgs/b-illustration2-oj-v004',
  'a-time-of-war': 'generation-ending/bgs/b-illustration3-oj-v004',
};
const DIM = 'linear-gradient(rgb(0 0 0 / 0.45), rgb(0 0 0 / 0.6))';

@Component({
  selector: 'cr-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterOutlet],
  host: {
    '(document:pointerdown)': 'startMusic()',
    '(document:keydown)': 'startMusic()',
    '(document:click)': 'clickSound($event)',
  },
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  /** Credits and links on the menu pages; the storybook keeps the screen for the story. */
  protected readonly showFooter = computed(() =>
    ['/', '/about', '/endings', '/help', '/whats-new'].includes(this.url().split(/[?#]/)[0]!),
  );
  protected readonly version = VERSION;
  protected readonly themeImages = THEME_IMAGE_LIST;
  protected bugReport(error?: string): string {
    return bugReportUrl({ error, where: location.pathname });
  }
  protected readonly errors = inject(AppErrors);
  private readonly library = inject(Library);
  private readonly audio = inject(AudioPlayer);
  protected readonly update = inject(AppUpdate);
  private readonly settings = inject(Settings);
  private readonly router = inject(Router);

  protected readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: '/' },
  );
  private readonly game = inject(Game);
  /**
   * Scoring has its own (purple) background in the original, and the storybook shows the
   * scenario's illustration, darkened so it stays behind the page.
   */
  private readonly backdrop = computed(() => {
    const page = this.url().split(/[?#]/)[0];
    const art = STORYBOOK_ILLUSTRATIONS[this.game.scenarioId()];
    const illustration = page === '/play' && art ? this.library.ui(art) : undefined;
    if (illustration) return `${DIM}, url("${illustration}")`;
    const src = this.library.ui(page === '/score' ? 'general/main-bg-scoring' : 'general/main-bg');
    return src ? `url("${src}")` : 'none';
  });
  private musicStarted = false;
  /** Decoded title-screen pictures, kept so the browser does not drop them. */
  private readonly keep: HTMLImageElement[] = [];

  /** The address without its query: changes only when another screen opens. */
  private readonly path = computed(() => this.url().split(/[?#]/)[0]);

  constructor() {
    // Every screen starts at its top. The browser must not restore old positions by itself: it
    // would do so whenever a dialog closes and takes its history entry away (see ModalStack),
    // and drop the player into the middle of a new page.
    history.scrollRestoration = 'manual';
    effect(() => {
      this.path();
      window.scrollTo(0, 0);
    });
    void this.library.load().then(() => {
      this.audio.preload('click');
      // The title screen's pictures, loaded and decoded once: returning to the menu then
      // shows it at once instead of building it up piece by piece.
      for (const key of TITLE_PICTURES) {
        const src = this.library.ui(key);
        if (!src) continue;
        const img = new Image();
        img.src = src;
        void img.decode().catch(() => undefined);
        this.keep.push(img);
      }
    });
    // Light or dark paper; "Automatic" follows the system, also when it changes (styles.css).
    const systemDark = matchMedia('(prefers-color-scheme: dark)');
    const prefersDark = signal(systemDark.matches);
    systemDark.addEventListener('change', (e) => prefersDark.set(e.matches));
    effect(() => {
      const theme = this.settings.theme();
      const dark = theme === 'dark' || (theme === 'auto' && prefersDark());
      document.documentElement.dataset['theme'] = dark ? 'dark' : 'light';
    });
    const root = document.documentElement.style;
    const url = (src: string | undefined) => (src ? `url("${src}")` : 'none');
    effect(() => root.setProperty('--backdrop-image', this.backdrop()));
    effect(() => {
      // The original's paper, gold frame and buttons (see styles.css and the modal). Fetched
      // right away: otherwise the first dialog opens plain and its frame appears a moment later.
      for (const [name, key] of Object.entries(THEME_IMAGES)) {
        const src = this.library.ui(key);
        root.setProperty(name, url(src));
        if (src) new Image().src = src;
      }
    });
  }

  /** Like the original, every button and story link clicks. */
  protected clickSound(event: Event): void {
    const target = (event.target as Element | null)?.closest(
      'button, a, [role="tab"], input[type="radio"], input[type="checkbox"]',
    );
    if (target && !(target as HTMLButtonElement).disabled) this.audio.effect('click');
  }

  /** Browsers only allow sound after a user gesture: start the title music on the first one. */
  protected startMusic(): void {
    if (this.musicStarted) return;
    this.musicStarted = true;
    if (!this.url().startsWith('/play')) this.audio.playMusic();
  }
}
