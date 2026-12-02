import React from 'react';
import {
  CardFilterPreset,
  CardMetrics,
  SortKey,
  TriageAction,
  TriageRecord,
} from '../core/types';

interface CardExplorerProps {
  cards: CardMetrics[];
  preset: CardFilterPreset;
  sortKey: SortKey;
  search: string;
  chapterFilterName?: string;
  triageMap: Record<string, TriageRecord>;
  onPresetChange: (p: CardFilterPreset) => void;
  onSortChange: (s: SortKey) => void;
  onSearchChange: (q: string) => void;
  onClearChapterFilter: () => void;
  onJumpToRem: (remId: string) => void;
  onTriage: (card: CardMetrics, action: TriageAction) => void;
  onDrillFiltered: (cards: CardMetrics[]) => void;
}

const PRESETS: { id: CardFilterPreset; label: string }[] = [
  { id: 'leeches', label: 'True Leeches' },
  { id: 'fragile-hards', label: 'Fragile HARDs' },
  { id: 'slow-passes', label: 'Slow Passes' },
  { id: 'decay-risk', label: 'Exam Decay Risk' },
  { id: 'triaged', label: 'Flagged for Repair' },
  { id: 'missed-today', label: 'Missed Today' },
  { id: 'missed-week', label: 'Missed 7d' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'unverified-disabled', label: 'Disabled (>-)' },
  { id: 'mcq-gaps', label: 'Mock Gaps' },
  { id: 'all-reviewed', label: 'All Reviewed' },
];

export const CardExplorer: React.FC<CardExplorerProps> = ({
  cards,
  preset,
  sortKey,
  search,
  chapterFilterName,
  triageMap,
  onPresetChange,
  onSortChange,
  onSearchChange,
  onClearChapterFilter,
  onJumpToRem,
  onTriage,
  onDrillFiltered,
}) => {
  return (
    <div className="rr-section">
      <div className="rr-preset-bar">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            className={`rr-chip ${preset === p.id ? 'rr-chip-active' : ''}`}
            onClick={() => onPresetChange(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="rr-controls-row">
        <input
          className="rr-input"
          type="text"
          placeholder="Search front, back, chapter, section, or tag…"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
        <select
          className="rr-select"
          value={sortKey}
          onChange={(e) => onSortChange(e.target.value as SortKey)}
        >
          <option value="weaknessScore">Sort: Weakness Score</option>
          <option value="lapses">Sort: True Lapses</option>
          <option value="hardRatePct">Sort: HARD Rate %</option>
          <option value="recentResponseTimeMs">Sort: Slowest Median Speed</option>
          <option value="accuracy">Sort: Lowest Accuracy</option>
          <option value="lastWrongAt">Sort: Most Recently Missed</option>
          <option value="totalReviews">Sort: Most Reviewed</option>
        </select>

        {chapterFilterName && (
          <span className="rr-badge">
            Chapter: {chapterFilterName}{' '}
            <button className="rr-link-btn" onClick={onClearChapterFilter}>
              ×
            </button>
          </span>
        )}

        <button
          className="rr-btn rr-btn-primary"
          disabled={cards.length === 0}
          onClick={() => onDrillFiltered(cards.slice(0, 40))}
        >
          Drill Filtered ({Math.min(40, cards.length)})
        </button>
      </div>

      <div className="rr-table-wrap">
        <table className="rr-table">
          <thead>
            <tr>
              <th>Card (Front → Back)</th>
              <th>Chapter / Section</th>
              <th className="num">Type</th>
              <th className="num">State</th>
              <th className="num">Weak</th>
              <th className="num">Lapses</th>
              <th className="num">Acc %</th>
              <th className="num">HARD %</th>
              <th className="num">Med Speed</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {cards.slice(0, 120).map((c) => {
              const triage = triageMap[c.cardId];
              return (
                <tr key={c.cardId}>
                  <td className="rr-card-col">
                    <div className="rr-card-front">{c.promptText || '(Empty prompt)'}</div>
                    <div className="rr-muted-sm">→ {c.answerText || '(MCQ)'}</div>
                    {triage && (
                      <span className="rr-badge rr-badge-warn">Flagged: {triage.action}</span>
                    )}
                    {c.unscheduledDecayRisk && (
                      <span className="rr-badge rr-badge-warn">Decay Risk</span>
                    )}
                  </td>
                  <td>
                    <div>{c.documentName || '—'}</div>
                    <div className="rr-muted-sm">{c.sectionHeading || ''}</div>
                  </td>
                  <td className="num"><span className="rr-pill">{c.cardKind}</span></td>
                  <td className="num">
                    <span className={`rr-state rr-state-${c.state}`}>{c.state}</span>
                  </td>
                  <td className="num"><strong>{c.weaknessScore}</strong></td>
                  <td className={`num ${c.lapses >= 4 ? 'rr-text-danger' : ''}`}>{c.lapses}</td>
                  <td className="num">{c.accuracy}%</td>
                  <td className={`num ${c.hardRatePct >= 35 ? 'rr-text-warn' : ''}`}>
                    {c.hardRatePct}%
                  </td>
                  <td className={`num ${c.isSlowPass ? 'rr-text-warn' : ''}`}>
                    {c.recentResponseTimeMs
                      ? `${(c.recentResponseTimeMs / 1000).toFixed(1)}s`
                      : '—'}
                  </td>
                  <td>
                    <div className="rr-inline-actions">
                      <button className="rr-btn-xs" onClick={() => onJumpToRem(c.remId)}>
                        Open
                      </button>
                      <button
                        className="rr-btn-xs"
                        onClick={() => onTriage(c, 'split')}
                      >
                        Split
                      </button>
                      <button
                        className="rr-btn-xs"
                        onClick={() => onTriage(c, 'contrast')}
                      >
                        X vs Y
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {cards.length === 0 && (
              <tr>
                <td colSpan={10} className="rr-empty">
                  No cards match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
