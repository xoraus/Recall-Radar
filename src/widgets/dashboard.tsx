import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { renderWidget, usePlugin } from '@remnote/plugin-sdk';
import {
  CardFilterPreset,
  CardMetrics,
  ChapterReadiness,
  DEFAULT_SETTINGS,
  DrillConfig,
  DrillMode,
  getActiveProfile,
  McqMistakeRecord,
  PluginSettings,
  SortKey,
  TriageAction,
  TriageRecord,
} from '../core/types';
import { computeExamPhase } from '../core/scoring';
import {
  clearTriageRecord,
  consumeFocusChapterRequest,
  getLastRebuildTime,
  getSettings,
  loadAllMetrics,
  loadMcqMistakes,
  loadTriageMap,
  saveMcqMistakes,
  saveSettings,
  saveTriageRecord,
} from '../core/storage';
import { rebuildMetrics, RebuildProgress, RebuildScope } from '../core/scanner';
import {
  computeCardTypeStats,
  computeChapterReadiness,
  computeDailyRollups,
  computeGlobalTotals,
  computePaceForecast,
  computeSessionAnalytics,
  computeSubjectReadiness,
  filterAndSortCards,
} from '../core/readiness';
import { buildDrillDeck, recordDrillOutcome } from '../core/drills';
import { createContrastCardInRemNote, createLeechDigestDocInRemNote } from '../core/repair';
import {
  buildStudyOSSnapshot,
  exportMetricsCSV,
  exportStudyOSSnapshotJSON,
} from '../core/bridge';
import { ExamHeader } from '../components/ExamHeader';
import { ReadinessMatrix } from '../components/ReadinessMatrix';
import { AnalyticsCharts } from '../components/AnalyticsCharts';
import { CardExplorer } from '../components/CardExplorer';
import { DrillRunner } from '../components/DrillRunner';
import { RepairWorkbench } from '../components/RepairWorkbench';
import { BridgePanel } from '../components/BridgePanel';
import { ConfigPanel } from '../components/ConfigPanel';
import '../styles.css';

type TabId = 'overview' | 'chapters' | 'cards' | 'drills' | 'repair' | 'bridge' | 'config';

