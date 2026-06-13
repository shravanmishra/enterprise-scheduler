import { useState, useEffect } from 'react'
import axios from 'axios'
import JobTable from './components/JobTable'
import DagGraph from './components/DagGraph'

const API = 'http://localhost:8000'

const s = {
  app:    { display:'flex', flexDirection:'column', height:'100vh', background:'#0f1117', color:'#e2e8f0', fontFamily:'system-ui,sans-serif' },
  header: { display:'flex', alignItems:'center', gap:12, padding:'10px 20px', background:'#161b27', borderBottom:'1px solid #2a3040', flexWrap:'wrap' },
  title:  { fontSize:16, fontWeight:700, color:'#7dd3fc', letterSpacing:'-0.3px', marginRight:4 },
  badge:  (bg, fg) => ({ fontSize:11, background:bg, color:fg, padding:'2px 8px', borderRadius:99, fontWeight:600 }),
  select: { marginLeft:'auto', background:'#1e2535', color:'#e2e8f0', border:'1px solid #2a3040', borderRadius:6, padding:'5px 10px', fontSize:13, cursor:'pointer' },
  btn:    { background:'#1e2535', color:'#e2e8f0', border:'1px solid #2a3040', borderRadius:6, padding:'5px 10px', fontSize:13, cursor:'pointer' },
  main:   { display:'flex', flex:1, overflow:'hidden' },
  dag:    { flex:1, borderRight:'1px solid #2a3040', position:'relative' },
  table:  { width:540, overflowY:'auto', padding:16 },
  label:  { fontSize:11, fontWeight:600, color:'#64748b', textTransform:'uppercase', letterSpacing:1, marginBottom:10 },
  dot:    (on) => ({ width:7, height:7, borderRadius:'50%', background: on ? '#22c55e':'#64748b', display:'inline-block', marginRight:5 }),
}

const STATUS_STYLE = {
  SUCCESS: ['#14532d','#4ade80'],
  RUNNING: ['#1e3a5f','#7dd3fc'],
  FAILED:  ['#450a0a','#f87171'],
  PENDING: ['#1c1f2e','#94a3b8'],
  SKIPPED: ['#292524','#a8a29e'],
}

export default function App() {
  const [runDates, setRunDates]     = useState([])
  const [selected, setSelected]     = useState(null)
  const [dag, setDag]               = useState({ nodes:[], edges:[] })
  const [jobs, setJobs]             = useState([])
  const [live, setLive]             = useState(true)

  useEffect(() => {
    const fetchDag = () => axios.get(`${API}/api/dag`).then(r => setDag(r.data)).catch(() => {})
    const fetchRuns = () => axios.get(`${API}/api/runs`).then(r => {
      setRunDates(r.data)
      setSelected(s => s ?? r.data[0] ?? null)
    }).catch(() => {})

    fetchDag()
    fetchRuns()

    const id = setInterval(() => { fetchDag(); fetchRuns() }, 5000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!selected) return
    const fetch = () =>
      axios.get(`${API}/api/status/${selected}`)
           .then(r => setJobs(r.data))
           .catch(() => {})
    fetch()
    if (!live) return
    const id = setInterval(fetch, 3000)
    return () => clearInterval(id)
  }, [selected, live])

  const counts = ['SUCCESS','RUNNING','FAILED','PENDING'].reduce((acc, s) => {
    acc[s] = jobs.filter(j => j.status === s).length
    return acc
  }, {})

  return (
    <div style={s.app}>
      <div style={s.header}>
        <span style={s.title}>Enterprise Scheduler</span>
        <span style={s.badge('#1e3a5f','#7dd3fc')}><span style={s.dot(live)} />{live ? 'Live' : 'Paused'}</span>
        {Object.entries(counts).map(([st, n]) => (
          <span key={st} style={s.badge(...(STATUS_STYLE[st]||['#1c1f2e','#94a3b8']))}>{st} {n}</span>
        ))}
        <select style={s.select} value={selected||''} onChange={e => setSelected(e.target.value)}>
          {runDates.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
        <button style={s.btn} onClick={() => setLive(l => !l)}>{live ? 'Pause':'Resume'}</button>
      </div>

      <div style={s.main}>
        <div style={s.dag}>
          <DagGraph dag={dag} jobs={jobs} />
        </div>
        <div style={s.table}>
          <div style={s.label}>Job Runs — {selected}</div>
          <JobTable jobs={jobs} statusStyle={STATUS_STYLE} />
        </div>
      </div>
    </div>
  )
}
