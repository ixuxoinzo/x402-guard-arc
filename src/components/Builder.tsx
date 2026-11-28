import { useState } from 'react'
import { buildPaymentRequired } from '../lib/x402'
import type { GuardExpectations, NetworkId } from '../lib/x402'
import { DEMO_MERCHANT, DEMO_RESOURCE } from '../lib/demo'

interface BuilderProps {
  onLoadIntoInspector: (payloadJson: string, expectations: GuardExpectations) => void
}

export default function Builder({ onLoadIntoInspector }: BuilderProps) {
  const [resource, setResource] = useState(DEMO_RESOURCE)
  const [description, setDescription] = useState('Current weather + 7-day forecast for Jakarta')
  const [mimeType, setMimeType] = useState('application/json')
  const [priceUsdc, setPriceUsdc] = useState('0.05')
  const [network, setNetwork] = useState<NetworkId>('arc-testnet')
  const [payTo, setPayTo] = useState(DEMO_MERCHANT)
  const [timeoutSeconds, setTimeoutSeconds] = useState('60')
  const [output, setOutput] = useState<{ json: string; curl: string; amountBaseUnits: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const build = () => {
    setError(null)
    setCopied(null)
    try {
      const built = buildPaymentRequired({
        resource: resource.trim(),
        description: description.trim(),
        mimeType: mimeType.trim() || 'application/json',
        priceUsdc: priceUsdc.trim(),
        network,
        payTo: payTo.trim(),
        timeoutSeconds: Number(timeoutSeconds),
      })
      const json = JSON.stringify(built.payload, null, 2)
      const curl =
        `# 1. A client requests the resource — the server answers 402 with the JSON above.\n` +
        `curl -s ${resource.trim()}\n\n` +
        `# 2. After the guard allows it, the agent retries with an EIP-3009 authorization:\n` +
        `curl -s ${resource.trim()} -H "X-Payment: <base64-encoded payment payload>"`
      setOutput({ json, curl, amountBaseUnits: built.amountBaseUnits })
    } catch (err) {
      setOutput(null)
      setError(err instanceof Error ? err.message : 'Invalid input')
    }
  }

  const copy = async (kind: 'json' | 'curl', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      setError('Copy failed — select the text manually.')
    }
  }

  const inputCls =
    'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none focus:border-sky-500'

  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-1 text-sm font-semibold text-slate-200">Build a payment request</h3>
        <p className="mb-3 text-xs text-slate-400">
          Generate a spec-compliant x402 v1 <span className="font-mono">paymentRequired</span> payload for
          your own resource. The asset is always the canonical USDC contract for the selected network.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs text-slate-400">Resource URL (https)</span>
            <input value={resource} onChange={(e) => setResource(e.target.value)} spellCheck={false} className={`${inputCls} font-mono`} />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs text-slate-400">Description</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-400">Price (USDC)</span>
            <input value={priceUsdc} onChange={(e) => setPriceUsdc(e.target.value)} inputMode="decimal" className={`${inputCls} font-mono`} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-400">MIME type</span>
            <input value={mimeType} onChange={(e) => setMimeType(e.target.value)} spellCheck={false} className={`${inputCls} font-mono`} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-400">Network</span>
            <select value={network} onChange={(e) => setNetwork(e.target.value as NetworkId)} className={inputCls}>
              <option value="arc-testnet">Arc Testnet (testnet, chain 5042002)</option>
              <option value="arc">Arc (mainnet, chain 5042)</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-400">Payment window (seconds, 1–3600)</span>
            <input value={timeoutSeconds} onChange={(e) => setTimeoutSeconds(e.target.value)} inputMode="numeric" className={`${inputCls} font-mono`} />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs text-slate-400">Recipient (payTo)</span>
            <input value={payTo} onChange={(e) => setPayTo(e.target.value)} spellCheck={false} className={`${inputCls} font-mono`} />
          </label>
        </div>
      </div>

      <button
        type="button"
        onClick={build}
        className="w-full rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-400 sm:w-auto"
      >
        Build payment request
      </button>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {output && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-200">
              paymentRequired payload <span className="font-mono text-xs text-slate-400">({output.amountBaseUnits} base units = {priceUsdc} USDC)</span>
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copy('json', output.json)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500"
              >
                {copied === 'json' ? 'Copied ✓' : 'Copy JSON'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onLoadIntoInspector(output.json, {
                    expectedAmountUsdc: priceUsdc.trim(),
                    expectedPayTo: payTo.trim(),
                    expectedResource: resource.trim(),
                  })
                }
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-400"
              >
                Load into Inspector →
              </button>
            </div>
          </div>
          <pre className="nice-scroll max-h-80 overflow-auto rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200">
            {output.json}
          </pre>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-200">Example client flow</h3>
            <button
              type="button"
              onClick={() => copy('curl', output.curl)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500"
            >
              {copied === 'curl' ? 'Copied ✓' : 'Copy curl'}
            </button>
          </div>
          <pre className="nice-scroll overflow-auto rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200">
            {output.curl}
          </pre>
        </div>
      )}
    </div>
  )
}