function DashboardWidget() {
  const plugin = usePlugin();

  const [tab, setTab] = useState<TabId>('overview');
  const [cardsMap, setCardsMap] = useState<Record<string, CardMetrics>>({});
  const [settings, setSettings] = useState<PluginSettings>(DEFAULT_SETTINGS);
  const [triageMap, setTriageMap] = useState<Record<string, TriageRecord>>({});
  const [mistakes, setMistakes] = useState<McqMistakeRecord[]>([]);
  const [lastRebuildAt, setLastRebuildAt] = useState<number | undefined>();
  const [rebuilding, setRebuilding] = useState<RebuildProgress | null>(null);
  const [loading, setLoading] = useState(true);

  const [preset, setPreset] = useState<CardFilterPreset>('leeches');
  const [sortKey, setSortKey] = useState<SortKey>('weaknessScore');
  const [search, setSearch] = useState('');
  const [chapterFilter, setChapterFilter] = useState<{ id: string; name: string } | undefined>();
  const [activeDrill, setActiveDrill] = useState<DrillConfig | null>(null);

  const refreshFromStorage = useCallback(async () => {
    const [all, cfg, triage, mcq, rebuilt] = await Promise.all([
      loadAllMetrics(plugin),
      getSettings(plugin),
      loadTriageMap(plugin),
      loadMcqMistakes(plugin),
      getLastRebuildTime(plugin),
    ]);
    setCardsMap(all);
    setSettings(cfg);
    setTriageMap(triage);
    setMistakes(mcq);
    setLastRebuildAt(rebuilt);
    setLoading(false);

    const focusReq = await consumeFocusChapterRequest(plugin);
    if (focusReq && Date.now() - focusReq.requestedAt < 30_000) {
      if (focusReq.autoStartDrill) {
        const drill = buildDrillDeck(Object.values(all), 'chapter-weak', cfg, {
          chapterId: focusReq.documentId,
          chapterName: focusReq.documentName,
          limit: 30,
        });
        if (drill.cardIds.length > 0) {
          setActiveDrill(drill);
          setTab('drills');
        } else {
          setChapterFilter({ id: focusReq.documentId, name: focusReq.documentName });
          setPreset('all-reviewed');
          setTab('cards');
        }
      } else {
        setChapterFilter({ id: focusReq.documentId, name: focusReq.documentName });
        setPreset('all-reviewed');
        setTab('cards');
      }
    }
  }, [plugin]);

  useEffect(() => {
    refreshFromStorage();
  }, [refreshFromStorage]);

  const profile = useMemo(() => getActiveProfile(settings), [settings]);
  const allCards = useMemo(() => Object.values(cardsMap), [cardsMap]);
  const exam = useMemo(() => computeExamPhase(profile.examDate), [profile.examDate]);
  const totals = useMemo(
    () => computeGlobalTotals(allCards, settings, triageMap),
    [allCards, settings, triageMap]
  );
  const chapters = useMemo(
    () => computeChapterReadiness(allCards, settings, mistakes),
    [allCards, settings, mistakes]
  );
  const subjects = useMemo(
    () => computeSubjectReadiness(chapters, settings),
    [chapters, settings]
  );
  const daily = useMemo(() => computeDailyRollups(allCards, 60), [allCards]);
  const cardTypes = useMemo(() => computeCardTypeStats(allCards, settings), [allCards, settings]);
  const sessionAnalytics = useMemo(() => computeSessionAnalytics(allCards), [allCards]);
  const paceForecast = useMemo(
    () => computePaceForecast(totals.unseenCards, daily, exam),
    [totals.unseenCards, daily, exam]
  );

  const todayIso = new Date().toISOString().slice(0, 10);
  const todayRollup = useMemo(() => daily.find((d) => d.date === todayIso), [daily, todayIso]);

  const filteredCards = useMemo(
    () =>
      filterAndSortCards(allCards, {
        preset,
        chapterId: chapterFilter?.id,
        search,
        sortKey,
        settings,
        triageMap,
        mistakes,
      }),
    [allCards, preset, chapterFilter, search, sortKey, settings, triageMap, mistakes]
  );

  const snapshot = useMemo(
    () => buildStudyOSSnapshot(allCards, settings, triageMap, mistakes),
    [allCards, settings, triageMap, mistakes]
  );

  const handleSaveSettings = async (next: PluginSettings) => {
    setSettings(next);
    await saveSettings(plugin, next);
  };

  const handleRebuild = async (scope: RebuildScope) => {
    setRebuilding({ processed: 0, total: 0, phase: `Starting ${scope} sync…` });
    try {
      await rebuildMetrics(plugin, scope, (p) => setRebuilding(p));
      await refreshFromStorage();
      await plugin.app.toast(`Recall Radar: sync complete.`);
    } catch (e: any) {
      await plugin.app.toast(`Sync failed: ${e?.message ?? e}`);
    } finally {
      setRebuilding(null);
    }
  };

  const handleJumpToRem = async (remId: string) => {
    try {
      const rem = await plugin.rem.findOne(remId);
      if (rem) await plugin.window.openRem(rem);
    } catch {
      await plugin.app.toast('Could not open Rem.');
    }
  };

  const handleTriage = async (card: CardMetrics, action: TriageAction) => {
    await saveTriageRecord(plugin, {
      cardId: card.cardId,
      remId: card.remId,
      action,
      flaggedAt: Date.now(),
    });
    setTriageMap(await loadTriageMap(plugin));
    await plugin.app.toast(`Flagged card for "${action}".`);
  };

  const handleClearTriage = async (cardId: string) => {
    await clearTriageRecord(plugin, cardId);
    setTriageMap(await loadTriageMap(plugin));
  };

  const startModeDrill = (mode: DrillMode, extra?: { chapter?: ChapterReadiness; limit?: number }) => {
    const drill = buildDrillDeck(allCards, mode, settings, {
      chapterId: extra?.chapter?.documentId,
      chapterName: extra?.chapter?.documentName,
      limit: extra?.limit ?? 30,
      mistakes,
    });
    if (drill.cardIds.length === 0) {
      plugin.app.toast(`No cards matched "${drill.label}".`);
      return;
    }
    setActiveDrill(drill);
    setTab('drills');
  };

  const startFilteredDrill = (cards: CardMetrics[]) => {
    if (cards.length === 0) return;
    setActiveDrill({
      mode: 'weakest-sprint',
      label: `Filtered Drill (${cards.length} cards)`,
      cardIds: cards.map((c) => c.cardId),
    });
    setTab('drills');
  };

  if (loading) {
    return (
      <div className="rr-root">
        <p className="rr-empty">Loading Recall Radar…</p>
      </div>
    );
  }

  return (
    <div className="rr-root">
      <ExamHeader
        settings={settings}
        exam={exam}
        paceForecast={paceForecast}
        todayRollup={todayRollup}
        lastRebuildAt={lastRebuildAt}
        rebuilding={rebuilding}
        onSwitchProfile={(id) => handleSaveSettings({ ...settings, activeProfileId: id })}
        onOpenConfig={() => setTab('config')}
        onRebuild={handleRebuild}
        onQuickExport={() => {
          exportStudyOSSnapshotJSON(snapshot);
          plugin.app.toast('Exported JSON snapshot.');
        }}
      />

      <nav className="rr-tabs">
        {(
          [
            ['overview', 'Overview'],
            ['chapters', `Chapters (${chapters.length})`],
            ['cards', `Cards & Radar (${allCards.length})`],
            ['drills', 'Drills'],
            ['repair', `Repair (${totals.leechCount + totals.triagedCount})`],
            ['bridge', 'Export / Bridge'],
            ['config', 'Config & Profiles'],
          ] as [TabId, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            className={`rr-tab ${tab === id ? 'rr-tab-active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      <main className="rr-main">
        {tab === 'overview' && (
          <div className="rr-section">
            <div className="rr-kpi-grid">
              <div className="rr-kpi">
                <span className="rr-kpi-label">SRS Retention</span>
                <strong className="rr-kpi-val">{totals.srsRetentionPct}%</strong>
                <span className="rr-muted-sm">
                  {totals.srsReviews} SRS · {totals.cramReviews} cram
                </span>
              </div>
              <div className="rr-kpi">
                <span className="rr-kpi-label">Coverage (Seen / Active)</span>
                <strong className="rr-kpi-val">
                  {totals.totalCards > 0
                    ? `${Math.round((totals.seenCards / Math.max(1, totals.totalCards - totals.disabledCards)) * 100)}%`
                    : '0%'}
                </strong>
                <span className="rr-muted-sm">
                  {totals.seenCards} seen · {totals.unseenCards} unseen
                </span>
              </div>
              <div className="rr-kpi">
                <span className="rr-kpi-label">Mature (≥{settings.matureIntervalDays}d)</span>
                <strong className="rr-kpi-val">{totals.matureCards}</strong>
                <span className="rr-muted-sm">{totals.overdueCards} overdue</span>
              </div>
              <div className="rr-kpi">
                <span className="rr-kpi-label">True Leeches (≥{settings.leechLapseThreshold}L)</span>
                <strong className={`rr-kpi-val ${totals.leechCount > 0 ? 'rr-text-danger' : ''}`}>
                  {totals.leechCount}
                </strong>
                <span className="rr-muted-sm">{totals.triagedCount} flagged in queue</span>
              </div>
              <div className="rr-kpi">
                <span className="rr-kpi-label">
                  Slow Passes (&gt;{Math.round(settings.slowRecallThresholdMs / 1000)}s)
                </span>
                <strong className={`rr-kpi-val ${totals.slowPassCount > 0 ? 'rr-text-warn' : ''}`}>
                  {totals.slowPassCount}
                </strong>
                <span className="rr-muted-sm">HARD rate: {totals.hardRatePct}%</span>
              </div>
              <div className="rr-kpi">
                <span className="rr-kpi-label">Exam Decay Risk</span>
                <strong
                  className={`rr-kpi-val ${totals.unscheduledDecayCount > 0 ? 'rr-text-warn' : ''}`}
                >
                  {totals.unscheduledDecayCount}
                </strong>
                <span className="rr-muted-sm">{totals.disabledCards} disabled (&gt;-)</span>
              </div>
            </div>

            <AnalyticsCharts
              daily={daily}
              cards={allCards}
              cardTypes={cardTypes}
              fatigue={sessionAnalytics.fatigue}
              timeOfDay={sessionAnalytics.timeOfDay}
            />
          </div>
        )}

        {tab === 'chapters' && (
          <ReadinessMatrix
            subjects={subjects}
            chapters={chapters}
            onDrillChapter={(ch) => startModeDrill('chapter-weak', { chapter: ch, limit: 30 })}
            onInspectChapter={(ch) => {
              setChapterFilter({ id: ch.documentId, name: ch.documentName });
              setPreset('all-reviewed');
              setTab('cards');
            }}
            onOpenConfig={() => setTab('config')}
          />
        )}

        {tab === 'cards' && (
          <CardExplorer
            cards={filteredCards}
            preset={preset}
            sortKey={sortKey}
            search={search}
            chapterFilterName={chapterFilter?.name}
            triageMap={triageMap}
            onPresetChange={setPreset}
            onSortChange={setSortKey}
            onSearchChange={setSearch}
            onClearChapterFilter={() => setChapterFilter(undefined)}
            onJumpToRem={handleJumpToRem}
            onTriage={handleTriage}
            onDrillFiltered={startFilteredDrill}
          />
        )}

        {tab === 'drills' && (
          <div className="rr-section">
            {activeDrill ? (
              <DrillRunner
                config={activeDrill}
                cardsById={cardsMap}
                feedScheduler={settings.feedPracticeResultsToScheduler}
                onOutcome={async (cid, outcome) => {
                  await recordDrillOutcome(
                    plugin,
                    cid,
                    outcome,
                    settings.feedPracticeResultsToScheduler
                  );
                }}
                onJumpToRem={handleJumpToRem}
                onExit={() => {
                  setActiveDrill(null);
                  refreshFromStorage();
                }}
              />
            ) : (
              <div className="rr-drill-launcher">
                <div className="rr-drill-card">
                  <h4>Leech Crusher</h4>
                  <p className="rr-muted">
                    Drill cards with ≥{settings.leechLapseThreshold} true lapses until you pass{' '}
                    {settings.masteryConsecutiveCorrect}× in a row.
                  </p>
                  <button
                    className="rr-btn rr-btn-primary"
                    onClick={() => startModeDrill('leech-crusher', { limit: 25 })}
                  >
                    Launch ({totals.leechCount} leeches)
                  </button>
                </div>

                <div className="rr-drill-card">
                  <h4>{Math.round(settings.slowRecallThresholdMs / 1000)}-Second Speed Blitz</h4>
                  <p className="rr-muted">
                    Auto-requeues any answer over {Math.round(settings.slowRecallThresholdMs / 1000)}s
                    even if correct.
                  </p>
                  <button
                    className="rr-btn rr-btn-primary"
                    onClick={() => startModeDrill('speed-blitz', { limit: 25 })}
                  >
                    Launch ({totals.slowPassCount} slow cards)
                  </button>
                </div>

                <div className="rr-drill-card">
                  <h4>Weakest-30 Sprint</h4>
                  <p className="rr-muted">
                    Top 30 highest-risk cards ranked by lapses, HARD rate, slow speed, and recency.
                  </p>
                  <button
                    className="rr-btn rr-btn-primary"
                    onClick={() => startModeDrill('weakest-sprint', { limit: 30 })}
                  >
                    Launch Sprint
                  </button>
                </div>

                <div className="rr-drill-card">
                  <h4>Fragile HARDs Drill</h4>
                  <p className="rr-muted">
                    Targets cards with ≥{settings.fragileHardRatePct}% HARD ratings.
                  </p>
                  <button
                    className="rr-btn rr-btn-primary"
                    onClick={() => startModeDrill('fragile-hards', { limit: 25 })}
                  >
                    Launch Fragile Drill
                  </button>
                </div>

                <div className="rr-drill-card">
                  <h4>Exam-Day Decay Rescue</h4>
                  <p className="rr-muted">
                    Drills cards scheduled past your exam date whose projected retrievability drops
                    below 85%.
                  </p>
                  <button
                    className="rr-btn rr-btn-primary"
                    disabled={totals.unscheduledDecayCount === 0}
                    onClick={() => startModeDrill('decay-risk', { limit: 30 })}
                  >
                    Launch ({totals.unscheduledDecayCount} at risk)
                  </button>
                </div>

                <div className="rr-drill-card">
                  <h4>Missed Last 7 Days</h4>
                  <p className="rr-muted">Rapid repair pass over cards missed in the past week.</p>
                  <button
                    className="rr-btn rr-btn-primary"
                    onClick={() => startModeDrill('missed-recent', { limit: 30 })}
                  >
                    Launch 7-Day Repair
                  </button>
                </div>

                <div className="rr-drill-card">
                  <h4>External Mock-Gap Drill</h4>
                  <p className="rr-muted">
                    Drills RemNote cards belonging to chapters with open imported mock mistakes.
                  </p>
                  <button
                    className="rr-btn rr-btn-accent"
                    disabled={mistakes.length === 0}
                    onClick={() => startModeDrill('mcq-gap-drill', { limit: 30 })}
                  >
                    Launch ({mistakes.length} mock misses loaded)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'repair' && (
          <RepairWorkbench
            cards={allCards}
            triageMap={triageMap}
            settings={settings}
            onJumpToRem={handleJumpToRem}
            onClearTriage={handleClearTriage}
            onGenerateDigest={async () => {
              const msg = await createLeechDigestDocInRemNote(
                plugin,
                allCards,
                triageMap,
                settings
              );
              await plugin.app.toast(msg);
            }}
            onCreateContrast={async (card, front, back) => {
              await createContrastCardInRemNote(plugin, card, front, back);
              await clearTriageRecord(plugin, card.cardId);
              setTriageMap(await loadTriageMap(plugin));
              await plugin.app.toast('Created Contrast (X vs Y) card in RemNote.');
            }}
          />
        )}

        {tab === 'bridge' && (
          <BridgePanel
            snapshot={snapshot}
            daily={daily}
            mistakes={mistakes}
            illusionChapters={snapshot.illusionOfCompetenceChapters}
            onExportSnapshot={() => {
              exportStudyOSSnapshotJSON(snapshot);
              plugin.app.toast('Downloaded JSON snapshot.');
            }}
            onExportCSV={() => {
              exportMetricsCSV(allCards);
              plugin.app.toast('Downloaded full metrics CSV.');
            }}
            onImportMistakes={async (records) => {
              await saveMcqMistakes(plugin, records);
              setMistakes(records);
            }}
            onClearMistakes={async () => {
              await saveMcqMistakes(plugin, []);
              setMistakes([]);
            }}
            onDrillMcqGaps={() => startModeDrill('mcq-gap-drill', { limit: 30 })}
          />
        )}

        {tab === 'config' && (
          <ConfigPanel
            settings={settings}
            chapters={chapters}
            onSaveSettings={handleSaveSettings}
            onRebuildAfterConfig={() => handleRebuild(profile.rootFolderName ? 'exam-folder' : 'full-kb')}
          />
        )}
      </main>
    </div>
  );
}

renderWidget(DashboardWidget);
