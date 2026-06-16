import { useMemo, useState } from 'react'
import { QUEUE_COLOR, QUEUE_SHORT } from '../theme'

// ── Icons ─────────────────────────────────────────────────────────────────────
const TriRight = ({ c }) => <svg width="9" height="9" viewBox="0 0 9 9"><polygon points="2,1 8,4.5 2,8" fill={c} /></svg>
const TriDown  = ({ c }) => <svg width="9" height="9" viewBox="0 0 9 9"><polygon points="1,2 8,2 4.5,8" fill={c} /></svg>
const Dot      = ({ c }) => <svg width="6" height="6" viewBox="0 0 6 6"><circle cx="3" cy="3" r="2.5" fill={c} /></svg>
const StatusDot= ({ c, pulse }) => (
  <svg width="8" height="8" viewBox="0 0 8 8" style={pulse ? { animation: 'tvblink 1.2s ease-in-out infinite' } : {}}>
    <circle cx="4" cy="4" r="3.5" fill={c} />
  </svg>
)
const SearchIcon = ({ c }) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" strokeLinecap="round">
    <circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="22" y2="22"/>
  </svg>
)
const ClearIcon = ({ c }) => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
)

// ── Data helpers ──────────────────────────────────────────────────────────────
function buildStructure(nodes, edges) {
  const children = {}
  const parents  = {}
  nodes.forEach(n => { children[n.id] = []; parents[n.id] = [] })
  edges.forEach(e => {
    if (children[e.source]) children[e.source].push(e.target)
    if (parents[e.target])  parents[e.target].push(e.source)
  })
  const nodeMap = Object.fromEntries(nodes.map(n => [n.id, n]))
  const roots   = nodes.filter(n => parents[n.id].length === 0).map(n => n.id)
  return { children, parents, nodeMap, roots }
}

// Build flat list of every node with its ancestor path
function buildFlatList(roots, children, nodeMap) {
  const result = []
  const seen   = new Set()
  function dfs(id, path) {
    if (seen.has(id)) return
    seen.add(id)
    result.push({ id, node: nodeMap[id], pathIds: path })
    ;(children[id] || []).forEach(kid => dfs(kid, [...path, id]))
  }
  roots.forEach(r => dfs(r, []))
  return result
}

function elapsed(start, end) {
  if (!start) return '—'
  const ms = (end ? new Date(end) : new Date()) - new Date(start)
  return ms < 60000 ? `${(ms / 1000).toFixed(0)}s` : `${Math.floor(ms / 60000)}m${Math.floor((ms % 60000) / 1000)}s`
}

function shortName(id) { return id.replace(/^JOB_\d+_?/, '') }
function jobNum(id)   { const m = id.match(/^JOB_(\d+)/); return m ? m[1] : id }

function highlight(text, query) {
  if (!query) return <span>{text}</span>
  const idx = text.toLowerCase().indexOf(query.toLowerCase())
  if (idx === -1) return <span>{text}</span>
  return (
    <span>
      {text.slice(0, idx)}
      <mark style={{ background: '#f59e0b55', color: 'inherit', borderRadius: 2, padding: '0 1px' }}>
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </span>
  )
}

// ── Colours ───────────────────────────────────────────────────────────────────
function rowBg(status, isDark) {
  if (isDark) return { RUNNING: '#0b1628', FAILED: '#1c0a0a', SUCCESS: 'transparent', PENDING: 'transparent', SKIPPED: 'transparent' }[status] ?? 'transparent'
  return          { RUNNING: '#ebf0ff', FAILED: '#fff1f1', SUCCESS: 'transparent', PENDING: '#fffff0', SKIPPED: 'transparent' }[status] ?? 'transparent'
}
function nameColor(status, isDark) {
  if (isDark) return { RUNNING: '#6b96f5', FAILED: '#e87070', SUCCESS: '#5cbf84', PENDING: '#8494a8', SKIPPED: '#9c8e78' }[status] ?? '#8494a8'
  return          { RUNNING: '#2a56c4', FAILED: '#b83232', SUCCESS: '#1d5c37', PENDING: '#4a5878', SKIPPED: '#9a8a72' }[status] ?? '#4a5878'
}

