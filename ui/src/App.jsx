import { useState, useEffect } from 'react'
import axios from 'axios'
import JobTable from './components/JobTable'
import DagGraph from './components/DagGraph'
import TreeView from './components/TreeView'
import { DARK, LIGHT } from './theme'

const API = 'http://localhost:8000'

const MoonIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
    <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />
  </svg>
)
const SunIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <circle cx="12" cy="12" r="5"/>
    <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
    <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
  </svg>
)
const TreeIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="6" cy="6" r="3"/>
    <path d="M18 9a9 9 0 0 1-9 9"/>
  </svg>
)
const GraphIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <rect x="2" y="8" width="6" height="6" rx="1"/><rect x="16" y="2" width="6" height="6" rx="1"/>
    <rect x="16" y="14" width="6" height="6" rx="1"/><line x1="8" y1="11" x2="16" y2="5"/><line x1="8" y1="13" x2="16" y2="17"/>
  </svg>
)

function ModeTab({ mode, onChange, theme: t }) {
  return (
    <div style={{ display: 'flex', background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 6, padding: 2, gap: 2 }}>
      {[['definition', 'Definition'], ['execution', 'Execution']].map(([key, label]) => {
        const active = mode === key
        return (
          <button key={key} onClick={() => onChange(key)} style={{
            padding: '4px 14px', fontSize: 12, fontWeight: active ? 700 : 500,
            border: 'none', cursor: 'pointer', borderRadius: 4,
            background: active ? t.accent : 'transparent',
            color: active ? '#fff' : t.textSecondary,
            transition: 'background 0.15s, color 0.15s',
          }}>
            {label}
          </button>
        )
      })}
    </div>
  )
}

function ViewToggle({ view, onChange, theme: t }) {
  const options = [
    { key: 'tree',  label: 'Tree',  Icon: TreeIcon  },
    { key: 'graph', label: 'Graph', Icon: GraphIcon },
  ]
  return (
    <div style={{ display: 'flex', border: `1px solid ${t.border}`, borderRadius: 6, overflow: 'hidden' }}>
      {options.map(({ key, label, Icon }) => {
        const active = view === key
        return (
          <button key={key} onClick={() => onChange(key)} style={{
            display: 'flex', alignItems: 'center', gap: 5,
            padding: '5px 12px', fontSize: 12, fontWeight: active ? 700 : 500,
            border: 'none', cursor: 'pointer',
            background: active ? t.accent : t.surface2,
            color: active ? '#fff' : t.textSecondary,
            borderRight: key === 'tree' ? `1px solid ${t.border}` : 'none',
            transition: 'background 0.15s, color 0.15s',
          }}>
            <Icon />
            {label}
          </button>
        )
      })}
    </div>
  )
}

