import { Card, PluginRem as Rem, QueueInteractionScore, RNPlugin } from '@remnote/plugin-sdk';
import {
  CardKind,
  CardLifecycleState,
  CardMetrics,
  getActiveProfile,
  MAX_EFFECTIVE_RT_MS,
  MAX_HISTORY_POINTS,
  PluginSettings,
  RatingBreakdown,
  RatingLabel,
  RawRepetition,
  ReviewPoint,
} from './types';
import { richTextToPlain, toSlug } from './richtext';
import { computeRetrievabilityPct, computeWeaknessScore, median } from './scoring';

const DAY_MS = 24 * 60 * 60 * 1000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

function isScoredAttempt(score: number): boolean {
  return score !== QueueInteractionScore.TOO_EARLY && score !== QueueInteractionScore.RESET;
}

function classifyRating(score: number): RatingLabel {
  if (score === QueueInteractionScore.AGAIN) return 'again';
  if (score === QueueInteractionScore.HARD) return 'hard';
  if (score === QueueInteractionScore.EASY) return 'easy';
  return 'good';
}

function toMillis(date: number | Date): number {
  return typeof date === 'number' ? date : date.getTime();
}

function dayBucket(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function findCorrectOptionIndexes(answer: string, options: string[]): number[] {
  const normalized = answer.trim().toLowerCase();
  if (!normalized) return [0];

  const byText = options
    .map((option, index) => ({ option: option.trim().toLowerCase(), index }))
    .filter(({ option }) => option === normalized)
    .map(({ index }) => index);
  if (byText.length) return byText;

  const matches = Array.from(normalized.matchAll(/(?:^|[\s,;/])([a-z]|\d+)(?:[).:]|$)/g));
  const indexes = matches
    .map((match) => {
      const token = match[1];
      const num = /^\d+$/.test(token) ? Number(token) - 1 : token.charCodeAt(0) - 97;
      return num >= 0 && num < options.length ? num : -1;
    })
    .filter((index) => index >= 0);
  return indexes.length ? Array.from(new Set(indexes)) : [0];
}

async function detectMcqOptions(
  plugin: RNPlugin,
  rem: Rem,
  remScope?: Rem[]
): Promise<{ options: string[]; correctOptionIndexes: number[] } | undefined> {
  let isMcq = false;
  try {
    if (typeof rem.hasPowerup === 'function') {
      isMcq =
        (await rem.hasPowerup('mc')) ||
        (await rem.hasPowerup('multiplechoice-card'));
    }
  } catch {
    isMcq = false;
  }
  if (!isMcq) return undefined;

  let children: Rem[] = [];
  if (remScope?.length) {
    children = remScope.filter((r) => (r as any).parent === rem._id);
  } else if (typeof rem.getChildrenRem === 'function') {
    children = await withTimeout<Rem[]>(rem.getChildrenRem(), 2000, []);
  }
  const options = (
    await Promise.all(children.map((c) => richTextToPlain(plugin, c.text, 400)))
  ).filter(Boolean);
  if (options.length < 2) return undefined;

  const backPlain = await richTextToPlain(plugin, rem.backText, 120);
  return {
    options,
    correctOptionIndexes: findCorrectOptionIndexes(backPlain, options),
  };
}

function detectCardKind(card: Card, hasMcq: boolean, rem: Rem): CardKind {
  if (hasMcq) return 'mcq';
  const anyCard = card as any;
  const rawType = anyCard.type ?? anyCard.cardType;
  // QueueItemType.ClozeCard === 5 in RemNote SDK
  if (rawType === 5 || String(rawType ?? '').toLowerCase().includes('cloze')) {
    return 'cloze';
  }
  if (Array.isArray(rem.text)) {
    const hasClozeToken = rem.text.some(
      (el: any) => el && typeof el === 'object' && ('cId' in el || el.i === 'c')
    );
    if (hasClozeToken) return 'cloze';
  }
  return 'basic';
}

interface HierarchyInfo {
  folderName?: string;
  subfolderName?: string;
  documentId?: string;
  documentName?: string;
  documentSlug?: string;
  sectionHeading?: string;
}

