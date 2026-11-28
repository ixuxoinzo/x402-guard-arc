import {
  formatUnits,
  getAddress,
  hashTypedData,
  isAddress,
  parseUnits,
  recoverTypedDataAddress,
} from 'viem'

/* ------------------------------------------------------------------ */
/* Networks                                                            */
/* ------------------------------------------------------------------ */

/**
 * Canonical USDC contract addresses, verified against Circle's official
 * list (developers.circle.com/stablecoins/usdc-contract-addresses, Arc and
 * Arc Testnet rows) and Arc Docs
 * (docs.arc.io/arc/references/contract-addresses), 29 Nov 2026.
 *
 * On Arc, USDC is the native gas token AND the ERC-20 at the same address:
 * 0x3600000000000000000000000000000000000000 on both Arc mainnet and Arc
 * testnet. The ERC-20 interface uses 6 decimals; the native balance is
 * accounted with 18 decimals. There is NO wrapped USDC on Arc — any other
 * address claiming to be USDC on Arc is a lookalike.
 *
 * Network parameters (chainId, RPC, explorer) from Arc Docs
 * (docs.arc.io/arc/references/rpc-endpoints): testnet chain 5042002,
 * mainnet chain 5042.
 */
export const NETWORKS = {
  'arc-testnet': {
    id: 'arc-testnet',
    label: 'Arc Testnet',
    chainId: 5042002,
    explorer: 'https://explorer.testnet.arc.io',
    rpc: 'https://rpc.testnet.arc.io',
    usdc: '0x3600000000000000000000000000000000000000' as `0x${string}`,
    testnet: true,
  },
  arc: {
    id: 'arc',
    label: 'Arc',
    chainId: 5042,
    explorer: 'https://explorer.arc.io',
    rpc: 'https://rpc.mainnet.arc.io',
    usdc: '0x3600000000000000000000000000000000000000' as `0x${string}`,
    testnet: false,
  },
} as const

export type NetworkId = keyof typeof NETWORKS

export function networkForName(name: string): (typeof NETWORKS)[NetworkId] | null {
  const key = name.toLowerCase() as NetworkId
  return key in NETWORKS ? NETWORKS[key] : null
}

/* ------------------------------------------------------------------ */
/* x402 payload types (x402 v1 `paymentRequired`)                      */
/* ------------------------------------------------------------------ */

export interface X402Accept {
  scheme: string
  network: string
  maxAmountRequired: string
  resource: string
  description?: string
  mimeType?: string
  payTo: string
  maxTimeoutSeconds: number
  asset: string
  extra?: { name?: string; version?: string; [key: string]: unknown }
}

export interface X402Payload {
  x402Version: number
  error?: string
  accepts: X402Accept[]
}

/* ------------------------------------------------------------------ */
/* Guard checks                                                        */
/* ------------------------------------------------------------------ */

export type CheckStatus = 'pass' | 'fail' | 'warn'

export interface GuardCheck {
  id: string
  label: string
  status: CheckStatus
  detail: string
}

export interface GuardExpectations {
  /** Price the agent was quoted, in USDC, e.g. "0.05". */
  expectedAmountUsdc?: string
  /** Recipient the agent expects to pay. */
  expectedPayTo?: string
  /** Resource URL the agent actually requested. */
  expectedResource?: string
}

export type Verdict = 'ALLOW' | 'ALLOW_WITH_WARNINGS' | 'BLOCK'

export interface GuardResult {
  payload: X402Payload | null
  parseError: string | null
  checks: GuardCheck[]
  verdict: Verdict
  amountUsdc: string | null
}

function sameAddress(a: string, b: string): boolean {
  try {
    return getAddress(a) === getAddress(b)
  } catch {
    return a.toLowerCase() === b.toLowerCase()
  }
}

/**
 * Validate one x402 `paymentRequired` payload against 8 guard checks.
 * Pure function — no network, no wallet, no side effects.
 */
