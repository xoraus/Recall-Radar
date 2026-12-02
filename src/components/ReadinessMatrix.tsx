import React, { useState } from 'react';
import { ChapterReadiness, SubjectReadiness } from '../core/types';

interface ReadinessMatrixProps {
  subjects: SubjectReadiness[];
  chapters: ChapterReadiness[];
  onDrillChapter: (chapter: ChapterReadiness) => void;
  onInspectChapter: (chapter: ChapterReadiness) => void;
  onOpenConfig: () => void;
}

export const ReadinessMatrix: React.FC<ReadinessMatrixProps> = ({
  subjects,
  chapters,
  onDrillChapter,
  onInspectChapter,
  onOpenConfig,
}) => {
  const [selectedSubject, setSelectedSubject] = useState<string>('all');

  const visibleChapters =
    selectedSubject === 'all'
      ? chapters
      : chapters.filter((c) => c.subjectId === selectedSubject);

  return (
    <div className="rr-section">
      <div className="rr-table-header rr-inline-actions">
        <span className="rr-muted">
          Subjects auto-group by Config weights, RemNote subfolders, or manual overrides.
        </span>
        <button className="rr-btn-xs" onClick={onOpenConfig}>
          Edit Subjects &amp; Weights
        </button>
      </div>

      <div className="rr-card-grid">
        {subjects.map((s) => (
          <button
            key={s.subjectId}
            className={`rr-subject-card ${selectedSubject === s.subjectId ? 'rr-selected' : ''}`}
            onClick={() =>
              setSelectedSubject((prev) => (prev === s.subjectId ? 'all' : s.subjectId))
            }
          >
            <div className="rr-subject-head">
              <strong>{s.label}</strong>
              <span className="rr-pill" title="Configured weight & share">
                w:{s.weight} ({s.weightSharePct}%)
              </span>
            </div>
            <div className="rr-subject-metrics">
              <span>Cov: {s.coveragePct}%</span>
              <span>Mat: {s.maturityPct}%</span>
              <span>Ret: {s.retentionPct}%</span>
            </div>
            <div className="rr-subject-sub">
              <span>{s.chapters} ch · {s.totalCards} cards</span>
              {s.leechCount > 0 && <span className="rr-text-danger">{s.leechCount} leeches</span>}
              {s.unscheduledDecayCount > 0 && (
                <span className="rr-text-warn">{s.unscheduledDecayCount} decay risk</span>
              )}
              {s.mcqMistakeCount > 0 && (
                <span className="rr-text-warn">{s.mcqMistakeCount} mock misses</span>
              )}
            </div>
          </button>
        ))}
      </div>

      <div className="rr-table-header">
        <h3>
          Chapter Readiness Matrix ({visibleChapters.length} chapters)
          {selectedSubject !== 'all' && (
            <button className="rr-link-btn" onClick={() => setSelectedSubject('all')}>
              Clear subject filter
            </button>
          )}
        </h3>
      </div>

      <div className="rr-table-wrap">
        <table className="rr-table">
          <thead>
            <tr>
              <th>Chapter Document</th>
              <th className="num">Cards</th>
              <th className="num">Cov %</th>
              <th className="num">Mature</th>
              <th className="num">Ret %</th>
              <th className="num">R(now)</th>
              <th className="num">Med Speed</th>
              <th className="num">Leeches</th>
              <th className="num">Decay Risk</th>
              <th className="num">MCQ Misses</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleChapters.map((ch) => (
              <tr key={ch.documentId} className={ch.illusionOfCompetence ? 'rr-row-alert' : ''}>
                <td>
                  <div className="rr-doc-cell">
                    <strong>{ch.documentName}</strong>
                    {ch.illusionOfCompetence && (
                      <span
                        className="rr-badge rr-badge-warn"
                        title="High RemNote retention (>=88%) but repeated external mock misses"
                      >
                        Illusion of Competence
                      </span>
                    )}
                  </div>
                  <div className="rr-muted-sm">
                    {ch.subjectLabel} · alias: {ch.topicAlias}
                  </div>
                </td>
                <td className="num">{ch.totalCards}</td>
                <td className="num">{ch.coveragePct}%</td>
                <td className="num">{ch.maturityPct}%</td>
                <td className="num">{ch.retentionPct}%</td>
                <td className="num">
                  {ch.avgRetrievabilityNowPct ? `${ch.avgRetrievabilityNowPct}%` : '—'}
                </td>
                <td className="num">
                  {ch.medianRecentSpeedMs ? `${(ch.medianRecentSpeedMs / 1000).toFixed(1)}s` : '—'}
                </td>
                <td className={`num ${ch.leechCount > 0 ? 'rr-text-danger' : ''}`}>
                  {ch.leechCount}
                </td>
                <td className={`num ${ch.unscheduledDecayCount > 0 ? 'rr-text-warn' : ''}`}>
                  {ch.unscheduledDecayCount}
                </td>
                <td className={`num ${ch.mcqMistakeCount > 0 ? 'rr-text-warn' : ''}`}>
                  {ch.mcqMistakeCount}
                </td>
                <td>
                  <div className="rr-inline-actions">
                    <button className="rr-btn-xs" onClick={() => onInspectChapter(ch)}>
                      Cards
                    </button>
                    <button className="rr-btn-xs rr-btn-primary" onClick={() => onDrillChapter(ch)}>
                      Drill
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {visibleChapters.length === 0 && (
              <tr>
                <td colSpan={11} className="rr-empty">
                  No chapters synced yet. Click &ldquo;Sync Full KB&rdquo; or configure a Root Folder in Config.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