/**
 * Walks up the Rem tree (max 10 levels) to resolve:
 * - sectionHeading: immediate parent Rem
 * - documentName / documentId: nearest ancestor where `isDocument()` is true (chapter)
 * - subfolderName: direct parent folder of the chapter document (if distinct from root folder)
 * - folderName: top-level folder ancestor
 */
async function resolveHierarchy(
  plugin: RNPlugin,
  rem: Rem,
  remById?: Map<string, Rem>
): Promise<HierarchyInfo> {
  const chain: Rem[] = [];
  let current: Rem | undefined = rem;
  for (let depth = 0; current && depth < 10; depth++) {
    let parent: Rem | undefined;
    try {
      const parentId = (current as any).parent as string | undefined;
      if (parentId && remById?.has(parentId)) {
        parent = remById.get(parentId);
      } else if (typeof current.getParentRem === 'function') {
        parent = await withTimeout(current.getParentRem(), 1800, undefined);
      } else if (parentId) {
        parent = await withTimeout(plugin.rem.findOne(parentId), 1800, undefined);
      }
    } catch {
      break;
    }
    if (!parent || parent._id === current._id) break;
    chain.push(parent);
    current = parent;
  }

  if (chain.length === 0) return {};

  const immediateParent = chain[0];
  let docRem: Rem | undefined;
  let docIndex = -1;
  for (let i = 0; i < chain.length; i++) {
    const candidate = chain[i];
    try {
      const isDoc =
        typeof candidate.isDocument === 'function'
          ? await withTimeout(candidate.isDocument(), 1000, false)
          : Boolean((candidate as any).isDocument);
      if (isDoc) {
        docRem = candidate;
        docIndex = i;
        break;
      }
    } catch {
      // ignore
    }
  }

  if (!docRem) {
    docIndex = chain.length >= 2 ? chain.length - 2 : chain.length - 1;
    docRem = chain[docIndex];
  }

  const rootFolderRem = docIndex < chain.length - 1 ? chain[chain.length - 1] : undefined;
  const directParentFolderRem =
    docIndex + 1 < chain.length - 1 ? chain[docIndex + 1] : undefined;

  const [sectionHeading, documentName, folderName, subfolderName] = await Promise.all([
    richTextToPlain(plugin, immediateParent.text, 100),
    docRem ? richTextToPlain(plugin, docRem.text, 120) : Promise.resolve(undefined),
    rootFolderRem ? richTextToPlain(plugin, rootFolderRem.text, 100) : Promise.resolve(undefined),
    directParentFolderRem
      ? richTextToPlain(plugin, directParentFolderRem.text, 100)
      : Promise.resolve(undefined),
  ]);

  return {
    sectionHeading: sectionHeading || undefined,
    documentId: docRem?._id,
    documentName: documentName || undefined,
    documentSlug: documentName ? toSlug(documentName) : undefined,
    folderName: folderName || documentName || undefined,
    subfolderName: subfolderName || undefined,
  };
}

function detectDisabled(card: Card): boolean {
  const anyCard = card as any;
  if (anyCard.isDisabled === true || anyCard.disabled === true) return true;
  if (anyCard.practiceDirection === 'none') return true;
  return false;
}

function readNextDueAt(card: Card): number | undefined {
  const anyCard = card as any;
  const raw = anyCard.nextRepetitionTime ?? anyCard.nextRepetitionDate;
  if (typeof raw === 'number' && raw > 0) return raw;
  if (raw instanceof Date) return raw.getTime();
  return undefined;
}

function classifyLifecycleState(params: {
  isDisabled: boolean;
  srsReviews: number;
  intervalDays?: number;
  nextDueAt?: number;
  matureIntervalDays: number;
  now: number;
}): CardLifecycleState {
  if (params.isDisabled) return 'disabled';
  if (params.srsReviews === 0) return 'unseen';
  if (params.nextDueAt !== undefined && params.nextDueAt < params.now - DAY_MS) {
    return 'overdue';
  }
  if (params.intervalDays !== undefined && params.intervalDays >= params.matureIntervalDays) {
    return 'mature';
  }
  if (params.intervalDays !== undefined && params.intervalDays >= 1) {
    return 'young';
  }
  return 'learning';
}

export interface BuildMetricsOptions {
  settings: PluginSettings;
  now?: number;
  remScope?: Rem[];
  remById?: Map<string, Rem>;
}

