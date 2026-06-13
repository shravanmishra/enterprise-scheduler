import { useEffect, useRef } from 'react'
import {
  ReactFlow, Background, Controls, MiniMap,
  ReactFlowProvider, Position, MarkerType, Handle,
  useNodesState, useEdgesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'

const STATUS_COLOR = {
  SUCCESS: '#4ade80',
  RUNNING: '#38bdf8',
  FAILED:  '#f87171',
  PENDING: '#475569',
  SKIPPED: '#a8a29e',
}
const STATUS_BG = {
  SUCCESS: '#052e16',
  RUNNING: '#0c2340',
  FAILED:  '#2d0a0a',
  PENDING: '#131720',
  SKIPPED: '#1c1917',
}
const QUEUE_COLOR = {
  'infra-core-queue':        '#a78bfa',
  'win-legacy-queue':        '#fb923c',
  'linux-containers-queue':  '#34d399',
  'network-io-queue':        '#f472b6',
  'db-workers-queue':        '#fbbf24',
}

function JobNode({ data }) {
  const { label, jobType, queue, status, maxAttempts } = data
  const color = STATUS_COLOR[status] || '#475569'
  const bg    = STATUS_BG[status]    || '#131720'
  const qc    = QUEUE_COLOR[queue]   || '#64748b'
  const isRunning = status === 'RUNNING'

  return (
    <div style={{
      background: bg,
      border: `1.5px solid ${color}`,
      borderRadius: 8,
      padding: '8px 14px',
      minWidth: 172,
      fontSize: 11,
      position: 'relative',
      boxShadow: isRunning ? `0 0 14px ${color}66` : '0 2px 8px #0008',
      transition: 'box-shadow 0.4s, border-color 0.4s',
    }}>
      <Handle type="target" position={Position.Left} style={{ background: color, border: 'none', width: 8, height: 8 }} />
      <div style={{ fontWeight: 700, color, fontFamily: 'monospace', fontSize: 10, marginBottom: 4, letterSpacing: 0.3 }}>
        {label}
      </div>
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <span style={{ background: '#0f1117', color: qc, padding: '1px 6px', borderRadius: 4, fontSize: 9, fontWeight: 700, border: `1px solid ${qc}44` }}>
          {jobType}
        </span>
        <span style={{ background: '#0f1117', color: '#475569', padding: '1px 5px', borderRadius: 4, fontSize: 9, border: '1px solid #2a3040' }}>
          ↻ {maxAttempts}
        </span>
        <span style={{ marginLeft: 'auto', fontSize: 9, fontWeight: 700, color }}>
          {status}
        </span>
      </div>
      {isRunning && (
        <div style={{
          position: 'absolute', top: 6, right: 8,
          width: 6, height: 6, borderRadius: '50%',
          background: '#38bdf8',
          animation: 'blink 1.2s ease-in-out infinite',
        }} />
      )}
      <Handle type="source" position={Position.Right} style={{ background: color, border: 'none', width: 8, height: 8 }} />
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

  const PX = 260, PY = 120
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

function Flow({ dag, jobs }) {
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  const [edges, setEdges, onEdgesChange] = useEdgesState([])
  const knownNodeIds  = useRef(new Set())
  const knownEdgeKeys = useRef(new Set())

  // Only add NEW nodes/edges — never re-layout existing ones
  useEffect(() => {
    const newNodes = dag.nodes.filter(n => !knownNodeIds.current.has(n.id))
    const newEdges = dag.edges.filter(e => !knownEdgeKeys.current.has(`${e.source}>${e.target}`))
    if (!newNodes.length && !newEdges.length) return

    if (newNodes.length) {
      const positions = layoutNodes(dag.nodes, dag.edges)
      const nodesToAdd = newNodes.map(n => ({
        id: n.id,
        type: 'jobNode',
        position: positions[n.id] || { x: 0, y: 0 },
        data: { label: n.id, jobType: n.job_type, queue: n.target_queue, status: 'PENDING', maxAttempts: n.max_attempts },
      }))
      setNodes(nds => [...nds, ...nodesToAdd])
      newNodes.forEach(n => knownNodeIds.current.add(n.id))
    }

    if (newEdges.length) {
      const edgesToAdd = newEdges.map(e => ({
        id: `e_${e.source}_${e.target}`,
        source: e.source,
        target: e.target,
        type: 'smoothstep',
        style: { stroke: '#4a5568', strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#4a5568', width: 14, height: 14 },
      }))
      setEdges(eds => [...eds, ...edgesToAdd])
      newEdges.forEach(e => knownEdgeKeys.current.add(`${e.source}>${e.target}`))
    }
  }, [dag])

  // Only update nodes whose status actually changed
  useEffect(() => {
    const statusMap = Object.fromEntries(jobs.map(j => [j.job_id, j]))
    setNodes(nds => {
      let anyChanged = false
      const next = nds.map(n => {
        const newStatus = statusMap[n.id]?.status || 'PENDING'
        if (n.data.status === newStatus) return n
        anyChanged = true
        return { ...n, data: { ...n.data, status: newStatus } }
      })
      return anyChanged ? next : nds  // return same ref if nothing changed
    })
  }, [jobs])

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: 0.2 }}
      style={{ background: '#0f1117', width: '100%', height: '100%' }}
      nodesDraggable
      nodesConnectable={false}
      elementsSelectable
    >
      <Background color="#1e2535" gap={24} size={1} />
      <Controls style={{ background: '#161b27', border: '1px solid #2a3040', borderRadius: 6 }} />
      <MiniMap
        nodeColor={n => STATUS_COLOR[n.data?.status] || '#475569'}
        maskColor="#0f111788"
        style={{ background: '#161b27', border: '1px solid #2a3040', borderRadius: 6 }}
      />
    </ReactFlow>
  )
}

export default function DagGraph({ dag, jobs }) {
  if (!dag.nodes.length) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:'100%', color:'#334155', fontSize:13 }}>
      Waiting for DAG data…
    </div>
  )

  return (
    <>
      <style>{`
        @keyframes blink { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:0.2;transform:scale(0.7)} }
        .react-flow__controls-button { background:#161b27!important; border-color:#2a3040!important; color:#94a3b8!important; }
        .react-flow__controls-button:hover { background:#1e2535!important; }
      `}</style>
      <ReactFlowProvider>
        <Flow dag={dag} jobs={jobs} />
      </ReactFlowProvider>
    </>
  )
}
