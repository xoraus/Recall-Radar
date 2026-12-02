/**
 * Recall Radar v2.1 — Exam-Agnostic Core Data Model
 *
 * Zero hardcoded exams or subjects. All exam dates, subject weights, folder
 * mappings, and topic aliases live in user-editable Exam Profiles.
 */

export interface RawRepetition {
  date: number | Date;
  score: number; // QueueInteractionScore
  responseTime?: number;
  isCram?: boolean;
}

export type RatingLabel = 'again' | 'hard' | 'good' | 'easy';
export type CardKind = 'basic' | 'cloze' | 'mcq';

export interface ReviewPoint {
  day: number;
  timestamp: number;
  rating: RatingLabel;
  correct: boolean;
  /** Capped response time (<= 60_000ms) for outlier-safe speed/time analytics. */
  responseTimeMs?: number;
  isCram: boolean;
}

export type CardLifecycleState =
  | 'unseen'
  | 'learning'
  | 'young'
  | 'mature'
  | 'overdue'
  | 'disabled';

export type TriageAction = 'flagged' | 'split' | 'contrast' | 'clarify' | 'verify';

export interface TriageRecord {
  cardId: string;
  remId: string;
  action: TriageAction;
  note?: string;
  flaggedAt: number;
}

export interface RatingBreakdown {
  again: number;
  hard: number;
  good: number;
  easy: number;
}

export interface CardMetrics {
  cardId: string;
  remId: string;
  cardKind: CardKind;
  promptText: string;
  answerText: string;
  multipleChoice?: {
    options: string[];
    correctOptionIndexes: number[];
  };
  contentUpdatedAt?: number;

  // Hierarchy (exam-agnostic)
  folderName?: string;
  /** Direct subfolder beneath root exam folder, if present. */
  subfolderName?: string;
  documentId?: string;
  documentName?: string;
  documentSlug?: string;
  sectionHeading?: string;
  tags: string[];

  // Review counts & rating breakdown (SRS vs Cram)
  totalReviews: number;
  srsReviews: number;
  cramReviews: number;
  correct: number;
  misses: number;
  /** True lapses: AGAIN occurring AFTER at least one prior pass. */
  lapses: number;
  ratings: RatingBreakdown;
  hardRatePct: number;
  consecutiveHard: number;

  consecutiveMisses: number;
  consecutiveCorrect: number;
  longestMissStreak: number;
  longestCorrectStreak: number;

  /** 0-100 SRS accuracy (excludes isCram drills). */
  accuracy: number;
  weaknessScore: number;

  // Outlier-safe recall speed (ms)
  averageResponseTimeMs?: number;
  /** Median response time of last 5 SRS reviews (outlier-resistant). */
  recentResponseTimeMs?: number;
  slowPassCount: number;
  isSlowPass: boolean;

  // Scheduler readiness & honest retrievability
  state: CardLifecycleState;
  isDisabled: boolean;
  nextDueAt?: number;
  intervalDays?: number;
  /** Current retrievability now (0-100), derived from elapsed time / interval. */
  retrievabilityNowPct?: number;
  /** True ONLY when examDate is set, nextDueAt > examDate, and projected R(examDate) < 85%. */
  unscheduledDecayRisk: boolean;

  // Timestamps
  firstReviewedAt?: number;
  lastReviewedAt?: number;
  lastCorrectAt?: number;
  lastWrongAt?: number;
  createdAt: number;

  history: ReviewPoint[];
}

export const MAX_HISTORY_POINTS = 90;
/** Cap single-card response time at 60s so walking away never corrupts speed/time metrics. */
export const MAX_EFFECTIVE_RT_MS = 60_000;

export interface WeaknessWeights {
  lapseWeight: number;
  consecutiveMissWeight: number;
  accuracyWeight: number;
  hardRateWeight: number;
  slowPassPenalty: number;
  daysSinceCorrectWeight: number;
  daysSinceCorrectCap: number;
}