export function inspectChallenge(raw: string, exp: GuardExpectations): GuardResult {
  let payload: X402Payload | null = null
  let parseError: string | null = null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !Array.isArray((parsed as { accepts?: unknown }).accepts) ||
      (parsed as { accepts: unknown[] }).accepts.length === 0
    ) {
      throw new Error('payload must be an object with a non-empty "accepts" array')
    }
    payload = parsed as X402Payload
  } catch (err) {
    parseError = err instanceof Error ? err.message : 'invalid JSON'
  }

  if (!payload || parseError) {
    return {
      payload: null,
      parseError,
      checks: [
        {
          id: 'parse',
          label: 'Payload parses as x402 paymentRequired',
          status: 'fail',
          detail: parseError ?? 'unparsable payload',
        },
      ],
      verdict: 'BLOCK',
      amountUsdc: null,
    }
  }

  const accept = payload.accepts[0]
  const checks: GuardCheck[] = []
  let amountUsdc: string | null = null

  // 1 — scheme
  checks.push(
    accept.scheme === 'exact'
      ? { id: 'scheme', label: 'Payment scheme is "exact" (EIP-3009)', status: 'pass', detail: 'scheme: exact' }
      : {
          id: 'scheme',
          label: 'Payment scheme is "exact" (EIP-3009)',
          status: 'fail',
          detail: `unknown scheme "${accept.scheme}" — agent cannot verify what it would sign`,
        },
  )

  // 2 — network
  const net = networkForName(accept.network ?? '')
  if (net && net.testnet) {
    checks.push({ id: 'network', label: 'Network is Arc Testnet (testnet)', status: 'pass', detail: `network: ${accept.network} (chain ${net.chainId})` })
  } else if (net) {
    checks.push({
      id: 'network',
      label: 'Network is Arc Testnet (testnet)',
      status: 'warn',
      detail: `network is ${accept.network} (mainnet) — real USDC is at stake, not test funds`,
    })
  } else {
    checks.push({
      id: 'network',
      label: 'Network is Arc Testnet (testnet)',
      status: 'fail',
      detail: `unknown network "${accept.network}" — cannot verify the asset contract`,
    })
  }

  // 3 — asset is the canonical USDC contract for that network
  if (net && typeof accept.asset === 'string' && isAddress(accept.asset) && sameAddress(accept.asset, net.usdc)) {
    checks.push({ id: 'asset', label: 'Asset is canonical USDC for the network', status: 'pass', detail: `asset: ${getAddress(accept.asset)}` })
  } else if (net) {
    checks.push({
      id: 'asset',
      label: 'Asset is canonical USDC for the network',
      status: 'fail',
      detail: `asset ${accept.asset ?? '(missing)'} is not the canonical USDC contract ${net.usdc} on ${net.label}`,
    })
  } else {
    checks.push({ id: 'asset', label: 'Asset is canonical USDC for the network', status: 'fail', detail: 'network unknown, asset cannot be verified' })
  }

  // 4 — amount: positive integer, and not above the quoted price
  try {
    const amount = BigInt(accept.maxAmountRequired)
    amountUsdc = formatUnits(amount, 6)
    if (amount <= 0n) {
      checks.push({ id: 'amount', label: 'Amount is positive and within the quote', status: 'fail', detail: 'maxAmountRequired must be greater than 0' })
    } else if (exp.expectedAmountUsdc) {
      const expected = parseUnits(exp.expectedAmountUsdc, 6)
      if (amount > expected) {
        checks.push({
          id: 'amount',
          label: 'Amount is positive and within the quote',
          status: 'fail',
          detail: `demands ${amountUsdc} USDC but the quoted price is ${exp.expectedAmountUsdc} USDC — ${formatUnits(amount - expected, 6)} USDC overcharge`,
        })
      } else if (amount < expected) {
        checks.push({
          id: 'amount',
          label: 'Amount is positive and within the quote',
          status: 'warn',
          detail: `demands ${amountUsdc} USDC, below the quoted ${exp.expectedAmountUsdc} USDC — cheaper than expected, verify the resource`,
        })
      } else {
        checks.push({ id: 'amount', label: 'Amount is positive and within the quote', status: 'pass', detail: `demands ${amountUsdc} USDC — matches the quote` })
      }
    } else {
      checks.push({ id: 'amount', label: 'Amount is positive and within the quote', status: 'warn', detail: `demands ${amountUsdc} USDC — no expected price set, amount cannot be verified` })
    }
  } catch {
    checks.push({ id: 'amount', label: 'Amount is positive and within the quote', status: 'fail', detail: `maxAmountRequired "${accept.maxAmountRequired}" is not a valid integer amount` })
  }

  // 5 — payTo: valid address and matches the expected recipient
  if (typeof accept.payTo !== 'string' || !isAddress(accept.payTo)) {
    checks.push({ id: 'payto', label: 'Recipient is the expected payee', status: 'fail', detail: `payTo "${accept.payTo ?? '(missing)'}" is not a valid address` })
  } else if (exp.expectedPayTo) {
    if (sameAddress(accept.payTo, exp.expectedPayTo)) {
      checks.push({ id: 'payto', label: 'Recipient is the expected payee', status: 'pass', detail: `payTo: ${getAddress(accept.payTo)}` })
    } else {
      checks.push({
        id: 'payto',
        label: 'Recipient is the expected payee',
        status: 'fail',
        detail: `payTo ${getAddress(accept.payTo)} does not match the expected recipient ${exp.expectedPayTo} — funds would go to a stranger`,
      })
    }
  } else {
    checks.push({ id: 'payto', label: 'Recipient is the expected payee', status: 'warn', detail: `payTo: ${getAddress(accept.payTo)} — no expected recipient set, recipient cannot be verified` })
  }

  // 6 — timeout: sane window (1s .. 1h)
  if (typeof accept.maxTimeoutSeconds === 'number' && Number.isFinite(accept.maxTimeoutSeconds) && accept.maxTimeoutSeconds >= 1 && accept.maxTimeoutSeconds <= 3600) {
    checks.push({ id: 'timeout', label: 'Payment window is sane (1s – 1h)', status: 'pass', detail: `maxTimeoutSeconds: ${accept.maxTimeoutSeconds}` })
  } else {
    checks.push({
      id: 'timeout',
      label: 'Payment window is sane (1s – 1h)',
      status: 'fail',
      detail: `maxTimeoutSeconds "${accept.maxTimeoutSeconds}" is outside the 1–3600s window — the authorization could outlive the session`,
    })
  }

  // 7 — resource: https URL, host matches what the agent requested
  try {
    const url = new URL(accept.resource)
    if (url.protocol !== 'https:') {
      checks.push({ id: 'resource', label: 'Resource is the URL the agent requested', status: 'fail', detail: `resource "${accept.resource}" is not https — payment metadata could be tampered in transit` })
    } else if (exp.expectedResource) {
      const expectedHost = new URL(exp.expectedResource).host
      if (url.host === expectedHost) {
        checks.push({ id: 'resource', label: 'Resource is the URL the agent requested', status: 'pass', detail: `resource: ${accept.resource}` })
      } else {
        checks.push({
          id: 'resource',
          label: 'Resource is the URL the agent requested',
          status: 'fail',
          detail: `resource host "${url.host}" does not match the requested "${expectedHost}" — the agent asked for a different API`,
        })
      }
    } else {
      checks.push({ id: 'resource', label: 'Resource is the URL the agent requested', status: 'warn', detail: `resource: ${accept.resource} — no expected resource set, host cannot be verified` })
    }
  } catch {
    checks.push({ id: 'resource', label: 'Resource is the URL the agent requested', status: 'fail', detail: `resource "${accept.resource}" is not a valid URL` })
  }

  // 8 — token metadata matches the asset (USDC v2)
  const extra = accept.extra ?? {}
  if (extra.name === 'USDC' && extra.version === '2') {
    checks.push({ id: 'tokenmeta', label: 'Token metadata matches USDC v2', status: 'pass', detail: 'extra: { name: USDC, version: 2 }' })
  } else if (extra.name === undefined && extra.version === undefined) {
    checks.push({ id: 'tokenmeta', label: 'Token metadata matches USDC v2', status: 'warn', detail: 'extra token metadata missing — cannot confirm the asset is USDC v2' })
  } else {
    checks.push({
      id: 'tokenmeta',
      label: 'Token metadata matches USDC v2',
      status: 'fail',
      detail: `extra declares name "${extra.name}" version "${extra.version}", expected USDC v2`,
    })
  }

  const fails = checks.filter((c) => c.status === 'fail').length
  const warns = checks.filter((c) => c.status === 'warn').length
  const verdict: Verdict = fails > 0 ? 'BLOCK' : warns > 0 ? 'ALLOW_WITH_WARNINGS' : 'ALLOW'

  return { payload, parseError: null, checks, verdict, amountUsdc }
}

