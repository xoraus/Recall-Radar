import React, { useState } from 'react';
import {
  ChapterReadiness,
  DailyRollup,
  McqMistakeRecord,
  StudyOSSnapshot,
} from '../core/types';
import { formatTrackerMarkdownRows, parseMcqMistakeLog } from '../core/bridge';

interface BridgePanelProps {
  snapshot: StudyOSSnapshot;
  daily: DailyRollup[];
  mistakes: McqMistakeRecord[];
  illusionChapters: ChapterReadiness[];
  onExportSnapshot: () => void;
  onExportCSV: () => void;
  onImportMistakes: (records: McqMistakeRecord[]) => Promise<void>;
  onClearMistakes: () => Promise<void>;
  onDrillMcqGaps: () => void;
}

export const BridgePanel: React.FC<BridgePanelProps> = ({
  snapshot,
  daily,
  mistakes,
  illusionChapters,
  onExportSnapshot,
  onExportCSV,
  onImportMistakes,
  onClearMistakes,
  onDrillMcqGaps,
}) => {
  const [rawMistakes, setRawMistakes] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedTracker, setCopiedTracker] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const trackerRows = formatTrackerMarkdownRows(daily, 7);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshot));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      setStatusMsg('Could not copy to clipboard — use Download JSON instead.');
    }
  };

  const handleCopyTracker = async () => {
    try {
      await navigator.clipboard.writeText(trackerRows);
      setCopiedTracker(true);
      setTimeout(() => setCopiedTracker(false), 2000);
    } catch {
      setStatusMsg('Could not access clipboard — copy directly from the box below.');
    }
  };

  const handleImport = async () => {
    try {
      const parsed = parseMcqMistakeLog(rawMistakes);
      await onImportMistakes(parsed);
      setStatusMsg(`Imported ${parsed.length} external mock mistake records.`);
      setRawMistakes('');
    } catch (e: any) {
      setStatusMsg(`Parse error: ${e?.message ?? e}`);
    }
  };

  return (
    <div className="rr-section">
      <div className="rr-two-col">
        <div className="rr-panel">
          <h3>1. Export Telemetry Snapshot</h3>
          <p className="rr-muted">
            Export a versioned JSON snapshot (v2.1) for external dashboards or <code>studyOS</code>{' '}
            (<code>progress/remnote/recall-radar-latest.json</code>). Works 100% offline.
          </p>
          <div className="rr-inline-actions">
            <button className="rr-btn rr-btn-primary" onClick={onExportSnapshot}>
              Download Snapshot JSON ({snapshot.totals.totalCards} cards)
            </button>
            <button className="rr-btn rr-btn-accent" onClick={handleCopyJson}>
              {copiedJson ? 'Copied JSON!' : 'Copy JSON to Clipboard'}
            </button>
            <button className="rr-btn" onClick={onExportCSV}>
              Download Full CSV
            </button>
          </div>

          <h4 className="rr-mt">Copy Markdown Rows (Last 7 Active Days)</h4>
          <textarea className="rr-textarea" readOnly rows={5} value={trackerRows} />
          <div className="rr-inline-actions">
            <button className="rr-btn" onClick={handleCopyTracker}>
              {copiedTracker ? 'Copied!' : 'Copy Markdown Rows'}
            </button>
          </div>
        </div>

        <div className="rr-panel">
          <h3>2. Import External Mock Mistakes</h3>
          <p className="rr-muted">
            Paste JSONL or JSON (e.g., <code>progress/mistakes/mistake-log.jsonl</code>) to match
            against your chapters&apos; exact <code>topic_id</code> aliases (editable in Config) and
            surface <strong>Illusion of Competence</strong>.
          </p>
          <textarea
            className="rr-textarea"
            rows={5}
            placeholder='{"question_id":"q-01","topic_id":"chapter-slug","miss_count":2}'
            value={rawMistakes}
            onChange={(e) => setRawMistakes(e.target.value)}
          />
          <div className="rr-inline-actions">
            <button
              className="rr-btn rr-btn-primary"
              disabled={!rawMistakes.trim()}
              onClick={handleImport}
            >
              Import Mistake Log
            </button>
            {mistakes.length > 0 && (
              <>
                <button className="rr-btn rr-btn-accent" onClick={onDrillMcqGaps}>
                  Drill Mock-Gap Chapters
                </button>
                <button className="rr-btn" onClick={onClearMistakes}>
                  Clear ({mistakes.length})
                </button>
              </>
            )}
          </div>
          {statusMsg && <p className="rr-status-msg">{statusMsg}</p>}
        </div>
      </div>

      <div className="rr-panel rr-mt">
        <h3>Illusion of Competence Radar (RemNote ≥88% Retention vs. ≥2 Mock Misses)</h3>
        {illusionChapters.length === 0 ? (
          <p className="rr-muted">
            {mistakes.length === 0
              ? 'Import a mock mistake log above to cross-check RemNote memory against timed test accuracy.'
              : 'No illusion-of-competence chapters detected — RemNote retention and mock performance are aligned.'}
          </p>
        ) : (
          <ul className="rr-illusion-list">
            {illusionChapters.map((ch) => (
              <li key={ch.documentId}>
                <strong>{ch.documentName}</strong>: {ch.retentionPct}% RemNote retention, yet{' '}
                <strong className="rr-text-warn">{ch.mcqMistakeCount} open mock misses</strong> →
                Memory is solid; practice timed statement/distractor traps.
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