export async function buildCardMetrics(
  plugin: RNPlugin,
  card: Card,
  rem: Rem,
  opts: BuildMetricsOptions,
  previous?: CardMetrics
): Promise<CardMetrics> {
  const now = opts.now ?? Date.now();
  const profile = getActiveProfile(opts.settings);
  const rawHistory = (card.repetitionHistory ?? []) as RawRepetition[];
  const scored = rawHistory.filter((h) => isScoredAttempt(h.score));

  const ratings: RatingBreakdown = { again: 0, hard: 0, good: 0, easy: 0 };
  let srsReviews = 0;
  let cramReviews = 0;
  let correct = 0;
  let misses = 0;
  let lapses = 0;
  let hasPassedBefore = false;
  let consecutiveMisses = 0;
  let consecutiveCorrect = 0;
  let consecutiveHard = 0;
  let longestMissStreak = 0;
  let longestCorrectStreak = 0;
  let firstReviewedAt: number | undefined;
  let lastReviewedAt: number | undefined;
  let lastCorrectAt: number | undefined;
  let lastWrongAt: number | undefined;

  let rtSum = 0;
  let rtCount = 0;
  const recentSrsRts: number[] = [];
  let slowPassCount = 0;
  const points: ReviewPoint[] = [];

  for (const rep of scored) {
    const ms = toMillis(rep.date);
    const isCram = Boolean(rep.isCram);
    const rating = classifyRating(rep.score);
    const ok = rating !== 'again';
    // Cap outlier response times at 60s (MAX_EFFECTIVE_RT_MS) so distractions don't skew metrics
    const rawRt =
      typeof rep.responseTime === 'number' && rep.responseTime > 0 ? rep.responseTime : undefined;
    const cappedRt = rawRt !== undefined ? Math.min(rawRt, MAX_EFFECTIVE_RT_MS) : undefined;

    if (firstReviewedAt === undefined) firstReviewedAt = ms;
    lastReviewedAt = ms;

    points.push({
      day: dayBucket(ms),
      timestamp: ms,
      rating,
      correct: ok,
      responseTimeMs: cappedRt,
      isCram,
    });

    if (isCram) {
      cramReviews++;
      continue;
    }

    srsReviews++;
    ratings[rating]++;

    if (ok) {
      correct++;
      hasPassedBefore = true;
      consecutiveCorrect++;
      consecutiveMisses = 0;
      longestCorrectStreak = Math.max(longestCorrectStreak, consecutiveCorrect);
      lastCorrectAt = ms;
      consecutiveHard = rating === 'hard' ? consecutiveHard + 1 : 0;
      if (cappedRt !== undefined && cappedRt > opts.settings.slowRecallThresholdMs) {
        slowPassCount++;
      }
    } else {
      misses++;
      if (hasPassedBefore) lapses++;
      consecutiveMisses++;
      consecutiveCorrect = 0;
      consecutiveHard = 0;
      longestMissStreak = Math.max(longestMissStreak, consecutiveMisses);
      lastWrongAt = ms;
    }

    if (cappedRt !== undefined) {
      rtSum += cappedRt;
      rtCount++;
      recentSrsRts.push(cappedRt);
    }
  }

  const totalReviews = scored.length;
  const accuracy = srsReviews > 0 ? Math.round((correct / srsReviews) * 1000) / 10 : 0;
  const hardRatePct = srsReviews > 0 ? Math.round((ratings.hard / srsReviews) * 1000) / 10 : 0;

  const averageResponseTimeMs = rtCount > 0 ? Math.round(rtSum / rtCount) : undefined;
  // Median of last 5 SRS reviews — completely immune to single walk-away outliers
  const recentResponseTimeMs = median(recentSrsRts.slice(-5));
  const isSlowPass =
    srsReviews > 0 &&
    accuracy >= 70 &&
    recentResponseTimeMs !== undefined &&
    recentResponseTimeMs > opts.settings.slowRecallThresholdMs;

  const isDisabled = detectDisabled(card);
  const nextDueAt = readNextDueAt(card);
  const intervalDays =
    nextDueAt !== undefined && lastReviewedAt !== undefined && nextDueAt > lastReviewedAt
      ? Math.round(((nextDueAt - lastReviewedAt) / DAY_MS) * 10) / 10
      : undefined;

  const retrievabilityNowPct = computeRetrievabilityPct(lastReviewedAt, intervalDays, now);

  // Honest Unscheduled Decay Risk: ONLY when examDate is set AND nextDueAt > examDate AND R(examDate) < 85%
  let unscheduledDecayRisk = false;
  if (!isDisabled && profile.examDate && nextDueAt !== undefined && intervalDays) {
    const examMs = Date.parse(`${profile.examDate}T00:00:00`);
    if (!Number.isNaN(examMs) && examMs > now && nextDueAt > examMs) {
      const rAtExam = computeRetrievabilityPct(lastReviewedAt, intervalDays, examMs);
      if (rAtExam !== undefined && rAtExam < 85) {
        unscheduledDecayRisk = true;
      }
    }
  }

  const state = classifyLifecycleState({
    isDisabled,
    srsReviews,
    intervalDays,
    nextDueAt,
    matureIntervalDays: opts.settings.matureIntervalDays,
    now,
  });

  const weaknessScore = computeWeaknessScore(
    {
      lapses,
      misses,
      consecutiveMisses,
      accuracy,
      hardRatePct,
      isSlowPass,
      lastCorrectAt,
      srsReviews,
    },
    opts.settings.weights,
    now
  );

  let promptText = previous?.promptText;
  let answerText = previous?.answerText;
  let multipleChoice = previous?.multipleChoice;
  let cardKind = previous?.cardKind;
  let folderName = previous?.folderName;
  let subfolderName = previous?.subfolderName;
  let documentId = previous?.documentId;
  let documentName = previous?.documentName;
  let documentSlug = previous?.documentSlug;
  let sectionHeading = previous?.sectionHeading;
  let tags = previous?.tags;

  const contentChanged =
    !previous ||
    previous.remId !== rem._id ||
    previous.contentUpdatedAt !== rem.updatedAt ||
    previous.documentName === undefined ||
    previous.cardKind === undefined;

  if (contentChanged || promptText === undefined) {
    promptText = await richTextToPlain(plugin, rem.text, 180);
    answerText = await richTextToPlain(plugin, rem.backText, 180);
    multipleChoice = await detectMcqOptions(plugin, rem, opts.remScope);
    if (multipleChoice) {
      answerText = multipleChoice.options[multipleChoice.correctOptionIndexes[0] ?? 0] ?? '';
    }
    cardKind = detectCardKind(card, Boolean(multipleChoice), rem);

    const hierarchy = await resolveHierarchy(plugin, rem, opts.remById);
    folderName = hierarchy.folderName;
    subfolderName = hierarchy.subfolderName;
    documentId = hierarchy.documentId;
    documentName = hierarchy.documentName;
    documentSlug = hierarchy.documentSlug;
    sectionHeading = hierarchy.sectionHeading;

    try {
      const tagRems: Rem[] =
        typeof rem.getTagRems === 'function'
          ? await withTimeout<Rem[]>(rem.getTagRems(), 1500, [])
          : [];
      tags = await Promise.all(tagRems.map((t) => richTextToPlain(plugin, t.text, 50)));
    } catch {
      tags = [];
    }
  }

  return {
    cardId: card._id,
    remId: rem._id,
    cardKind: cardKind ?? 'basic',
    promptText: promptText ?? '',
    answerText: answerText ?? '',
    multipleChoice,
    contentUpdatedAt: rem.updatedAt,
    folderName,
    subfolderName,
    documentId,
    documentName,
    documentSlug,
    sectionHeading,
    tags: tags ?? [],
    totalReviews,
    srsReviews,
    cramReviews,
    correct,
    misses,
    lapses,
    ratings,
    hardRatePct,
    consecutiveHard,
    consecutiveMisses,
    consecutiveCorrect,
    longestMissStreak,
    longestCorrectStreak,
    accuracy,
    weaknessScore,
    averageResponseTimeMs,
    recentResponseTimeMs,
    slowPassCount,
    isSlowPass,
    state,
    isDisabled,
    nextDueAt,
    intervalDays,
    retrievabilityNowPct,
    unscheduledDecayRisk,
    firstReviewedAt,
    lastReviewedAt,
    lastCorrectAt,
    lastWrongAt,
    createdAt: card.createdAt,
    history: points.slice(-MAX_HISTORY_POINTS),
  };
}
