import {
  CardMetrics,
  DailyRollup,
  getActiveProfile,
  McqMistakeRecord,
  PluginSettings,
  StudyOSSnapshot,
  SubjectConfig,
  TriageRecord,
} from './types';
import { computeExamPhase } from './scoring';
import {
  computeCardTypeStats,
  computeChapterReadiness,
  computeDailyRollups,
  computeGlobalTotals,
  computePaceForecast,
  computeSessionAnalytics,
  computeSubjectReadiness,
} from './readiness';
import { toSlug } from './richtext';

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildStudyOSSnapshot(
  all: CardMetrics[],
  settings: PluginSettings,
  triageMap: Record<string, TriageRecord>,
  mistakes: McqMistakeRecord[]
): StudyOSSnapshot {
  const profile = getActiveProfile(settings);
  const exam = computeExamPhase(profile.examDate);
  const chapters = computeChapterReadiness(all, settings, mistakes);
  const subjects = computeSubjectReadiness(chapters, settings);
  const dailySummary = computeDailyRollups(all, 60);
  const totals = computeGlobalTotals(all, settings, triageMap);
  const byCardType = computeCardTypeStats(all, settings);
  const { fatigue, timeOfDay } = computeSessionAnalytics(all);
  const paceForecast = computePaceForecast(totals.unseenCards, dailySummary, exam);

  return {
    schemaVersion: '2.1',
    source: 'recall-radar-v2',
    exportedAt: new Date().toISOString(),
    profile: {
      id: profile.id,
      name: profile.name,
      examDate: profile.examDate,
      rootFolderName: profile.rootFolderName,
      dailyNewCardTarget: profile.dailyNewCardTarget,
    },
    exam,
    paceForecast,
    totals,
    bySubject: subjects,
    byChapter: chapters,
    byCardType,
    sessionFatigue: fatigue,
    timeOfDay,
    dailySummary,
    leeches: all
      .filter((c) => !c.isDisabled && c.lapses >= settings.leechLapseThreshold)
      .sort((a, b) => b.lapses - a.lapses || b.weaknessScore - a.weaknessScore),
    slowCards: all
      .filter((c) => !c.isDisabled && c.isSlowPass)
      .sort((a, b) => (b.recentResponseTimeMs ?? 0) - (a.recentResponseTimeMs ?? 0)),
    triaged: Object.values(triageMap),
    illusionOfCompetenceChapters: chapters.filter((ch) => ch.illusionOfCompetence),
    cards: all,
  };
}

export function exportStudyOSSnapshotJSON(snapshot: StudyOSSnapshot): void {
  const dateTag = snapshot.exportedAt.slice(0, 10);
  triggerDownload(
    `recall-radar-snapshot-${dateTag}.json`,
    JSON.stringify(snapshot, null, 2),
    'application/json'
  );
}

function csvEscape(value: unknown): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

const CSV_HEADERS = [
  'cardId',
  'remId',
  'cardKind',
  'folderName',
  'subfolderName',
  'documentName',
  'documentSlug',
  'sectionHeading',
  'state',
  'isDisabled',
  'promptText',
  'answerText',
  'srsReviews',
  'cramReviews',
  'correct',
  'misses',
  'lapses',
  'hardRatePct',
  'accuracy',
  'weaknessScore',
  'recentResponseTimeMs',
  'isSlowPass',
  'retrievabilityNowPct',
  'unscheduledDecayRisk',
  'intervalDays',
  'lastReviewedAt',
  'lastWrongAt',
] as const;

export function exportMetricsCSV(cards: CardMetrics[], filename = 'recall-radar-cards.csv'): void {
  const rows = cards.map((c) =>
    CSV_HEADERS.map((col) => csvEscape((c as any)[col])).join(',')
  );
  triggerDownload(filename, [CSV_HEADERS.join(','), ...rows].join('\n'), 'text/csv');
}

export function formatTrackerMarkdownRows(daily: DailyRollup[], days = 7): string {
  const recent = daily.slice(-days);
  if (recent.length === 0) {
    return '| YYYY-MM-DD | RemNote SRS | 0 | 0 | — | No reviews logged yet |';
  }
  return recent
    .map((d) => {
      const mins = Math.round(d.totalTimeMs / 60000);
      const medS = d.medianResponseTimeMs ? `${(d.medianResponseTimeMs / 1000).toFixed(1)}s` : '—';
      const note = `Retention ${d.retentionPct}% · ${d.hardCount} HARD · ${mins}m (med ${medS}/card)`;
      return `| ${d.date} | RemNote SRS | ${d.newCardsIntroduced} | ${d.reviewsDone} | — | ${note} |`;
    })
    .join('\n');
}

export function parseMcqMistakeLog(rawText: string): McqMistakeRecord[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  let items: any[] = [];
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) items = parsed;
  } else {
    for (const line of trimmed.split(/\r?\n/)) {
      const clean = line.trim();
      if (!clean) continue;
      items.push(JSON.parse(clean));
    }
  }

  return items.map((m, idx) => ({
    questionId: String(m.question_id ?? m.questionId ?? m.id ?? `q-${idx}`),
    topicId: String(m.topic_id ?? m.topicId ?? m.subject ?? 'general'),
    subject: m.subject ? String(m.subject) : undefined,
    errorTag: m.error_tag ?? m.errorTag ? String(m.error_tag ?? m.errorTag) : undefined,
    stem: m.stem ? String(m.stem) : undefined,
    missCount: Number(m.miss_count ?? m.missCount ?? m.misses ?? 1),
    resolved: Boolean(m.resolved),
    dueAt: m.due_at ?? m.dueAt ? String(m.due_at ?? m.dueAt) : undefined,
  }));
}

/**
 * Parses a studyOS `config/priorities.json` object into exam-agnostic SubjectConfig entries.
 * Supports `{ post?, subjects: { "computer": 1.25, "english": 1.0, ... } }`
 * or `{ subjects: [{ id, label, weight, matchers }] }`.
 */
export function parsePrioritiesJSON(rawText: string): {
  profileName?: string;
  subjects: SubjectConfig[];
} {
  const parsed = JSON.parse(rawText);
  const profileName = typeof parsed.post === 'string' ? parsed.post.toUpperCase() : undefined;

  if (Array.isArray(parsed.subjects)) {
    return {
      profileName,
      subjects: parsed.subjects.map((s: any) => ({
        id: toSlug(String(s.id ?? s.label ?? 'subject')),
        label: String(s.label ?? s.id ?? 'Subject'),
        weight: Number(s.weight ?? s.marks ?? 1) || 1,
        matchers: Array.isArray(s.matchers) ? s.matchers.map(String) : [],
      })),
    };
  }

  if (parsed.subjects && typeof parsed.subjects === 'object') {
    const subjects: SubjectConfig[] = Object.entries(parsed.subjects).map(([key, val]) => {
      const pretty = key
        .split(/[-_]+/)
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ');
      return {
        id: toSlug(key),
        label: pretty,
        weight: Number(val) || 1,
        matchers: [key.toLowerCase()],
      };
    });
    return { profileName, subjects };
  }

  throw new Error('Expected a JSON object with a "subjects" map or array.');
}
