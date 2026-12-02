import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CardMetrics,
  CardTypeStat,
  DailyRollup,
  SessionFatigueBucket,
  TimeOfDayBucket,
} from '../core/types';

interface AnalyticsChartsProps {
  daily: DailyRollup[];
  cards: CardMetrics[];
  cardTypes: CardTypeStat[];
  fatigue: SessionFatigueBucket[];
  timeOfDay: TimeOfDayBucket[];
}

export const AnalyticsCharts: React.FC<AnalyticsChartsProps> = ({
  daily,
  cards,
  cardTypes,
  fatigue,
  timeOfDay,
}) => {
  const recentDaily = daily.slice(-21).map((d) => ({
    ...d,
    shortDate: d.date.slice(5),
  }));

  const ratingTotals = cards.reduce(
    (acc, c) => {
      acc.again += c.ratings.again;
      acc.hard += c.ratings.hard;
      acc.good += c.ratings.good;
      acc.easy += c.ratings.easy;
      return acc;
    },
    { again: 0, hard: 0, good: 0, easy: 0 }
  );

  const ratingData = [
    { name: 'Again', count: ratingTotals.again },
    { name: 'Hard', count: ratingTotals.hard },
    { name: 'Good', count: ratingTotals.good },
    { name: 'Easy', count: ratingTotals.easy },
  ];

  return (
    <div className="rr-charts-grid">
      <div className="rr-panel">
        <h4>SRS Retention % (Last 21 Active Days)</h4>
        {recentDaily.length === 0 ? (
          <p className="rr-empty">No review history yet.</p>
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={recentDaily}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis dataKey="shortDate" fontSize={11} />
              <YAxis domain={[0, 100]} fontSize={11} />
              <Tooltip />
              <Line
                type="monotone"
                dataKey="retentionPct"
                name="Retention %"
                stroke="#3b82f6"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="rr-panel">
        <h4>Daily Workload (New vs. Reviews)</h4>
        {recentDaily.length === 0 ? (
          <p className="rr-empty">No daily workload logged yet.</p>
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={recentDaily}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis dataKey="shortDate" fontSize={11} />
              <YAxis fontSize={11} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="reviewsDone" name="SRS Reviews" fill="#10b981" />
              <Bar dataKey="newCardsIntroduced" name="New Cards" fill="#f59e0b" />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="rr-panel">
        <h4>Card-Type Diagnostics (Exposes Cloze Cueing)</h4>
        <table className="rr-table">
          <thead>
            <tr>
              <th>Type</th>
              <th className="num">Cards</th>
              <th className="num">Ret %</th>
              <th className="num">Med Speed</th>
              <th className="num">Leeches</th>
            </tr>
          </thead>
          <tbody>
            {cardTypes.map((ct) => (
              <tr key={ct.kind}>
                <td><strong>{ct.label}</strong></td>
                <td className="num">{ct.cardCount}</td>
                <td className="num">{ct.retentionPct}%</td>
                <td className="num">
                  {ct.medianSpeedMs ? `${(ct.medianSpeedMs / 1000).toFixed(1)}s` : '—'}
                </td>
                <td className="num">{ct.leechCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="rr-panel">
        <h4>Session Fatigue (20-min Gap Segmented)</h4>
        <ResponsiveContainer width="100%" height={190}>
          <BarChart data={fatigue}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
            <XAxis dataKey="bucket" fontSize={11} />
            <YAxis domain={[0, 100]} fontSize={11} />
            <Tooltip />
            <Bar dataKey="retentionPct" name="Retention %" fill="#3b82f6" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="rr-panel">
        <h4>Peak-Hour Performance (Time of Day)</h4>
        <ResponsiveContainer width="100%" height={190}>
          <BarChart data={timeOfDay}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
            <XAxis dataKey="slot" fontSize={10} />
            <YAxis domain={[0, 100]} fontSize={11} />
            <Tooltip />
            <Bar dataKey="retentionPct" name="Retention %" fill="#10b981" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="rr-panel">
        <h4>FSRS Rating Distribution</h4>
        <ResponsiveContainer width="100%" height={190}>
          <BarChart data={ratingData}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
            <XAxis dataKey="name" fontSize={11} />
            <YAxis fontSize={11} />
            <Tooltip />
            <Bar dataKey="count" name="Reviews" fill="#6366f1" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
