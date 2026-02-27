import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell, LabelList,
} from 'recharts'

const COLORS = ['#3fb950', '#58a6ff', '#d2a8ff', '#ffa657']

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div style={{
      background: 'var(--bg3)',
      border: '1px solid var(--border2)',
      borderRadius: 8,
      padding: '10px 14px',
      fontSize: 12,
    }}>
      <div style={{ fontWeight: 600, marginBottom: 6 }}>{d.entity}</div>
      <div style={{ color: 'var(--text2)', marginBottom: 2 }}>
        Score: <strong style={{ color: 'var(--text)' }}>{d.before} → {d.after}</strong>
      </div>
      <div style={{ color: '#3fb950', fontWeight: 700 }}>+{d.pct.toFixed(1)}% improvement</div>
    </div>
  )
}

export default function LearningView({ summary }) {
  const chartData = summary.flatMap((rec) =>
    rec.outcomes.map((o) => ({
      entity: rec.entity_name,
      before: o.score_before,
      after:  o.score_after,
      pct:    o.improvement_pct,
    }))
  )

  const hasOutcomes = chartData.length > 0
  const pending = summary.filter(r => r.outcomes.length === 0)

  return (
    <div className="learning-view">
      <div className="view-header">
        <h2>Learning Patterns</h2>
        <p>Which recommendations worked, what the agent learned, and how confident it became</p>
      </div>

      <div className="view-body">

        {/* Chart */}
        {hasOutcomes ? (
          <div className="learning-chart-wrap">
            <div className="learning-chart-title">Score Improvement by Recommendation</div>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={chartData} margin={{ top: 20, right: 20, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#30363d" vertical={false} />
                <XAxis
                  dataKey="entity"
                  stroke="#484f58"
                  tick={{ fill: '#8b949e', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  stroke="#484f58"
                  tick={{ fill: '#8b949e', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  unit="%"
                  domain={[0, 100]}
                />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: '#ffffff08' }} />
                <Bar dataKey="pct" radius={[5, 5, 0, 0]} maxBarSize={80}>
                  <LabelList
                    dataKey="pct"
                    position="top"
                    formatter={v => `+${v.toFixed(0)}%`}
                    style={{ fill: '#8b949e', fontSize: 11 }}
                  />
                  {chartData.map((_, i) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="no-outcomes">No outcome measurements recorded yet.</div>
        )}

        {/* Cards for completed recommendations */}
        {summary.filter(r => r.outcomes.length > 0).length > 0 && (
          <>
            <div style={{ fontWeight: 600, fontSize: '11px', marginBottom: 12, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
              Resolved — with learning
            </div>
            <div className="learning-cards">
              {summary.filter(r => r.outcomes.length > 0).map(rec => (
                <LearningCard key={rec.recommendation_id} rec={rec} />
              ))}
            </div>
          </>
        )}

        {/* Pending (no outcome yet) */}
        {pending.length > 0 && (
          <>
            <div style={{ fontWeight: 600, fontSize: '11px', marginTop: 24, marginBottom: 12, color: 'var(--text2)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
              Pending — awaiting outcome
            </div>
            <div className="learning-cards">
              {pending.map(rec => (
                <LearningCard key={rec.recommendation_id} rec={rec} isPending />
              ))}
            </div>
          </>
        )}

      </div>
    </div>
  )
}

function LearningCard({ rec, isPending }) {
  const outcome = rec.outcomes[0]

  return (
    <div className="learning-card" style={isPending ? { opacity: 0.7 } : {}}>
      <div className="learning-card-header">
        <span className="learning-entity">{rec.entity_name}</span>
        {outcome && (
          <span className="learning-improvement">+{outcome.improvement_pct.toFixed(1)}%</span>
        )}
        {isPending && (
          <span className="status-badge" style={{ color: '#d2a8ff', borderColor: '#d2a8ff55', background: '#d2a8ff18', marginLeft: 'auto' }}>
            Pending
          </span>
        )}
      </div>

      <div className="learning-explanation">{rec.explanation}</div>

      {outcome && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 8, fontSize: 12 }}>
          <span style={{ color: 'var(--text2)' }}>Score:</span>
          <span style={{ color: '#f85149', fontFamily: 'JetBrains Mono', fontWeight: 600 }}>{outcome.score_before}</span>
          <span style={{ color: 'var(--text3)' }}>→</span>
          <span style={{ color: '#3fb950', fontFamily: 'JetBrains Mono', fontWeight: 600 }}>{outcome.score_after}</span>
        </div>
      )}

      {rec.learning && (
        <div className="learning-pattern">
          <span className="pattern-label">
            Pattern: <code>{rec.learning.pattern}</code>
          </span>
          <span className="confidence-badge">
            {(rec.learning.new_confidence * 100).toFixed(0)}% confidence
          </span>
        </div>
      )}

      {!rec.learning && !isPending && (
        <div className="learning-pattern" style={{ color: 'var(--text3)' }}>
          No learning pattern recorded yet.
        </div>
      )}
    </div>
  )
}
