import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AppUpdate } from '../../../../core/services/app-update';
import { AudioPlayer } from '../../../../core/services/audio';
import { SCENARIOS } from '../../../../core/services/content';
import { Game, NOT_RESUMED } from '../../../../core/services/game';
import { SavedGames } from '../../../../core/services/saved-games';
import { ROUNDS, roundPosition } from '../../../../core/utils/rounds';
import type { SaveSummary } from '../../../../core/utils/save-migration';
import { Autofocus } from '../../../../shared/directives/autofocus/autofocus';
import { Modal } from '../../../../shared/components/modal/modal';
import { RoundBar } from '../../../../shared/components/round-bar/round-bar';
import { formatDuration } from '../../../../shared/utils/duration';

const lastPlayed = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Where a saved game stands, without giving the story away. */
function standing(save: SaveSummary): string {
  if (save.status === 'changed') return `続けられません：${NOT_RESUMED.changed}`;
  if (save.status === 'newer') return NOT_RESUMED.newer;
  if (save.finished) return '終了';
  if (save.roundsDone >= ROUNDS) return '最終得点計算';
  const { generation, round } = roundPosition(save.roundsDone + 1);
  return `第${'一二三'[generation - 1] ?? generation}世代 ラウンド${round}`;
}

/** The games saved on this device: tap one to continue it, or delete it. */
@Component({
  selector: 'cr-saved-games',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Autofocus, Modal, NgTemplateOutlet, RoundBar, RouterLink],
  templateUrl: './saved-games.html',
  styleUrl: './saved-games.css',
})
export class SavedGamesPage {
  private readonly savedGames = inject(SavedGames);
  private readonly game = inject(Game);
  private readonly router = inject(Router);
  private readonly audio = inject(AudioPlayer);
  private readonly appUpdate = inject(AppUpdate);

  private readonly saves = resource({ loader: () => this.savedGames.list() });
  protected readonly loaded = computed(() => this.saves.hasValue());
  protected readonly items = computed(() =>
    (this.saves.value() ?? []).map((save) => ({
      ...save,
      title: SCENARIOS.find((s) => s.id === save.scenario)?.titleJa ?? save.scenario,
      standing: standing(save),
      /** Under way: the round bar says where it stands, so the text is for screen readers. */
      underWay: save.status === 'ok' && !save.finished && save.roundsDone < ROUNDS,
      /** For the round bar: a finished game shows all rounds played. */
      roundsShown: save.finished ? ROUNDS : save.roundsDone,
      lastPlayed: lastPlayed.format(save.savedAt),
      played: formatDuration(save.playTime),
    })),
  );
  /** The saved game whose deletion waits for confirmation. */
  protected readonly toDelete = signal<SaveSummary | undefined>(undefined);

  protected async open(id: string): Promise<void> {
    this.audio.effect('welcome');
    if ((await this.game.resume(id)) === 'resumed') await this.router.navigate(['/play']);
    else this.saves.reload();
  }

  protected async remove(): Promise<void> {
    const save = this.toDelete();
    this.toDelete.set(undefined);
    if (!save) return;
    await this.savedGames.remove(save.id);
    this.saves.reload();
  }

  /** A newer version saved the game: fetch it and switch to it. */
  protected async update(): Promise<void> {
    await this.appUpdate.check();
    await this.appUpdate.reload();
  }
}