export const DEFAULT_WEIGHTS: WeaknessWeights = {
  lapseWeight: 8,
  consecutiveMissWeight: 12,
  accuracyWeight: 1,
  hardRateWeight: 0.4,
  slowPassPenalty: 8,
  daysSinceCorrectWeight: 1,
  daysSinceCorrectCap: 30,
};

export interface SubjectConfig {
  id: string;
  label: string;
  /** Relative weight or syllabus marks (e.g. 30, 24, 1.25, or 1). */
  weight: number;
  /** Optional subfolder names, tags, or keywords that map chapters to this subject. */
  matchers: string[];
}

export interface ExamProfile {
  id: string;
  name: string;
  /** Optional ISO date YYYY-MM-DD. Blank string = No-Exam / Lifelong mode. */
  examDate: string;
  /** Root RemNote folder name for scoped sync (blank = Full KB). */
  rootFolderName: string;
  /** Daily new-card target (0 = no cap). */
  dailyNewCardTarget: number;
  /** User-defined subjects & weights (empty = auto-discover from subfolders/chapters). */
  subjects: SubjectConfig[];
  /** Explicit 1-to-1 chapter documentId -> subjectId overrides. */
  chapterSubjectOverrides: Record<string, string>;
  /** Explicit 1-to-1 chapter documentId -> external topic_id alias map (e.g., MCQEngineX). */
  chapterTopicAliases: Record<string, string>;
}

export const DEFAULT_PROFILE: ExamProfile = {
  id: 'default',
  name: 'General Study (No Exam Date)',
  examDate: '',
  rootFolderName: '',
  dailyNewCardTarget: 30,
  subjects: [],
  chapterSubjectOverrides: {},
  chapterTopicAliases: {},
};

export interface PluginSettings {
  activeProfileId: string;
  profiles: ExamProfile[];
  slowRecallThresholdMs: number;
  leechLapseThreshold: number;
  matureIntervalDays: number;
  fragileHardRatePct: number;
  enableQueueHud: boolean;
  enableNativeQueueInjection: boolean;
  nativeQueueInjectionLimit: number;
  feedPracticeResultsToScheduler: boolean;
  masteryConsecutiveCorrect: number;
  weights: WeaknessWeights;
}

export const DEFAULT_SETTINGS: PluginSettings = {
  activeProfileId: DEFAULT_PROFILE.id,
  profiles: [DEFAULT_PROFILE],
  slowRecallThresholdMs: 8000,
  leechLapseThreshold: 4,
  matureIntervalDays: 21,
  fragileHardRatePct: 35,
  enableQueueHud: true,
  enableNativeQueueInjection: false,
  nativeQueueInjectionLimit: 5,
  feedPracticeResultsToScheduler: false,
  masteryConsecutiveCorrect: 2,
  weights: DEFAULT_WEIGHTS,
};

export function getActiveProfile(settings: PluginSettings): ExamProfile {
  return (
    settings.profiles.find((p) => p.id === settings.activeProfileId) ??
    settings.profiles[0] ??
    DEFAULT_PROFILE
  );
}

export interface ExamPhaseInfo {
  hasExamDate: boolean;
  examDate: string;
  daysRemaining?: number;
  phase: 'Lifelong' | 'Build' | 'Consolidate' | 'Exam Mode' | 'Taper' | 'Exam Day / Past';
  guidance: string;
}

export interface PaceForecast {
  avgNewPerDay7d: number;
  unseenCards: number;
  daysToFinishUnseen?: number;
  daysUntilFreeze?: number;
  onTrack: boolean | null;
  summary: string;
}

export interface DailyRollup {
  date: string;
  dayEpoch: number;
  reviewsDone: number;
  cramDone: number;
  newCardsIntroduced: number;
  correct: number;
  misses: number;
  hardCount: number;
  retentionPct: number;
  totalTimeMs: number;
  medianResponseTimeMs: number;
}

export interface CardTypeStat {
  kind: CardKind;
  label: string;
  cardCount: number;
  srsReviews: number;
  retentionPct: number;
  medianSpeedMs: number;
  leechCount: number;
}

