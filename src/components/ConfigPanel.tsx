import React, { useState } from 'react';
import {
  ChapterReadiness,
  ExamProfile,
  getActiveProfile,
  PluginSettings,
  SubjectConfig,
} from '../core/types';
import { parsePrioritiesJSON } from '../core/bridge';
import { toSlug } from '../core/richtext';

interface ConfigPanelProps {
  settings: PluginSettings;
  chapters: ChapterReadiness[];
  onSaveSettings: (next: PluginSettings) => Promise<void>;
  onRebuildAfterConfig: () => Promise<void>;
}

export const ConfigPanel: React.FC<ConfigPanelProps> = ({
  settings,
  chapters,
  onSaveSettings,
  onRebuildAfterConfig,
}) => {
  const profile = getActiveProfile(settings);

  const [newProfileName, setNewProfileName] = useState('');
  const [newSubjLabel, setNewSubjLabel] = useState('');
  const [newSubjWeight, setNewSubjWeight] = useState('1');
  const [newSubjMatchers, setNewSubjMatchers] = useState('');
  const [prioritiesText, setPrioritiesText] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const updateProfile = async (updater: (p: ExamProfile) => ExamProfile) => {
    const nextProfiles = settings.profiles.map((p) =>
      p.id === profile.id ? updater(p) : p
    );
    await onSaveSettings({ ...settings, profiles: nextProfiles });
  };

  const handleCreateProfile = async () => {
    const clean = newProfileName.trim();
    if (!clean) return;
    const id = `${toSlug(clean)}-${Date.now().toString(36)}`;
    const created: ExamProfile = {
      id,
      name: clean,
      examDate: '',
      rootFolderName: '',
      dailyNewCardTarget: 30,
      subjects: [],
      chapterSubjectOverrides: {},
      chapterTopicAliases: {},
    };
    await onSaveSettings({
      ...settings,
      activeProfileId: id,
      profiles: [...settings.profiles, created],
    });
    setNewProfileName('');
    setStatus(`Created and switched to profile "${clean}".`);
  };

  const handleDeleteProfile = async () => {
    if (settings.profiles.length <= 1) return;
    const remaining = settings.profiles.filter((p) => p.id !== profile.id);
    await onSaveSettings({
      ...settings,
      activeProfileId: remaining[0].id,
      profiles: remaining,
    });
    setStatus(`Deleted profile "${profile.name}".`);
  };

  const handleAddSubject = async () => {
    const label = newSubjLabel.trim();
    if (!label) return;
    const weight = Math.max(0.1, Number(newSubjWeight) || 1);
    const matchers = newSubjMatchers
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const subj: SubjectConfig = {
      id: toSlug(label),
      label,
      weight,
      matchers,
    };
    await updateProfile((p) => ({
      ...p,
      subjects: [...p.subjects.filter((s) => s.id !== subj.id), subj],
    }));
    setNewSubjLabel('');
    setNewSubjWeight('1');
    setNewSubjMatchers('');
    setStatus(`Added subject "${label}" (weight ${weight}).`);
  };

  const handleRemoveSubject = async (subjectId: string) => {
    await updateProfile((p) => ({
      ...p,
      subjects: p.subjects.filter((s) => s.id !== subjectId),
    }));
  };

  const handleUpdateSubjectWeight = async (subjectId: string, weight: number) => {
    await updateProfile((p) => ({
      ...p,
      subjects: p.subjects.map((s) =>
        s.id === subjectId ? { ...s, weight: Math.max(0.1, weight || 1) } : s
      ),
    }));
  };

  const handleImportPriorities = async () => {
    try {
      const parsed = parsePrioritiesJSON(prioritiesText);
      await updateProfile((p) => ({
        ...p,
        name: parsed.profileName && p.id === 'default' ? parsed.profileName : p.name,
        subjects: parsed.subjects,
      }));
      setPrioritiesText('');
      setStatus(`Imported ${parsed.subjects.length} weighted subjects from priorities.json.`);
    } catch (e: any) {
      setStatus(`Import error: ${e?.message ?? e}`);
    }
  };

  return (
    <div className="rr-section">
      <div className="rr-two-col">
        {/* Profile & Exam Date */}
        <div className="rr-panel">
          <h3>1. Exam Profile &amp; Target Date</h3>
          <div className="rr-field">
            <span>Active Profile</span>
            <div className="rr-inline-actions">
              <select
                className="rr-select"
                value={settings.activeProfileId}
                onChange={(e) =>
                  onSaveSettings({ ...settings, activeProfileId: e.target.value })
                }
              >
                {settings.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.examDate ? `(${p.examDate})` : '(No Exam Date)'}
                  </option>
                ))}
              </select>
              {settings.profiles.length > 1 && (
                <button className="rr-btn rr-btn-danger" onClick={handleDeleteProfile}>
                  Delete
                </button>
              )}
            </div>
          </div>

          <div className="rr-field">
            <span>Profile / Exam Name</span>
            <input
              className="rr-input"
              value={profile.name}
              onChange={(e) => updateProfile((p) => ({ ...p, name: e.target.value }))}
            />
          </div>

          <div className="rr-field">
            <span>Target Exam Date (leave blank for Lifelong / No-Exam mode)</span>
            <div className="rr-inline-actions">
              <input
                className="rr-input"
                type="date"
                value={profile.examDate}
                onChange={(e) => updateProfile((p) => ({ ...p, examDate: e.target.value }))}
              />
              {profile.examDate && (
                <button
                  className="rr-btn"
                  onClick={() => updateProfile((p) => ({ ...p, examDate: '' }))}
                >
                  Clear Date
                </button>
              )}
            </div>
          </div>

          <div className="rr-field">
            <span>Root RemNote Folder Name (blank = scan Full KB)</span>
            <input
              className="rr-input"
              placeholder="e.g., My Exam Folder"
              value={profile.rootFolderName}
              onChange={(e) => updateProfile((p) => ({ ...p, rootFolderName: e.target.value }))}
            />
          </div>

          <div className="rr-field">
            <span>Daily New-Card Target (0 = no cap)</span>
            <input
              className="rr-input"
              type="number"
              min={0}
              max={300}
              value={profile.dailyNewCardTarget}
              onChange={(e) =>
                updateProfile((p) => ({
                  ...p,
                  dailyNewCardTarget: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
          </div>

          <div className="rr-field rr-mt">
            <span>Create Another Profile</span>
            <div className="rr-inline-actions">
              <input
                className="rr-input"
                placeholder="e.g., JKSSB AHTO, UPSC Prelims, FAA…"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
              />
              <button className="rr-btn rr-btn-primary" onClick={handleCreateProfile}>
                + New Profile
              </button>
            </div>
          </div>
        </div>

        {/* Thresholds & Plugin Behavior */}
        <div className="rr-panel">
          <h3>2. Thresholds &amp; Behavior</h3>
          <div className="rr-field">
            <span>Slow-Recall Threshold (seconds — flags slow passes)</span>
            <input
              className="rr-input"
              type="number"
              min={2}
              max={60}
              value={Math.round(settings.slowRecallThresholdMs / 1000)}
              onChange={(e) =>
                onSaveSettings({
                  ...settings,
                  slowRecallThresholdMs: Math.max(2, Number(e.target.value) || 8) * 1000,
                })
              }
            />
          </div>

          <div className="rr-field">
            <span>True Lapses for Leech Flag (default 4)</span>
            <input
              className="rr-input"
              type="number"
              min={1}
              max={20}
              value={settings.leechLapseThreshold}
              onChange={(e) =>
                onSaveSettings({
                  ...settings,
                  leechLapseThreshold: Math.max(1, Number(e.target.value) || 4),
                })
              }
            />
          </div>

          <div className="rr-field">
            <span>Mature Card Interval (days, default 21)</span>
            <input
              className="rr-input"
              type="number"
              min={7}
              max={180}
              value={settings.matureIntervalDays}
              onChange={(e) =>
                onSaveSettings({
                  ...settings,
                  matureIntervalDays: Math.max(7, Number(e.target.value) || 21),
                })
              }
            />
          </div>

          <div className="rr-field">
            <span>Fragile HARD Rate Threshold (%, default 35%)</span>
            <input
              className="rr-input"
              type="number"
              min={10}
              max={90}
              value={settings.fragileHardRatePct}
              onChange={(e) =>
                onSaveSettings({
                  ...settings,
                  fragileHardRatePct: Math.max(10, Number(e.target.value) || 35),
                })
              }
            />
          </div>

          <label className="rr-check-row">
            <input
              type="checkbox"
              checked={settings.enableQueueHud}
              onChange={(e) =>
                onSaveSettings({ ...settings, enableQueueHud: e.target.checked })
              }
            />
            <span>Show zero-friction Queue HUD under flashcards</span>
          </label>

          <label className="rr-check-row">
            <input
              type="checkbox"
              checked={settings.feedPracticeResultsToScheduler}
              onChange={(e) =>
                onSaveSettings({
                  ...settings,
                  feedPracticeResultsToScheduler: e.target.checked,
                })
              }
            />
            <span>Feed dashboard drill outcomes to RemNote SRS (OFF = cram-safe)</span>
          </label>

          <label className="rr-check-row">
            <input
              type="checkbox"
              checked={settings.enableNativeQueueInjection}
              onChange={(e) =>
                onSaveSettings({
                  ...settings,
                  enableNativeQueueInjection: e.target.checked,
                })
              }
            />
            <span>Experimental: inject top leeches into native queue (GetNextCard)</span>
          </label>

          <div className="rr-mt">
            <button className="rr-btn rr-btn-primary" onClick={onRebuildAfterConfig}>
              Recompute Telemetry with New Config
            </button>
          </div>
        </div>
      </div>

      {/* Subjects & Weightage */}
      <div className="rr-panel">
        <h3>3. Subjects &amp; Weightage ({profile.subjects.length} configured)</h3>
        <p className="rr-muted">
          Add subjects with syllabus marks or relative weights (e.g. <code>30</code>, <code>24</code>, or <code>1.25</code>).
          Leave empty to auto-discover subjects from RemNote subfolders with equal weight.
        </p>

        <div className="rr-controls-row">
          <input
            className="rr-input"
            placeholder="Subject Name (e.g., Computer Knowledge)"
            value={newSubjLabel}
            onChange={(e) => setNewSubjLabel(e.target.value)}
          />
          <input
            className="rr-input"
            style={{ maxWidth: 110 }}
            type="number"
            step="0.25"
            min="0.1"
            placeholder="Weight"
            value={newSubjWeight}
            onChange={(e) => setNewSubjWeight(e.target.value)}
          />
          <input
            className="rr-input"
            placeholder="Matchers (comma-separated: computer, excel, cpu)"
            value={newSubjMatchers}
            onChange={(e) => setNewSubjMatchers(e.target.value)}
          />
          <button className="rr-btn rr-btn-primary" onClick={handleAddSubject}>
            + Add Subject
          </button>
        </div>

        {profile.subjects.length > 0 && (
          <div className="rr-table-wrap rr-mt">
            <table className="rr-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th className="num">Weight / Marks</th>
                  <th>Matchers (folder / tag / keywords)</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {profile.subjects.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.label}</strong></td>
                    <td className="num">
                      <input
                        className="rr-input"
                        style={{ maxWidth: 80, textAlign: 'right' }}
                        type="number"
                        step="0.25"
                        min="0.1"
                        value={s.weight}
                        onChange={(e) => handleUpdateSubjectWeight(s.id, Number(e.target.value))}
                      />
                    </td>
                    <td className="rr-muted-sm">{s.matchers.join(', ') || '(auto by label)'}</td>
                    <td>
                      <button
                        className="rr-btn-xs rr-btn-danger"
                        onClick={() => handleRemoveSubject(s.id)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="rr-mt">
          <h4>Quick Import from <code>priorities.json</code></h4>
          <textarea
            className="rr-textarea"
            rows={3}
            placeholder='{"post":"ahto","subjects":{"computer":1.25,"english":1.0,"general-knowledge":1.0}}'
            value={prioritiesText}
            onChange={(e) => setPrioritiesText(e.target.value)}
          />
          <button
            className="rr-btn"
            disabled={!prioritiesText.trim()}
            onClick={handleImportPriorities}
          >
            Import Subjects &amp; Weights
          </button>
        </div>
      </div>

      {/* Explicit Chapter -> Subject & Topic Alias Map */}
      {chapters.length > 0 && (
        <div className="rr-panel">
          <h3>4. Chapter Subject Overrides &amp; External Topic Aliases</h3>
          <p className="rr-muted">
            Assign any chapter directly to a subject bucket and set its exact external{' '}
            <code>topic_id</code> alias (for 1-to-1 matching with <code>MCQEngineX</code>).
          </p>
          <div className="rr-table-wrap">
            <table className="rr-table">
              <thead>
                <tr>
                  <th>RemNote Chapter</th>
                  <th>Assigned Subject</th>
                  <th>External Topic Alias (<code>topic_id</code>)</th>
                </tr>
              </thead>
              <tbody>
                {chapters.slice(0, 40).map((ch) => (
                  <tr key={ch.documentId}>
                    <td>
                      <strong>{ch.documentName}</strong>
                      <div className="rr-muted-sm">{ch.folderName}</div>
                    </td>
                    <td>
                      <select
                        className="rr-select"
                        value={profile.chapterSubjectOverrides[ch.documentId] ?? ch.subjectId}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateProfile((p) => ({
                            ...p,
                            chapterSubjectOverrides: {
                              ...p.chapterSubjectOverrides,
                              [ch.documentId]: val,
                            },
                          }));
                        }}
                      >
                        <option value="uncategorized">Uncategorized</option>
                        {profile.subjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                        {!profile.subjects.some((s) => s.id === ch.subjectId) &&
                          ch.subjectId !== 'uncategorized' && (
                            <option value={ch.subjectId}>{ch.subjectLabel} (auto)</option>
                          )}
                      </select>
                    </td>
                    <td>
                      <input
                        className="rr-input"
                        value={profile.chapterTopicAliases[ch.documentId] ?? ch.documentSlug}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateProfile((p) => ({
                            ...p,
                            chapterTopicAliases: {
                              ...p.chapterTopicAliases,
                              [ch.documentId]: val,
                            },
                          }));
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {status && <p className="rr-status-msg">{status}</p>}
    </div>
  );
};
