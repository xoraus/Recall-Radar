import {
  CardFilterPreset,
  CardKind,
  CardMetrics,
  CardTypeStat,
  ChapterReadiness,
  DailyRollup,
  ExamPhaseInfo,
  ExamProfile,
  getActiveProfile,
  McqMistakeRecord,
  PaceForecast,
  PluginSettings,
  SessionFatigueBucket,
  SortKey,
  SubjectReadiness,
  TimeOfDayBucket,
  TriageRecord,
} from './types';
import { median } from './scoring';
import { toSlug } from './richtext';

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_GAP_MS = 20 * 60 * 1000; // 20-minute inactivity gap starts a new session

function formatIsoDay(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * 3-step exam-agnostic subject resolver:
 * 1. Explicit manual override in profile.chapterSubjectOverrides[docId]
 * 2. Match against profile.subjects[].matchers (checks subfolder, doc name, slug, tags)
 * 3. Auto-discover from subfolderName (if present), else 'uncategorized'
 */
export function resolveSubjectForChapter(
  sample: CardMetrics,
  profile: ExamProfile
): { subjectId: string; subjectLabel: string } {
  const docId = sample.documentId ?? '';
  const overrideId = docId ? profile.chapterSubjectOverrides[docId] : undefined;
  if (overrideId) {
    const found = profile.subjects.find((s) => s.id === overrideId);
    return { subjectId: overrideId, subjectLabel: found?.label ?? overrideId };
  }

  if (profile.subjects.length > 0) {
    const hay = `${sample.subfolderName ?? ''} ${sample.documentName ?? ''} ${sample.documentSlug ?? ''} ${sample.tags.join(' ')}`.toLowerCase();
    for (const subj of profile.subjects) {
      const tokens = [subj.id, subj.label, ...subj.matchers]
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      if (tokens.some((t) => hay.includes(t))) {
        return { subjectId: subj.id, subjectLabel: subj.label };
      }
    }
  }

  if (sample.subfolderName) {
    return {
      subjectId: toSlug(sample.subfolderName),
      subjectLabel: sample.subfolderName,
    };
  }

  return { subjectId: 'uncategorized', subjectLabel: 'Uncategorized' };
}

/**
 * Exact 1-to-1 topic alias matcher (eliminates false substring collisions).
 */
export function matchMistakeCount(
  topicAlias: string,
  mistakes: McqMistakeRecord[]
): number {
  const target = topicAlias.trim().toLowerCase();
  if (!target) return 0;
  let count = 0;
  for (const m of mistakes) {
    if (m.resolved) continue;
    const topic = (m.topicId || '').trim().toLowerCase();
    if (topic && topic === target) {
      count += Math.max(1, m.missCount || 1);
    }
  }
  return count;
}

export function computeChapterReadiness(
  all: CardMetrics[],
  settings: PluginSettings,
  mistakes: McqMistakeRecord[] = []
): ChapterReadiness[] {
  const profile = getActiveProfile(settings);
  const groups = new Map<string, CardMetrics[]>();
  for (const c of all) {
    const key = c.documentId || c.documentName || 'Untitled';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(c);
  }

  const out: ChapterReadiness[] = [];
  for (const [docKey, cards] of groups) {
    const sample = cards[0];
    const documentId = sample.documentId || docKey;
    const documentName = sample.documentName || 'Untitled';
    const documentSlug = sample.documentSlug || toSlug(documentName);
    const topicAlias = profile.chapterTopicAliases[documentId] || documentSlug;
    const folderName = sample.folderName || 'Root';
    const { subjectId, subjectLabel } = resolveSubjectForChapter(sample, profile);

    let unseenCards = 0;
    let learningCards = 0;
    let youngCards = 0;
    let matureCards = 0;
    let overdueCards = 0;
    let disabledCards = 0;
    let leechCount = 0;
    let fragileHardCount = 0;
    let slowPassCount = 0;
    let unscheduledDecayCount = 0;
    let srsReviews = 0;
    let srsCorrect = 0;
    let weaknessSum = 0;
    let reviewedCount = 0;
    let rSum = 0;
    let rN = 0;
    const speeds: number[] = [];

    for (const c of cards) {
      if (c.state === 'disabled') disabledCards++;
      else if (c.state === 'unseen') unseenCards++;
      else if (c.state === 'learning') learningCards++;
      else if (c.state === 'young') youngCards++;
      else if (c.state === 'mature') matureCards++;
      else if (c.state === 'overdue') overdueCards++;

      if (c.lapses >= settings.leechLapseThreshold) leechCount++;
      if (c.srsReviews >= 2 && c.hardRatePct >= settings.fragileHardRatePct) fragileHardCount++;
      if (c.isSlowPass) slowPassCount++;
      if (c.unscheduledDecayRisk) unscheduledDecayCount++;

      if (c.srsReviews > 0) {
        reviewedCount++;
        srsReviews += c.srsReviews;
        srsCorrect += c.correct;
        weaknessSum += c.weaknessScore;
      }
      if (c.retrievabilityNowPct !== undefined) {
        rSum += c.retrievabilityNowPct;
        rN++;
      }
      if (c.recentResponseTimeMs !== undefined) {
        speeds.push(c.recentResponseTimeMs);
      }
    }

    const activeTotal = Math.max(0, cards.length - disabledCards);
    const seenCount = Math.max(0, activeTotal - unseenCards);
    const coveragePct = activeTotal > 0 ? Math.round((seenCount / activeTotal) * 1000) / 10 : 0;
    const maturityPct = activeTotal > 0 ? Math.round((matureCards / activeTotal) * 1000) / 10 : 0;
    const retentionPct = srsReviews > 0 ? Math.round((srsCorrect / srsReviews) * 1000) / 10 : 0;
    const mcqMistakeCount = matchMistakeCount(topicAlias, mistakes);
    const illusionOfCompetence = retentionPct >= 88 && mcqMistakeCount >= 2;

    out.push({
      documentId,
      documentName,
      documentSlug,
      topicAlias,
      folderName,
      subfolderName: sample.subfolderName,
      subjectId,
      subjectLabel,
      totalCards: cards.length,
      unseenCards,
      learningCards,
      youngCards,
      matureCards,
      overdueCards,
      disabledCards,
      coveragePct,
      maturityPct,
      retentionPct,
      avgRetrievabilityNowPct: rN > 0 ? Math.round((rSum / rN) * 10) / 10 : 0,
      unscheduledDecayCount,
      avgWeakness: reviewedCount > 0 ? Math.round((weaknessSum / reviewedCount) * 10) / 10 : 0,
      medianRecentSpeedMs: median(speeds) ?? 0,
      leechCount,
      fragileHardCount,
      slowPassCount,
      mcqMistakeCount,
      illusionOfCompetence,
    });
  }

  return out.sort(
    (a, b) =>
      Number(b.illusionOfCompetence) - Number(a.illusionOfCompetence) ||
      b.leechCount - a.leechCount ||
      b.avgWeakness - a.avgWeakness
  );
}

export function computeSubjectReadiness(
  chapters: ChapterReadiness[],
  settings: PluginSettings
): SubjectReadiness[] {
  const profile = getActiveProfile(settings);
  const bySubj = new Map<string, { label: string; weight: number; list: ChapterReadiness[] }>();

  // Seed configured profile subjects first so 0-chapter subjects still show up
  for (const cfg of profile.subjects) {
    bySubj.set(cfg.id, { label: cfg.label, weight: cfg.weight, list: [] });
  }

  for (const ch of chapters) {
    const existing = bySubj.get(ch.subjectId);
    if (existing) {
      existing.list.push(ch);
    } else {
      bySubj.set(ch.subjectId, {
        label: ch.subjectLabel,
        weight: 1,
        list: [ch],
      });
    }
  }

  const totalWeight = Array.from(bySubj.values()).reduce((s, v) => s + Math.max(0, v.weight), 0);

  return Array.from(bySubj.entries()).map(([subjectId, { label, weight, list }]) => {
    const totalCards = list.reduce((s, c) => s + c.totalCards, 0);
    const disabledCards = list.reduce((s, c) => s + c.disabledCards, 0);
    const unseenCards = list.reduce((s, c) => s + c.unseenCards, 0);
    const matureCards = list.reduce((s, c) => s + c.matureCards, 0);
    const overdueCards = list.reduce((s, c) => s + c.overdueCards, 0);
    const leechCount = list.reduce((s, c) => s + c.leechCount, 0);
    const slowPassCount = list.reduce((s, c) => s + c.slowPassCount, 0);
    const unscheduledDecayCount = list.reduce((s, c) => s + c.unscheduledDecayCount, 0);
    const mcqMistakeCount = list.reduce((s, c) => s + c.mcqMistakeCount, 0);
    const activeTotal = Math.max(0, totalCards - disabledCards);
    const seenCards = Math.max(0, activeTotal - unseenCards);

    const weightedRetention =
      list.reduce((s, c) => s + c.retentionPct * Math.max(0, c.totalCards - c.unseenCards - c.disabledCards), 0) /
      Math.max(1, seenCards);

    return {
      subjectId,
      label,
      weight,
      weightSharePct: totalWeight > 0 ? Math.round((weight / totalWeight) * 1000) / 10 : 0,
      totalCards,
      seenCards,
      matureCards,
      overdueCards,
      disabledCards,
      coveragePct: activeTotal > 0 ? Math.round((seenCards / activeTotal) * 1000) / 10 : 0,
      maturityPct: activeTotal > 0 ? Math.round((matureCards / activeTotal) * 1000) / 10 : 0,
      retentionPct: seenCards > 0 ? Math.round(weightedRetention * 10) / 10 : 0,
      leechCount,
      slowPassCount,
      unscheduledDecayCount,
      mcqMistakeCount,
      chapters: list.length,
    };
  });
}

export function computeDailyRollups(all: CardMetrics[], days = 30, now = Date.now()): DailyRollup[] {
  const start = now - days * DAY_MS;
  const buckets = new Map<
    number,
    {
      reviewsDone: number;
      cramDone: number;
      newCardsIntroduced: number;
      correct: number;
      misses: number;
      hardCount: number;
      totalTimeMs: number;
      rts: number[];
    }
  >();

  const ensure = (dayEpoch: number) => {
    let b = buckets.get(dayEpoch);
    if (!b) {
      b = {
        reviewsDone: 0,
        cramDone: 0,
        newCardsIntroduced: 0,
        correct: 0,
        misses: 0,
        hardCount: 0,
        totalTimeMs: 0,
        rts: [],
      };
      buckets.set(dayEpoch, b);
    }
    return b;
  };

  for (const card of all) {
    if (card.firstReviewedAt !== undefined && card.firstReviewedAt >= start) {
      const firstDay = new Date(card.firstReviewedAt);
      firstDay.setHours(0, 0, 0, 0);
      ensure(firstDay.getTime()).newCardsIntroduced++;
    }

    for (const pt of card.history) {
      if (pt.timestamp < start) continue;
      const b = ensure(pt.day);
      if (pt.isCram) {
        b.cramDone++;
      } else {
        b.reviewsDone++;
        if (pt.correct) b.correct++;
        else b.misses++;
        if (pt.rating === 'hard') b.hardCount++;
      }
      if (pt.responseTimeMs !== undefined) {
        b.totalTimeMs += pt.responseTimeMs;
        b.rts.push(pt.responseTimeMs);
      }
    }
  }

  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([dayEpoch, b]) => ({
      date: formatIsoDay(dayEpoch),
      dayEpoch,
      reviewsDone: b.reviewsDone,
      cramDone: b.cramDone,
      newCardsIntroduced: b.newCardsIntroduced,
      correct: b.correct,
      misses: b.misses,
      hardCount: b.hardCount,
      retentionPct: b.reviewsDone > 0 ? Math.round((b.correct / b.reviewsDone) * 1000) / 10 : 0,
      totalTimeMs: b.totalTimeMs,
      medianResponseTimeMs: median(b.rts) ?? 0,
    }));
}