// ── Grid ──────────────────────────────────────────────────────────────────────
const GRID_EXEC = '26px 22px 1fr 72px 90px 50px 64px 64px 72px'  // statusDot|toggle|Job|Type|Queue|Est.Start|Act.Start|Act.End|Status
const GRID_DEF  = '22px 1fr 70px 90px 80px 50px'          // toggle|Name|Type|Agent|Schedule|Deps
const INDENT = 16

// ── Detail panel (Payload + Dependencies tabs) ────────────────────────────────
function DetailPanel({ node, jobId, runDate, parentIds, nodeMap, statusMap, theme: t, isDark, isDef, indent = 48 }) {
  const [tab,         setTab]         = useState(isDef ? 'payload' : 'deps')
  const [forcing,     setForcing]     = useState(false)
  const [forceResult, setForceResult] = useState(null)
  const verdict = { SUCCESS: '✓ satisfied', RUNNING: '⟳ in progress', FAILED: '✗ blocking', PENDING: '○ waiting', SKIPPED: '– skipped' }

  const jobStatus = statusMap[jobId]?.status

  async function handleForceStart() {
    setForcing(true)
    setForceResult(null)
    try {
      const res = await fetch(`http://localhost:8000/api/force-start/${runDate}/${jobId}`, { method: 'POST' })
      const data = await res.json()
      setForceResult(res.ok ? { ok: true, msg: `Reset to PENDING${data.deps_skipped ? ` · ${data.deps_skipped} dep(s) skipped` : ''}` } : { ok: false, msg: data.detail || 'Error' })
    } catch (e) {
      setForceResult({ ok: false, msg: String(e) })
    } finally {
      setForcing(false)
    }
  }

  const tabBtn = (key, label) => (
    <button key={key} onClick={() => setTab(key)} style={{
      padding: '3px 10px', fontSize: 11, fontWeight: tab === key ? 700 : 500,
      cursor: 'pointer',
      background: tab === key ? `${t.accent}22` : 'transparent',
      color: tab === key ? t.accent : t.textSecondary,
      border: `1px solid ${tab === key ? t.accent + '55' : t.border}`,
      borderRadius: 4, transition: 'all 0.15s',
    }}>{label}</button>
  )

  return (
    <div style={{ padding: `10px 12px 12px ${indent}px`, background: isDark ? '#0c1520' : '#f5f7fb', borderBottom: `1px solid ${t.border}` }}>

      {/* Tabs + metadata chips + Force Start */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        {tabBtn('payload', 'Payload')}
        {tabBtn('deps', `Dependencies (${parentIds.length})`)}

        {node?.schedule_time && (
          <span style={{ fontSize: 10, color: t.textMuted, marginLeft: 6 }}>⏰ {node.schedule_time}</span>
        )}
        {node?.use_calendar_validation && (
          <span style={{ fontSize: 10, color: t.textMuted }}>📅 calendar-validated</span>
        )}
        {node?.retry_policy?.max_attempts != null && (
          <span style={{ fontSize: 10, color: t.textMuted }}>↺ {node.retry_policy.max_attempts} attempts</span>
        )}

        {/* Force Start — execution mode only, not for already-running jobs */}
        {!isDef && runDate && jobStatus !== 'RUNNING' && (
          <button
            onClick={handleForceStart}
            disabled={forcing}
            style={{
              marginLeft: 'auto', padding: '3px 10px', fontSize: 11, fontWeight: 600,
              cursor: forcing ? 'not-allowed' : 'pointer', opacity: forcing ? 0.6 : 1,
              background: isDark ? '#1a1f2e' : '#fff',
              color: isDark ? '#f59e0b' : '#b45309',
              border: `1px solid ${isDark ? '#f59e0b55' : '#f59e0b88'}`,
              borderRadius: 4, transition: 'all 0.15s', display: 'flex', alignItems: 'center', gap: 5,
            }}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <polygon points="5,3 19,12 5,21"/>
            </svg>
            {forcing ? 'Starting…' : 'Force Start'}
          </button>
        )}
      </div>

      {/* Force result feedback */}
      {forceResult && (
        <div style={{
          fontSize: 10, padding: '4px 8px', borderRadius: 4, marginBottom: 8,
          background: forceResult.ok ? (isDark ? '#0c2010' : '#f0fdf4') : (isDark ? '#1c0a0a' : '#fff5f5'),
          color: forceResult.ok ? (isDark ? '#4ade80' : '#166534') : (isDark ? '#f87171' : '#991b1b'),
          border: `1px solid ${forceResult.ok ? '#22c55e44' : '#ef444444'}`,
        }}>
          {forceResult.ok ? '✓' : '✗'} {forceResult.msg} — workflow will dispatch on next tick
        </div>
      )}


      {/* Payload tab */}
      {tab === 'payload' && (
        <pre style={{
          margin: 0, padding: '8px 12px',
          background: isDark ? '#060c16' : '#1e2535',
          color: '#9dd0be',
          fontFamily: 'ui-monospace, monospace', fontSize: 11,
          borderRadius: 5, overflowX: 'auto', whiteSpace: 'pre',
          maxHeight: 200, overflowY: 'auto',
          border: `1px solid ${isDark ? '#1b2535' : '#2a3040'}`,
          lineHeight: 1.65,
        }}>
          {JSON.stringify(node?.payload ?? {}, null, 2)}
        </pre>
      )}

      {/* Dependencies tab */}
      {tab === 'deps' && (
        <>
          <div style={{ fontSize: 10, fontWeight: 700, color: t.textMuted, textTransform: 'uppercase', letterSpacing: 0.9, marginBottom: 6 }}>
            {parentIds.length === 0 ? 'Root job — no upstream dependencies' : `Depends on ${parentIds.length} job${parentIds.length > 1 ? 's' : ''}`}
          </div>
          {parentIds.map(pid => {
            const status = statusMap[pid]?.status || 'PENDING'
            const st     = t.status[status] || t.status.PENDING
            const pNode  = nodeMap[pid]
            return (
              <div key={pid} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0', fontFamily: 'ui-monospace, monospace', fontSize: 11 }}>
                {!isDef && <StatusDot c={st.bar} />}
                <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 4, minWidth: 180 }}>
                  <span style={{ fontFamily: 'ui-monospace,monospace', fontSize: 10, color: isDark ? '#556070' : '#8494a8' }}>({jobNum(pid)})</span>
                  <span style={{ fontFamily: 'ui-monospace,monospace', fontWeight: 600, color: isDef ? t.textPrimary : nameColor(status, isDark) }}>{shortName(pid)}</span>
                </span>
                <span style={{ color: t.textSecondary, fontSize: 10 }}>{pNode?.job_type}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 10 }}>
                  <span style={{ fontWeight: 700, color: QUEUE_COLOR[pNode?.target_queue] || t.textMuted, opacity: 0.8 }}>#</span>
                  <span style={{ color: t.textSecondary }}>{QUEUE_SHORT[pNode?.target_queue] || pNode?.target_queue?.replace('-queue', '')}</span>
                </span>
                {!isDef && <span style={{ color: st.text, fontSize: 10, fontWeight: 600, marginLeft: 4 }}>{verdict[status] || status}</span>}
              </div>
            )
          })}
        </>
      )}
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────
const ALL_STATUSES = ['SUCCESS', 'RUNNING', 'FAILED', 'PENDING', 'SKIPPED']