export default function App() {
  const [runDates, setRunDates] = useState([])
  const [selected, setSelected] = useState(null)
  const [dag, setDag]           = useState({ nodes: [], edges: [] })
  const [jobs, setJobs]         = useState([])
  const [live, setLive]         = useState(true)
  const [isDark, setIsDark]     = useState(false)
  const [view, setView]         = useState('tree')
  const [mode, setMode]         = useState('execution')   // 'definition' | 'execution'

  const t            = isDark ? DARK : LIGHT
  const isDef        = mode === 'definition'
  const displayJobs  = isDef ? [] : jobs

  useEffect(() => { document.body.style.background = t.bg }, [t.bg])

  useEffect(() => {
    const fetchDag  = () => axios.get(`${API}/api/dag`).then(r => setDag(r.data)).catch(() => {})
    const fetchRuns = () => axios.get(`${API}/api/runs`).then(r => {
      setRunDates(r.data)
      setSelected(s => s ?? r.data[0] ?? null)
    }).catch(() => {})
    fetchDag(); fetchRuns()
    const id = setInterval(() => { fetchDag(); fetchRuns() }, 5000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!selected || isDef) return
    const fetch = () => axios.get(`${API}/api/status/${selected}`).then(r => setJobs(r.data)).catch(() => {})
    fetch()
    if (!live) return
    const id = setInterval(fetch, 3000)
    return () => clearInterval(id)
  }, [selected, live, isDef])

  const counts = ['SUCCESS', 'RUNNING', 'FAILED', 'PENDING'].reduce((acc, s) => {
    acc[s] = jobs.filter(j => j.status === s).length
    return acc
  }, {})

  function Badge({ bg, fg, children }) {
    return (
      <span style={{ fontSize: 11, background: bg, color: fg, padding: '2px 8px', borderRadius: 99, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        {children}
      </span>
    )
  }

  const liveBg = live ? (isDark ? '#0c2340' : '#dbeafe') : (isDark ? '#1c1f2e' : '#f1f5f9')
  const liveFg = live ? (isDark ? '#7dd3fc' : '#1d4ed8') : t.textMuted

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: t.bg, color: t.textPrimary, fontFamily: 'system-ui,sans-serif', transition: 'background 0.2s' }}>

      {/* ── Header ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 18px', background: t.surface, borderBottom: `1px solid ${t.border}`, flexShrink: 0, flexWrap: 'wrap' }}>

        <span style={{ fontSize: 15, fontWeight: 700, color: t.accent, letterSpacing: '-0.3px', marginRight: 4 }}>
          Enterprise Scheduler
        </span>

        {/* Mode toggle */}
        <ModeTab mode={mode} onChange={setMode} theme={t} />

        {/* Execution-only: live badge + status counts */}
        {!isDef && (
          <>
            <Badge bg={liveBg} fg={liveFg}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: live ? '#22c55e' : t.textMuted }} />
              {live ? 'Live' : 'Paused'}
            </Badge>
            {Object.entries(counts).map(([st, n]) => {
              const [bg, fg] = t.badge[st] || [t.surface2, t.textSecondary]
              return <Badge key={st} bg={bg} fg={fg}>{st} {n}</Badge>
            })}
          </>
        )}

        {/* Right side controls */}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>

          <ViewToggle view={view} onChange={setView} theme={t} />

          {/* Execution-only controls */}
          {!isDef && (
            <>
              <select
                style={{ background: t.surface2, color: t.textPrimary, border: `1px solid ${t.border}`, borderRadius: 6, padding: '5px 10px', fontSize: 12, cursor: 'pointer', outline: 'none' }}
                value={selected || ''}
                onChange={e => setSelected(e.target.value)}
              >
                {runDates.map(d => <option key={d} value={d}>{d}</option>)}
              </select>

              <button
                style={{ background: t.surface2, color: t.textSecondary, border: `1px solid ${t.border}`, borderRadius: 6, padding: '5px 12px', fontSize: 12, cursor: 'pointer', fontWeight: 600 }}
                onClick={() => setLive(l => !l)}
              >
                {live ? 'Pause' : 'Resume'}
              </button>
            </>
          )}

          <button
            onClick={() => setIsDark(d => !d)}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            style={{ display: 'flex', alignItems: 'center', gap: 5, background: t.surface2, color: t.textSecondary, border: `1px solid ${t.border}`, borderRadius: 6, padding: '5px 10px', fontSize: 12, cursor: 'pointer', fontWeight: 600 }}
          >
            {isDark ? <SunIcon /> : <MoonIcon />}
            {isDark ? 'Light' : 'Dark'}
          </button>
        </div>
      </div>

      {/* ── Body ── */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>

        {/* Main pane */}
        <div style={{ flex: 1, position: 'relative', overflow: 'hidden', borderRight: isDef ? 'none' : `1px solid ${t.border}` }}>
          {/* Execution mode with no run dates: show placeholder instead of PENDING tree */}
          {!isDef && !selected ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 12 }}>
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={t.textMuted} strokeWidth="1.4" strokeLinecap="round">
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              <div style={{ fontSize: 14, fontWeight: 600, color: t.textSecondary }}>No execution data</div>
              <div style={{ fontSize: 12, color: t.textMuted, textAlign: 'center', maxWidth: 320, lineHeight: 1.7 }}>
                No batch runs found in the database.<br/>
                Start the scheduler to see execution data,<br/>
                or switch to <strong style={{ color: t.accent }}>Definition</strong> view to browse the job DAG.
              </div>
            </div>
          ) : (
            view === 'graph'
              ? <DagGraph dag={dag} jobs={displayJobs} theme={t} mode={mode} />
              : <TreeView  dag={dag} jobs={displayJobs} theme={t} mode={mode} runDate={selected} />
          )}
        </div>

        {/* Job runs table — execution mode only */}
        {!isDef && (
          <div style={{ width: 560, overflowY: 'auto', padding: 16, background: t.surface, flexShrink: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: t.textMuted, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 }}>
              {selected ? `Job Runs — ${selected}` : 'Job Runs'}
            </div>
            <JobTable jobs={jobs} theme={t} />
          </div>
        )}
      </div>
    </div>
  )
}
