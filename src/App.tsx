import { useCallback, useEffect, useRef, useState } from 'react'
import { createPublicClient, erc20Abi, formatUnits, http, isAddress } from 'viem'
import { defineChain } from 'viem'

/** Arc Testnet (chain 5042002) — viem has no built-in Arc chain in this version, so define it from Arc Docs (docs.arc.io/arc/references/rpc-endpoints). USDC is the native gas token (18 decimals at protocol level; the ERC-20 interface is 6 decimals). */
const arcTestnet = defineChain({
  id: 5042002,
  name: 'Arc Testnet',
  nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.testnet.arc.io'] } },
  blockExplorers: { default: { name: 'Arc Testnet Explorer', url: 'https://explorer.testnet.arc.io' } },
  testnet: true,
})
import Builder from './components/Builder'
import ExecutionLog from './components/ExecutionLog'
import type { LogEntry, LogKind } from './components/ExecutionLog'
import Inspector from './components/Inspector'
import type { AuthPreview, SignatureResult } from './components/Inspector'
import { DEMO_EXPECTATIONS, DEMO_MERCHANT, DEMO_RESOURCE, honestPayload, tamperedPayload } from './lib/demo'
import {
  NETWORKS,
  authorizationDigest,
  authorizationTypedDataJson,
  explorerAddressUrl,
  explorerTokenUrl,
  inspectChallenge,
  randomNonce,
  recoverAuthorizationSigner,
} from './lib/x402'
import type { GuardExpectations, GuardResult } from './lib/x402'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

interface WalletState {
  address: `0x${string}`
  usdcBalance: string | null
}

function getInjectedProvider(): { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> } | null {
  const eth = (window as unknown as { ethereum?: unknown }).ethereum as
    | { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> }
    | undefined
  return eth && typeof eth.request === 'function' ? eth : null
}

