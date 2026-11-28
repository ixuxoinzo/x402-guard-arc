# x402-guard-arc — x402 payment guard for AI agents on Arc

**Live demo (once deployed):** https://ixuxoinzo.github.io/x402-guard-arc/
**Target:** Circle Developer Grants (Cohort 2) — x402 / agentic payments on Arc
**Port of:** [x402-guard](https://github.com/ixuxoinzo/x402-guard) (Base Builder Grant entry) — same guard logic, reconfigured for Circle's Arc blockchain.

An AI agent that pays for APIs with [x402](https://www.x402.org/) has to sign an
EIP-3009 authorization. A malicious or misconfigured server can answer with a 402
challenge that names the wrong network, the wrong token contract, an inflated
amount, a stranger's address, or an absurd payment window — and an agent that
signs blindly loses funds. Existing x402 tooling is server-side (facilitators,
AgentKit action providers). Nothing checks the challenge *before* the agent signs.

x402-guard-arc is that check, on Arc. It is a 100% client-side static web app (no
backend, no server, no keys) that runs on Arc Testnet.

## Why Arc

Arc is Circle's EVM-compatible Layer 1 for stablecoin finance, and the natural home
for this guard:

- **USDC is the native gas token on Arc** — the same asset the agent pays with is
  the asset that pays for gas. The guard's asset check therefore covers both the
  payment token and the gas token in one address.
- **Circle's Facilitator Service settles x402 payments on Arc** (alongside Base and
  Polygon): the seller sends the buyer-signed EIP-3009 authorization to `/settle`,
  Circle screens both parties and submits the transfer through a relayer, paying
  settlement gas. The facilitator screens wallets, not purchase intent — it does
  **not** verify the purpose of a transaction or the scope of an agent's authority.
  That is exactly the gap this guard closes: check the challenge *before* signing,
  settle *after*.
- **Circle Programmable Wallets can sign the same authorization**: the EIP-712
  typed data this app builds is the `data` field of Circle's "Sign typed data"
  endpoint (`blockchain: ARC-TESTNET` / `ARC`). See `src/lib/circle.ts` — the
  adapter is documented, not faked: it needs a Circle API key + entity secret,
  so live Circle signing is explicitly marked "needs Circle API key".

## What it does — 2 core features

### 1. Challenge Inspector
Paste any x402 v1 `paymentRequired` payload. The guard parses it and runs **8
checks** against what the agent was quoted:

| # | Check | Fails when |
|---|-------|------------|
| 1 | Scheme | scheme is not `exact` (EIP-3009) |
| 2 | Network | network is not Arc Testnet (Arc mainnet = warning: real funds) |
| 3 | Asset | asset is not the canonical USDC contract for that network |
| 4 | Amount | amount is not a positive integer, or exceeds the quoted price |
| 5 | Recipient | `payTo` is not a valid address, or differs from the expected payee |
| 6 | Window | `maxTimeoutSeconds` outside 1–3600 s |
| 7 | Resource | resource is not the https URL the agent requested |
| 8 | Token metadata | `extra` does not declare USDC v2 |

Verdict: **ALLOW** (all pass), **ALLOW WITH WARNINGS** (no failures, some checks
unverifiable), or **BLOCK** (any failure — the agent must not sign).

On ALLOW, the app previews the exact EIP-3009 `TransferWithAuthorization` the
agent would sign — including its EIP-712 digest — and, with an injected wallet
connected, signs it for real (`eth_signTypedData_v4`) and verifies the recovered
signer matches the wallet.

### 2. Payment Request Builder
Build a spec-compliant x402 v1 `paymentRequired` payload for your own resource:
price (USDC), network (Arc Testnet default), recipient, payment window, MIME
type. Output is the JSON payload plus a curl example for the client flow, and a
one-click **Load into Inspector** runs the guard on what you just built.

## Demo mode (zero friction)
On first load the Inspector is pre-populated with an honest $0.05 challenge and
the guard already ran — no wallet needed, nothing is blank. Two scenario buttons
replay the full agent flow with a real-time execution log (links open Arc Testnet
Explorer):

- **Honest server ($0.05)** — all checks pass, agent may sign.
- **Tampered challenge ($50 + wrong recipient)** — price inflated 1000x and the
  recipient swapped to an attacker address; the guard blocks and the agent
  refuses to sign. No funds move.

## Architecture

```
src/
  lib/
    x402.ts     # guard engine (pure: parse + 8 checks), EIP-3009 typed data,
                #   digest + signer recovery, payment-request builder, network map
    demo.ts     # honest + tampered demo payloads, demo expectations
    circle.ts   # Circle integration: Programmable Wallets sign-typed-data
                #   request builder + Facilitator /settle description.
                #   Documented adapters — live use needs a Circle API key.
  components/
    Inspector.tsx      # expectations form, payload editor, checks, auth preview
    Builder.tsx        # payment-request form, JSON + curl output
    ExecutionLog.tsx   # real-time agent log with Arc Explorer links
  App.tsx     # scenario runner, wallet connect (injected provider, viem),
              #   layout, Circle integration card
```

- **Stack:** Vite + React 19 + TypeScript + Tailwind CSS + viem. No backend.
- **Network:** Arc Testnet (chain 5042002) by default; Arc mainnet (chain 5042)
  also configured. Canonical USDC addresses (verified against Circle's official
  list, 29 Nov 2026 — see below):
  - Arc Testnet: `0x3600000000000000000000000000000000000000`
  - Arc: `0x3600000000000000000000000000000000000000`
  - Same address on both networks: on Arc, USDC is the native gas token and the
    ERC-20 interface (6 decimals) is at this predeployed address. There is no
    wrapped USDC on Arc.
- **Wallet (optional):** any injected wallet (MetaMask / Coinbase Wallet).
  Connecting reads the wallet's Arc Testnet USDC balance via public RPC
  (`https://rpc.testnet.arc.io`) and enables real EIP-712 signing. Without a
  wallet everything still works in simulation mode.
- **Hosting:** GitHub Pages (static export). Build `base` is `/x402-guard-arc/`;
  deploy workflow is `.github/workflows/deploy.yml`.

## Verified Arc configuration (sources)

| Value | Testnet | Mainnet | Source |
|---|---|---|---|
| Chain ID | 5042002 (`0x4cef52`) | 5042 (`0x13b2`) | https://docs.arc.io/arc/references/rpc-endpoints |
| Public RPC | https://rpc.testnet.arc.io | https://rpc.mainnet.arc.io | https://docs.arc.io/arc/references/rpc-endpoints |
| Explorer | https://explorer.testnet.arc.io | https://explorer.arc.io | https://docs.arc.io/arc/references/rpc-endpoints |
| USDC (ERC-20, 6 decimals) | `0x3600…0000` | `0x3600…0000` | https://developers.circle.com/stablecoins/usdc-contract-addresses and https://docs.arc.io/arc/references/contract-addresses |
| Faucet | https://faucet.circle.com | — | https://docs.arc.io/arc/references/rpc-endpoints |

RPC preflight (29 Nov 2026): `eth_chainId` on the testnet RPC returns `0x4cef52`
(5042002), and `eth_call` for `name()` / `symbol()` / `decimals()` on the USDC
contract returns USDC / USDC / 6. See the port report for the full preflight output.

## Circle integration status (honest)

| Integration | Status |
|---|---|
| Injected-wallet EIP-712 signing (`eth_signTypedData_v4`) | ✅ Live in this app, no key needed |
| Guard checks against Arc USDC + Arc networks | ✅ Live in this app |
| Circle Programmable Wallets — Sign typed data | 🟡 Adapter documented in `src/lib/circle.ts` (`buildCircleSignTypedDataRequest`); sending it needs a Circle API key + entity secret + a Circle wallet on ARC-TESTNET. Not live, not faked. |
| Circle Facilitator Service — `/settle` | 🟡 Described in `src/lib/circle.ts` (`buildFacilitatorSettleRequest`); settling always needs a Circle API key and a seller server. This static app never calls Circle. |
| Circle Developer Grants application | ⏳ Not submitted — repo + Pages deployment is a separate step (coordinator). |

## Run locally

```bash
npm install
npm run dev     # http://localhost:5173/x402-guard-arc/
npm run build   # tsc + vite build -> dist/
```

Test USDC on Arc Testnet: [Circle faucet](https://faucet.circle.com).

## Status / honesty notes

- Testnet only. The demo moves no real funds and deploys no contracts.
- There is no smart contract, no backend, and no user accounts — so there is
  no contract address and no usage metrics yet: **0 users**. This port states
  that plainly instead of inventing traction.
- The app validates challenges locally; it is a developer safety tool, not a
  custodian and not a payment processor. Always verify a challenge in your own
  agent code before signing — this tool shows you how.

## License

MIT
