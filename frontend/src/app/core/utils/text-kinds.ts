import {
  passageFingerprint,
  type Out,
  type Passage,
  type Scenario,
  type StorySnapshot,
} from '@chronicle/engine';

/**
 * Texts whose kind in the content is off: story sentences marked as rules and the other way
 * round. In Japanese the two have different typefaces, so it shows in mid-sentence. Put right
 * here and not in `scenario.json`: a changed passage would keep saved games from continuing.
 */
const STORY = new Set(
  `
  ResistSides.2 WarningEvent.6 WarningEvent.7 WarningEvent.8 WarningEvent.9
  TimeTravelintro1.6 Blame1c.4 Blame1c.5 ParadoxEvent.2 CostStick1.2
  TownHallOpposite.3 ParadoxTimeRandom.25 ParadoxTimeRandom.29 CommemorativeMAIN.4 DuelRules1.2
  DuelResolution1b.8 TimeEnd2b.6 MonumentVote.5 MonumentVote.6 MonuA.5
  MonuB.5 MonuRes.6 MonuC.5 MonuD.5 MonuE.5
  PeacetoRebuild.3 PeacetoRebuild.4 PeacetoRebuild.5 PeacetoRebuild.6 ATOW-End4.4
  ATOW-End4.5 ATOW-End4.7 ATOW-End4.10 ATOW-End5.9 ATOW-End5.10
  ATOW-End5.17 Reign3.4 END-NoUniGood.5 Unicure.4 Unicure.5
  DetEffect4.3 DevEventCure.2 DevEventCure.3 DevEventCure.4 Trigger35Points.6
  Trigger35Points.8 HospitalVisitCheck.5 EradicateDisease.3 EradicateDisease.4 EradicateDisease.5
  EradicateDisease.6 EradicateDisease.7 UniEvent2-UltimateDisease.3 UniEvent2-UltimateDisease.4 UniEvent2-UltimateDisease.5
  UniEvent2-UltimateDisease.6 UniEvent2-UltimateDisease.7 Preface-TCOD.5 Preface-TCOD.6 SymposiumEvent2.3
  SymposiumEvent2.4 SymposiumEvent2.5 EvilWolvesEventStart.5 TieredRewards1.2 OptiontoKillYes.3
  GloomyWolvesIntro.6 END-UniGood.2 ProsperityWolvesIntro.6 ProsperityWolvesIntro.9 S4Witch1.3
  S4Witch1.4 S4Witch1.5 S4Witch1.10 S4Witch1.11 S4Witch1.12
  S4Witch2.3 S4Witch2.4 S4Witch2.11 S4Witch2.12 ForeignIntro.5
  S4GoodCreature.3 ThistenseBad.4 Witchres1.3 Witchres2.9 Witchres3.5
  Witchres3.10 ConsequencesTense.4 WitchIntro2.6 WitchIntro2.8 WallEvent1.3
  BusinessMeet.2 S4CompareTotals.4 S4CompareTotals.5 35Fortune.3 35Fortune.5
  35Misfortune.3 35Misfortune.5 TensionSetting.2 PrivateCountCure.5 LibCountBlessing.5
  EndtotheCount.4 EndtotheCount.5 PrivatetoJail.3 AsylumInterviewBegin.3 CountTestResults.4
`
    .trim()
    .split(/\s+/),
);
const RULES = new Set(
  `
  Hospital1.12 Hospital1.15 Hospital2.4 Hospital3.6 Foreign.21
  Creature.11 Isolation.11 Tension.18 Tension2.16 Isolation2.11
  Isolation3.8 Creature3.12 Tension3.14 Creature2.14
`
    .trim()
    .split(/\s+/),
);

/** Sets the kinds in a tree of outputs or nodes (changes it in place). */
function setKinds<T>(tree: T, story: Set<string>, rules: Set<string>): T {
  if (Array.isArray(tree)) for (const item of tree) setKinds(item, story, rules);
  else if (tree && typeof tree === 'object') {
    const node = tree as { t?: unknown; key?: unknown; kind?: unknown };
    if (node.t === 'text' && typeof node.key === 'string') {
      if (story.has(node.key)) node.kind = 'narrative';
      if (rules.has(node.key)) node.kind = 'instruction';
    }
    for (const value of Object.values(tree)) setKinds(value, story, rules);
  }
  return tree;
}

/** A copy of a page's output with the right kinds. */
export function withTextKinds(output: Out[]): Out[] {
  return setKinds(structuredClone(output), STORY, RULES);
}

/**
 * For a short while (2026-12-29) the kinds were changed in the content itself. Saves made then
 * carry fingerprints of those passages: they are the same story, so they get today's.
 */
export function acceptChangedKinds(scenario: Scenario, snapshot: StorySnapshot): StorySnapshot {
  if (!snapshot.sources) return snapshot;
  const variant = (passage: Passage, rules: Set<string>) =>
    passageFingerprint(setKinds(structuredClone(passage), STORY, rules));
  const sources = Object.fromEntries(
    Object.entries(snapshot.sources).map(([name, hash]) => {
      const passage = scenario.passages[name];
      if (!passage || passageFingerprint(passage) === hash) return [name, hash];
      const same = hash === variant(passage, new Set()) || hash === variant(passage, RULES);
      return [name, same ? passageFingerprint(passage) : hash];
    }),
  );
  return { ...snapshot, sources };
}
