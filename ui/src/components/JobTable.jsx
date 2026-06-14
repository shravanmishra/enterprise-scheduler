import { useState } from 'react'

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

const STATUS_ICON = {
  SUCCESS: '✓',
  FAILED:  '✗',
  RUNNING: '⟳',
  PENDING: '○',
  SKIPPED: '–',
}

function OutputPanel({ job, theme: t }) {
  const hasOutput = !!job.output
  const hasError  = !!job.error_message
  const dur       = duration(job.started_at, job.completed_at)
  const st        = t.status[job.status] || t.status.PENDING
  const isDark    = t.name === 'dark'

  return (
    <tr>
      <td colSpan={5} style={{ padding: 0, background: isDark ? '#0b1220' : '#f4f6fb', borderBottom: `1px solid ${t.border}` }}>
        <div style={{ padding: '12px 16px 14px' }}>

          {/* Header row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
            <span style={{ fontFamily: 'ui-monospace,monospace', fontSize: 12, fontWeight: 700, color: t.textPrimary }}>
              {job.job_id}
            </span>
            <span style={{ fontSize: 10, fontWeight: 700, color: st.text, background: `${st.bar}20`, border: `1px solid ${st.bar}40`, borderRadius: 4, padding: '2px 8px' }}>
              {STATUS_ICON[job.status]} {job.status}
            </span>
            <span style={{ fontSize: 10, color: t.textMuted }}>{job.job_type} · {job.target_queue}</span>
            {dur && <span style={{ fontSize: 10, color: t.textMuted, marginLeft: 'auto' }}>⏱ {dur}</span>}
          </div>

          {/* Timestamps */}
          <div style={{ display: 'flex', gap: 24, marginBottom: 10, flexWrap: 'wrap' }}>
            {[['Started', job.started_at], ['Completed', job.completed_at]].map(([label, ts]) => (
              <div key={label}>
                <div style={{ fontSize: 9, fontWeight: 700, color: t.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 2 }}>{label}</div>
                <div style={{ fontSize: 11, fontFamily: 'ui-monospace,monospace', color: t.textSecondary }}>{fmt(ts)}</div>
              </div>
            ))}
          </div>

          {/* Output block */}
          {hasOutput && (
            <div>
              <div style={{ fontSize: 9, fontWeight: 700, color: t.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 5 }}>
                Output
              </div>
              <pre style={{
                margin: 0, padding: '10px 12px',
                background: isDark ? '#060a10' : '#1e2535',
                color: '#a8d8a8',
                fontFamily: 'ui-monospace, monospace', fontSize: 11,
                borderRadius: 6, overflowX: 'auto', whiteSpace: 'pre-wrap',
                wordBreak: 'break-all', maxHeight: 220, overflowY: 'auto',
                border: `1px solid ${isDark ? '#1b2535' : '#2a3040'}`,
                lineHeight: 1.6,
              }}>
                {job.output}
              </pre>
            </div>
          )}

          {/* Error block */}
          {hasError && (
            <div style={{ marginTop: hasOutput ? 10 : 0 }}>
              <div style={{ fontSize: 9, fontWeight: 700, color: t.status.FAILED.text, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 5 }}>
                Error
              </div>
              <pre style={{
                margin: 0, padding: '10px 12px',
                background: isDark ? '#1a0808' : '#fff5f5',
                color: t.status.FAILED.text,
                fontFamily: 'ui-monospace, monospace', fontSize: 11,
                borderRadius: 6, overflowX: 'auto', whiteSpace: 'pre-wrap',
                wordBreak: 'break-all', maxHeight: 160, overflowY: 'auto',
                border: `1px solid ${t.status.FAILED.bar}30`,
                lineHeight: 1.6,
              }}>
                {job.error_message}
              </pre>
            </div>
          )}

          {!hasOutput && !hasError && (
            <div style={{ fontSize: 11, color: t.textMuted, fontStyle: 'italic' }}>
              No output recorded for this job.
            </div>
          )}
        </div>
      </td>
    </tr>
  )
}

