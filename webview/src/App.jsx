import { useState, useEffect, useCallback } from 'react'
import { vscode } from './vscode.js'
import { onDataRefresh, onAgentProgress, onAwaitDecision, sendDecision, startRun, cancelRun, onShowPrButton, onPrCreated, sendCreatePr } from './api.js'
import Timeline from './components/Timeline'
import InvestigationPanel from './components/InvestigationPanel'
import RiskHeatmap from './components/RiskHeatmap'
import LearningView from './components/LearningView'
import LineageGraph from './components/LineageGraph'

const VIEWS = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'heatmap',  label: 'Risk Heatmap' },
  { id: 'learning', label: 'Learning' },
  { id: 'lineage',  label: 'Lineage' },
]

export default function App() {
  const [view, setView]                   = useState('timeline')
  const [investigations, setInvestigations] = useState([])
  const [latestState, setLatestState]     = useState([])
  const [learning, setLearning]           = useState([])
  const [selected, setSelected]           = useState(null)
  const [loading, setLoading]             = useState(true)
  const [agentStatus, setAgentStatus]         = useState(null)   // { message, phase }
  const [pendingDecision, setPendingDecision] = useState(null)   // { recommendationId, investigationId }
  const [pendingPr, setPendingPr]             = useState(null)   // { changeCount, summary[] }
  const [createdPr, setCreatedPr]             = useState(null)   // { prUrl }

  // ── Register message listeners (once) ───────────────────────────────────
  useEffect(() => {
    onDataRefresh(({ investigations: invs, latestState: state, learning: learn }) => {
      setInvestigations(invs)
      setLatestState(state)
      setLearning(learn)
      setLoading(false)
    })

    onAgentProgress(({ message, phase }) => {
      setAgentStatus({ message, phase })
      if (phase === 'done') {
        setTimeout(() => setAgentStatus(null), 3000)
      }
    })

    onAwaitDecision(({ recommendationId, investigationId }) => {
      setPendingDecision({ recommendationId, investigationId })
      setView('timeline')
    })

    onShowPrButton(({ changeCount, summary }) => {
      setPendingPr({ changeCount, summary })
      setPendingDecision(null) // clear any lingering per-rec banner
      setView('timeline')
    })

    onPrCreated(({ prUrl }) => {
      setCreatedPr({ prUrl })
      setPendingPr(null)
      setTimeout(() => setCreatedPr(null), 8000)
    })

    // Tell the extension we are ready
    vscode.postMessage({ type: 'ready' })
  }, [])

  // Keep selected investigation up-to-date as data refreshes
  useEffect(() => {
    if (!selected) return
    const fresh = investigations.find(i => i.investigation_id === selected.investigation_id)
    if (fresh) setSelected(fresh)
  }, [investigations]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectInv = useCallback((inv) => {
    setSelected(prev => prev?.investigation_id === inv.investigation_id ? null : inv)
  }, [])

  const handleApprove = useCallback(() => {
    if (!pendingDecision) return
    sendDecision(pendingDecision.recommendationId, 'approve')
    setPendingDecision(null)
  }, [pendingDecision])

  const handleReject = useCallback(() => {
    if (!pendingDecision) return
    sendDecision(pendingDecision.recommendationId, 'reject')
    setPendingDecision(null)
  }, [pendingDecision])

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-logo">
          <span className="logo-icon">◈</span>
          <span className="logo-text">Governance Agent</span>
        </div>

        <nav className="app-nav">
          {VIEWS.map(v => (
            <button
              key={v.id}
              className={`nav-btn ${view === v.id ? 'active' : ''}`}
              onClick={() => setView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <button
            className="nav-btn"
            style={{ background: 'var(--green)', color: '#000', padding: '0.3rem 0.8rem', borderRadius: 4 }}
            onClick={startRun}
          >
            ▶ Run Agent
          </button>
          <button
            className="nav-btn"
            style={{ background: 'var(--red)', color: '#fff', padding: '0.3rem 0.8rem', borderRadius: 4 }}
            onClick={cancelRun}
          >
            ✕ Cancel
          </button>
        </div>
      </header>

      {/* Agent progress banner */}
      {agentStatus && (
        <div style={{
          padding: '0.4rem 1.2rem',
          background: agentStatus.phase === 'done' ? 'var(--green)' : 'var(--blue)',
          color: '#000',
          fontSize: 13,
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
        }}>
          {agentStatus.phase !== 'done' && <span className="live-dot" />}
          <span>{agentStatus.message}</span>
        </div>
      )}

      {/* Human-in-the-loop decision banner */}
      {pendingDecision && (
        <div style={{
          padding: '0.6rem 1.2rem',
          background: '#2d2d0a',
          borderTop: '2px solid var(--warning)',
          display: 'flex',
          alignItems: 'center',
          gap: '1rem',
          flexWrap: 'wrap',
        }}>
          <span style={{ color: 'var(--warning)', fontWeight: 600, fontSize: 13 }}>
            ⏸ Recommendation ready — review the investigation panel, then decide:
          </span>
          <button
            onClick={handleApprove}
            style={{
              background: 'var(--green)', color: '#000', border: 'none',
              padding: '0.35rem 1rem', borderRadius: 4, cursor: 'pointer', fontWeight: 600,
            }}
          >
            ✓ Approve
          </button>
          <button
            onClick={handleReject}
            style={{
              background: 'var(--red)', color: '#fff', border: 'none',
              padding: '0.35rem 1rem', borderRadius: 4, cursor: 'pointer', fontWeight: 600,
            }}
          >
            ✕ Reject
          </button>
        </div>
      )}

      {/* Global "Commit & Create PR" button — shown after all investigations complete */}
      {pendingPr && (
        <div style={{
          padding: '0.6rem 1.2rem',
          background: '#0d2137',
          borderTop: '2px solid var(--blue)',
          display: 'flex',
          alignItems: 'center',
          gap: '1rem',
          flexWrap: 'wrap',
        }}>
          <span style={{ color: 'var(--blue)', fontWeight: 600, fontSize: 13 }}>
            ✅ {pendingPr.changeCount} change(s) approved — ready to commit
          </span>
          {pendingPr.summary.map((s, i) => (
            <span key={i} style={{ fontSize: 11, color: 'var(--fg-muted)', fontStyle: 'italic' }}>• {s}</span>
          ))}
          <button
            onClick={() => { sendCreatePr(); setPendingPr(null); }}
            style={{
              background: 'var(--blue)', color: '#fff', border: 'none',
              padding: '0.35rem 1.2rem', borderRadius: 4, cursor: 'pointer', fontWeight: 600, marginLeft: 'auto',
            }}
          >
            ⬆ Commit &amp; Create PR
          </button>
        </div>
      )}

      {/* PR created confirmation banner */}
      {createdPr && (
        <div style={{
          padding: '0.5rem 1.2rem',
          background: '#0d2b0d',
          borderTop: '2px solid var(--green)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
        }}>
          <span style={{ color: 'var(--green)', fontWeight: 600, fontSize: 13 }}>
            🎉 PR created:
          </span>
          <span style={{ fontSize: 12, color: 'var(--fg)', fontFamily: 'monospace', wordBreak: 'break-all' }}>
            {createdPr.prUrl}
          </span>
        </div>
      )}

      <main className="app-main">
        {loading && (
          <div className="loading">
            <div className="spinner" />
            <span>Waiting for agent data…</span>
          </div>
        )}

        {!loading && (
          <>
            {view === 'timeline' && (
              <div className="timeline-layout">
                <Timeline
                  investigations={investigations}
                  selectedId={selected?.investigation_id}
                  onSelect={handleSelectInv}
                />
                <InvestigationPanel
                  investigation={selected}
                  onClose={() => setSelected(null)}
                />
              </div>
            )}

            {view === 'heatmap'  && <RiskHeatmap entities={latestState} />}
            {view === 'learning' && <LearningView summary={learning} />}
            {view === 'lineage'  && <LineageGraph investigations={investigations} />}
          </>
        )}
      </main>
    </div>
  )
}