/** Compares retention and speed across Basic, Cloze, and MCQ cards (exposes Cloze cueing). */
export function computeCardTypeStats(all: CardMetrics[], settings: PluginSettings): CardTypeStat[] {
  const kinds: { kind: CardKind; label: string }[] = [
    { kind: 'basic', label: 'Basic (>>)' },
    { kind: 'cloze', label: 'Cloze ({{...}})' },
    { kind: 'mcq', label: 'MCQ (>>A))' },
  ];

  return kinds.map(({ kind, label }) => {
    const subset = all.filter((c) => !c.isDisabled && c.cardKind === kind);
    const srsReviews = subset.reduce((s, c) => s + c.srsReviews, 0);
    const correct = subset.reduce((s, c) => s + c.correct, 0);
    const leechCount = subset.filter((c) => c.lapses >= settings.leechLapseThreshold).length;
    const speeds = subset
      .map((c) => c.recentResponseTimeMs)
      .filter((v): v is number => v !== undefined);
    return {
      kind,
      label,
      cardCount: subset.length,
      srsReviews,
      retentionPct: srsReviews > 0 ? Math.round((correct / srsReviews) * 1000) / 10 : 0,
      medianSpeedMs: median(speeds) ?? 0,
      leechCount,
    };
  });
}

/**
 * Segments all recent SRS reviews into real study sessions using a 20-minute inactivity gap,
 * then computes accuracy & median speed by in-session card position AND time-of-day.
 */
