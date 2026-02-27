const EVENT_STEP_CFG = {
  rule_breached:          { label: 'Breach Detected',     color: '#f85149', icon: '⬤' },
  focus_selected:         { label: 'Focus Selected',      color: '#ffa657', icon: '◆' },
  investigation_started:  { label: 'Investigation Started',color: '#58a6ff', icon: '◎' },
  lineage_traced:         { label: 'Lineage Traced',      color: '#2ea043', icon: '⬡' },
  risk_assessed:          { label: 'Risks Identified',    color: '#e3b341', icon: '▲' },
  recommendation_created: { label: 'Recommendation',      color: '#3fb950', icon: '✦' },
  outcome_measured:       { label: 'Outcome Measured',    color: '#79c0ff', icon: '◈' },
  learning_updated:       { label: 'Learning Updated',    color: '#d2a8ff', icon: '✺' },
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
}

function renderMetrics(metrics, eventType) {
  const entries = []
  if (eventType === 'rule_breached') {
    if (metrics.hours_stale)      entries.push(`${metrics.hours_stale}h stale`)
    if (metrics.null_count)       entries.push(`${metrics.null_count} nulls`)
    if (metrics.duplicate_count)  entries.push(`${metrics.duplicate_count} dupes`)
    if (metrics.affected_rows)    entries.push(`${metrics.affected_rows.toLocaleString()} rows`)
  }
  if (eventType === 'risk_assessed') {
    if (metrics.risk_score != null) entries.push(`risk ${(metrics.risk_score * 100).toFixed(0)}%`)
    if (metrics.overall_severity)   entries.push(metrics.overall_severity)
  }
  if (eventType === 'recommendation_created') {
    if (metrics.confidence_score)   entries.push(`confidence ${(metrics.confidence_score * 100).toFixed(0)}%`)
    if (metrics.estimated_impact)   entries.push(`est. impact ${(metrics.estimated_impact * 100).toFixed(0)}%`)
  }
  if (eventType === 'outcome_measured') {
    if (metrics.score_before != null && metrics.score_after != null) {
      entries.push(`${metrics.score_before} → ${metrics.score_after}`)
    }
    if (metrics.improvement_pct) entries.push(`+${metrics.improvement_pct.toFixed(1)}%`)
  }
  if (eventType === 'learning_updated') {
    if (metrics.new_confidence) entries.push(`confidence ${(metrics.new_confidence * 100).toFixed(0)}%`)
    if (metrics.confidence_delta) entries.push(`+${(metrics.confidence_delta * 100).toFixed(0)}% delta`)
  }
  return entries
}

