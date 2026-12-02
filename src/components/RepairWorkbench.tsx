import React, { useState } from 'react';
import { CardMetrics, PluginSettings, TriageRecord } from '../core/types';
import { diagnoseCardForRepair } from '../core/repair';

interface RepairWorkbenchProps {
  cards: CardMetrics[];
  triageMap: Record<string, TriageRecord>;
  settings: PluginSettings;
  onJumpToRem: (remId: string) => void;
  onClearTriage: (cardId: string) => void;
  onGenerateDigest: () => Promise<void>;
  onCreateContrast: (card: CardMetrics, front: string, back: string) => Promise<void>;
}

export const RepairWorkbench: React.FC<RepairWorkbenchProps> = ({
  cards,
  triageMap,
  settings,
  onJumpToRem,
  onClearTriage,
  onGenerateDigest,
  onCreateContrast,
}) => {
  const [activeContrastCard, setActiveContrastCard] = useState<CardMetrics | null>(null);
  const [contrastFront, setContrastFront] = useState('');
  const [contrastBack, setContrastBack] = useState('');
  const [busy, setBusy] = useState(false);

  const repairQueue = cards
    .filter(
      (c) =>
        !c.isDisabled &&
        (c.lapses >= settings.leechLapseThreshold ||
          Boolean(triageMap[c.cardId]) ||
          (c.srsReviews >= 3 && c.hardRatePct >= settings.fragileHardRatePct))
    )
    .sort(
      (a, b) =>
        Number(Boolean(triageMap[b.cardId])) - Number(Boolean(triageMap[a.cardId])) ||
        b.lapses - a.lapses ||
        b.weaknessScore - a.weaknessScore
    );

  const openContrastEditor = (card: CardMetrics) => {
    setActiveContrastCard(card);
    setContrastFront(`Distinction: ${card.promptText.slice(0, 50)} vs [Sibling]`);
    setContrastBack(`${card.answerText} vs [Sibling Answer]`);
  };

  const handleSaveContrast = async () => {
    if (!activeContrastCard) return;
    setBusy(true);
    try {
      await onCreateContrast(activeContrastCard, contrastFront, contrastBack);
      setActiveContrastCard(null);
      setContrastFront('');
      setContrastBack('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rr-section">
      <div className="rr-panel rr-repair-banner">
        <div>
          <h3>Leech &amp; Fragile Card Repair Workbench ({repairQueue.length} cards)</h3>
          <p className="rr-muted">
            Aligned with studyOS <code>SCHEDULING-AND-REPAIR.md</code> — rewrite leeches (≥
            {settings.leechLapseThreshold} lapses) instead of endlessly re-forgetting them.
          </p>
        </div>
        <button
          className="rr-btn rr-btn-primary"
          disabled={busy || repairQueue.length === 0}
          onClick={async () => {
            setBusy(true);
            try {
              await onGenerateDigest();
            } finally {
              setBusy(false);
            }
          }}
        >
          Generate Leech Digest Doc in RemNote
        </button>
      </div>

      {activeContrastCard && (
        <div className="rr-panel rr-contrast-modal">
          <h4>Add Contrast Card (X vs Y) under &ldquo;{activeContrastCard.documentName ?? 'Chapter'}&rdquo;</h4>
          <label className="rr-field">
            <span>Front (Prompt)</span>
            <input
              className="rr-input"
              value={contrastFront}
              onChange={(e) => setContrastFront(e.target.value)}
            />
          </label>
          <label className="rr-field">
            <span>Back (Answer)</span>
            <input
              className="rr-input"
              value={contrastBack}
              onChange={(e) => setContrastBack(e.target.value)}
            />
          </label>
          <div className="rr-inline-actions">
            <button
              className="rr-btn rr-btn-primary"
              disabled={busy}
              onClick={handleSaveContrast}
            >
              Create &gt;&gt; Card in RemNote
            </button>
            <button className="rr-btn" onClick={() => setActiveContrastCard(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="rr-repair-list">
        {repairQueue.slice(0, 60).map((card) => {
          const triage = triageMap[card.cardId];
          const diag = diagnoseCardForRepair(card, triage);
          return (
            <div key={card.cardId} className="rr-repair-item">
              <div className="rr-repair-main">
                <div className="rr-title-row">
                  <span className="rr-badge rr-badge-danger">{diag.category}</span>
                  <span className="rr-muted-sm">
                    {card.documentName ?? 'Chapter'} · {card.lapses}L · {card.accuracy}% acc ·{' '}
                    {card.hardRatePct}% HARD
                  </span>
                </div>
                <div className="rr-card-front">{card.promptText}</div>
                <div className="rr-muted-sm">→ {card.answerText || '(MCQ)'}</div>
                <div className="rr-recipe">Recipe: {diag.recipe}</div>
              </div>
              <div className="rr-repair-actions">
                <button className="rr-btn-xs" onClick={() => onJumpToRem(card.remId)}>
                  Edit in RemNote
                </button>
                <button
                  className="rr-btn-xs rr-btn-primary"
                  onClick={() => openContrastEditor(card)}
                >
                  + X vs Y Card
                </button>
                {triage && (
                  <button
                    className="rr-btn-xs"
                    onClick={() => onClearTriage(card.cardId)}
                  >
                    Mark Repaired
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {repairQueue.length === 0 && (
          <p className="rr-empty">No leeches or triaged cards need repair right now.</p>
        )}
      </div>
    </div>
  );
};
