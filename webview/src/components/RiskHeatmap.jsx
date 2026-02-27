const STATUS_CFG = {
  breached:      { color: '#f85149', bg: '#f8514918', label: 'BREACHED',      pulse: true  },
  investigating: { color: '#58a6ff', bg: '#58a6ff18', label: 'INVESTIGATING', pulse: true  },
  pending:       { color: '#d2a8ff', bg: '#d2a8ff18', label: 'PENDING',       pulse: false },
  declining:     { color: '#ffa657', bg: '#ffa65718', label: 'DECLINING',     pulse: false },
  stable:        { color: '#3fb950', bg: '#3fb95018', label: 'STABLE',        pulse: false },
  monitoring:    { color: '#8b949e', bg: '#8b949e18', label: 'MONITORING',    pulse: false },
}

const LEGEND = [
  { status: 'breached',      desc: 'Active rule breach' },
  { status: 'investigating', desc: 'Under investigation' },
  { status: 'pending',       desc: 'Recommendation issued' },
  { status: 'declining',     desc: 'Score declining' },
  { status: 'stable',        desc: 'Healthy / resolved' },
]

function fmtTime(ts) {
  return new Date(ts).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

export default function RiskHeatmap({ entities }) {
  const sorted = [...entities].sort((a, b) => {
    const order = ['breached', 'investigating', 'declining', 'pending', 'stable', 'monitoring']
    return order.indexOf(a.status) - order.indexOf(b.status)
  })

  return (
    <div className="heatmap-view">
      <div className="view-header">
        <h2>Business Risk Heatmap</h2>
        <p>Current governance status per entity — derived from latest events</p>
      </div>

      <div className="heatmap-legend">
        {LEGEND.map(({ status, desc }) => {
          const cfg = STATUS_CFG[status]
          return (
            <div key={status} className="legend-item">
              <span className="legend-dot" style={{ background: cfg.color }} />
              <span><strong style={{ color: cfg.color }}>{cfg.label}</strong> — {desc}</span>
            </div>
          )
        })}
      </div>

      <div className="view-body">
        <div className="heatmap-grid">
          {sorted.map(entity => <HeatCell key={entity.entity_id} entity={entity} />)}
        </div>
      </div>
    </div>
  )
}

function HeatCell({ entity }) {
  const cfg = STATUS_CFG[entity.status] || STATUS_CFG.monitoring
  const lastEvtLabel = entity.last_event_type?.replace(/_/g, ' ') || '—'

  return (
    <div
      className="heatmap-cell"
      style={{ borderColor: cfg.color + '55', background: cfg.bg }}
    >
      <div
        className={`cell-pulse ${cfg.pulse ? 'is-active' : ''}`}
        style={{ background: cfg.color }}
      />

      <div className="cell-entity-type">{entity.entity_type}</div>
      <div className="cell-name">{entity.entity_name}</div>
      <div className="cell-status-label" style={{ color: cfg.color }}>{cfg.label}</div>
      <div className="cell-last-event">
        Last: {lastEvtLabel}
        <br />
        <span style={{ color: 'var(--text3)', fontSize: 11 }}>{fmtTime(entity.last_updated)}</span>
      </div>

      {entity.current_score != null && (
        <div className="cell-score" style={{ color: cfg.color }}>
          {entity.current_score}
        </div>
      )}

      {entity.severity && entity.status === 'breached' && (
        <div style={{ marginTop: 8 }}>
          <span className={`severity-badge severity-${entity.severity}`}>{entity.severity}</span>
        </div>
      )}
    </div>
  )
}
