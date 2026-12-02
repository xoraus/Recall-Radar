import React from 'react';
import {
  DailyRollup,
  ExamPhaseInfo,
  getActiveProfile,
  PaceForecast,
  PluginSettings,
} from '../core/types';
import { RebuildProgress, RebuildScope } from '../core/scanner';

interface ExamHeaderProps {
  settings: PluginSettings;
  exam: ExamPhaseInfo;
  paceForecast: PaceForecast;
  todayRollup?: DailyRollup;
  lastRebuildAt?: number;
  rebuilding: RebuildProgress | null;
  onSwitchProfile: (profileId: string) => void;
  onOpenConfig: () => void;
  onRebuild: (scope: RebuildScope) => void;
  onQuickExport: () => void;
}

export const ExamHeader: React.FC<ExamHeaderProps> = ({
  settings,
  exam,
  paceForecast,
  todayRollup,
  lastRebuildAt,
  rebuilding,
  onSwitchProfile,
  onOpenConfig,
  onRebuild,
  onQuickExport,
}) => {
  const profile = getActiveProfile(settings);
  const newToday = todayRollup?.newCardsIntroduced ?? 0;
  const reviewsToday = todayRollup?.reviewsDone ?? 0;
  const target = profile.dailyNewCardTarget;
  const pacePct = target > 0 ? Math.min(100, Math.round((newToday / target) * 100)) : 0;
  const lastSyncLabel = lastRebuildAt
    ? new Date(lastRebuildAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Never';

  return (
    <header className="rr-header">
      <div className="rr-header-top">
        <div>
          <div className="rr-title-row">
            <h1 className="rr-title">Recall Radar</h1>
            <select
              className="rr-select rr-profile-select"
              value={settings.activeProfileId}
              onChange={(e) => onSwitchProfile(e.target.value)}
              title="Switch active exam / study profile"
            >
              {settings.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            {exam.hasExamDate ? (
              <span className="rr-badge">
                {exam.phase} · D−{exam.daysRemaining} ({exam.examDate})
              </span>
            ) : (
              <button className="rr-btn-xs" onClick={onOpenConfig}>
                + Set Exam Date
              </button>
            )}
          </div>
          <p className="rr-subtitle">{exam.guidance}</p>
        </div>

        <div className="rr-header-actions">
          {profile.rootFolderName && (
            <button
              className="rr-btn rr-btn-primary"
              disabled={Boolean(rebuilding)}
              onClick={() => onRebuild('exam-folder')}
              title={`Fast sync scoped to "${profile.rootFolderName}"`}
            >
              Sync Folder
            </button>
          )}
          <button
            className="rr-btn"
            disabled={Boolean(rebuilding)}
            onClick={() => onRebuild('focused-doc')}
          >
            Sync Current Doc
          </button>
          <button
            className={profile.rootFolderName ? 'rr-btn' : 'rr-btn rr-btn-primary'}
            disabled={Boolean(rebuilding)}
            onClick={() => onRebuild('full-kb')}
          >
            Sync Full KB
          </button>
          <button className="rr-btn rr-btn-accent" onClick={onQuickExport}>
            Export JSON
          </button>
        </div>
      </div>

      <div className="rr-pace-strip">
        <div className="rr-pace-item">
          <span className="rr-muted">New Today:</span>{' '}
          <strong>{target > 0 ? `${newToday} / ${target}` : newToday}</strong>
          {target > 0 && (
            <div className="rr-mini-bar">
              <div className="rr-mini-bar-fill" style={{ width: `${pacePct}%` }} />
            </div>
          )}
        </div>
        <div className="rr-pace-item">
          <span className="rr-muted">SRS Reviews Today:</span> <strong>{reviewsToday}</strong>
        </div>
        <div className="rr-pace-item">
          <span
            className={
              paceForecast.onTrack === false
                ? 'rr-text-warn'
                : paceForecast.onTrack === true
                ? 'rr-speed-green rr-badge'
                : 'rr-muted'
            }
          >
            {paceForecast.summary}
          </span>
        </div>
        <div className="rr-pace-item">
          <span className="rr-muted">Synced:</span> <strong>{lastSyncLabel}</strong>
        </div>
      </div>

      {rebuilding && (
        <div className="rr-progress-banner">
          <span>
            {rebuilding.phase}{' '}
            {rebuilding.total > 0 ? `(${rebuilding.processed} / ${rebuilding.total})` : ''}
          </span>
        </div>
      )}
    </header>
  );
};