/* ------------------------------------------------------------------ */
/* EIP-3009 authorization (what the agent would sign)                  */
/* ------------------------------------------------------------------ */

export interface AuthorizationArgs {
  chainId: number
  usdc: `0x${string}`
  from: `0x${string}`
  to: `0x${string}`
  value: bigint
  validAfter: bigint
  validBefore: bigint
  nonce: `0x${string}`
}

const TRANSFER_TYPES = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
}

/** EIP-712 digest of the EIP-3009 TransferWithAuthorization the agent would sign. */
export function authorizationDigest(args: AuthorizationArgs): `0x${string}` {
  return hashTypedData({
    domain: { name: 'USDC', version: '2', chainId: args.chainId, verifyingContract: args.usdc },
    types: TRANSFER_TYPES,
    primaryType: 'TransferWithAuthorization',
    message: {
      from: args.from,
      to: args.to,
      value: args.value,
      validAfter: args.validAfter,
      validBefore: args.validBefore,
      nonce: args.nonce,
    },
  })
}

/** Recover the signer of an EIP-3009 authorization signature. */
export function recoverAuthorizationSigner(args: AuthorizationArgs, signature: `0x${string}`): Promise<`0x${string}`> {
  return recoverTypedDataAddress({
    domain: { name: 'USDC', version: '2', chainId: args.chainId, verifyingContract: args.usdc },
    types: TRANSFER_TYPES,
    primaryType: 'TransferWithAuthorization',
    message: {
      from: args.from,
      to: args.to,
      value: args.value,
      validAfter: args.validAfter,
      validBefore: args.validBefore,
      nonce: args.nonce,
    },
    signature,
  })
}

