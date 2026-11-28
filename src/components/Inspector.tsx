import type { GuardResult } from '../lib/x402'

export interface AuthPreview {
  from: string
  fromLabel: string
  to: string
  valueUsdc: string
  validBefore: number
  nonce: string
  digest: string
  chainLabel: string
}

export interface SignatureResult {
  signature: string
  recovered: string
  matches: boolean
}

interface InspectorProps {
  payloadText: string
  onPayloadTextChange: (v: string) => void
  expectedAmount: string
  onExpectedAmountChange: (v: string) => void
  expectedPayTo: string
  onExpectedPayToChange: (v: string) => void
  expectedResource: string
  onExpectedResourceChange: (v: string) => void
  result: GuardResult | null
  auth: AuthPreview | null
  canSign: boolean
  signing: boolean
  onSign: () => void
  signature: SignatureResult | null
  walletConnected: boolean
  onRun: () => void
  running: boolean
}

const VERDICT_STYLE = {
  ALLOW: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  ALLOW_WITH_WARNINGS: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  BLOCK: 'border-red-500/40 bg-red-500/10 text-red-300',
} as const

const VERDICT_TEXT = {
  ALLOW: 'ALLOW — all 8 checks passed. The agent may sign.',
  ALLOW_WITH_WARNINGS: 'ALLOW WITH WARNINGS — no failures, but some checks could not be verified.',
  BLOCK: 'BLOCK — at least one check failed. The agent must NOT sign.',
} as const

const CHECK_ICON = { pass: '✓', fail: '✕', warn: '!' } as const
const CHECK_COLOR = {
  pass: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-300',
  fail: 'border-red-500/30 bg-red-500/5 text-red-300',
  warn: 'border-amber-500/30 bg-amber-500/5 text-amber-300',
} as const

export default function Inspector(props: InspectorProps) {
  const { result } = props
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-1 text-sm font-semibold text-slate-200">What the agent was quoted</h3>
        <p className="mb-3 text-xs text-slate-400">
          The guard compares the server&apos;s challenge against these expectations. Leave a field
          empty and that check becomes a warning instead of a pass/fail.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs text-slate-400">Expected price (USDC)</span>
            <input
              value={props.expectedAmount}
              onChange={(e) => props.onExpectedAmountChange(e.target.value)}
              placeholder="0.05"
              inputMode="decimal"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-200 outline-none focus:border-sky-500"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-400">Expected recipient (payTo)</span>
            <input
              value={props.expectedPayTo}
              onChange={(e) => props.onExpectedPayToChange(e.target.value)}
              placeholder="0x…"
              spellCheck={false}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-200 outline-none focus:border-sky-500"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-400">Expected resource URL</span>
            <input
              value={props.expectedResource}
              onChange={(e) => props.onExpectedResourceChange(e.target.value)}
              placeholder="https://api.example.com/v1/weather"
              spellCheck={false}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-200 outline-none focus:border-sky-500"
            />
          </label>
        </div>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-semibold text-slate-200">x402 paymentRequired payload</h3>
        <p className="mb-3 text-xs text-slate-400">
          Paste the 402 challenge your agent received — or use the pre-loaded demo payload.
        </p>
        <textarea
          value={props.payloadText}
          onChange={(e) => props.onPayloadTextChange(e.target.value)}
          spellCheck={false}
          rows={13}
          className="nice-scroll w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200 outline-none focus:border-sky-500"
        />
      </div>

      <button
        type="button"
        onClick={props.onRun}
        disabled={props.running}
        className="w-full rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {props.running ? 'Running scenario…' : 'Run guard checks'}
      </button>

      {result && (
        <div className={`rounded-lg border px-4 py-3 text-sm font-semibold ${VERDICT_STYLE[result.verdict]}`}>
          {result.verdict} — {VERDICT_TEXT[result.verdict]}
          {result.parseError && <div className="mt-1 font-mono text-xs font-normal">Parse error: {result.parseError}</div>}
        </div>
      )}

      {result && result.checks.length > 0 && (
        <ul className="space-y-2">
          {result.checks.map((c) => (
            <li key={c.id} className={`rounded-lg border px-3 py-2 ${CHECK_COLOR[c.status]}`}>
              <div className="flex items-start gap-2 text-sm">
                <span className="font-mono font-bold">{CHECK_ICON[c.status]}</span>
                <div className="min-w-0">
                  <div className="font-semibold">{c.label}</div>
                  <div className="break-all font-mono text-xs opacity-80">{c.detail}</div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {props.auth && result && !result.parseError && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h3 className="mb-1 text-sm font-semibold text-slate-200">Authorization preview — what the agent would sign</h3>
          <p className="mb-3 text-xs text-slate-400">
            EIP-3009 <span className="font-mono">TransferWithAuthorization</span> on {props.auth.chainLabel}.
            Signing is disabled while the guard verdict is BLOCK.
          </p>
          <dl className="grid gap-1 font-mono text-xs sm:grid-cols-2">
            <div className="flex gap-2"><dt className="shrink-0 text-slate-500">from</dt><dd className="break-all text-slate-300">{props.auth.from} <span className="text-slate-500">({props.auth.fromLabel})</span></dd></div>
            <div className="flex gap-2"><dt className="shrink-0 text-slate-500">to</dt><dd className="break-all text-slate-300">{props.auth.to}</dd></div>
            <div className="flex gap-2"><dt className="shrink-0 text-slate-500">value</dt><dd className="text-slate-300">{props.auth.valueUsdc} USDC</dd></div>
            <div className="flex gap-2"><dt className="shrink-0 text-slate-500">validBefore</dt><dd className="text-slate-300">{new Date(props.auth.validBefore * 1000).toISOString()}</dd></div>
            <div className="flex gap-2 sm:col-span-2"><dt className="shrink-0 text-slate-500">nonce</dt><dd className="break-all text-slate-300">{props.auth.nonce}</dd></div>
            <div className="flex gap-2 sm:col-span-2"><dt className="shrink-0 text-slate-500">digest</dt><dd className="break-all text-slate-300">{props.auth.digest}</dd></div>
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={props.onSign}
              disabled={!props.canSign || props.signing}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {props.signing ? 'Waiting for signature…' : 'Sign authorization with wallet'}
            </button>
            {!props.walletConnected && (
              <span className="text-xs text-slate-400">No wallet connected — connect one to sign for real. The digest above is a simulation preview.</span>
            )}
          </div>
          {props.signature && (
            <div className="mt-3 rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs">
              <div className="break-all text-slate-300">signature: {props.signature.signature}</div>
              <div className="mt-1 text-slate-400">recovered signer: {props.signature.recovered}</div>
              <div className={`mt-1 font-semibold ${props.signature.matches ? 'text-emerald-300' : 'text-red-300'}`}>
                {props.signature.matches ? '✓ Recovered signer matches the connected wallet.' : '✕ Recovered signer does NOT match — do not submit this authorization.'}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
