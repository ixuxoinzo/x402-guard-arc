import { NETWORKS, authorizationTypedDataJson } from './x402'
import type { AuthorizationArgs } from './x402'

/* ------------------------------------------------------------------ */
/* Circle integration — what is live, what needs a key                 */
/* ------------------------------------------------------------------ */

/**
 * x402-guard on Arc, and where Circle fits in.
 *
 * LIVE TODAY (no key, no account, runs in this app):
 * - The guard itself: `inspectChallenge` validates a 402 payload locally.
 * - Signing the EIP-3009 `TransferWithAuthorization` with an INJECTED
 *   wallet via `eth_signTypedData_v4` (see App.tsx `signAuthorization`).
 *   The typed data this produces is byte-identical to what Circle's
 *   signing APIs expect — same EIP-712 domain (name "USDC", version "2",
 *   chainId 5042002 on Arc Testnet, verifyingContract the Arc USDC
 *   address) and same `TransferWithAuthorization` message — so a
 *   signature made here verifies against a Circle wallet too, and a
 *   signature made by a Circle wallet verifies here
 *   (`recoverAuthorizationSigner`).
 *
 * DOCUMENTED ADAPTERS BELOW — NOT live, NOT faked (needs a Circle API key):
 * 1. Circle Programmable Wallets — "Sign typed data" (developer-controlled
 *    wallets). The same EIP-712 JSON this app builds
 *    (`authorizationTypedDataJson`) is the `data` field of Circle's sign
 *    typed data request, with `blockchain: "ARC-TESTNET"` (or `"ARC"` on
 *    mainnet) and `walletId` identifying the wallet. Auth is a Circle API
 *    key (`Authorization: Bearer <key>`) plus a per-request
 *    `entitySecretCiphertext` (entity secret encrypted with the entity
 *    public key, RSA-OAEP/SHA-256). Docs:
 *    https://developers.circle.com/api-reference/wallets/developer-controlled-wallets/sign-typed-data
 *    User-controlled wallets use the same typed data through a W3S challenge
 *    instead (create a challenge to sign typed data, user approves with PIN
 *    in the browser SDK). SCA wallets must complete at least one onchain
 *    transaction before they can sign typed data (lazy deployment).
 * 2. Circle Facilitator Service — settles x402 payments in USDC on Arc,
 *    Base and Polygon. The seller sends the buyer-signed EIP-3009
 *    authorization to `/settle`; Circle screens both parties and submits
 *    the transfer through a Circle relayer, paying settlement gas. Settling
 *    ALWAYS requires a Circle API key. Docs:
 *    https://developers.circle.com/facilitator-service/how-it-works
 *    Note: the facilitator screens wallets, not purchase intent — it does
 *    NOT verify the purpose of a transaction or the scope of an agent's
 *    authority. That is exactly the gap this guard closes: the guard checks
 *    the challenge BEFORE the agent signs, the facilitator settles AFTER.
 *
 * What you need to go live (none of it is in this repo):
 * - A Circle Developer Console account + API key.
 * - A registered entity secret (developer-controlled wallets).
 * - A Circle wallet on ARC-TESTNET (create via the Wallets API / SDK).
 * - For settlement: a seller server that calls Facilitator `/settle`
 *   with the API key. This static app never calls Circle — it has no
 *   backend and no place to keep a secret.
 */

export const CIRCLE_DOCS = {
  signTypedData:
    'https://developers.circle.com/api-reference/wallets/developer-controlled-wallets/sign-typed-data',
  signingApis: 'https://developers.circle.com/wallets/signing-apis',
  facilitatorHowItWorks: 'https://developers.circle.com/facilitator-service/how-it-works',
  usdcAddresses: 'https://developers.circle.com/stablecoins/usdc-contract-addresses',
  arcRpcEndpoints: 'https://docs.arc.io/arc/references/rpc-endpoints',
  arcContractAddresses: 'https://docs.arc.io/arc/references/contract-addresses',
  faucet: 'https://faucet.circle.com',
} as const

/** Circle Wallets API `blockchain` enum value for the guard's networks. */
export function circleBlockchain(network: 'arc-testnet' | 'arc'): 'ARC-TESTNET' | 'ARC' {
  return network === 'arc-testnet' ? 'ARC-TESTNET' : 'ARC'
}

export interface CircleSignTypedDataRequest {
  /** Human-readable status — this adapter is intentionally not configured. */
  status: 'needs-circle-api-key'
  /** Where the request goes (Circle Wallets API, developer-controlled wallets). */
  docs: string
  /** The exact request body to send once an API key + entity secret exist. */
  body: {
    /** Identify the wallet: walletId, or walletAddress + blockchain. */
    walletId?: string
    walletAddress?: string
    blockchain: 'ARC-TESTNET' | 'ARC'
    /** EIP-712 JSON string — identical to what the injected wallet signs. */
    data: string
    /** REQUIRED, per request: entity secret encrypted with the entity public key (RSA-OAEP/SHA-256), base64. Never hardcode a secret. */
    entitySecretCiphertext: '<ENCRYPT_YOUR_ENTITY_SECRET_PER_REQUEST>'
    memo: string
  }
  steps: string[]
}

