import React, { useEffect, useState } from 'react';
import { renderWidget, usePlugin, useRunAsync } from '@remnote/plugin-sdk';
import {
  clearTriageRecord,
  getActiveQueueCard,
  getSettings,
  getSingleCardMetrics,
  loadTriageMap,
  saveTriageRecord,
} from '../core/storage';
import { CardMetrics, PluginSettings } from '../core/types';
import '../styles.css';

function QueueHudWidget() {
  const plugin = usePlugin();
  const [elapsedMs, setElapsedMs] = useState(0);
  const [cardId, setCardId] = useState<string | undefined>();
  const [remId, setRemId] = useState<string | undefined>();
  const [metrics, setMetrics] = useState<CardMetrics | undefined>();
  const [isFlagged, setIsFlagged] = useState(false);

  const settings = useRunAsync<PluginSettings>(() => getSettings(plugin), []);

  useEffect(() => {
    let alive = true;
    let lastCardId: string | undefined;
    let startedAt = Date.now();

    const syncActive = async () => {
      const active = await getActiveQueueCard(plugin);
      if (!alive || !active) return;
      if (active.cardId !== lastCardId) {
        lastCardId = active.cardId;
        startedAt = active.loadedAt || Date.now();
        setCardId(active.cardId);
        setRemId(active.remId);
        setElapsedMs(Date.now() - startedAt);
        const [m, triageMap] = await Promise.all([
          getSingleCardMetrics(plugin, active.cardId),
          loadTriageMap(plugin),
        ]);
        if (!alive) return;
        setMetrics(m);
        setIsFlagged(Boolean(triageMap[active.cardId]));
      } else {
        setElapsedMs(Date.now() - startedAt);
      }
    };

    syncActive();
    const interval = window.setInterval(syncActive, 400);
    return () => {
      alive = false;
      window.clearInterval(interval);
    };
  }, [plugin]);

  if (settings && !settings.enableQueueHud) {
    return null;
  }

  const limitMs = settings?.slowRecallThresholdMs ?? 8000;
  const leechThreshold = settings?.leechLapseThreshold ?? 4;
  const sec = (elapsedMs / 1000).toFixed(1);
  const speedClass =
    elapsedMs > limitMs * 1.8
      ? 'rr-speed-red'
      : elapsedMs > limitMs
      ? 'rr-speed-amber'
      : 'rr-speed-green';

  const isLeech = (metrics?.lapses ?? 0) >= leechThreshold;
  const isFragile =
    (metrics?.consecutiveHard ?? 0) >= 2 ||
    ((metrics?.srsReviews ?? 0) >= 3 &&
      (metrics?.hardRatePct ?? 0) >= (settings?.fragileHardRatePct ?? 35));
  const isSlowAvg = Boolean(metrics?.isSlowPass);
  const isDecayRisk = Boolean(metrics?.unscheduledDecayRisk);

  const toggleFlag = async () => {
    if (!cardId) return;
    if (isFlagged) {
      await clearTriageRecord(plugin, cardId);
      setIsFlagged(false);
    } else {
      await saveTriageRecord(plugin, {
        cardId,
        remId: remId ?? metrics?.remId ?? '',
        action: 'flagged',
        flaggedAt: Date.now(),
      });
      setIsFlagged(true);
    }
  };

  return (
    <div className="rr-hud">
      <div className="rr-hud-left">
        <span className={`rr-speed-pill ${speedClass}`} title="Live recall timer vs target">
          ⏱ {sec}s
        </span>

        {isLeech && (
          <span className="rr-badge rr-badge-danger">
            Leech ({metrics!.lapses}L · {metrics!.accuracy}%)
          </span>
        )}
        {isFragile && !isLeech && (
          <span className="rr-badge rr-badge-warn">
            Fragile ({metrics!.hardRatePct}% HARD)
          </span>
        )}
        {isSlowAvg && (
          <span className="rr-badge rr-badge-warn">
            Slow med ({((metrics!.recentResponseTimeMs ?? 0) / 1000).toFixed(1)}s)
          </span>
        )}
        {isDecayRisk && (
          <span className="rr-badge rr-badge-warn">Exam Decay Risk</span>
        )}
      </div>

      {cardId && (
        <div className="rr-hud-actions">
          <button
            className={`rr-hud-btn ${isFlagged ? 'rr-btn-primary' : ''}`}
            onClick={toggleFlag}
            title="Flag this card for calm review in the Repair Workbench"
          >
            {isFlagged ? '⚑ Flagged' : '⚑ Flag for Repair'}
          </button>
        </div>
      )}
    </div>
  );
}

renderWidget(QueueHudWidget);
