import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';
import { AudioPlayer } from '../../../../core/services/audio';
import { Install } from '../../../../core/services/install';
import { Library } from '../../../../core/services/library';
import { RichText } from '../../../storybook/components/rich-text/rich-text';
import { RoundBar } from '../../../../shared/components/round-bar/round-bar';
import { Tabs } from '../../../../shared/components/tabs/tabs';

/** What a topic shows beside its text: the thing on screen it is about. */
type Picture =
  'app' | 'panel' | 'rounds' | 'hand' | 'book' | 'undo' | 'crown' | 'menu' | 'sound' | 'versions';

/** Pictures shown below the text, across the card. */
const WIDE: Picture[] = ['panel', 'rounds', 'versions'];

interface Topic {
  title: string;
  text: string;
  /** How it works in Chronicle, after an original text that describes the original app. */
  note?: string;
  picture?: Picture;
}

/** The original's help texts (title and details), shown word for word. */
const ORIGINAL = {
  howToUse: 'HowToUSe',
  storyActions: 'StoryActions',
  endOfRound: 'EndOfRound',
} as const;

/** Chronicle's own topics: what the original's help can't know about. Written for this app. */
const PLAYING: Topic[] = [
  {
    title: '物語帳を渡す',
    text: '1人のプレイヤーだけが見るページでは、まず端末を渡すよう画面が求めます。そのプレイヤーだけが「準備できた――ページを見る」を押します。',
    picture: 'hand',
  },
  {
    title: '記録帳',
    text: 'これまでに起きたことを、ページごとに一覧にします。',
    picture: 'book',
  },
  {
    title: '取り消し',
    text: '直前の選択を取り消します。前のページが他のプレイヤーの秘密かもしれないので、先に確認します。',
    picture: 'undo',
  },
  {
    title: '最終得点計算',
    text: '最後に全員の得点を入力します。1位が同点のときは、すぐ下で同点の決着方法を尋ね、決め手になったものを表示します。',
    picture: 'crown',
  },
];

const SAVES: Topic[] = [
  {
    title: '保存',
    text: 'ゲームは1歩ごとに保存されます。いつでもアプリを閉じて、メインメニューから続けられます。',
  },
  {
    title: '保存したゲーム',
    text: '複数のゲームを並べて保存できます。新しいゲームが古いものを上書きすることはありません。メインメニューの「保存したゲーム」にあり、そこで削除もできます。',
  },
  {
    title: 'この端末に保存',
    text: '保存データと設定は、この端末のこのブラウザに残ります。一度読み込めば、オフラインでも動きます。',
  },
];

const SETTINGS: Topic[] = [
  {
    title: 'メニュー',
    text: 'ゲーム中に押すとゲームが一時停止し（プレイ時間も止まります）、下の設定、ヘルプ、メインメニューへの戻り方が表示されます。メインメニューでは、同じ設定が「設定」にあります。',
    picture: 'menu',
  },
  {
    title: '音',
    text: 'すべての音をまとめて消したり出したりします。音量はそのままです。音楽・効果音・ナレーションの音量は、それぞれ設定で変えられます。',
    picture: 'sound',
  },
  {
    title: '物語の版',
    text: '日本語では**通常**の版だけを使います。**Easy**（やさしい英語）と**Short**（約3分の1の長さ）は英語の物語にだけある試験版です。',
    picture: 'versions',
  },
  {
    title: 'ナレーター',
    text: 'いくつかのページは読み上げられます。ナレーションは英語です（オリジナルの録音は英語の原文を読みます）。',
  },
  {
    title: '言語',
    text: '日本語と英語を切り替えられます。ゲーム中でも切り替えられます。',
  },
  {
    title: '紙の色',
    text: '明るい紙か暗い紙を選べます。「自動」は端末の設定に合わせます。',
  },
  {
    title: '端末の「戻る」ボタン',
    text: '開いている窓を閉じます。端末を渡す画面など、答えが必要な窓は閉じません。',
  },
];

/** Installing, step by step on each kind of device. */
const INSTALL_STEPS = [
  '**Android：**ブラウザのメニューで*「アプリをインストール」*か*「ホーム画面に追加」*を選びます。',
  '**iPhone・iPad：**共有を押し、*「ホーム画面に追加」*を押します。最初のゲームの前に行ってください：インストールしたアプリは、Safari とは別に独自の保存データを持ちます。',
  '**パソコン：**Chrome と Edge ではアドレスバーにインストールのボタンが出ます。Mac の Safari では、ファイル →*「Dockに追加」*を選びます。',
].join('\n');

const TABS = [
  { id: 'playing', label: '遊び方' },
  { id: 'install', label: 'インストールと保存' },
  { id: 'settings', label: '設定' },
];

/**
 * Help in three topics: playing at the table (with the original's own help texts), installing
 * and saves, settings. Installing comes first while Chronicle isn't installed: installed, it
 * keeps its games safe.
 */
@Component({
  selector: 'cr-help',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RichText, RoundBar, Tabs],
  templateUrl: './help.html',
  styleUrl: './help.css',
})
export class Help {
  protected readonly library = inject(Library);
  protected readonly install = inject(Install);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  protected readonly tabs = TABS;
  protected readonly wide = WIDE;
  protected readonly active = signal('playing');
  protected readonly installSteps = INSTALL_STEPS;
  protected readonly saves = SAVES;
  protected readonly settings = SETTINGS;
  protected readonly playing = computed<Topic[]>(() => [
    this.original(ORIGINAL.howToUse, 'app'),
    this.original(
      ORIGINAL.storyActions,
      'panel',
      'Chronicle では、場所のアクションはパネルになっています。ゲームの指示があったら、パネル全体を押してください。',
    ),
    this.original(
      ORIGINAL.endOfRound,
      'rounds',
      'Chronicle では、そのリンクは場所のアクションの下にある札になっています。上のバーが現在のラウンドを示します。',
    ),
    ...PLAYING,
  ]);
  /** Shown above the tabs until Chronicle is installed, where this device can install it. */
  protected readonly installNote = computed(
    () => !this.install.installed() && (this.install.canPrompt() || this.install.apple),
  );

  constructor() {
    inject(AudioPlayer).effect('help');
  }

  private original(id: string, picture: Picture, note?: string): Topic {
    const text = (part: string) => this.library.text(`UI/Help/Viewarea/${id}/DetailsPanel/${part}`);
    return {
      title: text('title'),
      text: text('details'),
      picture,
      ...(note ? { note } : {}),
    };
  }

  /** Back to where Help was opened from (the game or the title); the title if opened directly. */
  protected back(): void {
    if (this.router.lastSuccessfulNavigation()?.previousNavigation) this.location.back();
    else void this.router.navigate(['/']);
  }
}