export interface SessionFatigueBucket {
  bucket: string;
  reviews: number;
  retentionPct: number;
  medianSpeedMs: number;
}

export interface TimeOfDayBucket {
  slot: string;
  reviews: number;
  retentionPct: number;
  medianSpeedMs: number;
}

export interface ChapterReadiness {
  documentId: string;
  documentName: string;
  documentSlug: string;
  topicAlias: string;
  folderName: string;
  subfolderName?: string;
  subjectId: string;
  subjectLabel: string;
  totalCards: number;
  unseenCards: number;
  learningCards: number;
  youngCards: number;
  matureCards: number;
  overdueCards: number;
  disabledCards: number;
  coveragePct: number;
  maturityPct: number;
  retentionPct: number;
  avgRetrievabilityNowPct: number;
  unscheduledDecayCount: number;
  avgWeakness: number;
  medianRecentSpeedMs: number;
  leechCount: number;
  fragileHardCount: number;
  slowPassCount: number;
  mcqMistakeCount: number;
  illusionOfCompetence: boolean;
}

export interface SubjectReadiness {
  subjectId: string;
  label: string;
  weight: number;
  weightSharePct: number;
  totalCards: number;
  seenCards: number;
  matureCards: number;
  overdueCards: number;
  disabledCards: number;
  coveragePct: number;
  maturityPct: number;
  retentionPct: number;
  leechCount: number;
  slowPassCount: number;
  unscheduledDecayCount: number;
  mcqMistakeCount: number;
  chapters: number;
}

export interface McqMistakeRecord {
  questionId: string;
  topicId: string;
  subject?: string;
  errorTag?: string;
  stem?: string;
  missCount: number;
  resolved?: boolean;
  dueAt?: string;
}

export type DrillMode =
  | 'leech-crusher'
  | 'speed-blitz'
  | 'weakest-sprint'
  | 'missed-recent'
  | 'fragile-hards'
  | 'decay-risk'
  | 'chapter-weak'
  | 'mcq-gap-drill';

export interface DrillConfig {
  mode: DrillMode;
  label: string;
  cardIds: string[];
  speedLimitMs?: number;
  requireConsecutive?: number;
}

export type CardFilterPreset =
  | 'all-reviewed'
  | 'leeches'
  | 'fragile-hards'
  | 'slow-passes'
  | 'decay-risk'
  | 'triaged'
  | 'missed-today'
  | 'missed-week'
  | 'unverified-disabled'
  | 'overdue'
  | 'mcq-gaps';

export type SortKey =
  | 'weaknessScore'
  | 'lapses'
  | 'hardRatePct'
  | 'recentResponseTimeMs'
  | 'accuracy'
  | 'lastWrongAt'
  | 'totalReviews';

export interface StudyOSSnapshot {
  schemaVersion: '2.1';
  source: 'recall-radar-v2';
  exportedAt: string;
  profile: {
    id: string;
    name: string;
    examDate: string;
    rootFolderName: string;
    dailyNewCardTarget: number;
  };
  exam: ExamPhaseInfo;
  paceForecast: PaceForecast;
  totals: {
    totalCards: number;
    seenCards: number;
    unseenCards: number;
    matureCards: number;
    overdueCards: number;
    disabledCards: number;
    srsReviews: number;
    cramReviews: number;
    srsRetentionPct: number;
    hardRatePct: number;
    leechCount: number;
    slowPassCount: number;
    unscheduledDecayCount: number;
    triagedCount: number;
  };
  bySubject: SubjectReadiness[];
  byChapter: ChapterReadiness[];
  byCardType: CardTypeStat[];
  sessionFatigue: SessionFatigueBucket[];
  timeOfDay: TimeOfDayBucket[];
  dailySummary: DailyRollup[];
  leeches: CardMetrics[];
  slowCards: CardMetrics[];
  triaged: TriageRecord[];
  illusionOfCompetenceChapters: ChapterReadiness[];
  cards: CardMetrics[];
}
