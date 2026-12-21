import type { Scenario, ScenarioExtras, StringTable } from '@chronicle/engine';

/** Everything the app needs to play one scenario (served from `/content/<id>/`). */
export interface ScenarioContent {
  scenario: Scenario;
  strings: StringTable;
  extras: ScenarioExtras;
}

export const SCENARIOS = [
  { id: 'cost-of-disease', title: 'The Cost of Disease', titleJa: '病の代償' },
  { id: 'fear-of-the-unknown', title: 'Fear of the Unknown', titleJa: '未知なるものへの恐怖' },
  { id: 'a-time-of-war', title: 'A Time of War', titleJa: '戦乱の時代' },
] as const;
export type ScenarioId = (typeof SCENARIOS)[number]['id'];

export function isScenarioId(id: unknown): id is ScenarioId {
  return SCENARIOS.some((s) => s.id === id);
}

async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  return (await res.json()) as T;
}

/**
 * Loads a scenario. With a language other than English its `strings.<lang>.json` is laid over
 * the English table, so a key that is not translated yet still shows the English text.
 */
export async function loadContent(
  id: ScenarioId,
  signal?: AbortSignal,
  language = 'en',
): Promise<ScenarioContent> {
  const base = `content/${id}`;
  const [scenario, strings, extras, translated] = await Promise.all([
    json<Scenario>(`${base}/scenario.json`, signal),
    json<StringTable>(`${base}/strings.en.json`, signal),
    json<ScenarioExtras>(`${base}/extras.json`, signal),
    language === 'en'
      ? Promise.resolve({} as StringTable)
      : json<StringTable>(`${base}/strings.${language}.json`, signal).catch(() => ({}) as StringTable),
  ]);
  return { scenario, strings: { ...strings, ...translated }, extras };
}