export default function InvestigationPanel({ investigation, onClose }) {
  if (!investigation) {
    return (
      <div className="inv-panel">
        <div className="panel-placeholder">
          <div className="panel-placeholder-icon">◈</div>
          <h3>Select an investigation</h3>
          <p>Click any item in the timeline to replay its reasoning.</p>
        </div>
      </div>
    )
  }

  const { entity_name, entity_type, events } = investigation
  const breachEvt    = events.find(e => e.event_type === 'rule_breached')
  const outcomeEvt   = events.find(e => e.event_type === 'outcome_measured')
  const learningEvt  = events.find(e => e.event_type === 'learning_updated')
  const recEvt       = events.find(e => e.event_type === 'recommendation_created')
  const riskEvt      = events.find(e => e.event_type === 'risk_assessed')

  return (
    <div className="inv-panel">
      <div className="panel-header">
        <div className="panel-header-left">
          <h3>{entity_name}</h3>
          <span className="panel-entity-type">{entity_type}</span>
        </div>
        <button className="panel-close" onClick={onClose} title="Close">✕</button>
      </div>

      <div className="panel-body">

        {/* ── Problem ── */}
        {breachEvt && (
          <div className="panel-section">
            <div className="panel-section-header" style={{ color: '#f85149', borderColor: '#f8514933' }}>
              <span className="section-icon">⚡</span>
              Problem
            </div>
            <div className="panel-section-body">
              <div className="info-row">
                <span className="info-label">Rule</span>
                <span className="info-value">{breachEvt.context?.rule_name || '—'}</span>
              </div>
              <div className="info-row">
                <span className="info-label">Entity</span>
                <span className="info-value">{entity_name}</span>
              </div>
              <div className="info-row">
                <span className="info-label">Severity</span>
                <span className={`severity-badge severity-${breachEvt.context?.severity}`} style={{ marginLeft: 0 }}>
                  {breachEvt.context?.severity || '—'}
                </span>
              </div>
              {breachEvt.explanation && (
                <div className="explanation-text">{breachEvt.explanation}</div>
              )}
            </div>
          </div>
        )}

        {/* ── Reasoning Steps ── */}
        <div className="reasoning-section">
          <h4>Reasoning Replay</h4>
          <div className="reasoning-steps">
            {events.map((event, idx) => {
              const cfg = EVENT_STEP_CFG[event.event_type] || { label: event.event_type, color: '#8b949e', icon: '•' }
              const isLast = idx === events.length - 1
              const metrics = renderMetrics(event.metrics || {}, event.event_type)
              return (
                <div key={event.event_id} className="reasoning-step">
                  <div className="step-connector">
                    <div
                      className="step-icon-bubble"
                      style={{ color: cfg.color, borderColor: cfg.color + '55', background: cfg.color + '18' }}
                    >
                      {cfg.icon}
                    </div>
                    {!isLast && <div className="step-line" />}
                  </div>

                  <div className="step-content">
                    <div className="step-header">
                      <span className="step-label" style={{ color: cfg.color }}>{cfg.label}</span>
                      <span className="step-time">{fmtTime(event.timestamp)}</span>
                    </div>

                    {event.explanation && (
                      <div className="step-explanation">{event.explanation}</div>
                    )}

                    {/* Inline action list for recommendations */}
                    {event.event_type === 'recommendation_created' && event.context?.actions?.length > 0 && (
                      <ul className="action-list" style={{ marginTop: 6 }}>
                        {event.context.actions.map((a, i) => <li key={i}>{a}</li>)}
                      </ul>
                    )}

                    {/* Inline risk list */}
                    {event.event_type === 'risk_assessed' && event.context?.risks?.length > 0 && (
                      <ul className="action-list" style={{ marginTop: 6 }}>
                        {event.context.risks.map((r, i) => (
                          <li key={i} style={{ color: 'var(--text2)' }}>
                            <span className={`severity-badge severity-${r.severity}`} style={{ marginRight: 6 }}>{r.severity}</span>
                            {r.detail}
                          </li>
                        ))}
                      </ul>
                    )}

                    {metrics.length > 0 && (
                      <div className="step-metrics">
                        {metrics.map((m, i) => <span key={i} className="metric-chip">{m}</span>)}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* ── Result ── */}
        {outcomeEvt && (
          <div className="panel-section">
            <div className="panel-section-header" style={{ color: '#79c0ff', borderColor: '#79c0ff33' }}>
              <span className="section-icon">◈</span>
              Result
            </div>
            <div className="panel-section-body">
              {outcomeEvt.metrics?.score_before != null && (
                <div className="outcome-score-row">
                  <span className="score-val score-before">{outcomeEvt.metrics.score_before}</span>
                  <span className="score-arrow">→</span>
                  <span className="score-val score-after">{outcomeEvt.metrics.score_after}</span>
                  {outcomeEvt.metrics.improvement_pct != null && (
                    <span className="score-delta positive">
                      +{outcomeEvt.metrics.improvement_pct.toFixed(1)}%
                    </span>
                  )}
                </div>
              )}
              {outcomeEvt.explanation && (
                <div className="explanation-text">{outcomeEvt.explanation}</div>
              )}
            </div>
          </div>
        )}

        {/* ── Learning ── */}
        {learningEvt && (
          <div className="panel-section">
            <div className="panel-section-header" style={{ color: '#d2a8ff', borderColor: '#d2a8ff33' }}>
              <span className="section-icon">✺</span>
              Learning
            </div>
            <div className="panel-section-body">
              {learningEvt.context?.pattern && (
                <div className="info-row">
                  <span className="info-label">Pattern</span>
                  <code style={{ color: 'var(--c-learning)' }}>{learningEvt.context.pattern}</code>
                </div>
              )}
              {learningEvt.metrics?.new_confidence != null && (
                <div className="info-row">
                  <span className="info-label">Confidence</span>
                  <span className="info-value">{(learningEvt.metrics.new_confidence * 100).toFixed(0)}%</span>
                </div>
              )}
              {learningEvt.explanation && (
                <div className="explanation-text">{learningEvt.explanation}</div>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  )
}
