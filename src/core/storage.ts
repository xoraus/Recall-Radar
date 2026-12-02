import { RNPlugin } from '@remnote/plugin-sdk';
import {
  CardMetrics,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  ExamProfile,
  McqMistakeRecord,
  PluginSettings,
  TriageRecord,
  WeaknessWeights,
} from './types';

const CHUNK_COUNT = 64;
const INDEX_KEY = 'rr2:index';
const CHUNK_KEY = (n: number) => `rr2:chunk:${n}`;
const REBUILD_META_KEY = 'rr2:rebuilt-at';
const ACTIVE_CARD_KEY = 'rr2:active-queue-card';
const FOCUS_CHAPTER_KEY = 'rr2:focus-chapter';
const MCQ_MISTAKES_KEY = 'rr2:mcq-mistakes';
const INJECTION_COUNT_KEY = 'rr2:injection-session-count';

const SETTINGS_KEY = 'rr2:settings:v21';
const TRIAGE_KEY = 'rr2:triage';

function chunkForCardId(cardId: string): number {
  let h = 0;
  for (let i = 0; i < cardId.length; i++) {
    h = (h * 31 + cardId.charCodeAt(i)) >>> 0;
  }
  return h % CHUNK_COUNT;
}

type ChunkMap = Record<string, CardMetrics>;

async function readChunk(plugin: RNPlugin, n: number): Promise<ChunkMap> {
  const chunk = await plugin.storage.getLocal<ChunkMap>(CHUNK_KEY(n));
  return chunk ?? {};
}

async function writeChunk(plugin: RNPlugin, n: number, chunk: ChunkMap): Promise<void> {
  await plugin.storage.setLocal(CHUNK_KEY(n), chunk);
}

export async function loadAllMetrics(plugin: RNPlugin): Promise<Record<string, CardMetrics>> {
  const chunks = await Promise.all(
    Array.from({ length: CHUNK_COUNT }, (_, n) => readChunk(plugin, n))
  );
  const merged: Record<string, CardMetrics> = {};
  for (const chunk of chunks) Object.assign(merged, chunk);
  return merged;
}

export async function saveAllMetrics(plugin: RNPlugin, list: CardMetrics[]): Promise<void> {
  const buckets: ChunkMap[] = Array.from({ length: CHUNK_COUNT }, () => ({}));
  for (const item of list) {
    buckets[chunkForCardId(item.cardId)][item.cardId] = item;
  }
  await Promise.all(buckets.map((b, n) => writeChunk(plugin, n, b)));
  await plugin.storage.setLocal(INDEX_KEY, { cardCount: list.length, updatedAt: Date.now() });
  await plugin.storage.setLocal(REBUILD_META_KEY, Date.now());
}

export async function getSingleCardMetrics(
  plugin: RNPlugin,
  cardId: string
): Promise<CardMetrics | undefined> {
  const chunk = await readChunk(plugin, chunkForCardId(cardId));
  return chunk[cardId];
}

export async function upsertCardMetrics(plugin: RNPlugin, item: CardMetrics): Promise<void> {
  const n = chunkForCardId(item.cardId);
  const chunk = await readChunk(plugin, n);
  chunk[item.cardId] = item;
  await writeChunk(plugin, n, chunk);
}

export async function getLastRebuildTime(plugin: RNPlugin): Promise<number | undefined> {
  return plugin.storage.getLocal<number>(REBUILD_META_KEY);
}

// --- Active Queue Card ---

export interface ActiveQueueCardState {
  cardId: string;
  remId?: string;
  loadedAt: number;
}

export async function setActiveQueueCard(
  plugin: RNPlugin,
  state: ActiveQueueCardState | undefined
): Promise<void> {
  await plugin.storage.setLocal(ACTIVE_CARD_KEY, state ?? null);
}

export async function getActiveQueueCard(
  plugin: RNPlugin
): Promise<ActiveQueueCardState | undefined> {
  const val = await plugin.storage.getLocal<ActiveQueueCardState | null>(ACTIVE_CARD_KEY);
  return val ?? undefined;
}

// --- Document Menu -> Dashboard focus handoff ---

export interface FocusChapterRequest {
  documentId: string;
  documentName: string;
  autoStartDrill?: boolean;
  requestedAt: number;
}

