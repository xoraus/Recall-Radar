import { ExamPhaseInfo, WeaknessWeights } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

export function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : Math.round(sorted[mid]);
}

export interface WeaknessInput {
  lapses: number;
  misses: number;
  consecutiveMisses: number;
  accuracy: number;
  hardRatePct: number;
  isSlowPass: boolean;
  lastCorrectAt?: number;
  srsReviews: number;
}

export function computeWeaknessScore(
  input: WeaknessInput,
  weights: WeaknessWeights,
  now = Date.now()
): number {
  if (input.srsReviews === 0) return 0;

  const daysSinceCorrect =
    input.lastCorrectAt !== undefined
      ? Math.min(weights.daysSinceCorrectCap, Math.max(0, (now - input.lastCorrectAt) / DAY_MS))
      : Math.min(weights.daysSinceCorrectCap, input.misses * 3);

  const effectiveLapses = input.lapses + Math.max(0, input.misses - input.lapses) * 0.35;

  const score =
    effectiveLapses * weights.lapseWeight +
    input.consecutiveMisses * weights.consecutiveMissWeight +
    (100 - input.accuracy) * weights.accuracyWeight +
    input.hardRatePct * weights.hardRateWeight +
    (input.isSlowPass ? weights.slowPassPenalty : 0) +
    daysSinceCorrect * weights.daysSinceCorrectWeight;

  return Math.round(score * 10) / 10;
}

/**
 * Honest retrievability proxy: R(dt) = 0.9^(dt / S), where S = scheduled interval in days.
 * Returns percentage 0-100.
 */
export function computeRetrievabilityPct(
  lastReviewedAt: number | undefined,
  intervalDays: number | undefined,
  atMs: number
): number | undefined {
  if (lastReviewedAt === undefined || !intervalDays || intervalDays <= 0) return undefined;
  const elapsedDays = Math.max(0, (atMs - lastReviewedAt) / DAY_MS);
  const r = Math.pow(0.9, elapsedDays / intervalDays);
  return Math.round(Math.max(0, Math.min(1, r)) * 1000) / 10;
}

/**
 * Exam-agnostic phase calculator. If examDateIso is blank, returns Lifelong mode.
 */
export function computeExamPhase(examDateIso: string, now = Date.now()): ExamPhaseInfo {
  const clean = (examDateIso || '').trim();
  if (!clean) {
    return {
      hasExamDate: false,
      examDate: '',
      phase: 'Lifelong',
      guidance: 'No target exam date set — configure one anytime in the Config tab.',
    };
  }

  const parsed = Date.parse(`${clean}T00:00:00`);
  if (Number.isNaN(parsed)) {
    return {
      hasExamDate: false,
      examDate: '',
      phase: 'Lifelong',
      guidance: 'Invalid exam date — update in Config tab (YYYY-MM-DD).',
    };
  }

  const daysRemaining = Math.ceil((parsed - now) / DAY_MS);
  if (daysRemaining <= 0) {
    return {
      hasExamDate: true,
      examDate: clean,
      daysRemaining: 0,
      phase: 'Exam Day / Past',
      guidance: 'Target date reached — update or switch profiles in Config.',
    };
  }
  if (daysRemaining <= 14) {
    return {
      hasExamDate: true,
      examDate: clean,
      daysRemaining,
      phase: 'Taper',
      guidance: 'Freeze new cards (0/day). Full passes + Leech Digest only.',
    };
  }
  if (daysRemaining <= 30) {
    return {
      hasExamDate: true,
      examDate: clean,
      daysRemaining,
      phase: 'Exam Mode',
      guidance: 'Timed mocks dominate; freeze new cards at D-14; repair every mock miss.',
    };
  }
  if (daysRemaining <= 75) {
    return {
      hasExamDate: true,
      examDate: clean,
      daysRemaining,
      phase: 'Consolidate',
      guidance: 'Reviews & leech rewrites dominate; taper new cards gently.',
    };
  }
  return {
    hasExamDate: true,
    examDate: clean,
    daysRemaining,
    phase: 'Build',
    guidance: 'Onboard chapters steadily while keeping daily reviews at 100%.',
  };
}