export function computeSessionAnalytics(all: CardMetrics[]): {
  fatigue: SessionFatigueBucket[];
  timeOfDay: TimeOfDayBucket[];
} {
  const events: { timestamp: number; correct: boolean; rt?: number }[] = [];
  for (const c of all) {
    for (const pt of c.history) {
      if (pt.isCram) continue;
      events.push({ timestamp: pt.timestamp, correct: pt.correct, rt: pt.responseTimeMs });
    }
  }
  events.sort((a, b) => a.timestamp - b.timestamp);

  const fatigueDefs = [
    { label: '1–30', min: 1, max: 30 },
    { label: '31–60', min: 31, max: 60 },
    { label: '61–100', min: 61, max: 100 },
    { label: '101+', min: 101, max: Infinity },
  ];
  const fMap = fatigueDefs.map((d) => ({ ...d, reviews: 0, correct: 0, rts: [] as number[] }));

  const todDefs = [
    { label: 'Morning (5–12)', min: 5, max: 11 },
    { label: 'Afternoon (12–17)', min: 12, max: 16 },
    { label: 'Evening (17–22)', min: 17, max: 21 },
    { label: 'Night (22–5)', min: 22, max: 24 },
  ];
  const tMap = todDefs.map((d) => ({ ...d, reviews: 0, correct: 0, rts: [] as number[] }));

  let posInSession = 0;
  let lastTs = -Infinity;

  for (const ev of events) {
    if (ev.timestamp - lastTs > SESSION_GAP_MS) {
      posInSession = 1;
    } else {
      posInSession++;
    }
    lastTs = ev.timestamp;

    const fb = fMap.find((b) => posInSession >= b.min && posInSession <= b.max);
    if (fb) {
      fb.reviews++;
      if (ev.correct) fb.correct++;
      if (ev.rt !== undefined) fb.rts.push(ev.rt);
    }

    const hour = new Date(ev.timestamp).getHours();
    const tb =
      hour >= 5 && hour <= 11
        ? tMap[0]
        : hour >= 12 && hour <= 16
        ? tMap[1]
        : hour >= 17 && hour <= 21
        ? tMap[2]
        : tMap[3];
    tb.reviews++;
    if (ev.correct) tb.correct++;
    if (ev.rt !== undefined) tb.rts.push(ev.rt);
  }

  return {
    fatigue: fMap.map((b) => ({
      bucket: b.label,
      reviews: b.reviews,
      retentionPct: b.reviews > 0 ? Math.round((b.correct / b.reviews) * 1000) / 10 : 0,
      medianSpeedMs: median(b.rts) ?? 0,
    })),
    timeOfDay: tMap.map((b) => ({
      slot: b.label,
      reviews: b.reviews,
      retentionPct: b.reviews > 0 ? Math.round((b.correct / b.reviews) * 1000) / 10 : 0,
      medianSpeedMs: median(b.rts) ?? 0,
    })),
  };
}