export async function setFocusChapterRequest(
  plugin: RNPlugin,
  req: FocusChapterRequest | null
): Promise<void> {
  await plugin.storage.setLocal(FOCUS_CHAPTER_KEY, req);
}

export async function consumeFocusChapterRequest(
  plugin: RNPlugin
): Promise<FocusChapterRequest | undefined> {
  const req = await plugin.storage.getLocal<FocusChapterRequest | null>(FOCUS_CHAPTER_KEY);
  if (req) {
    await plugin.storage.setLocal(FOCUS_CHAPTER_KEY, null);
    return req;
  }
  return undefined;
}

// --- Queue Triage Flags ---

export async function loadTriageMap(plugin: RNPlugin): Promise<Record<string, TriageRecord>> {
  const stored = await plugin.storage.getSynced<Record<string, TriageRecord>>(TRIAGE_KEY);
  return stored ?? {};
}

export async function saveTriageRecord(plugin: RNPlugin, record: TriageRecord): Promise<void> {
  const map = await loadTriageMap(plugin);
  map[record.cardId] = record;
  await plugin.storage.setSynced(TRIAGE_KEY, map);
}

export async function clearTriageRecord(plugin: RNPlugin, cardId: string): Promise<void> {
  const map = await loadTriageMap(plugin);
  delete map[cardId];
  await plugin.storage.setSynced(TRIAGE_KEY, map);
}

// --- Imported MCQEngineX Mistakes ---

export async function loadMcqMistakes(plugin: RNPlugin): Promise<McqMistakeRecord[]> {
  const stored = await plugin.storage.getLocal<McqMistakeRecord[]>(MCQ_MISTAKES_KEY);
  return stored ?? [];
}

export async function saveMcqMistakes(plugin: RNPlugin, mistakes: McqMistakeRecord[]): Promise<void> {
  await plugin.storage.setLocal(MCQ_MISTAKES_KEY, mistakes);
}

// --- Native Queue Injection Session Counter ---

export async function getInjectionSessionCount(plugin: RNPlugin): Promise<number> {
  return (await plugin.storage.getLocal<number>(INJECTION_COUNT_KEY)) ?? 0;
}

export async function setInjectionSessionCount(plugin: RNPlugin, count: number): Promise<void> {
  await plugin.storage.setLocal(INJECTION_COUNT_KEY, count);
}

// --- Settings & Multi-Exam Profiles ---

export async function getSettings(plugin: RNPlugin): Promise<PluginSettings> {
  const stored = await plugin.storage.getSynced<Partial<PluginSettings>>(SETTINGS_KEY);
  if (!stored) return DEFAULT_SETTINGS;

  const profiles: ExamProfile[] =
    Array.isArray(stored.profiles) && stored.profiles.length > 0
      ? stored.profiles.map((p) => ({
          ...DEFAULT_PROFILE,
          ...p,
          subjects: Array.isArray(p.subjects) ? p.subjects : [],
          chapterSubjectOverrides: p.chapterSubjectOverrides ?? {},
          chapterTopicAliases: p.chapterTopicAliases ?? {},
        }))
      : [DEFAULT_PROFILE];

  const activeProfileId =
    stored.activeProfileId && profiles.some((p) => p.id === stored.activeProfileId)
      ? stored.activeProfileId
      : profiles[0].id;

  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    activeProfileId,
    profiles,
    weights: { ...DEFAULT_SETTINGS.weights, ...(stored.weights ?? {}) },
  };
}

export async function saveSettings(plugin: RNPlugin, settings: PluginSettings): Promise<void> {
  await plugin.storage.setSynced(SETTINGS_KEY, settings);
}

export async function patchSettings(
  plugin: RNPlugin,
  patch: Partial<PluginSettings> & { weights?: Partial<WeaknessWeights> }
): Promise<PluginSettings> {
  const current = await getSettings(plugin);
  const next: PluginSettings = {
    ...current,
    ...patch,
    weights: { ...current.weights, ...(patch.weights ?? {}) },
  };
  await saveSettings(plugin, next);
  return next;
}

export async function updateActiveProfile(
  plugin: RNPlugin,
  updater: (profile: ExamProfile) => ExamProfile
): Promise<PluginSettings> {
  const current = await getSettings(plugin);
  const profiles = current.profiles.map((p) =>
    p.id === current.activeProfileId ? updater(p) : p
  );
  const next = { ...current, profiles };
  await saveSettings(plugin, next);
  return next;
}
