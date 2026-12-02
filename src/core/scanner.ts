import { Card, PluginRem as Rem, RNPlugin } from '@remnote/plugin-sdk';
import { buildCardMetrics } from './metrics';
import {
  getSettings,
  getSingleCardMetrics,
  loadAllMetrics,
  saveAllMetrics,
  setActiveQueueCard,
  upsertCardMetrics,
} from './storage';
import { CardMetrics, getActiveProfile } from './types';

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

export type RebuildScope = 'exam-folder' | 'focused-doc' | 'full-kb';

export interface RebuildProgress {
  processed: number;
  total: number;
  phase: string;
}

export function extractCardIdFromEvent(...args: any[]): string | undefined {
  for (const arg of args) {
    if (!arg) continue;
    if (typeof arg === 'object') {
      if (typeof arg.cardId === 'string') return arg.cardId;
      if (typeof arg.card?._id === 'string') return arg.card._id;
      if (typeof arg._id === 'string') return arg._id;
    }
  }
  const strings = args.filter((a) => typeof a === 'string') as string[];
  return strings.length ? strings[strings.length - 1] : undefined;
}

export async function handleQueueLoadCard(plugin: RNPlugin, ...args: any[]): Promise<void> {
  const cardId = extractCardIdFromEvent(...args);
  if (!cardId) return;
  let remId: string | undefined;
  try {
    const card = await plugin.card.findOne(cardId);
    const rem = card ? await card.getRem() : undefined;
    remId = rem?._id;
  } catch {
    // non-fatal
  }
  await setActiveQueueCard(plugin, { cardId, remId, loadedAt: Date.now() });
}

export async function updateSingleCard(
  plugin: RNPlugin,
  cardId: string
): Promise<CardMetrics | undefined> {
  const [card, settings] = await Promise.all([plugin.card.findOne(cardId), getSettings(plugin)]);
  if (!card) return undefined;
  const rem = await card.getRem();
  if (!rem) return undefined;

  const previous = await getSingleCardMetrics(plugin, cardId);
  const metrics = await buildCardMetrics(plugin, card, rem, { settings }, previous);
  await upsertCardMetrics(plugin, metrics);
  return metrics;
}

async function collectRemsForFolder(folderRem: Rem): Promise<Rem[]> {
  const anyRem = folderRem as any;
  if (typeof anyRem.allRemInFolderQueue === 'function') {
    try {
      const queued: Rem[] = await withTimeout(anyRem.allRemInFolderQueue(), 12000, []);
      if (queued.length > 0) return [folderRem, ...queued];
    } catch {
      // fall through
    }
  }
  const desc = await withTimeout<Rem[]>(folderRem.getDescendants(), 12000, []);
  return [folderRem, ...desc];
}

async function findFolderByName(plugin: RNPlugin, folderName: string): Promise<Rem | undefined> {
  if (!folderName.trim()) return undefined;
  try {
    const byName = await withTimeout(
      plugin.rem.findByName([folderName.trim()], null),
      4000,
      undefined
    );
    if (byName) return byName;
  } catch {
    // fallback
  }
  try {
    const matches = await withTimeout<Rem[]>(plugin.search.search([folderName.trim()]), 4000, []);
    if (matches && matches.length > 0) return matches[0];
  } catch {
    // ignore
  }
  return undefined;
}

export async function rebuildMetrics(
  plugin: RNPlugin,
  scope: RebuildScope = 'full-kb',
  onProgress?: (p: RebuildProgress) => void,
  batchSize = 200
): Promise<CardMetrics[]> {
  const [settings, previousMap] = await Promise.all([
    getSettings(plugin),
    loadAllMetrics(plugin),
  ]);
  const profile = getActiveProfile(settings);

  let effectiveScope: RebuildScope = scope;
  if (scope === 'exam-folder' && !profile.rootFolderName.trim()) {
    effectiveScope = 'full-kb';
  }

  let targetRems: Rem[] | undefined;
  let allCards: Card[] = [];

  if (effectiveScope === 'focused-doc') {
    const focused = await plugin.focus.getFocusedRem();
    if (!focused) throw new Error('No focused document or folder found. Open a chapter first.');
    onProgress?.({ processed: 0, total: 0, phase: 'Discovering document Rems…' });
    targetRems = await collectRemsForFolder(focused);
  } else if (effectiveScope === 'exam-folder') {
    onProgress?.({ processed: 0, total: 0, phase: `Locating "${profile.rootFolderName}"…` });
    const examRem = await findFolderByName(plugin, profile.rootFolderName);
    if (!examRem) {
      throw new Error(
        `Folder "${profile.rootFolderName}" not found. Update Root Folder in Config or run Full KB Sync.`
      );
    }
    targetRems = await collectRemsForFolder(examRem);
  }

  if (targetRems) {
    onProgress?.({ processed: 0, total: targetRems.length, phase: 'Fetching cards in scope…' });
    for (let i = 0; i < targetRems.length; i += batchSize) {
      const slice = targetRems.slice(i, i + batchSize);
      const nested = await Promise.all(slice.map((r) => r.getCards().catch(() => [] as Card[])));
      for (const cards of nested) if (cards) allCards.push(...cards);
      onProgress?.({
        processed: Math.min(i + batchSize, targetRems.length),
        total: targetRems.length,
        phase: 'Fetching cards in scope…',
      });
      await new Promise((res) => setTimeout(res, 0));
    }
  } else {
    onProgress?.({ processed: 0, total: 0, phase: 'Loading all cards from KB…' });
    allCards = await plugin.card.getAll();
  }

  const remById = targetRems ? new Map(targetRems.map((r) => [r._id, r])) : undefined;
  const fresh: CardMetrics[] = [];

  for (let i = 0; i < allCards.length; i += batchSize) {
    const batch = allCards.slice(i, i + batchSize);
    const batchMetrics = await Promise.all(
      batch.map(async (card) => {
        try {
          const rem = await withTimeout(card.getRem(), 6000, undefined);
          if (!rem) return undefined;
          return await withTimeout(
            buildCardMetrics(
              plugin,
              card,
              rem,
              { settings, remScope: targetRems, remById },
              previousMap[card._id]
            ),
            12000,
            undefined
          );
        } catch {
          return undefined;
        }
      })
    );
    for (const item of batchMetrics) if (item) fresh.push(item);
    onProgress?.({
      processed: Math.min(i + batchSize, allCards.length),
      total: allCards.length,
      phase: 'Computing telemetry…',
    });
    await new Promise((res) => setTimeout(res, 0));
  }

  const finalList =
    effectiveScope === 'full-kb'
      ? fresh
      : Object.values({
          ...previousMap,
          ...Object.fromEntries(fresh.map((m) => [m.cardId, m])),
        });

  await saveAllMetrics(plugin, finalList);
  onProgress?.({
    processed: allCards.length,
    total: allCards.length,
    phase: `Done — synced ${fresh.length} cards (${effectiveScope})`,
  });
  return finalList;
}