export default function JobTable({ jobs, theme: t }) {
  const [openRow, setOpenRow] = useState(null)

  if (!jobs.length) return (
    <div style={{ color: t.textMuted, fontSize: 13, paddingTop: 20 }}>No jobs found.</div>
  )

  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
      <thead>
        <tr>
          {['Job', 'Status', 'Started', 'Duration', ''].map((h, i) => (
            <th key={i} style={{
              textAlign: 'left', padding: '6px 8px',
              color: t.textMuted, fontWeight: 600,
              borderBottom: `2px solid ${t.border}`, fontSize: 11,
              whiteSpace: 'nowrap',
              width: i === 4 ? 36 : 'auto',
            }}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {jobs.map(job => {
          const [bg, fg] = t.badge[job.status] || [t.surface2, t.textSecondary]
          const dur       = duration(job.started_at, job.completed_at)
          const isRunning = job.status === 'RUNNING'
          const isOpen    = openRow === job.job_id
          const hasDetail = job.output || job.error_message
          const st        = t.status[job.status] || t.status.PENDING

          return [
            <tr
              key={job.job_id}
              onClick={() => setOpenRow(isOpen ? null : job.job_id)}
              style={{
                cursor: 'pointer',
                background: isOpen ? (t.name === 'dark' ? '#0f1928' : '#eef2ff') : 'transparent',
                borderLeft: `3px solid ${isOpen ? t.accent : 'transparent'}`,
                transition: 'background 0.1s',
              }}
            >
              <td style={{ padding: '7px 8px', borderBottom: isOpen ? 'none' : `1px solid ${t.border}`, verticalAlign: 'middle' }}>
                <div style={{ fontFamily: 'monospace', fontSize: 11, color: t.textPrimary }}>{job.job_id}</div>
                <div style={{ color: t.textMuted, fontSize: 10, marginTop: 2 }}>{job.job_type} · {job.target_queue}</div>
              </td>
              <td style={{ padding: '7px 8px', borderBottom: isOpen ? 'none' : `1px solid ${t.border}`, verticalAlign: 'middle' }}>
                <span style={{ display: 'inline-block', fontSize: 10, fontWeight: 700, background: bg, color: fg, padding: '1px 7px', borderRadius: 99 }}>
                  {job.status}
                </span>
              </td>
              <td style={{ padding: '7px 8px', borderBottom: isOpen ? 'none' : `1px solid ${t.border}`, verticalAlign: 'middle', color: t.textMuted, fontSize: 10, whiteSpace: 'nowrap' }}>
                {fmt(job.started_at).slice(11)}  {/* time only */}
              </td>
              <td style={{ padding: '7px 8px', borderBottom: isOpen ? 'none' : `1px solid ${t.border}`, verticalAlign: 'middle', color: isRunning ? st.text : t.textMuted, fontSize: 10, fontWeight: isRunning ? 600 : 400, whiteSpace: 'nowrap' }}>
                {dur || '—'}
              </td>
              {/* Expand button */}
              <td style={{ padding: '7px 8px', borderBottom: isOpen ? 'none' : `1px solid ${t.border}`, verticalAlign: 'middle', textAlign: 'center' }}>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  width: 20, height: 20, borderRadius: 4, fontSize: 10,
                  background: isOpen ? `${t.accent}22` : t.surface2,
                  color: isOpen ? t.accent : t.textMuted,
                  border: `1px solid ${isOpen ? t.accent + '50' : t.border}`,
                  transition: 'all 0.15s',
                }}>
                  {isOpen ? '▲' : '▼'}
                </span>
              </td>
            </tr>,

            isOpen && <OutputPanel key={`out-${job.job_id}`} job={job} theme={t} />,
          ]
        })}
      </tbody>
    </table>
  )
}
