import { useState, useMemo } from 'react'
import ReactFlow, { Controls, Background, MarkerType } from 'reactflow'
import 'reactflow/dist/style.css'

const NODE_TYPE_CFG = {
  business_term: { color: '#6366f1', bg: '#6366f118', tier: 0, label: 'Business Term' },
  tde:           { color: '#ffa657', bg: '#ffa65718', tier: 1, label: 'TDE'           },
  model:         { color: '#3fb950', bg: '#3fb95018', tier: 2, label: 'Model'         },
  column:        { color: '#8b949e', bg: '#8b949e18', tier: 3, label: 'Column'        },
}

const TIER_ORDER = ['business_term', 'tde', 'model', 'column']
const TIER_Y     = [60, 200, 340, 480]
const NODE_W     = 170
const NODE_GAP   = 40

function buildFlow(lineageData) {
  if (!lineageData?.nodes?.length) return { nodes: [], edges: [] }

  const { nodes: raw, edges: rawEdges } = lineageData

  // Group by tier
  const tiers = Object.fromEntries(TIER_ORDER.map(t => [t, []]))
  raw.forEach(n => {
    const t = n.type || 'column'
    ;(tiers[t] = tiers[t] || []).push(n)
  })

  // Position nodes
  const nodes = []
  TIER_ORDER.forEach((tier) => {
    const tierNodes = tiers[tier] || []
    const totalW = tierNodes.length * (NODE_W + NODE_GAP) - NODE_GAP
    const startX = -totalW / 2

    tierNodes.forEach((n, idx) => {
      const cfg = NODE_TYPE_CFG[tier] || NODE_TYPE_CFG.column
      nodes.push({
        id: n.id,
        position: { x: startX + idx * (NODE_W + NODE_GAP), y: TIER_Y[TIER_ORDER.indexOf(tier)] },
        data: {
          label: (
            <div style={{ padding: '8px 12px', textAlign: 'center', minWidth: NODE_W - 24 }}>
              <div style={{
                fontSize: 9, color: cfg.color, textTransform: 'uppercase',
                letterSpacing: '0.8px', marginBottom: 4, fontWeight: 600,
              }}>
                {NODE_TYPE_CFG[tier]?.label || tier}
              </div>
              <div style={{ fontSize: 13, color: '#e6edf3', fontWeight: 500, wordBreak: 'break-word' }}>
                {n.label}
              </div>
            </div>
          ),
        },
        style: {
          background: cfg.bg,
          border: `1px solid ${cfg.color}55`,
          borderRadius: 8,
          padding: 0,
          minWidth: NODE_W,
        },
      })
    })
  })

  const edges = rawEdges.map((e, i) => ({
    id: `e-${i}`,
    source: e.from,
    target: e.to,
    animated: false,
    markerEnd: { type: MarkerType.ArrowClosed, color: '#444c56', width: 14, height: 14 },
    style: { stroke: '#444c56', strokeWidth: 1.5 },
  }))

  return { nodes, edges }
}

export default function LineageGraph({ investigations }) {
  const invWithLineage = investigations.filter(inv =>
    inv.events.some(e => e.event_type === 'lineage_traced')
  )

  const [selectedId, setSelectedId] = useState(
    invWithLineage[0]?.investigation_id ?? null
  )

  const selectedInv = invWithLineage.find(i => i.investigation_id === selectedId)
  const lineageEvt  = selectedInv?.events.find(e => e.event_type === 'lineage_traced')
  const lineageData = lineageEvt?.context?.lineage

  const { nodes, edges } = useMemo(() => buildFlow(lineageData), [lineageData])

  return (
    <div className="lineage-view">
      <div className="view-header">
        <h2>Data Lineage Visualization</h2>
        <p>Business Term → TDE → Model → Column — traced by the agent during investigation</p>
      </div>

      <div className="lineage-selector">
        {invWithLineage.length === 0 && (
          <span style={{ color: 'var(--text2)', fontSize: 13 }}>No lineage events found.</span>
        )}
        {invWithLineage.map(inv => (
          <button
            key={inv.investigation_id}
            className={`lineage-btn ${inv.investigation_id === selectedId ? 'active' : ''}`}
            onClick={() => setSelectedId(inv.investigation_id)}
          >
            {inv.entity_name}
          </button>
        ))}
      </div>

      {lineageData ? (
        <div className="lineage-graph-wrap">
          {/* Node type legend */}
          <div className="node-legend">
            {Object.entries(NODE_TYPE_CFG).map(([type, cfg]) => (
              <div key={type} className="legend-item">
                <span className="legend-dot" style={{ background: cfg.color }} />
                <span style={{ fontSize: 12 }}>{cfg.label}</span>
              </div>
            ))}
          </div>

          {/* Stats strip */}
          {lineageEvt?.metrics && (
            <div style={{
              position: 'absolute', top: 16, right: 16, zIndex: 10,
              background: 'var(--bg2)', border: '1px solid var(--border)',
              borderRadius: 8, padding: '10px 14px',
              display: 'flex', gap: 20, fontSize: 12,
            }}>
              {[
                ['Nodes', lineageEvt.metrics.nodes_discovered],
                ['Edges', lineageEvt.metrics.edges_discovered],
                ['Depth', lineageEvt.metrics.max_depth],
              ].map(([label, val]) => (
                <div key={label} style={{ textAlign: 'center' }}>
                  <div style={{ color: 'var(--text)', fontWeight: 700, fontSize: 16, fontFamily: 'JetBrains Mono' }}>{val}</div>
                  <div style={{ color: 'var(--text2)' }}>{label}</div>
                </div>
              ))}
            </div>
          )}

          <ReactFlow
            nodes={nodes}
            edges={edges}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            proOptions={{ hideAttribution: true }}
          >
            <Controls showInteractive={false} />
            <Background color="#21262d" gap={24} size={1} />
          </ReactFlow>
        </div>
      ) : (
        <div className="no-lineage">
          {invWithLineage.length === 0
            ? 'No lineage data in any investigation.'
            : 'Select an investigation above to view its lineage graph.'}
        </div>
      )}
    </div>
  )
}
