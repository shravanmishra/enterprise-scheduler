import { useState } from 'react'

function shortName(id) { return id.replace(/^JOB_\d+_?/, '') }
function jobNum(id)    { const m = id.match(/^JOB_(\d+)/); return m ? m[1] : id }

function fmt(ts) {
  if (!ts) return '—'
  return ts.replace('T', ' ').slice(0, 19)
}

function duration(start, end) {
  if (!start) return null
  const ms = (end ? new Date(end) : new Date()) - new Date(start)
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`
}

function DetailPanel({ job, theme: t }) {
  const hasOutput = !!job.output
  const hasError  = !!job.error_message
  const dur       = duration(job.started_at, job.completed_at)
  const st        = t.status[job.status] || t.status.PENDING
  const isDark    = t.name === 'dark'

  return (
    <div style={{ padding: '10px 14px 14px', background: isDark ? '#0b1220' : '#f4f6fb', borderBottom: `1px solid ${t.border}` }}>

      {/* Timestamps */}
      <div style={{ display: 'flex', gap: 24, marginBottom: 10, flexWrap: 'wrap' }}>
        {[['Started', job.started_at], ['Completed', job.completed_at]].map(([label, ts]) => (
          <div key={label}>
            <div style={{ fontSize: 9, fontWeight: 700, color: t.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 2 }}>{label}</div>
            <div style={{ fontSize: 11, fontFamily: 'ui-monospace,monospace', color: t.textSecondary }}>{fmt(ts)}</div>
          </div>
        ))}
        {dur && (
          <div>
            <div style={{ fontSize: 9, fontWeight: 700, color: t.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 2 }}>Duration</div>
            <div style={{ fontSize: 11, fontFamily: 'ui-monospace,monospace', color: st.text, fontWeight: 600 }}>{dur}</div>
          </div>
        )}
      </div>

      {/* Output */}
      {hasOutput && (
        <div style={{ marginBottom: hasError ? 10 : 0 }}>
          <div style={{ fontSize: 9, fontWeight: 700, color: t.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 5 }}>Output</div>
          <pre style={{
            margin: 0, padding: '8px 12px',
            background: isDark ? '#060a10' : '#1e2535', color: '#a8d8a8',
            fontFamily: 'ui-monospace, monospace', fontSize: 11,
            borderRadius: 5, overflowX: 'auto', whiteSpace: 'pre-wrap',
            wordBreak: 'break-all', maxHeight: 180, overflowY: 'auto',
            border: `1px solid ${isDark ? '#1b2535' : '#2a3040'}`, lineHeight: 1.6,
          }}>{job.output}</pre>
        </div>
      )}

      {/* Error */}
      {hasError && (
        <div>
          <div style={{ fontSize: 9, fontWeight: 700, color: t.status.FAILED.text, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 5 }}>Error</div>
          <pre style={{
            margin: 0, padding: '8px 12px',
            background: isDark ? '#1a0808' : '#fff5f5', color: t.status.FAILED.text,
            fontFamily: 'ui-monospace, monospace', fontSize: 11,
            borderRadius: 5, overflowX: 'auto', whiteSpace: 'pre-wrap',
            wordBreak: 'break-all', maxHeight: 140, overflowY: 'auto',
            border: `1px solid ${t.status.FAILED.bar}30`, lineHeight: 1.6,
          }}>{job.error_message}</pre>
        </div>
      )}

      {!hasOutput && !hasError && (
        <div style={{ fontSize: 11, color: t.textMuted, fontStyle: 'italic' }}>No output recorded.</div>
      )}
    </div>
  )
}

export default function JobTable({ jobs, theme: t }) {
  const [openRow, setOpenRow] = useState(null)
  const isDark = t.name === 'dark'

  if (!jobs.length) return (
    <div style={{ color: t.textMuted, fontSize: 13, paddingTop: 20 }}>No jobs found.</div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      {jobs.map(job => {
        const [bg, fg] = t.badge[job.status] || [t.surface2, t.textSecondary]
        const dur       = duration(job.started_at, job.completed_at)
        const isRunning = job.status === 'RUNNING'
        const isOpen    = openRow === job.job_id
        const st        = t.status[job.status] || t.status.PENDING

        return (
          <div key={job.job_id}>
            {/* Row */}
            <div
              onClick={() => setOpenRow(isOpen ? null : job.job_id)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10,
                padding: '8px 10px',
                background: isOpen ? (isDark ? '#0f1928' : '#eef2ff') : 'transparent',
                borderLeft: `3px solid ${isOpen ? t.accent : 'transparent'}`,
                borderBottom: `1px solid ${t.border}`,
                cursor: 'pointer',
                transition: 'background 0.1s',
              }}
            >
              {/* Status dot */}
              <span style={{
                width: 8, height: 8, borderRadius: '50%', background: st.bar, flexShrink: 0,
                ...(isRunning ? { animation: 'jt-pulse 1.2s ease-in-out infinite' } : {}),
              }} />

              {/* Job info */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 5, minWidth: 0 }}>
                  <span style={{ fontFamily: 'ui-monospace,monospace', fontSize: 10, color: isDark ? '#556070' : '#8494a8', flexShrink: 0 }}>
                    ({jobNum(job.job_id)})
                  </span>
                  <span style={{
                    fontFamily: 'ui-monospace,monospace', fontSize: 11, fontWeight: 700,
                    color: t.textPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>
                    {shortName(job.job_id)}
                  </span>
                </div>
                <div style={{ fontSize: 10, color: t.textMuted, marginTop: 1 }}>
                  {job.job_type} · {job.target_queue}
                </div>
              </div>

              {/* Right side: status + time + duration */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3, flexShrink: 0 }}>
                <span style={{ fontSize: 10, fontWeight: 700, background: bg, color: fg, padding: '1px 7px', borderRadius: 99 }}>
                  {job.status}
                </span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {job.started_at && (
                    <span style={{ fontSize: 10, color: t.textMuted, fontFamily: 'ui-monospace,monospace' }}>
                      {fmt(job.started_at).slice(11, 19)}
                    </span>
                  )}
                  {dur && (
                    <span style={{ fontSize: 10, color: isRunning ? st.text : t.textMuted, fontWeight: isRunning ? 600 : 400 }}>
                      {dur}
                    </span>
                  )}
                </div>
              </div>

              {/* Expand chevron */}
              <svg width="12" height="12" viewBox="0 0 12 12" style={{ flexShrink: 0, color: isOpen ? t.accent : t.textMuted, transition: 'transform 0.15s', transform: isOpen ? 'rotate(180deg)' : 'none' }}>
                <polyline points="2,4 6,8 10,4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>

            {/* Detail panel */}
            {isOpen && <DetailPanel job={job} theme={t} />}
          </div>
        )
      })}

      <style>{`@keyframes jt-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:0.3;transform:scale(0.65)}}`}</style>
    </div>
  )
}
