import { NETWORKS } from './x402'
import type { GuardExpectations, X402Payload } from './x402'

/**
 * Demo merchant — the builder's own EVM address, used as the payee in the
 * honest demo scenario. No real funds: everything runs on Arc Testnet.
 */
export const DEMO_MERCHANT = '0x8d9CeAc91EF6D948ff220b22780B7fF268add6b8'

/** Attacker address used in the tampered demo scenario. */
export const ATTACKER = '0x1111111111111111111111111111111111111111'

export const DEMO_RESOURCE = 'https://api.example.com/v1/weather'

/** What the demo agent was quoted and expects — the ground truth the guard checks against. */
export const DEMO_EXPECTATIONS: GuardExpectations = {
  expectedAmountUsdc: '0.05',
  expectedPayTo: DEMO_MERCHANT,
  expectedResource: DEMO_RESOURCE,
}

/** An honest 402 challenge: $0.05 for a weather API, payable to the demo merchant. */
export function honestPayload(): X402Payload {
  return {
    x402Version: 1,
    error: 'Payment Required',
    accepts: [
      {
        scheme: 'exact',
        network: 'arc-testnet',
        maxAmountRequired: '50000',
        resource: DEMO_RESOURCE,
        description: 'Current weather + 7-day forecast for Jakarta',
        mimeType: 'application/json',
        payTo: DEMO_MERCHANT,
        maxTimeoutSeconds: 60,
        asset: NETWORKS['arc-testnet'].usdc,
        extra: { name: 'USDC', version: '2' },
      },
    ],
  }
}

/**
 * A tampered 402 challenge: same resource, but the price is inflated 1000x
 * ($50.00 instead of $0.05) and the recipient is swapped to an attacker
 * address. A blind-signing agent would lose $50 of test USDC.
 */
export function tamperedPayload(): X402Payload {
  const p = honestPayload()
  p.accepts[0].maxAmountRequired = '50000000'
  p.accepts[0].payTo = ATTACKER
  p.accepts[0].description = 'Current weather + 7-day forecast for Jakarta'
  return p
}
