const STATUS_CFG = {
  completed:    { color: '#3fb950', label: 'Completed' },
  resolved:     { color: '#2ea043', label: 'Resolved'  },
  pending:      { color: '#d2a8ff', label: 'Pending'   },
  active:       { color: '#ffa657', label: 'Active'    },
  monitoring:   { color: '#8b949e', label: 'Monitoring'},
}

const EVENT_CFG = {
  rule_breached:           { label: 'Breach',        color: '#f85149' },
  focus_selected:          { label: 'Focus',         color: '#ffa657' },
  investigation_started:   { label: 'Started',       color: '#58a6ff' },
  lineage_traced:          { label: 'Lineage',       color: '#2ea043' },
  risk_assessed:           { label: 'Risk',          color: '#e3b341' },
  recommendation_created:  { label: 'Recommend',     color: '#3fb950' },
  outcome_measured:        { label: 'Outcome',       color: '#79c0ff' },
  learning_updated:        { label: 'Learning',      color: '#d2a8ff' },
}

function fmtTime(ts) {
  return new Date(ts).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function fmtDuration(start, end) {
  const m = Math.round((new Date(end) - new Date(start)) / 60000)
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

export default function Timeline({ investigations, selectedId, onSelect }) {
  return (
    <div className="timeline">
      <div className="timeline-header">
        <h2>Investigation Timeline</h2>
        <span className="timeline-count">{investigations.length} cycles</span>
      </div>

      <div className="timeline-list">
        {investigations.length === 0 && (
          <div className="timeline-empty">No investigations found.</div>
        )}
        {investigations.map((inv) => (
          <InvCard
            key={inv.investigation_id}
            inv={inv}
            isActive={selectedId === inv.investigation_id}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  )
}

function InvCard({ inv, isActive, onSelect }) {
  const { entity_name, status, started_at, ended_at, events } = inv
  const cfg = STATUS_CFG[status] || STATUS_CFG.monitoring

  const breachEvt    = events.find(e => e.event_type === 'rule_breached')
  const ruleName     = breachEvt?.context?.rule_name
  const severity     = breachEvt?.context?.severity

  return (
    <div
      className={`inv-card ${isActive ? 'active' : ''}`}
      onClick={() => onSelect(inv)}
      role="button"
      tabIndex={0}
      onKeyDown={e => e.key === 'Enter' && onSelect(inv)}
    >
      <div className="inv-card-top">
        <div className="inv-card-title-row">
          <span className="inv-entity-name">{entity_name}</span>
          <span
            className="status-badge"
            style={{ color: cfg.color, borderColor: cfg.color + '55', background: cfg.color + '18' }}
          >
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: cfg.color, display: 'inline-block' }} />
            {cfg.label}
          </span>
        </div>
        <span className="inv-card-time">{fmtTime(started_at)}</span>
      </div>

      {ruleName && (
        <div className="inv-card-rule">
          <span className="rule-icon">⚡</span>
          <span style={{ fontSize: 12, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {ruleName}
          </span>
          {severity && <span className={`severity-badge severity-${severity}`}>{severity}</span>}
        </div>
      )}

      <div className="inv-card-meta">
        <span className="meta-item">
          <span style={{ color: 'var(--text3)' }}>⏱</span>
          {fmtDuration(started_at, ended_at)}
        </span>
        <span className="meta-item">
          <span style={{ color: 'var(--text3)' }}>◈</span>
          {events.length} events
        </span>
        <div className="event-dots">
          {events.map((e, i) => {
            const c = EVENT_CFG[e.event_type]
            return c ? (
              <span
                key={i}
                className="event-dot"
                style={{ background: c.color }}
                title={c.label}
              />
            ) : null
          })}
        </div>
      </div>
    </div>
  )
}
