export type LogKind = 'info' | 'step' | 'pass' | 'fail' | 'warn' | 'tx'

export interface LogEntry {
  id: number
  time: string
  kind: LogKind
  message: string
  link?: { label: string; url: string }
}

const KIND_STYLE: Record<LogKind, { dot: string; label: string }> = {
  info: { dot: 'bg-sky-400', label: 'INFO' },
  step: { dot: 'bg-blue-400', label: 'STEP' },
  pass: { dot: 'bg-emerald-400', label: 'PASS' },
  fail: { dot: 'bg-red-400', label: 'FAIL' },
  warn: { dot: 'bg-amber-400', label: 'WARN' },
  tx: { dot: 'bg-violet-400', label: 'LINK' },
}

export default function ExecutionLog({ entries }: { entries: LogEntry[] }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <h2 className="text-sm font-semibold tracking-wide text-slate-200">AGENT EXECUTION LOG</h2>
        <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-400">
          {entries.length} events
        </span>
      </div>
      <div className="nice-scroll max-h-[520px] overflow-x-hidden overflow-y-auto px-4 py-3 font-mono text-xs leading-relaxed">
        {entries.length === 0 && <p className="text-slate-500">No events yet.</p>}
        {entries.map((e) => (
          <div key={e.id} className="mb-2 flex gap-2">
            <span className="shrink-0 text-slate-500">{e.time}</span>
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${KIND_STYLE[e.kind].dot}`} />
            <div className="min-w-0">
              <span className="text-slate-300">{e.message}</span>
              {e.link && (
                <a
                  href={e.link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-2 break-all text-sky-400 underline decoration-sky-400/40 hover:text-sky-300"
                >
                  {e.link.label} ↗
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="border-t border-slate-800 px-4 py-2 text-[11px] text-slate-500">
        Links open Arc Testnet Explorer (explorer.testnet.arc.io). Demo mode moves no real funds.
      </p>
    </div>
  )
}