export function computePaceForecast(
  unseenCards: number,
  daily: DailyRollup[],
  exam: ExamPhaseInfo
): PaceForecast {
  const last7 = daily.slice(-7);
  const totalNew7 = last7.reduce((s, d) => s + d.newCardsIntroduced, 0);
  const avgNewPerDay7d = Math.round((totalNew7 / 7) * 10) / 10;

  if (unseenCards === 0) {
    return {
      avgNewPerDay7d,
      unseenCards: 0,
      daysToFinishUnseen: 0,
      daysUntilFreeze: exam.hasExamDate ? Math.max(0, (exam.daysRemaining ?? 0) - 14) : undefined,
      onTrack: true,
      summary: 'All active cards have been introduced.',
    };
  }

  const daysToFinishUnseen = avgNewPerDay7d > 0 ? Math.ceil(unseenCards / avgNewPerDay7d) : undefined;
  const daysUntilFreeze = exam.hasExamDate ? Math.max(0, (exam.daysRemaining ?? 0) - 14) : undefined;

  if (!exam.hasExamDate) {
    return {
      avgNewPerDay7d,
      unseenCards,
      daysToFinishUnseen,
      onTrack: null,
      summary: daysToFinishUnseen
        ? `At ${avgNewPerDay7d} new/day, ~${daysToFinishUnseen} days to introduce ${unseenCards} unseen cards.`
        : `${unseenCards} unseen cards remaining (no new cards introduced in last 7d).`,
    };
  }

  const onTrack =
    daysToFinishUnseen !== undefined && daysUntilFreeze !== undefined
      ? daysToFinishUnseen <= daysUntilFreeze
      : false;

  const summary =
    daysToFinishUnseen === undefined
      ? `${unseenCards} unseen cards left and 0 new/day in last 7d (${daysUntilFreeze}d until D−14 freeze).`
      : onTrack
      ? `On track: ~${daysToFinishUnseen}d to finish ${unseenCards} unseen cards (${daysUntilFreeze! - daysToFinishUnseen}d buffer before D−14 freeze).`
      : `Behind pace: ~${daysToFinishUnseen}d needed vs. ${daysUntilFreeze}d left before D−14 freeze (need ~${Math.ceil(unseenCards / Math.max(1, daysUntilFreeze!))} new/day).`;

  return {
    avgNewPerDay7d,
    unseenCards,
    daysToFinishUnseen,
    daysUntilFreeze,
    onTrack,
    summary,
  };
}