/** EIP-712 JSON payload for `eth_signTypedData_v4` (wallet signing). */
export function authorizationTypedDataJson(args: AuthorizationArgs): string {
  return JSON.stringify({
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      TransferWithAuthorization: TRANSFER_TYPES.TransferWithAuthorization,
    },
    primaryType: 'TransferWithAuthorization',
    domain: { name: 'USDC', version: '2', chainId: args.chainId, verifyingContract: args.usdc },
    message: {
      from: args.from,
      to: args.to,
      value: args.value.toString(),
      validAfter: args.validAfter.toString(),
      validBefore: args.validBefore.toString(),
      nonce: args.nonce,
    },
  })
}

/** Fresh random 32-byte nonce for an authorization. */
export function randomNonce(): `0x${string}` {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}` as `0x${string}`
}

/* ------------------------------------------------------------------ */
/* Payment request builder                                             */
/* ------------------------------------------------------------------ */

export interface BuildParams {
  resource: string
  description: string
  mimeType: string
  priceUsdc: string
  network: NetworkId
  payTo: string
  timeoutSeconds: number
}

export interface BuiltRequest {
  payload: X402Payload
  amountBaseUnits: string
}

/** Build a spec-compliant x402 v1 `paymentRequired` payload. Throws on invalid input. */
export function buildPaymentRequired(p: BuildParams): BuiltRequest {
  const net = NETWORKS[p.network]
  if (!isAddress(p.payTo)) throw new Error('payTo is not a valid address')
  const url = new URL(p.resource)
  if (url.protocol !== 'https:') throw new Error('resource must be an https URL')
  if (p.timeoutSeconds < 1 || p.timeoutSeconds > 3600) throw new Error('timeout must be 1–3600 seconds')
  const amount = parseUnits(p.priceUsdc, 6)
  if (amount <= 0n) throw new Error('price must be greater than 0')

  return {
    payload: {
      x402Version: 1,
      error: 'Payment Required',
      accepts: [
        {
          scheme: 'exact',
          network: net.id,
          maxAmountRequired: amount.toString(),
          resource: p.resource,
          description: p.description,
          mimeType: p.mimeType,
          payTo: getAddress(p.payTo),
          maxTimeoutSeconds: p.timeoutSeconds,
          asset: net.usdc,
          extra: { name: 'USDC', version: '2' },
        },
      ],
    },
    amountBaseUnits: amount.toString(),
  }
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

export function shortAddress(addr: string): string {
  if (!isAddress(addr)) return addr
  const a = getAddress(addr)
  return `${a.slice(0, 6)}…${a.slice(-4)}`
}

export function explorerAddressUrl(network: NetworkId, addr: string): string {
  return `${NETWORKS[network].explorer}/address/${addr}`
}

export function explorerTokenUrl(network: NetworkId): string {
  return `${NETWORKS[network].explorer}/token/${NETWORKS[network].usdc}`
}
