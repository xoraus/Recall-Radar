import React, { useEffect, useMemo, useState } from 'react';
import { CardMetrics, DrillConfig } from '../core/types';

interface DrillRunnerProps {
  config: DrillConfig;
  cardsById: Record<string, CardMetrics>;
  feedScheduler: boolean;
  onOutcome: (cardId: string, outcome: 'again' | 'good') => Promise<void>;
  onJumpToRem: (remId: string) => void;
  onExit: () => void;
}

export const DrillRunner: React.FC<DrillRunnerProps> = ({
  config,
  cardsById,
  feedScheduler,
  onOutcome,
  onJumpToRem,
  onExit,
}) => {
  const [queue, setQueue] = useState<string[]>(config.cardIds);
  const [streaks, setStreaks] = useState<Record<string, number>>({});
  const [revealed, setRevealed] = useState(false);
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stats, setStats] = useState({ passed: 0, missed: 0, slowFlags: 0 });

  const currentId = queue[0];
  const card = currentId ? cardsById[currentId] : undefined;

  useEffect(() => {
    setElapsedMs(0);
    setRevealed(false);
    setSelectedOpt(null);
    if (!currentId) return;
    const start = Date.now();
    const timer = window.setInterval(() => setElapsedMs(Date.now() - start), 200);
    return () => window.clearInterval(timer);
  }, [currentId, queue.length]);

  const speedLimitMs = config.speedLimitMs ?? 8000;
  const elapsedSec = (elapsedMs / 1000).toFixed(1);
  const speedClass =
    elapsedMs > speedLimitMs * 1.8
      ? 'rr-speed-red'
      : elapsedMs > speedLimitMs
      ? 'rr-speed-amber'
      : 'rr-speed-green';

  const requiredStreak = config.requireConsecutive ?? 1;

  const remainingUnique = useMemo(() => new Set(queue).size, [queue]);

  const submitGrade = async (passed: boolean) => {
    if (!card) return;
    const wasSlow = Boolean(config.speedLimitMs && elapsedMs > config.speedLimitMs);
    const effectivePass = passed && !wasSlow;

    await onOutcome(card.cardId, effectivePass ? 'good' : 'again');

    setStats((s) => ({
      passed: s.passed + (effectivePass ? 1 : 0),
      missed: s.missed + (effectivePass ? 0 : 1),
      slowFlags: s.slowFlags + (passed && wasSlow ? 1 : 0),
    }));

    const nextQueue = queue.slice(1);
    if (effectivePass) {
      const nextStreak = (streaks[card.cardId] ?? 0) + 1;
      setStreaks((prev) => ({ ...prev, [card.cardId]: nextStreak }));
      if (nextStreak < requiredStreak) {
        // Re-insert a few slots later until mastered
        const insertAt = Math.min(nextQueue.length, 3);
        nextQueue.splice(insertAt, 0, card.cardId);
      }
    } else {
      setStreaks((prev) => ({ ...prev, [card.cardId]: 0 }));
      const insertAt = Math.min(nextQueue.length, 2);
      nextQueue.splice(insertAt, 0, card.cardId);
    }
    setQueue(nextQueue);
  };

  if (!card) {
    return (
      <div className="rr-panel rr-drill-complete">
        <h3>Drill Complete: {config.label}</h3>
        <p>
          Passed: <strong>{stats.passed}</strong> · Missed/Re-queued: <strong>{stats.missed}</strong>
          {stats.slowFlags > 0 && (
            <>
              {' '}· Slow (&gt;{Math.round(speedLimitMs / 1000)}s): <strong>{stats.slowFlags}</strong>
            </>
          )}
        </p>
        <button className="rr-btn rr-btn-primary" onClick={onExit}>
          Back to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="rr-panel rr-drill-box">
      <div className="rr-drill-top">
        <div>
          <strong>{config.label}</strong>
          <span className="rr-muted">
            {' '}· {remainingUnique} cards left · {feedScheduler ? 'Updating SRS' : 'Cram-Only (SRS Safe)'}
          </span>
        </div>
        <div className="rr-inline-actions">
          <span className={`rr-speed-pill ${speedClass}`}>{elapsedSec}s</span>
          <button className="rr-btn-xs" onClick={() => onJumpToRem(card.remId)}>
            Open Rem
          </button>
          <button className="rr-btn-xs" onClick={onExit}>
            Exit
          </button>
        </div>
      </div>

      <div className="rr-drill-meta">
        <span>{card.documentName ?? 'Chapter'}</span>
        {card.sectionHeading && <span> › {card.sectionHeading}</span>}
        <span> · {card.lapses} lapses · {card.accuracy}% acc</span>
        {requiredStreak > 1 && (
          <span>
            {' '}· Mastery streak: {streaks[card.cardId] ?? 0}/{requiredStreak}
          </span>
        )}
      </div>

      <div className="rr-drill-front">{card.promptText}</div>

      {card.multipleChoice ? (
        <div className="rr-mcq-options">
          {card.multipleChoice.options.map((opt, idx) => {
            const isCorrect = card.multipleChoice!.correctOptionIndexes.includes(idx);
            let cls = 'rr-mcq-opt';
            if (revealed) {
              if (isCorrect) cls += ' rr-mcq-correct';
              else if (selectedOpt === idx) cls += ' rr-mcq-wrong';
            }
            return (
              <button
                key={idx}
                className={cls}
                disabled={revealed}
                onClick={() => {
                  setSelectedOpt(idx);
                  setRevealed(true);
                }}
              >
                {opt}
              </button>
            );
          })}
        </div>
      ) : (
        revealed && <div className="rr-drill-back">{card.answerText}</div>
      )}

      <div className="rr-drill-footer">
        {!revealed ? (
          <button className="rr-btn rr-btn-primary" onClick={() => setRevealed(true)}>
            Show Answer
          </button>
        ) : (
          <>
            <button className="rr-btn rr-btn-danger" onClick={() => submitGrade(false)}>
              Again (Re-queue)
            </button>
            <button className="rr-btn rr-btn-primary" onClick={() => submitGrade(true)}>
              {config.speedLimitMs && elapsedMs > config.speedLimitMs
                ? `Correct (Slow >${Math.round(speedLimitMs / 1000)}s — Re-queue)`
                : 'Good (Pass)'}
            </button>
          </>
        )}
      </div>
    </div>
  );
};
