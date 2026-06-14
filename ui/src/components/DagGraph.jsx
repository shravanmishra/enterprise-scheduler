import { useEffect, useRef } from 'react'
import {
  ReactFlow, Background, Controls, MiniMap,
  ReactFlowProvider, Position, MarkerType, Handle,
  useNodesState, useEdgesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { QUEUE_COLOR, QUEUE_SHORT } from '../theme'

function shortName(label) {
  return label.replace(/^JOB_\d+_?/, '')
}

function JobNode({ data }) {
  const { label, jobType, queue, status, theme: t } = data
  const st  = t.status[status] || t.status.PENDING
  const nbg = t.nodeBg[status]  || t.nodeBg.PENDING
  const qc  = QUEUE_COLOR[queue] || t.textMuted
  const isRunning = status === 'RUNNING'

  return (
    <div style={{
      width: 205,
      background: nbg,
      borderRadius: 7,
      border: `1px solid ${t.border}`,
      borderLeft: `3px solid ${st.bar}`,
      boxShadow: isRunning
        ? `0 0 14px ${st.bar}38, 0 2px 8px #00000028`
        : `0 1px 4px #00000018`,
      transition: 'box-shadow 0.5s',
      position: 'relative',
    }}>
      <Handle type="target" position={Position.Left}
        style={{ background: st.bar, border: `2px solid ${nbg}`, width: 9, height: 9, left: -6 }} />

      <div style={{ padding: '9px 11px 8px' }}>
        {/* Short job name */}
        <div style={{
          fontSize: 12, fontWeight: 700,
          color: t.textPrimary,
          fontFamily: 'ui-monospace, monospace',
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          marginBottom: 6,
          letterSpacing: '-0.2px',
        }} title={label}>
          {shortName(label)}
        </div>

        {/* Type + queue */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 7, overflow: 'hidden' }}>
          <span style={{
            fontSize: 10, fontWeight: 600,
            color: qc, background: `${qc}18`,
            border: `1px solid ${qc}40`,
            borderRadius: 3, padding: '1px 5px', flexShrink: 0,
          }}>
            {jobType}
          </span>
          <span style={{ fontSize: 10, color: t.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {QUEUE_SHORT[queue] || queue}
          </span>
        </div>

        {/* Status */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 5,
          padding: '3px 7px', borderRadius: 4,
          background: `${st.bar}12`,
        }}>
          <span style={{
            width: 6, height: 6, borderRadius: '50%',
            background: st.bar, flexShrink: 0,
            ...(isRunning ? { animation: 'rfblink 1.2s ease-in-out infinite' } : {}),
          }} />
          <span style={{ fontSize: 10, fontWeight: 600, color: st.text, letterSpacing: 0.3 }}>
            {status}
          </span>
        </div>
      </div>

      <Handle type="source" position={Position.Right}
        style={{ background: st.bar, border: `2px solid ${nbg}`, width: 9, height: 9, right: -6 }} />
    </div>
  )
}

const nodeTypes = { jobNode: JobNode }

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
  for (let r = 0; r <= maxRank; r++) {
    cols[r] = rawNodes.filter(n => ranks[n.id] === r).map(n => n.id)
  }

  const PX = 265, PY = 88
  const positions = {}
  for (let r = 0; r <= maxRank; r++) {
    const items = cols[r] || []
    const totalH = (items.length - 1) * PY
    items.forEach((id, i) => {
      positions[id] = { x: r * PX, y: i * PY - totalH / 2 }
    })
  }
  return positions
}

function Flow({ dag, jobs, theme: t }) {
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  const [edges, setEdges, onEdgesChange] = useEdgesState([])
  const knownNodeIds  = useRef(new Set())
  const knownEdgeKeys = useRef(new Set())

  // Add new structure nodes/edges only — never re-layout existing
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
          data: { label: n.id, jobType: n.job_type, queue: n.target_queue, status: 'PENDING', theme: t },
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

  // Update node data when status or theme changes
  useEffect(() => {
    const statusMap = Object.fromEntries(jobs.map(j => [j.job_id, j]))
    setNodes(nds => {
      let changed = false
      const next = nds.map(n => {
        const newStatus = statusMap[n.id]?.status || 'PENDING'
        const sameStatus = n.data.status === newStatus
        const sameTheme  = n.data.theme?.name === t.name
        if (sameStatus && sameTheme) return n
        changed = true
        return { ...n, data: { ...n.data, status: newStatus, theme: t } }
      })
      return changed ? next : nds
    })
  }, [jobs, t])

  // Update edge colors when theme changes
  useEffect(() => {
    setEdges(eds => eds.map(e => ({
      ...e,
      style: { ...e.style, stroke: t.border },
      markerEnd: { ...e.markerEnd, color: t.border },
    })))
  }, [t])

  return (
    <ReactFlow
      nodes={nodes} edges={edges}
      onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
      nodeTypes={nodeTypes}
      fitView fitViewOptions={{ padding: 0.18 }}
      style={{ background: t.rfBg, width: '100%', height: '100%' }}
      nodesDraggable nodesConnectable={false} elementsSelectable
    >
      <Background color={t.rfGridColor} gap={28} size={1} />
      <Controls style={{ background: t.controlsBg, border: `1px solid ${t.controlsBorder}`, borderRadius: 6 }} />
      <MiniMap
        nodeColor={n => t.status[n.data?.status]?.bar || t.textMuted}
        maskColor={t.name === 'dark' ? '#0d111788' : '#f0f2f588'}
        style={{ background: t.surface, border: `1px solid ${t.border}`, borderRadius: 6 }}
      />
    </ReactFlow>
  )
}

export default function DagGraph({ dag, jobs, theme: t }) {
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
      `}</style>
      <ReactFlowProvider>
        <Flow dag={dag} jobs={jobs} theme={t} />
      </ReactFlowProvider>
    </>
  )
}
