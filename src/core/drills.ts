import { QueueInteractionScore, RNPlugin } from '@remnote/plugin-sdk';
import {
  CardMetrics,
  DrillConfig,
  DrillMode,
  getActiveProfile,
  McqMistakeRecord,
  PluginSettings,
} from './types';
import { matchMistakeCount } from './readiness';
import { getInjectionSessionCount, loadAllMetrics, setInjectionSessionCount } from './storage';
import { updateSingleCard } from './scanner';

const DAY_MS = 24 * 60 * 60 * 1000;

export function buildDrillDeck(
  all: CardMetrics[],
  mode: DrillMode,
  settings: PluginSettings,
  opts?: {
    chapterId?: string;
    chapterName?: string;
    limit?: number;
    mistakes?: McqMistakeRecord[];
    now?: number;
  }
): DrillConfig {
  const now = opts?.now ?? Date.now();
  const limit = opts?.limit ?? 30;
  const profile = getActiveProfile(settings);
  const active = all.filter((c) => !c.isDisabled);

  let selected: CardMetrics[] = [];
  let label = 'Targeted Drill';
  let speedLimitMs: number | undefined;
  let requireConsecutive: number | undefined;

  switch (mode) {
    case 'leech-crusher':
      label = `Leech Crusher (≥${settings.leechLapseThreshold} lapses)`;
      requireConsecutive = settings.masteryConsecutiveCorrect;
      selected = active
        .filter((c) => c.lapses >= settings.leechLapseThreshold)
        .sort((a, b) => b.lapses - a.lapses || b.weaknessScore - a.weaknessScore)
        .slice(0, limit);
      break;

    case 'speed-blitz':
      label = `${Math.round(settings.slowRecallThresholdMs / 1000)}s Speed Blitz`;
      speedLimitMs = settings.slowRecallThresholdMs;
      selected = active
        .filter((c) => c.isSlowPass || (c.recentResponseTimeMs ?? 0) > settings.slowRecallThresholdMs)
        .sort((a, b) => (b.recentResponseTimeMs ?? 0) - (a.recentResponseTimeMs ?? 0))
        .slice(0, limit);
      break;

    case 'weakest-sprint':
      label = `Weakest-${limit} Sprint`;
      selected = active
        .filter((c) => c.srsReviews > 0)
        .sort((a, b) => b.weaknessScore - a.weaknessScore)
        .slice(0, limit);
      break;

    case 'missed-recent':
      label = 'Missed Last 7 Days Repair';
      selected = active
        .filter((c) => c.lastWrongAt !== undefined && now - c.lastWrongAt <= 7 * DAY_MS)
        .sort((a, b) => (b.lastWrongAt ?? 0) - (a.lastWrongAt ?? 0))
        .slice(0, limit);
      break;

    case 'fragile-hards':
      label = `Fragile HARDs (≥${settings.fragileHardRatePct}% HARD)`;
      selected = active
        .filter((c) => c.srsReviews >= 2 && c.hardRatePct >= settings.fragileHardRatePct)
        .sort((a, b) => b.hardRatePct - a.hardRatePct)
        .slice(0, limit);
      break;

    case 'decay-risk':
      label = 'Unscheduled Exam-Day Decay Rescue';
      selected = active
        .filter((c) => c.unscheduledDecayRisk)
        .sort((a, b) => (a.retrievabilityNowPct ?? 100) - (b.retrievabilityNowPct ?? 100))
        .slice(0, limit);
      break;

    case 'chapter-weak':
      label = `Chapter Drill: ${opts?.chapterName ?? 'Focused Chapter'}`;
      selected = active
        .filter((c) => (!opts?.chapterId || c.documentId === opts.chapterId) && c.srsReviews > 0)
        .sort((a, b) => b.weaknessScore - a.weaknessScore)
        .slice(0, limit);
      break;

    case 'mcq-gap-drill':
      label = 'External Mock-Gap Drill';
      selected = active
        .filter((c) => {
          const alias =
            (c.documentId ? profile.chapterTopicAliases[c.documentId] : undefined) ||
            c.documentSlug ||
            '';
          return matchMistakeCount(alias, opts?.mistakes ?? []) > 0;
        })
        .sort((a, b) => b.weaknessScore - a.weaknessScore)
        .slice(0, limit);
      break;
  }

  return {
    mode,
    label,
    cardIds: selected.map((c) => c.cardId),
    speedLimitMs,
    requireConsecutive,
  };
}

export async function recordDrillOutcome(
  plugin: RNPlugin,
  cardId: string,
  outcome: 'again' | 'good',
  feedScheduler: boolean
): Promise<void> {
  if (!feedScheduler) return;
  try {
    const card = await plugin.card.findOne(cardId);
    if (!card) return;
    const score = outcome === 'again' ? QueueInteractionScore.AGAIN : QueueInteractionScore.GOOD;
    const anyCard = card as any;
    if (typeof anyCard.updateCardRepetitionStatus === 'function') {
      await anyCard.updateCardRepetitionStatus(score);
      await updateSingleCard(plugin, cardId);
    }
  } catch (e) {
    console.warn('[Recall Radar] Could not feed drill outcome to SRS:', e);
  }
}

export async function pickNextInjectedCard(
  plugin: RNPlugin,
  settings: PluginSettings
): Promise<string | undefined> {
  if (!settings.enableNativeQueueInjection) return undefined;
  const used = await getInjectionSessionCount(plugin);
  if (used >= settings.nativeQueueInjectionLimit) return undefined;

  const all = Object.values(await loadAllMetrics(plugin));
  const candidate = all
    .filter(
      (c) =>
        !c.isDisabled &&
        (c.lapses >= settings.leechLapseThreshold || c.consecutiveMisses >= 2)
    )
    .sort((a, b) => b.weaknessScore - a.weaknessScore)[used];

  if (!candidate) return undefined;
  await setInjectionSessionCount(plugin, used + 1);
  return candidate.cardId;
}