/**
 * Build the Circle Programmable Wallets "Sign typed data" request for the
 * exact EIP-3009 authorization this app previews. Pure function — it only
 * assembles the request, it never sends it and never touches a secret.
 *
 * To send it: `Authorization: Bearer <CIRCLE_API_KEY>` + the
 * `entitySecretCiphertext` from your entity secret, via the
 * `@circle-fin/developer-controlled-wallets` SDK or the REST endpoint in
 * `CIRCLE_DOCS.signTypedData`. The returned signature verifies with
 * `recoverAuthorizationSigner` in x402.ts.
 */
export function buildCircleSignTypedDataRequest(
  args: AuthorizationArgs,
  opts: { walletId?: string; walletAddress?: string; network?: 'arc-testnet' | 'arc' } = {},
): CircleSignTypedDataRequest {
  const network = opts.network ?? (args.chainId === NETWORKS['arc-testnet'].chainId ? 'arc-testnet' : 'arc')
  return {
    status: 'needs-circle-api-key',
    docs: CIRCLE_DOCS.signTypedData,
    body: {
      ...(opts.walletId ? { walletId: opts.walletId } : {}),
      ...(opts.walletAddress ? { walletAddress: opts.walletAddress } : {}),
      blockchain: circleBlockchain(network),
      data: authorizationTypedDataJson(args),
      entitySecretCiphertext: '<ENCRYPT_YOUR_ENTITY_SECRET_PER_REQUEST>',
      memo: `x402-guard: sign EIP-3009 TransferWithAuthorization for ${args.value.toString()} base units USDC on ${NETWORKS[network].label}`,
    },
    steps: [
      '1. Create a Circle Developer Console account and API key.',
      '2. Register an entity secret (GET /v1/w3s/config/entity/publicKey, encrypt per request).',
      '3. Create a developer-controlled wallet on ARC-TESTNET (or ARC).',
      '4. Send this body with Authorization: Bearer <CIRCLE_API_KEY>.',
      '5. Verify the returned signature with recoverAuthorizationSigner() before submitting it to a facilitator.',
    ],
  }
}

export interface CircleFacilitatorSettleRequest {
  status: 'needs-circle-api-key'
  docs: string
  /** What the seller sends to Facilitator Service /settle (shape per Circle docs). */
  body: {
    /** The buyer-signed EIP-3009 authorization (from an injected wallet OR a Circle wallet). */
    paymentPayload: {
      x402Version: number
      scheme: 'exact'
      network: string
      payload: { signature: string; authorization: Omit<AuthorizationArgs, 'value'> & { value: string } }
    }
    note: string
  }
  steps: string[]
}

/**
 * Describe the Circle Facilitator Service `/settle` call for an authorization
 * the guard has already allowed. Pure description — this app has no backend
 * and never calls Circle. Settling always requires a Circle API key; the
 * seller (not the buyer) makes this call.
 */
export function buildFacilitatorSettleRequest(args: AuthorizationArgs, signature: `0x${string}`): CircleFacilitatorSettleRequest {
  const network = args.chainId === NETWORKS['arc-testnet'].chainId ? 'arc-testnet' : 'arc'
  return {
    status: 'needs-circle-api-key',
    docs: CIRCLE_DOCS.facilitatorHowItWorks,
    body: {
      paymentPayload: {
        x402Version: 1,
        scheme: 'exact',
        network: NETWORKS[network].id,
        payload: {
          signature,
          authorization: { ...args, value: args.value.toString() },
        },
      },
      note: 'Seller calls Facilitator Service /settle with a Circle API key. Circle screens both parties, then submits the USDC transfer via its relayer and pays settlement gas. On Arc, settlement is final.',
    },
    steps: [
      '1. Guard allows the challenge (this app) and the buyer signs the EIP-3009 authorization.',
      '2. Seller sends the signed authorization to Facilitator Service /settle with a Circle API key.',
      '3. Circle screens buyer + seller, submits the transfer, returns the settlement result.',
    ],
  }
}

/**
 * The live signing path in this app. Throws — by design — if anyone tries to
 * use the Circle adapter without credentials, instead of returning a fake
 * signature. A real integration replaces this throw with the SDK call built
 * by `buildCircleSignTypedDataRequest`.
 */
export function signWithCircleProgrammableWallet(): never {
  throw new Error(
    'Circle Programmable Wallet signing is not configured: this static demo has no Circle API key, no entity secret, and no Circle wallet. ' +
      'Use buildCircleSignTypedDataRequest() to assemble the request, then send it from a backend with your Circle credentials. ' +
      'Signing with an injected wallet (eth_signTypedData_v4) works today and produces the identical EIP-712 signature.',
  )
}