export default function App() {
  const [tab, setTab] = useState<'inspect' | 'build'>('inspect')
  const [payloadText, setPayloadText] = useState('')
  const [expAmount, setExpAmount] = useState(DEMO_EXPECTATIONS.expectedAmountUsdc ?? '')
  const [expPayTo, setExpPayTo] = useState(DEMO_EXPECTATIONS.expectedPayTo ?? '')
  const [expResource, setExpResource] = useState(DEMO_EXPECTATIONS.expectedResource ?? '')
  const [result, setResult] = useState<GuardResult | null>(null)
  const [auth, setAuth] = useState<AuthPreview | null>(null)
  const [authNonce, setAuthNonce] = useState<`0x${string}` | null>(null)
  const [signature, setSignature] = useState<SignatureResult | null>(null)
  const [signing, setSigning] = useState(false)
  const [running, setRunning] = useState(false)
  const [wallet, setWallet] = useState<WalletState | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [walletError, setWalletError] = useState<string | null>(null)
  const [log, setLog] = useState<LogEntry[]>([])
  const logId = useRef(0)
  const didAutoRun = useRef(false)

  const addLog = useCallback((kind: LogKind, message: string, link?: { label: string; url: string }) => {
    logId.current += 1
    const entry: LogEntry = {
      id: logId.current,
      time: new Date().toLocaleTimeString('en-GB'),
      kind,
      message,
      link,
    }
    setLog((prev) => [...prev, entry])
  }, [])

  /** Apply a guard result: store it, log every check, and build the auth preview. */
  const applyResult = useCallback(
    (res: GuardResult) => {
      setResult(res)
      setSignature(null)
      if (res.parseError) {
        addLog('fail', `Payload rejected: ${res.parseError}`)
        setAuth(null)
        return
      }
      for (const c of res.checks) {
        addLog(c.status === 'pass' ? 'pass' : c.status === 'fail' ? 'fail' : 'warn', `${c.label} — ${c.detail}`)
      }
      addLog(
        res.verdict === 'BLOCK' ? 'fail' : res.verdict === 'ALLOW' ? 'pass' : 'warn',
        `Guard verdict: ${res.verdict}`,
      )

      const accept = res.payload?.accepts[0]
      if (accept && isAddress(accept.payTo)) {
        const nonce = randomNonce()
        setAuthNonce(nonce)
        const net = NETWORKS['arc-testnet']
        const validBefore = Math.floor(Date.now() / 1000) + (accept.maxTimeoutSeconds || 60)
        const from = wallet?.address ?? (DEMO_MERCHANT as `0x${string}`)
        const args = {
          chainId: net.chainId,
          usdc: net.usdc,
          from,
          to: accept.payTo as `0x${string}`,
          value: BigInt(accept.maxAmountRequired),
          validAfter: 0n,
          validBefore: BigInt(validBefore),
          nonce,
        }
        try {
          const digest = authorizationDigest(args)
          setAuth({
            from,
            fromLabel: wallet ? 'connected wallet' : 'simulation signer',
            to: accept.payTo,
            valueUsdc: res.amountUsdc ?? '?',
            validBefore,
            nonce,
            digest,
            chainLabel: 'Arc Testnet (chain 5042002)',
          })
        } catch {
          setAuth(null)
        }
      } else {
        setAuth(null)
      }
    },
    [addLog, wallet],
  )

  const runGuard = useCallback(() => {
    const expectations: GuardExpectations = {
      expectedAmountUsdc: expAmount.trim() || undefined,
      expectedPayTo: expPayTo.trim() || undefined,
      expectedResource: expResource.trim() || undefined,
    }
    addLog('step', 'Guard: validating the pasted challenge against 8 checks…')
    applyResult(inspectChallenge(payloadText, expectations))
  }, [payloadText, expAmount, expPayTo, expResource, addLog, applyResult])

  // Zero-friction demo: honest challenge pre-loaded and checked on first paint.
  useEffect(() => {
    if (didAutoRun.current) return
    didAutoRun.current = true
    const demo = JSON.stringify(honestPayload(), null, 2)
    setPayloadText(demo)
    addLog('info', 'Demo state loaded — Arc Testnet. No wallet needed, no real funds.')
    addLog('step', `Agent requests GET ${DEMO_RESOURCE} — quoted $0.05 USDC.`)
    addLog('info', 'Server replies 402 Payment Required — x402 challenge received.')
    applyResult(inspectChallenge(demo, DEMO_EXPECTATIONS))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const runScenario = async (kind: 'honest' | 'tampered') => {
    if (running) return
    setRunning(true)
    setTab('inspect')
    const payload = kind === 'honest' ? honestPayload() : tamperedPayload()
    const text = JSON.stringify(payload, null, 2)
    setPayloadText(text)
    setExpAmount(DEMO_EXPECTATIONS.expectedAmountUsdc ?? '')
    setExpPayTo(DEMO_EXPECTATIONS.expectedPayTo ?? '')
    setExpResource(DEMO_EXPECTATIONS.expectedResource ?? '')
    addLog('step', `Agent requests GET ${DEMO_RESOURCE} — quoted $0.05 USDC.`)
    await sleep(500)
    addLog('info', 'Server replies 402 Payment Required — x402 challenge received.')
    await sleep(400)
    const res = inspectChallenge(text, DEMO_EXPECTATIONS)
    applyResult(res)
    await sleep(300)
    if (res.verdict === 'BLOCK') {
      addLog('fail', 'Agent REFUSES to sign — payment blocked by the guard. No funds moved.', {
        label: 'USDC contract',
        url: explorerTokenUrl('arc-testnet'),
      })
    } else {
      addLog('pass', 'Guard allows it — the agent may proceed to sign the EIP-3009 authorization.', {
        label: 'Payee on Arc Explorer',
        url: explorerAddressUrl('arc-testnet', DEMO_MERCHANT),
      })
    }
    setRunning(false)
  }

  const connectWallet = async () => {
    setWalletError(null)
    const eth = getInjectedProvider()
    if (!eth) {
      setWalletError('No injected wallet found (MetaMask / Coinbase Wallet). Simulation mode still works.')
      addLog('warn', 'Wallet connect attempted — no injected provider found. Simulation mode continues.')
      return
    }
    setConnecting(true)
    try {
      const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[]
      const address = accounts[0] as `0x${string}`
      // Best-effort switch to Arc Testnet; ignore if the wallet refuses.
      try {
        await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x4cef52' }] })
      } catch {
        /* keep going — signing uses the Arc Testnet domain regardless */
      }
      let balance: string | null = null
      try {
        const client = createPublicClient({ chain: arcTestnet, transport: http(NETWORKS['arc-testnet'].rpc) })
        const raw = await client.readContract({
          address: NETWORKS['arc-testnet'].usdc,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [address],
        })
        balance = formatUnits(raw, 6)
      } catch {
        balance = null
      }
      setWallet({ address, usdcBalance: balance })
      addLog('info', `Wallet connected: ${address}${balance !== null ? ` — Arc Testnet USDC balance ${balance}` : ' (USDC balance unreadable — RPC unavailable)'}`, {
        label: 'Wallet on Arc Explorer',
        url: explorerAddressUrl('arc-testnet', address),
      })
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Wallet connection failed.')
      addLog('fail', 'Wallet connection failed.')
    } finally {
      setConnecting(false)
    }
  }

  const signAuthorization = async () => {
    if (!auth || !authNonce || !result?.payload || !wallet) return
    const eth = getInjectedProvider()
    if (!eth) return
    const accept = result.payload.accepts[0]
    setSigning(true)
    try {
      const net = NETWORKS['arc-testnet']
      const args = {
        chainId: net.chainId,
        usdc: net.usdc,
        from: wallet.address,
        to: accept.payTo as `0x${string}`,
        value: BigInt(accept.maxAmountRequired),
        validAfter: 0n,
        validBefore: BigInt(auth.validBefore),
        nonce: authNonce,
      }
      const json = authorizationTypedDataJson(args)
      const sig = (await eth.request({
        method: 'eth_signTypedData_v4',
        params: [wallet.address, json],
      })) as `0x${string}`
      const recovered = await recoverAuthorizationSigner(args, sig)
      const matches = recovered.toLowerCase() === wallet.address.toLowerCase()
      setSignature({ signature: sig, recovered, matches })
      addLog(
        matches ? 'pass' : 'fail',
        matches
          ? `Authorization signed. Recovered signer matches the wallet — safe to submit to the facilitator.`
          : `Authorization signed but recovered signer ${recovered} does NOT match the wallet — do not submit.`,
      )
    } catch (err) {
      addLog('fail', `Signing failed or was rejected: ${err instanceof Error ? err.message : 'unknown error'}`)
    } finally {
      setSigning(false)
    }
  }

  const loadIntoInspector = (json: string, expectations: GuardExpectations) => {
    setPayloadText(json)
    setExpAmount(expectations.expectedAmountUsdc ?? '')
    setExpPayTo(expectations.expectedPayTo ?? '')
    setExpResource(expectations.expectedResource ?? '')
    setResult(null)
    setAuth(null)
    setSignature(null)
    setTab('inspect')
    addLog('step', 'Built payload loaded into the Inspector — run the guard to validate it.')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const canSign =
    !!auth && !!wallet && !!result && (result.verdict === 'ALLOW' || result.verdict === 'ALLOW_WITH_WARNINGS')

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-200">
      <header className="sticky top-0 z-10 border-b border-slate-800 bg-[#070b14]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 2 20 5v6c0 5-3.5 9.3-8 11-4.5-1.7-8-6-8-11V5l8-3Z" stroke="#38bdf8" strokeWidth="1.8" />
              <path d="M8.5 12l2.5 2.5 4.5-5" stroke="#34d399" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div>
              <div className="text-lg font-bold leading-none tracking-tight text-white">x402-guard</div>
              <div className="mt-0.5 text-[11px] leading-none text-slate-400">x402 payment guard for AI agents on Arc</div>
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-300">
              Arc Testnet · chain 5042002 · testnet
            </span>
            {wallet ? (
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono text-xs text-emerald-300">
                {wallet.address.slice(0, 6)}…{wallet.address.slice(-4)}
                {wallet.usdcBalance !== null && ` · ${wallet.usdcBalance} USDC`}
              </span>
            ) : (
              <button
                type="button"
                onClick={connectWallet}
                disabled={connecting}
                className="rounded-full bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
              >
                {connecting ? 'Connecting…' : 'Connect wallet (optional)'}
              </button>
            )}
          </div>
        </div>
        {walletError && <p className="border-t border-slate-800 px-4 py-1.5 text-center text-xs text-amber-300">{walletError}</p>}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {/* Scenario bar */}
        <section className="mb-6 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-semibold text-slate-200">Run a demo scenario — no wallet, no funds</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            An agent asks a weather API for data. The server answers 402 with an x402 challenge. The guard
            checks it before anything is signed. In the tampered run the server inflates the price 1000x and
            swaps the recipient — the guard must block it.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => runScenario('honest')}
              disabled={running}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-400 disabled:opacity-50"
            >
              ▶ Honest server ($0.05)
            </button>
            <button
              type="button"
              onClick={() => runScenario('tampered')}
              disabled={running}
              className="rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-400 disabled:opacity-50"
            >
              ▶ Tampered challenge ($50 + wrong recipient)
            </button>
            <button
              type="button"
              onClick={() => {
                setLog([])
                addLog('info', 'Log cleared.')
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:border-slate-500"
            >
              Clear log
            </button>
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-5">
          {/* Left: tools */}
          <div className="min-w-0 lg:col-span-3">
            <div className="mb-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTab('inspect')}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === 'inspect' ? 'bg-sky-500 text-white' : 'border border-slate-700 text-slate-300 hover:border-slate-500'}`}
              >
                1 · Challenge Inspector
              </button>
              <button
                type="button"
                onClick={() => setTab('build')}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === 'build' ? 'bg-sky-500 text-white' : 'border border-slate-700 text-slate-300 hover:border-slate-500'}`}
              >
                2 · Payment Request Builder
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5">
              {tab === 'inspect' ? (
                <Inspector
                  payloadText={payloadText}
                  onPayloadTextChange={setPayloadText}
                  expectedAmount={expAmount}
                  onExpectedAmountChange={setExpAmount}
                  expectedPayTo={expPayTo}
                  onExpectedPayToChange={setExpPayTo}
                  expectedResource={expResource}
                  onExpectedResourceChange={setExpResource}
                  result={result}
                  auth={auth}
                  canSign={canSign}
                  signing={signing}
                  onSign={signAuthorization}
                  signature={signature}
                  walletConnected={!!wallet}
                  onRun={runGuard}
                  running={running}
                />
              ) : (
                <Builder onLoadIntoInspector={loadIntoInspector} />
              )}
            </div>
          </div>

          {/* Right: log + reference */}
          <div className="min-w-0 space-y-6 lg:col-span-2">
            <ExecutionLog entries={log} />
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <h2 className="text-sm font-semibold text-slate-200">How the guard works</h2>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-400">
                <li>Agent requests a resource; the server answers <span className="font-mono text-slate-300">402 Payment Required</span> with an x402 payload.</li>
                <li>The guard parses the payload and runs 8 checks: scheme, network, canonical USDC contract, amount vs. quote, recipient, payment window, resource host, token metadata.</li>
                <li>Any failure → <span className="font-semibold text-red-300">BLOCK</span>. The agent refuses to sign and no funds move.</li>
                <li>On ALLOW, the app previews the exact EIP-3009 <span className="font-mono text-slate-300">TransferWithAuthorization</span> (digest included) and, with a wallet, signs it for real and verifies the recovered signer.</li>
              </ol>
              <div className="mt-3 space-y-1 border-t border-slate-800 pt-3 font-mono text-xs">
                <a className="block text-sky-400 hover:text-sky-300" href={explorerTokenUrl('arc-testnet')} target="_blank" rel="noreferrer">
                  USDC on Arc Testnet ↗
                </a>
                <a className="block text-sky-400 hover:text-sky-300" href="https://explorer.testnet.arc.io" target="_blank" rel="noreferrer">
                  Arc Testnet Explorer ↗
                </a>
                <a className="block text-sky-400 hover:text-sky-300" href="https://faucet.circle.com" target="_blank" rel="noreferrer">
                  Circle faucet (test USDC) ↗
                </a>
                <a className="block text-sky-400 hover:text-sky-300" href="https://developers.circle.com" target="_blank" rel="noreferrer">
                  Circle Developer Docs ↗
                </a>
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <h2 className="text-sm font-semibold text-slate-200">Circle integration</h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-slate-400">
                <li>
                  <span className="font-semibold text-emerald-300">Live now:</span> signing with an
                  injected wallet (<span className="font-mono text-slate-300">eth_signTypedData_v4</span>).
                  The EIP-712 typed data is identical to what Circle&apos;s signing APIs expect, so a
                  signature made here verifies against a Circle wallet too.
                </li>
                <li>
                  <span className="font-semibold text-amber-300">Needs a Circle API key (not faked):</span>{' '}
                  Circle Programmable Wallets “Sign typed data” — same typed data,{' '}
                  <span className="font-mono text-slate-300">blockchain: ARC-TESTNET</span>, walletId +
                  entity secret. Adapter + steps: <span className="font-mono text-slate-300">src/lib/circle.ts</span>.
                </li>
                <li>
                  <span className="font-semibold text-amber-300">Needs a Circle API key (seller-side):</span>{' '}
                  Circle Facilitator Service settles the signed authorization on Arc (
                  <span className="font-mono text-slate-300">/settle</span>). The facilitator screens
                  wallets, not purchase intent — it does not check the challenge. That is the guard&apos;s job.
                </li>
                <li>
                  On Arc, USDC is the native gas token: the ERC-20 interface at{' '}
                  <span className="font-mono text-slate-300">0x3600…0000</span> (6 decimals) shares the
                  native balance. No wrapped USDC exists on Arc.
                </li>
              </ul>
              <div className="mt-3 space-y-1 border-t border-slate-800 pt-3 font-mono text-xs">
                <a className="block text-sky-400 hover:text-sky-300" href="https://developers.circle.com/api-reference/wallets/developer-controlled-wallets/sign-typed-data" target="_blank" rel="noreferrer">
                  Circle: Sign typed data API ↗
                </a>
                <a className="block text-sky-400 hover:text-sky-300" href="https://developers.circle.com/facilitator-service/how-it-works" target="_blank" rel="noreferrer">
                  Circle Facilitator Service ↗
                </a>
                <a className="block text-sky-400 hover:text-sky-300" href="https://docs.arc.io/arc/references/contract-addresses" target="_blank" rel="noreferrer">
                  Arc contract addresses ↗
                </a>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-800 px-4 py-5 text-center text-xs text-slate-500">
        <p>
          x402-guard-arc · Port of x402-guard for Circle Developer Grants (Cohort 2) — x402 payments on Arc. · Testnet only, no real funds, 0 users.
        </p>
        <p className="mt-1">
          <a className="text-sky-400 hover:text-sky-300" href="https://github.com/ixuxoinzo/x402-guard-arc" target="_blank" rel="noreferrer">
            github.com/ixuxoinzo/x402-guard-arc
          </a>
          {' · '}
          <a className="text-sky-400 hover:text-sky-300" href="https://developers.circle.com/facilitator-service/how-it-works" target="_blank" rel="noreferrer">
            Circle Facilitator Service docs
          </a>
        </p>
      </footer>
    </div>
  )
}