export function computeGlobalTotals(
  all: CardMetrics[],
  settings: PluginSettings,
  triageMap: Record<string, TriageRecord>
) {
  let seenCards = 0;
  let unseenCards = 0;
  let matureCards = 0;
  let overdueCards = 0;
  let disabledCards = 0;
  let srsReviews = 0;
  let cramReviews = 0;
  let srsCorrect = 0;
  let hardTotal = 0;
  let leechCount = 0;
  let slowPassCount = 0;
  let unscheduledDecayCount = 0;

  for (const c of all) {
    if (c.state === 'disabled') disabledCards++;
    else if (c.state === 'unseen') unseenCards++;
    else seenCards++;

    if (c.state === 'mature') matureCards++;
    if (c.state === 'overdue') overdueCards++;
    if (c.lapses >= settings.leechLapseThreshold) leechCount++;
    if (c.isSlowPass) slowPassCount++;
    if (c.unscheduledDecayRisk) unscheduledDecayCount++;

    srsReviews += c.srsReviews;
    cramReviews += c.cramReviews;
    srsCorrect += c.correct;
    hardTotal += c.ratings.hard;
  }

  return {
    totalCards: all.length,
    seenCards,
    unseenCards,
    matureCards,
    overdueCards,
    disabledCards,
    srsReviews,
    cramReviews,
    srsRetentionPct: srsReviews > 0 ? Math.round((srsCorrect / srsReviews) * 1000) / 10 : 0,
    hardRatePct: srsReviews > 0 ? Math.round((hardTotal / srsReviews) * 1000) / 10 : 0,
    leechCount,
    slowPassCount,
    unscheduledDecayCount,
    triagedCount: Object.keys(triageMap).length,
  };
}

