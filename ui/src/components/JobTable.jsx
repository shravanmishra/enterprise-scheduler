const s = {
  table:  { width:'100%', borderCollapse:'collapse', fontSize:12 },
  th:     { textAlign:'left', padding:'6px 8px', color:'#475569', fontWeight:600, borderBottom:'1px solid #2a3040', fontSize:11 },
  td:     { padding:'7px 8px', borderBottom:'1px solid #1e2535', verticalAlign:'top' },
  badge:  (bg, fg) => ({ display:'inline-block', fontSize:10, fontWeight:700, background:bg, color:fg, padding:'1px 6px', borderRadius:99 }),
  jobId:  { fontFamily:'monospace', fontSize:11, color:'#cbd5e1' },
  time:   { color:'#475569', fontSize:10 },
  err:    { color:'#f87171', fontSize:10, marginTop:2, maxWidth:200, wordBreak:'break-word' },
  type:   { color:'#64748b', fontSize:10 },
}

function fmt(ts) {
  if (!ts) return '—'
  return ts.split('T')[1]?.slice(0, 8) || ts
}

function duration(start, end) {
  if (!start || !end) return null
  const ms = new Date(end) - new Date(start)
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`
}

export default function JobTable({ jobs, statusStyle }) {
  if (!jobs.length) return <div style={{ color:'#475569', fontSize:13, paddingTop:20 }}>No jobs found.</div>

  return (
    <table style={s.table}>
      <thead>
        <tr>
          <th style={s.th}>Job</th>
          <th style={s.th}>Status</th>
          <th style={s.th}>Started</th>
          <th style={s.th}>Duration</th>
        </tr>
      </thead>
      <tbody>
        {jobs.map(job => {
          const [bg, fg] = statusStyle[job.status] || ['#1c1f2e','#94a3b8']
          const dur = duration(job.started_at, job.completed_at)
          return (
            <tr key={job.job_id}>
              <td style={s.td}>
                <div style={s.jobId}>{job.job_id}</div>
                <div style={s.type}>{job.job_type} · {job.target_queue}</div>
              </td>
              <td style={s.td}>
                <span style={s.badge(bg, fg)}>{job.status}</span>
                {job.error_message && <div style={s.err}>{job.error_message.slice(0, 80)}</div>}
              </td>
              <td style={s.td}>
                <div style={s.time}>{fmt(job.started_at)}</div>
              </td>
              <td style={s.td}>
                <div style={s.time}>{dur || '—'}</div>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
