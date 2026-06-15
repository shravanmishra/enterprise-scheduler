import { useEffect, useRef, useState, useCallback } from 'react'
import {
  ReactFlow, Background, Controls, MiniMap,
  ReactFlowProvider, Position, MarkerType, Handle,
  useNodesState, useEdgesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { QUEUE_COLOR, QUEUE_SHORT } from '../theme'

// ── Path computation ──────────────────────────────────────────────────────────
function getPath(id, children, parents) {
  const path = new Set([id])

  // Walk all ancestors (upstream)
  const upQ = [id]
  while (upQ.length) {
    const cur = upQ.shift()
    for (const p of (parents[cur] || [])) {
      if (!path.has(p)) { path.add(p); upQ.push(p) }
    }
  }

  // Walk all descendants (downstream)
  const downQ = [id]
  while (downQ.length) {
    const cur = downQ.shift()
    for (const c of (children[cur] || [])) {
      if (!path.has(c)) { path.add(c); downQ.push(c) }
    }
  }

  return path
}

// ── Node component ────────────────────────────────────────────────────────────
function shortName(label) {
  return label.replace(/^JOB_\d+_?/, '')
}

function JobNode({ data }) {
  const { label, jobType, queue, status, theme: t, selState, mode } = data
  const isDef     = mode === 'definition'
  const st        = t.status[status] || t.status.PENDING
  const qc        = QUEUE_COLOR[queue] || t.textMuted
  const isDark     = t.name === 'dark'
  const isRunning  = status === 'RUNNING'
  const isSelected = selState === 'selected'
  const isOnPath   = selState === 'path'

  // In light definition mode: warm cream-yellow so nodes pop from the #f0f2f5 canvas
  const nodeBg  = isDark ? '#1e293b' : (isDef ? '#fffde7' : (t.nodeBg[status] || t.nodeBg.PENDING))
  const nodeBdr = isDark ? '#334155' : (isDef ? '#e8d96e' : t.border)

  // In definition mode: left border = queue color, no status tint
  const leftBorderColor = isSelected ? t.accent : (isDef ? qc : st.bar)
  const outerBorder     = isSelected ? `1px solid ${t.accent}` : `1px solid ${nodeBdr}`

  const boxShadow = isSelected
    ? `0 0 0 2px ${t.accent}, 0 0 24px ${t.accent}88, 0 4px 14px #00000060`
    : isRunning
      ? `0 0 18px ${st.bar}55, 0 4px 12px #00000050`
      : isOnPath
        ? `0 4px 14px #00000050`
        : (isDef && !isDark)
          ? `0 2px 12px #00000018, 0 1px 4px #0000000f`
          : `0 3px 10px #00000040`

  return (
    <div style={{
      width: 215,
      background: nodeBg,
      borderRadius: 8,
      border: outerBorder,
      borderLeft: `4px solid ${leftBorderColor}`,
      boxShadow,
      transition: 'box-shadow 0.25s, border-color 0.25s, opacity 0.25s',
      position: 'relative',
      cursor: 'pointer',
    }}>
      <Handle type="target" position={Position.Left}
        style={{ background: st.bar, border: `2px solid ${nodeBg}`, width: 10, height: 10, left: -7 }} />

      <div style={{ padding: '9px 12px 9px' }}>
        {/* Type chip + job name — same row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 5, overflow: 'hidden' }}>
          <span style={{
            fontSize: 10, fontWeight: 700, flexShrink: 0,
            color: isDark ? '#ffffff' : qc,
            background: isDark ? `${qc}50` : '#ffffff',
            border: `1px solid ${qc}${isDark ? 'aa' : 'cc'}`,
            borderRadius: 3, padding: '2px 6px',
          }}>
            {jobType}
          </span>
          <span style={{
            fontSize: 12, fontWeight: 700,
            color: isSelected ? t.accent : (isDark ? '#e2eaf6' : t.textPrimary),
            fontFamily: 'ui-monospace, monospace',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            letterSpacing: '-0.2px', transition: 'color 0.2s',
          }} title={`(${label.match(/^JOB_(\d+)/)?.[1] ?? ''}) ${shortName(label)}`}>
            {shortName(label)}
          </span>
        </div>

        {/* Queue / channel */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 3, marginBottom: isDef ? 0 : 7, overflow: 'hidden' }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: qc, opacity: 0.7, flexShrink: 0 }}>#</span>
          <span style={{ fontSize: 10, color: isDark ? '#7a9abf' : t.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {QUEUE_SHORT[queue] || queue}
          </span>
        </div>

      </div>

      <Handle type="source" position={Position.Right}
        style={{ background: st.bar, border: `2px solid ${nodeBg}`, width: 10, height: 10, right: -7 }} />
    </div>
  )
}

const nodeTypes = { jobNode: JobNode }

// ── Layout ────────────────────────────────────────────────────────────────────
function layoutNodes(rawNodes, edges) {
  const children = {}
  const parents  = {}
  rawNodes.forEach(n => { children[n.id] = []; parents[n.id] = [] })
  edges.forEach(e => {
    if (children[e.source]) children[e.source].push(e.target)
    if (parents[e.target])  parents[e.target].push(e.source)
  })
  const ranks = {}
  function assignRank(id, rank) {
    if ((ranks[id] ?? -1) >= rank) return
    ranks[id] = rank
    ;(children[id] || []).forEach(c => assignRank(c, rank + 1))
  }
  rawNodes.filter(n => parents[n.id].length === 0).forEach(n => assignRank(n.id, 0))
  const maxRank = Math.max(0, ...Object.values(ranks))
  const cols = {}
  for (let r = 0; r <= maxRank; r++) cols[r] = rawNodes.filter(n => ranks[n.id] === r).map(n => n.id)
  const PX = 265, PY = 88
  const positions = {}
  for (let r = 0; r <= maxRank; r++) {
    const items = cols[r] || []
    const totalH = (items.length - 1) * PY
    items.forEach((id, i) => { positions[id] = { x: r * PX, y: i * PY - totalH / 2 } })
  }
  return positions
}

// ── Flow ──────────────────────────────────────────────────────────────────────
function Flow({ dag, jobs, theme: t, mode }) {
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  const [edges, setEdges, onEdgesChange] = useEdgesState([])
  const [selectedId,    setSelectedId]   = useState(null)
  const [filterQuery,   setFilterQuery]  = useState('')
  const [channelFilter, setChannelFilter]= useState(new Set())  // empty = all

  const knownNodeIds  = useRef(new Set())
  const knownEdgeKeys = useRef(new Set())
  const adjacencyRef  = useRef({ children: {}, parents: {} })   // kept in sync with dag

  // Keep adjacency up to date for path tracing
  useEffect(() => {
    const children = {}
    const parents  = {}
    dag.nodes.forEach(n => { children[n.id] = []; parents[n.id] = [] })
    dag.edges.forEach(e => {
      if (children[e.source]) children[e.source].push(e.target)
      if (parents[e.target])  parents[e.target].push(e.source)
    })
    adjacencyRef.current = { children, parents }
  }, [dag])

  // Add new nodes / edges (never re-layout existing)
  useEffect(() => {
    const newNodes = dag.nodes.filter(n => !knownNodeIds.current.has(n.id))
    const newEdges = dag.edges.filter(e => !knownEdgeKeys.current.has(`${e.source}>${e.target}`))
    if (!newNodes.length && !newEdges.length) return

    if (newNodes.length) {
      const positions = layoutNodes(dag.nodes, dag.edges)
      setNodes(nds => [
        ...nds,
        ...newNodes.map(n => ({
          id: n.id, type: 'jobNode',
          position: positions[n.id] || { x: 0, y: 0 },
          data: { label: n.id, jobType: n.job_type, queue: n.target_queue, status: 'PENDING', theme: t, selState: null, mode },
        })),
      ])
      newNodes.forEach(n => knownNodeIds.current.add(n.id))
    }

    if (newEdges.length) {
      setEdges(eds => [
        ...eds,
        ...newEdges.map(e => ({
          id: `e_${e.source}_${e.target}`,
          source: e.source, target: e.target,
          type: 'smoothstep',
          style: { stroke: t.border, strokeWidth: 1.5 },
          markerEnd: { type: MarkerType.ArrowClosed, color: t.border, width: 12, height: 12 },
        })),
      ])
      newEdges.forEach(e => knownEdgeKeys.current.add(`${e.source}>${e.target}`))
    }
  }, [dag])

  // Update status + theme (preserve selState)
  useEffect(() => {
    const statusMap = Object.fromEntries(jobs.map(j => [j.job_id, j]))
    setNodes(nds => {
      let changed = false
      const next = nds.map(n => {
        const newStatus = statusMap[n.id]?.status || 'PENDING'
        if (n.data.status === newStatus && n.data.theme?.name === t.name && n.data.mode === mode) return n
        changed = true
        return { ...n, data: { ...n.data, status: newStatus, theme: t, mode } }
      })
      return changed ? next : nds
    })
  }, [jobs, t, mode])

  // Apply selection highlight / dim
  useEffect(() => {
    const { children, parents } = adjacencyRef.current
    const pathSet = selectedId ? getPath(selectedId, children, parents) : null

    setNodes(nds => {
      let changed = false
      const next = nds.map(n => {
        const newSelState = !pathSet
          ? null
          : n.id === selectedId ? 'selected'
          : pathSet.has(n.id)  ? 'path'
          : 'dimmed'

        const newStyle = newSelState === 'dimmed'
          ? { opacity: 0.18, filter: 'grayscale(0.4)', transition: 'opacity 0.25s, filter 0.25s' }
          : { opacity: 1,    filter: 'none',           transition: 'opacity 0.25s, filter 0.25s' }

        if (n.data.selState === newSelState) return n
        changed = true
        return { ...n, data: { ...n.data, selState: newSelState }, style: newStyle }
      })
      return changed ? next : nds
    })

    setEdges(eds => eds.map(e => {
      const onPath = pathSet ? pathSet.has(e.source) && pathSet.has(e.target) : false
      const style  = onPath
        ? { stroke: t.accent, strokeWidth: 2.5, transition: 'all 0.2s' }
        : pathSet
          ? { stroke: t.border, strokeWidth: 1,   opacity: 0.12, transition: 'all 0.2s' }
          : { stroke: t.border, strokeWidth: 1.5 }
      return {
        ...e, style, animated: onPath && !!selectedId,
        markerEnd: { ...e.markerEnd, color: onPath ? t.accent : t.border },
      }
    }))
  }, [selectedId, t])

  // Update edge colours when theme changes (no selection active)
  useEffect(() => {
    if (selectedId) return   // selection effect already handles edges
    setEdges(eds => eds.map(e => ({
      ...e,
      style: { ...e.style, stroke: t.border },
      markerEnd: { ...e.markerEnd, color: t.border },
    })))
  }, [t])

  // Combined filter: job name + channel — show matched nodes + their full paths
  useEffect(() => {
    const q          = filterQuery.trim().toLowerCase()
    const hasName    = !!q
    const hasChannel = channelFilter.size > 0

    if (!hasName && !hasChannel) {
      setNodes(nds => nds.map(n => n.hidden ? { ...n, hidden: false } : n))
      setEdges(eds => eds.map(e => e.hidden ? { ...e, hidden: false } : e))
      return
    }

    const { children, parents } = adjacencyRef.current

    // Nodes matching the name query
    const nameMatches = hasName
      ? nodes.filter(n => shortName(n.id).toLowerCase().includes(q) || n.id.toLowerCase().includes(q)).map(n => n.id)
      : null

    // Nodes matching any selected channel
    const channelMatches = hasChannel
      ? nodes.filter(n => channelFilter.has(n.data?.queue)).map(n => n.id)
      : null

    // Intersect when both active, otherwise use whichever is set
    let seedIds
    if (nameMatches && channelMatches) {
      const cSet = new Set(channelMatches)
      seedIds = nameMatches.filter(id => cSet.has(id))
    } else {
      seedIds = nameMatches ?? channelMatches ?? []
    }

    // Expand each seed to its full ancestor+descendant path
    const visibleSet = new Set()
    seedIds.forEach(id => getPath(id, children, parents).forEach(p => visibleSet.add(p)))

    if (selectedId && !visibleSet.has(selectedId)) setSelectedId(null)

    setNodes(nds => nds.map(n => {
      const shouldHide = !visibleSet.has(n.id)
      return n.hidden === shouldHide ? n : { ...n, hidden: shouldHide }
    }))
    setEdges(eds => eds.map(e => {
      const shouldHide = !visibleSet.has(e.source) || !visibleSet.has(e.target)
      return e.hidden === shouldHide ? e : { ...e, hidden: shouldHide }
    }))
  }, [filterQuery, channelFilter, nodes.length])

  const isFiltering  = !!filterQuery.trim() || channelFilter.size > 0
  const visibleCount = isFiltering ? nodes.filter(n => !n.hidden).length : nodes.length

  const onNodeClick = useCallback((_, node) => {
    setSelectedId(prev => prev === node.id ? null : node.id)
  }, [])

  const onPaneClick = useCallback(() => {
    setSelectedId(null)
  }, [])

  const isDark = t.name === 'dark'

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>

      {/* ── Filter bar ── */}
      <div style={{
        position: 'absolute', top: 10, left: 12, zIndex: 10,
        display: 'flex', flexDirection: 'column', gap: 6,
      }}>
        {/* Row 1: name search + match badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ position: 'relative' }}>
            <svg style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
              width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={filterQuery ? t.accent : t.textMuted} strokeWidth="2.5" strokeLinecap="round">
              <circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="22" y2="22"/>
            </svg>
            <input
              value={filterQuery}
              onChange={e => setFilterQuery(e.target.value)}
              placeholder="Filter by job name…"
              style={{
                width: 210, padding: '5px 26px 5px 26px',
                background: isDark ? t.surface : '#fff',
                color: t.textPrimary,
                border: `1px solid ${filterQuery ? t.accent : t.border}`,
                borderRadius: 6, fontSize: 12, outline: 'none',
                boxShadow: filterQuery ? `0 0 0 2px ${t.accent}28` : `0 1px 4px #00000018`,
                transition: 'border-color 0.15s, box-shadow 0.15s',
              }}
            />
            {filterQuery && (
              <button onClick={() => setFilterQuery('')} style={{
                position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', cursor: 'pointer', padding: 2,
                color: t.textMuted, fontSize: 14, lineHeight: 1,
              }}>×</button>
            )}
          </div>

          {isFiltering && (
            <span style={{
              fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 20,
              background: visibleCount > 0 ? `${t.accent}18` : `${t.status.FAILED.bar}18`,
              color: visibleCount > 0 ? t.accent : t.status.FAILED.text,
              border: `1px solid ${visibleCount > 0 ? t.accent + '44' : t.status.FAILED.bar + '44'}`,
            }}>
              {visibleCount > 0 ? `${visibleCount} / ${nodes.length} jobs` : 'no matches'}
            </span>
          )}
        </div>

        {/* Row 2: channel chips */}
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {Object.entries(QUEUE_SHORT).map(([queueKey, label]) => {
            const qc     = QUEUE_COLOR[queueKey] || t.textMuted
            const active = channelFilter.has(queueKey)
            return (
              <button
                key={queueKey}
                onClick={() => setChannelFilter(prev => {
                  const next = new Set(prev)
                  active ? next.delete(queueKey) : next.add(queueKey)
                  return next
                })}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                  padding: '3px 9px', borderRadius: 20, fontSize: 10, fontWeight: active ? 700 : 500,
                  cursor: 'pointer',
                  background: active ? `${qc}22` : (isDark ? t.surface : '#fff'),
                  color: active ? qc : t.textSecondary,
                  border: `1px solid ${active ? qc + 'aa' : t.border}`,
                  boxShadow: active ? `0 0 0 2px ${qc}28` : `0 1px 3px #00000014`,
                  transition: 'all 0.15s',
                }}
              >
                <span style={{ fontWeight: 700, color: active ? qc : t.textMuted, opacity: active ? 1 : 0.6 }}>#</span>
                {label}
              </button>
            )
          })}
        </div>
      </div>

      <ReactFlow
        nodes={nodes} edges={edges}
        onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        fitView fitViewOptions={{ padding: 0.18 }}
        style={{ background: t.rfBg, width: '100%', height: '100%' }}
        nodesDraggable nodesConnectable={false} elementsSelectable={false}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
      >
        <Background color={t.rfGridColor} gap={28} size={1} />
        <Controls style={{ background: t.controlsBg, border: `1px solid ${t.controlsBorder}`, borderRadius: 6 }} />
        <MiniMap
          nodeColor={n => t.status[n.data?.status]?.bar || t.textMuted}
          maskColor={isDark ? '#0d111788' : '#f0f2f588'}
          style={{ background: t.surface, border: `1px solid ${t.border}`, borderRadius: 6 }}
        />

        {/* Selection hint */}
        {selectedId && (
          <div style={{
            position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)',
            background: t.surface, border: `1px solid ${t.accent}55`,
            borderRadius: 20, padding: '4px 14px',
            fontSize: 11, color: t.accent, fontWeight: 600,
            pointerEvents: 'none', zIndex: 10,
            boxShadow: `0 2px 8px #00000030`,
          }}>
            ({selectedId.match(/^JOB_(\d+)/)?.[1] ?? selectedId}) {shortName(selectedId)} — click canvas to deselect
          </div>
        )}
      </ReactFlow>
    </div>
  )
}

// ── Export ────────────────────────────────────────────────────────────────────
export default function DagGraph({ dag, jobs, theme: t, mode = 'execution' }) {
  if (!dag.nodes.length) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: t.textMuted, fontSize: 13 }}>
      Waiting for DAG data…
    </div>
  )

  return (
    <>
      <style>{`
        @keyframes rfblink { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:0.25;transform:scale(0.6)} }
        .react-flow__controls-button { background:${t.controlsBg}!important; border-color:${t.controlsBorder}!important; }
        .react-flow__controls-button svg { fill:${t.controlsColor}!important; }
        .react-flow__controls-button:hover { background:${t.surface2}!important; }
        .react-flow__node { transition: opacity 0.25s, filter 0.25s; }
      `}</style>
      <ReactFlowProvider>
        <Flow dag={dag} jobs={jobs} theme={t} mode={mode} />
      </ReactFlowProvider>
    </>
  )
}