export function filterAndSortCards(
  all: CardMetrics[],
  opts: {
    preset: CardFilterPreset;
    chapterId?: string;
    search?: string;
    sortKey: SortKey;
    settings: PluginSettings;
    triageMap: Record<string, TriageRecord>;
    mistakes: McqMistakeRecord[];
    now?: number;
  }
): CardMetrics[] {
  const now = opts.now ?? Date.now();
  const profile = getActiveProfile(opts.settings);
  const q = (opts.search ?? '').trim().toLowerCase();

  let list = all.filter((c) => {
    if (opts.chapterId && c.documentId !== opts.chapterId) return false;

    switch (opts.preset) {
      case 'all-reviewed':
        if (c.srsReviews === 0) return false;
        break;
      case 'leeches':
        if (c.lapses < opts.settings.leechLapseThreshold) return false;
        break;
      case 'fragile-hards':
        if (c.srsReviews < 2 || c.hardRatePct < opts.settings.fragileHardRatePct) return false;
        break;
      case 'slow-passes':
        if (!c.isSlowPass) return false;
        break;
      case 'decay-risk':
        if (!c.unscheduledDecayRisk) return false;
        break;
      case 'triaged':
        if (!opts.triageMap[c.cardId]) return false;
        break;
      case 'missed-today':
        if (!c.lastWrongAt || now - c.lastWrongAt > DAY_MS) return false;
        break;
      case 'missed-week':
        if (!c.lastWrongAt || now - c.lastWrongAt > 7 * DAY_MS) return false;
        break;
      case 'unverified-disabled':
        if (!c.isDisabled) return false;
        break;
      case 'overdue':
        if (c.state !== 'overdue') return false;
        break;
      case 'mcq-gaps': {
        const alias =
          (c.documentId ? profile.chapterTopicAliases[c.documentId] : undefined) ||
          c.documentSlug ||
          '';
        if (matchMistakeCount(alias, opts.mistakes) === 0) return false;
        break;
      }
    }

    if (q) {
      const hay = `${c.promptText} ${c.answerText} ${c.documentName ?? ''} ${c.sectionHeading ?? ''} ${c.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list = [...list].sort((a, b) => {
    switch (opts.sortKey) {
      case 'lapses':
        return b.lapses - a.lapses || b.weaknessScore - a.weaknessScore;
      case 'hardRatePct':
        return b.hardRatePct - a.hardRatePct || b.srsReviews - a.srsReviews;
      case 'recentResponseTimeMs':
        return (b.recentResponseTimeMs ?? 0) - (a.recentResponseTimeMs ?? 0);
      case 'accuracy':
        return a.accuracy - b.accuracy || b.srsReviews - a.srsReviews;
      case 'lastWrongAt':
        return (b.lastWrongAt ?? 0) - (a.lastWrongAt ?? 0);
      case 'totalReviews':
        return b.totalReviews - a.totalReviews;
      case 'weaknessScore':
      default:
        return b.weaknessScore - a.weaknessScore;
    }
  });

  return list;
}