export default function TreeView({ dag, jobs, theme: t, mode = 'execution', runDate = null }) {
  const [expanded,     setExpanded]     = useState({})
  const [selected,     setSelected]     = useState(null)
  const [search,       setSearch]       = useState('')
  const [statusFilter, setStatusFilter] = useState(new Set())
  const [typeFilter,   setTypeFilter]   = useState(new Set())

  const isDark = t.name === 'dark'
  const isDef  = mode === 'definition'
  const GRID   = isDef ? GRID_DEF : GRID_EXEC
  const { children, parents, nodeMap, roots } = useMemo(() => buildStructure(dag.nodes, dag.edges), [dag])
  const statusMap  = useMemo(() => Object.fromEntries(jobs.map(j => [j.job_id, j])), [jobs])
  const flatList   = useMemo(() => buildFlatList(roots, children, nodeMap), [roots, children, nodeMap])

  // Active when any filter/search is set
  const q           = search.trim().toLowerCase()
  const isFiltering = q || statusFilter.size > 0 || typeFilter.size > 0

  // Filtered flat results
  const filteredList = useMemo(() => {
    if (!isFiltering) return null
    return flatList.filter(({ id }) => {
      const status    = statusMap[id]?.status || 'PENDING'
      const jobType   = nodeMap[id]?.job_type || ''
      const matchSt   = statusFilter.size === 0 || statusFilter.has(status)
      const matchType = typeFilter.size === 0   || typeFilter.has(jobType)
      const matchText = !q || id.toLowerCase().includes(q) || shortName(id).toLowerCase().includes(q)
      return matchSt && matchType && matchText
    })
  }, [flatList, q, statusFilter, typeFilter, statusMap, nodeMap, isFiltering])

  function toggleExpand(id, e)  { e.stopPropagation(); setExpanded(p => ({ ...p, [id]: !p[id] })) }
  function selectRow(key)       { setSelected(s => s === key ? null : key) }
  function toggleStatus(s)      { setStatusFilter(p => { const n = new Set(p); n.has(s) ? n.delete(s) : n.add(s); return n }) }
  function toggleType(type)     { setTypeFilter(p =>   { const n = new Set(p); n.has(type) ? n.delete(type) : n.add(type); return n }) }
  function expandAll()          { setExpanded(Object.fromEntries(Object.keys(children).filter(id => children[id].length > 0).map(id => [id, true]))) }
  function collapseAll()        { setExpanded({}); setSelected(null) }
  function clearFilters()       { setSearch(''); setStatusFilter(new Set()); setTypeFilter(new Set()); setSelected(null) }

  // ── Shared row builder ─────────────────────────────────────────────────────
  function buildDataRow({ id, depthPx = 0, pathBreadcrumb = null, hasKids = false, isExpanded = false, isRef = false, rowKey }) {
    const node     = nodeMap[id]
    const job      = statusMap[id]
    const status   = job?.status || 'PENDING'
    const st       = t.status[status] || t.status.PENDING
    const dur      = job ? elapsed(job.started_at, job.completed_at) : '—'
    const sname    = shortName(id)
    const isSel    = selected === rowKey
    const pIds     = parents[id] || []
    const depCount = pIds.length

    // In definition mode: no status-based coloring
    const bg = isSel
      ? (isDark ? '#1a2a40' : '#dce8ff')
      : isDef ? 'transparent' : rowBg(status, isDark)

    const nameCol = isDef
      ? (isDark ? '#c8d8f0' : t.textPrimary)
      : nameColor(status, isDark)

    const leftBorder = isSel ? t.accent : (isDef ? t.border : st.bar)

    const rows = []

    rows.push(
      <div
        key={rowKey}
        onClick={() => selectRow(rowKey)}
        style={{
          display: 'grid', gridTemplateColumns: GRID,
          alignItems: 'center', minHeight: 30,
          background: bg,
          borderBottom: `1px solid ${isDark ? '#1b2535' : '#e4e8f0'}`,
          borderLeft: `3px solid ${leftBorder}`,
          cursor: isRef ? 'default' : 'pointer',
          transition: 'background 0.1s',
        }}
      >
        {/* Status dot — execution mode only */}
        {!isDef && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            {!isRef && <StatusDot c={st.bar} pulse={status === 'RUNNING'} />}
          </div>
        )}

        {/* Expand toggle */}
        <div
          onClick={e => hasKids && !isRef && toggleExpand(id, e)}
          style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', cursor: hasKids && !isRef ? 'pointer' : 'default' }}
        >
          {!isRef && (hasKids
            ? (isExpanded ? <TriDown c={isDark ? '#6b7a90' : '#4a5878'} /> : <TriRight c={isDark ? '#6b7a90' : '#4a5878'} />)
            : <Dot c={isDark ? '#2e3a4e' : '#c8d0dc'} />
          )}
        </div>

        {/* JOB — combined (num) name column */}
        <div style={{ paddingLeft: depthPx, paddingRight: 8, overflow: 'hidden' }}>
          {isRef ? (
            <span style={{ fontSize: 11, color: t.textMuted, fontStyle: 'italic' }}>referenced above</span>
          ) : (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, overflow: 'hidden', minWidth: 0 }}>
              {!isDef && (
                <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 10, color: isDark ? '#556070' : '#8494a8', flexShrink: 0 }}>
                  ({jobNum(id)})
                </span>
              )}
              <span style={{ fontSize: 12, fontWeight: 700, color: nameCol, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {highlight(sname, search)}
                {hasKids && !isExpanded && (
                  <span style={{ fontSize: 10, fontWeight: 400, color: t.textMuted, marginLeft: 4 }}>+{children[id]?.length}</span>
                )}
              </span>
            </div>
          )}
          {pathBreadcrumb && (() => {
            const tail    = pathBreadcrumb.slice(-2)
            const clipped = pathBreadcrumb.length > 2
            const text    = (clipped ? '… › ' : '') + tail.map(pid => `(${jobNum(pid)}) ${shortName(pid)}`).join(' › ')
            return (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 4, marginTop: 2,
                overflow: 'hidden',
              }}>
                <svg width="9" height="9" viewBox="0 0 9 9" style={{ flexShrink: 0, color: t.textMuted, opacity: 0.6 }}>
                  <polyline points="1,1 7,4.5 1,8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <span style={{
                  fontSize: 10, color: isDark ? '#5a6880' : '#7a8ba4',
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  fontFamily: 'ui-monospace,monospace',
                }}>
                  {text}
                </span>
              </div>
            )
          })()}
        </div>

        {/* Type */}
        <div style={{ fontSize: 10, fontWeight: 500, color: t.textSecondary, paddingRight: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {!isRef && node?.job_type}
        </div>

        {/* Queue */}
        <div style={{ fontSize: 10, fontWeight: 500, color: t.textSecondary, paddingRight: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {!isRef && (QUEUE_SHORT[node?.target_queue] || node?.target_queue)}
        </div>

        {/* Time columns (execution) OR Schedule + Deps (definition) */}
        {isDef ? (
          <>
            <div style={{ fontSize: 10, color: t.textSecondary, paddingRight: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {!isRef && (node?.schedule_time || '—')}
            </div>
            <div style={{ fontSize: 10, color: t.textMuted, paddingRight: 4 }}>
              {!isRef && (depCount === 0 ? 'root' : depCount)}
            </div>
          </>
        ) : (() => {
          const sched   = node?.schedule_time
          const startTs = job?.started_at
          const endTs   = job?.completed_at

          const hms = ts => ts ? ts.replace('T', ' ').slice(11, 19) : '—'

          // Est. Start: schedule_time from definition (amber if PENDING, muted otherwise)
          const estColor = (!isRef && status === 'PENDING' && sched)
            ? (isDark ? '#f59e0b' : '#b45309')
            : t.textMuted

          return (
            <>
              {/* Est. Start */}
              <div style={{ fontSize: 10, fontFamily: 'ui-monospace,monospace', color: estColor, paddingRight: 4, whiteSpace: 'nowrap' }}>
                {!isRef && (sched || '—')}
              </div>
              {/* Act. Start */}
              <div style={{ fontSize: 10, fontFamily: 'ui-monospace,monospace', color: startTs ? t.textSecondary : t.textMuted, paddingRight: 4, whiteSpace: 'nowrap' }}>
                {!isRef && hms(startTs)}
              </div>
              {/* Act. End */}
              <div style={{ fontSize: 10, fontFamily: 'ui-monospace,monospace', color: endTs ? t.textSecondary : t.textMuted, paddingRight: 4, whiteSpace: 'nowrap' }}>
                {!isRef && hms(endTs)}
              </div>
              {/* Status */}
              <div style={{ fontSize: 10, fontWeight: 700, color: st.text, paddingRight: 6 }}>
                {!isRef && status}
              </div>
            </>
          )
        })()}
      </div>
    )

    if (isSel) {
      rows.push(<DetailPanel key={`detail-${rowKey}`} node={nodeMap[id]} jobId={id} runDate={runDate} parentIds={pIds} nodeMap={nodeMap} statusMap={statusMap} theme={t} isDark={isDark} isDef={isDef} />)
    }

    return rows
  }

  // ── Tree mode renderer ────────────────────────────────────────────────────
  const visitedTree = new Set()
  function renderTree(id, depth, isLast, ancestorHasMore) {
    const isRef      = visitedTree.has(id)
    if (!isRef) visitedTree.add(id)
    const kids       = isRef ? [] : (children[id] || [])
    const hasKids    = kids.length > 0
    const isExpanded = !isRef && !!expanded[id]
    const rowKey     = `${id}@${depth}`

    const rows = buildDataRow({ id, depthPx: depth * INDENT, hasKids, isExpanded, isRef, rowKey })

    if (isExpanded) {
      kids.forEach((kid, i) =>
        rows.push(...renderTree(kid, depth + 1, i === kids.length - 1, [...ancestorHasMore, !isLast]))
      )
    }
    return rows
  }

  // ── Flat search/filter mode renderer ─────────────────────────────────────
  function renderFlat() {
    return (filteredList || []).flatMap(({ id, pathIds }) => {
      const breadcrumb = pathIds.length ? pathIds : null
      return buildDataRow({ id, depthPx: 0, pathBreadcrumb: breadcrumb, hasKids: false, isExpanded: false, isRef: false, rowKey: `flat-${id}` })
    })
  }

  const rows = isFiltering ? renderFlat() : roots.flatMap((id, i) => renderTree(id, 0, i === roots.length - 1, []))

  if (!dag.nodes.length) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: t.textMuted, fontSize: 13 }}>
      Waiting for DAG data…
    </div>
  )

  const totalJobs   = dag.nodes.length
  const matchCount  = filteredList?.length ?? totalJobs

  return (
    <>
      <style>{`@keyframes tvblink{0%,100%{opacity:1}50%{opacity:0.2}}`}</style>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: t.bg }}>

        {/* ── Toolbar ────────────────────────────────────────────── */}
        <div style={{ flexShrink: 0, background: t.surface, borderBottom: `1px solid ${t.border}` }}>

          {/* Row 1: search + actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px' }}>
            {/* Search box */}
            <div style={{ position: 'relative', flex: 1, maxWidth: 340 }}>
              <span style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
                <SearchIcon c={t.textMuted} />
              </span>
              <input
                value={search}
                onChange={e => { setSearch(e.target.value); setSelected(null) }}
                placeholder="Search job ID or name…"
                style={{
                  width: '100%', padding: '5px 30px 5px 28px',
                  background: t.surface2, color: t.textPrimary,
                  border: `1px solid ${search ? t.accent : t.border}`,
                  borderRadius: 5, fontSize: 12, outline: 'none',
                  transition: 'border-color 0.15s',
                }}
              />
              {search && (
                <button onClick={() => setSearch('')} style={{ position: 'absolute', right: 7, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}>
                  <ClearIcon c={t.textMuted} />
                </button>
              )}
            </div>

            {/* Match count */}
            <span style={{ fontSize: 11, color: isFiltering ? t.accent : t.textMuted, fontWeight: isFiltering ? 600 : 400, whiteSpace: 'nowrap' }}>
              {isFiltering ? `${matchCount} / ${totalJobs} jobs` : `${totalJobs} jobs`}
            </span>

            {isFiltering && (
              <button onClick={clearFilters} style={{ fontSize: 10, fontWeight: 600, cursor: 'pointer', color: t.textMuted, background: 'none', border: `1px solid ${t.border}`, borderRadius: 4, padding: '3px 8px' }}>
                Clear
              </button>
            )}

            <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              {[['Expand all', expandAll, false], ['Collapse all', collapseAll, false]].map(([lbl, fn, disabled]) => (
                <button key={lbl} onClick={fn} disabled={disabled} style={{ fontSize: 10, fontWeight: 600, cursor: 'pointer', background: t.surface2, color: t.textSecondary, border: `1px solid ${t.border}`, borderRadius: 4, padding: '3px 10px', opacity: disabled ? 0.4 : 1 }}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* Row 2: status filter chips (execution) / type filter (both) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '0 12px 8px', flexWrap: 'wrap' }}>
            {!isDef && (
              <>
                <span style={{ fontSize: 10, color: t.textMuted, fontWeight: 600, marginRight: 2 }}>Filter:</span>
                {ALL_STATUSES.map(s => {
                  const st     = t.status[s]
                  const active = statusFilter.has(s)
                  const count  = jobs.filter(j => j.status === s).length
                  return (
                    <button
                      key={s}
                      onClick={() => { toggleStatus(s); setSelected(null) }}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 5,
                        fontSize: 10, fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                        background: active ? `${st.bar}22` : t.surface2,
                        color:      active ? st.text       : t.textSecondary,
                        border:     `1px solid ${active ? st.bar + '60' : t.border}`,
                        borderRadius: 99, padding: '3px 10px',
                        transition: 'all 0.15s',
                      }}
                    >
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: active ? st.bar : t.textMuted, flexShrink: 0 }} />
                      {s}
                      <span style={{ color: active ? st.text : t.textMuted, fontWeight: 400 }}>{count}</span>
                    </button>
                  )
                })}
              </>
            )}

            {/* Type multi-filter — always shown */}
            <div style={{ marginLeft: isDef ? 0 : 8, display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {!isDef && <span style={{ fontSize: 10, color: t.textMuted, fontWeight: 600 }}>Type:</span>}
              {[...new Set(dag.nodes.map(n => n.job_type))].sort().map(type => {
                const isActive = typeFilter.has(type)
                return (
                  <button
                    key={type}
                    onClick={() => { toggleType(type); setSelected(null) }}
                    style={{
                      fontSize: 10, fontWeight: isActive ? 700 : 500, cursor: 'pointer',
                      background: isActive ? `${t.accent}22` : t.surface2,
                      color: isActive ? t.accent : t.textMuted,
                      border: `1px solid ${isActive ? t.accent + '60' : t.border}`,
                      borderRadius: 4, padding: '2px 7px',
                      transition: 'all 0.15s',
                    }}
                  >
                    {type}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* ── Column header ───────────────────────────────────────── */}
        <div style={{
          display: 'grid', gridTemplateColumns: GRID,
          alignItems: 'center', height: 26,
          background: isDark ? '#0f1520' : '#eaedf4',
          borderBottom: `2px solid ${t.border}`,
          borderLeft: '3px solid transparent',
          flexShrink: 0,
        }}>
          {!isDef && <div />}
          <div />
          {(isDef
            ? ['Name', 'Type', 'Agent', 'Schedule', 'Deps']
            : ['Job', 'Type', 'Queue', 'Est. Start', 'Act. Start', 'Act. End', 'Status']
          ).map((h, i, arr) => (
            <div key={h} style={{ fontSize: 10, fontWeight: 700, color: t.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, padding: '0 4px', paddingRight: i === arr.length - 1 ? 6 : 4 }}>
              {h}
            </div>
          ))}
        </div>

        {/* ── Rows ─────────────────────────────────────────────────── */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {rows.length === 0
            ? <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 120, color: t.textMuted, fontSize: 13 }}>
                No jobs match your search or filter.
              </div>
            : rows
          }
        </div>
      </div>
    </>
  )
}
