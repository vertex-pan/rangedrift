# RangeDrift — Solana CLMM LP Planner & Rebalance Trap Simulator

**Live Demo:** [https://drift.woundcare.fun](https://drift.woundcare.fun)  
**Track:** Superteam Earn × CoinGecko Long Tail Hackathon — *Trading & Financial Markets*

RangeDrift helps Solana Concentrated Liquidity Market Maker (CLMM) liquidity providers compare competing pools across **Raydium CLMM**, **Orca Whirlpools**, and **Meteora DLMM**, inspect on-chain pool verification alongside live CoinGecko/GeckoTerminal market data, and simulate whether **Lazy Hold**, **Active Rebalance**, or **Pure HODL** performs better under real hourly price volatility.

![RangeDrift Live Walkthrough](docs/media/rangedrift-demo.gif)

---

## Why RangeDrift (The Rebalance Trap)

Concentrated liquidity boosts fee capture when price stays inside `[P_min, P_max]`, but tight ranges break down during volatile moves on Solana long-tail and major pairs:

- **Out-of-range exposure & IL drag:** Crossing a bound converts the LP position into the underperforming asset while stopping fee accrual.
- **Rebalance churn:** Frequently resetting `[P_min, P_max]` locks in realized impermanent loss and stacks swap fees, slippage, and priority fees — turning seemingly high APR pools negative vs. holding.
- **RangeDrift's answer:** Backtest your chosen range and deposit directly against **live hourly OHLCV candles** fetched from CoinGecko/GeckoTerminal so you can see exact fee accrual, IL, rebalance cost breakdown, and breakeven days before deploying liquidity.

---

## Quick Start (Runs Out-of-the-Box Without API Keys)

RangeDrift runs **out of the box** using the unauthenticated GeckoTerminal public API (`mode: "public"`), and upgrades cleanly when you supply a CoinGecko Demo or Pro API key via `.env.local` (server-side only — never exposed to the browser).

```bash
git clone https://github.com/vertex-pan/rangedrift.git
cd rangedrift
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Optional Environment Variables (`.env.example`)

Copy `.env.example` to `.env.local` only if you want higher rate limits or Pro endpoints, or a custom Solana RPC:

```bash
cp .env.example .env.local
```

| Variable | Required | Default / Behavior |
|---|---|---|
| `COINGECKO_PRO_API_KEY` | No | Server-side CoinGecko Pro key (`x-cg-pro-api-key`) |
| `COINGECKO_DEMO_API_KEY` | No | Server-side CoinGecko Demo key (`x-cg-demo-api-key`) |
| `SOLANA_RPC_URL` | No | Server-side RPC URL (defaults to `https://api.mainnet-beta.solana.com` with public fallback) |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | No | Browser RPC URL for wallet Memo signing (defaults to `https://solana-rpc.publicnode.com` on mainnet) |
| `NEXT_PUBLIC_SOLANA_NETWORK` | No | Defaults to `mainnet-beta` |

### Scripts

- `npm run dev` — Start local development server
- `npm run build` — Production build (`next build`)
- `npm run start` — Serve production build (`next start`)
- `npm run typecheck` — Run TypeScript compiler checks (`tsc --noEmit`)
- `npm test` — Run unit & security test suite (`vitest run`)

---

## How CoinGecko API is Used

All market data requests are proxied through server-side Next.js Route Handlers (`src/app/api/*`) via `src/lib/coingecko/` with automatic tier selection (`Pro -> Demo -> Public`) and short TTL caching. No API key is ever shipped in client bundles (`NEXT_PUBLIC_COINGECKO*` is prohibited and tested).

| App Route | CoinGecko / GeckoTerminal Endpoints Used | Purpose |
|---|---|---|
| `GET /api/health` | `—` | Reports active CoinGecko tier (`pro`, `demo`, or `public`) and cache mode |
| `GET /api/pools?pair=\|query=` | `/search/pools`, `/networks/solana/tokens/{mint}/pools`, `/networks/solana/pools/{pool}` | Discovers & compares live Solana CLMM pools across Raydium, Orca, and Meteora |
| `GET /api/ohlcv?pool=&days=7\|14\|30` | `/networks/solana/pools/{pool}/ohlcv/hour` | Supplies real hourly OHLCV candles for the interactive range chart and 3-strategy simulator |
| `GET /api/token-risk?mint=` | `/networks/solana/tokens/{mint}/info`, `/networks/solana/tokens/{mint}/top_holders` (Pro), `/networks/solana/tokens/{SOL_MINT}` | Retrieves token metadata, FDV/market metrics, top-holder concentration (Pro), and SOL reference price |

---

## How Solana is Used

RangeDrift connects directly to Solana Mainnet JSON-RPC (`src/lib/solana/`) alongside read-only Solana Wallet Adapter support (Phantom, Solflare):

| Feature | Implementation | On-Chain Details |
|---|---|---|
| **Live Pool Telemetry & Program Verification** | `GET /api/solana/pool-telemetry?pool=&baseMint=` | Verifies pool account ownership on-chain against official CLMM Program IDs:<br>• Raydium CLMM: `CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK`<br>• Orca Whirlpools: `whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc`<br>• Meteora DLMM: `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo`<br>Also checks base mint decimals, mint authority, freeze authority, and live p75 priority fees. |
| **Read-Only Wallet Balance Inspection** | `GET /api/solana/wallet-balance?wallet=&baseMint=&quoteMint=` | Displays live SOL, base token, and quote token balances for the connected wallet before entering a position. |
| **On-Chain Memo Plan Receipt** | `src/lib/solana/memo-receipt.ts` | Optional 1-click transaction using Solana Memo v2 (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) to record your verified LP range plan hash on-chain (user-signed; RangeDrift never requests swap/transfer approvals). |
| **Protocol Deep Links** | `src/lib/solana/deeplinks.ts` | Opens the exact audited pool on Raydium, Orca, or Meteora to deploy liquidity externally. |

---

## Mathematical Auditability

The simulator models concentrated liquidity fee accrual, impermanent loss, and rebalance drag from hourly candles (`src/lib/math/clmm.ts`, `src/lib/math/rebalance-sim.ts`), and exposes an **Inspect Math** audit drawer showing step-by-step calculations and exact accounting identity verification:

$$\text{LazyHold} - \text{HODL} \equiv \text{Fees} + \text{IL}$$

All core CLMM math, rebalance invariants, Solana helpers, and bundle-secret leak guards are covered by automated Vitest checks (`npm test`).

---

## Deploying to Vercel (24/7 Production URL)

RangeDrift uses zero native binaries and zero databases, so it deploys to Vercel in under a minute:

1. Push this repository to GitHub (`.gitignore` already excludes `.env*`, `node_modules/`, `.next/`, and local planning notes).
2. Import the repository in [Vercel](https://vercel.com/new) (Framework Preset: **Next.js**).
3. *(Optional)* Add `COINGECKO_DEMO_API_KEY` or `COINGECKO_PRO_API_KEY` and `SOLANA_RPC_URL` in **Project Settings → Environment Variables**, then click **Deploy**.

---

## Demo & Screenshots

- **Live URL:** [https://drift.woundcare.fun](https://drift.woundcare.fun)
- **Demo Video (<= 3 min):** `<DEMO_VIDEO_URL>` *(replace with public YouTube / Loom / X link before submission)*

| Cross-DEX Pool Arena | Interactive OHLCV & Range Controls |
|---|---|
| ![Head-to-Head Pool Arena comparing Orca, Meteora, and Raydium](docs/media/01-pool-arena.png)<br>*Live CoinGecko/GeckoTerminal pool discovery across Orca Whirlpools, Meteora DLMM, and Raydium CLMM with TVL, 24h volume, fee/TVL yield, and token risk indicators.* | ![Historical OHLCV Candlestick Chart and Range Controls](docs/media/02-range-ohlcv.png)<br>*Interactive hourly OHLCV chart with `[P_min, P_max]` shaded LP zone, active rebalance step bands, red trigger markers, volatility presets, and deposit split.* |

| 3-Strategy Verdict Replay | Inspect Math & CoinGecko Audit Drawer |
|---|---|
| ![3-Strategy Verdict Replay comparing Active Rebalance, Lazy Hold, and Pure HODL](docs/media/03-strategy-verdict.png)<br>*Side-by-side PnL curve and breakdown of Fees Earned, Impermanent Loss, Rebalance Costs, in-range percentage, and individual rebalance events.* | ![Inspect Math and CoinGecko Data Sources Drawer](docs/media/04-inspect-math-drawer.png)<br>*Zero-black-box audit drawer verifying `LazyHold - HODL ≡ Fees + IL` (`$0.00e+0` residual), closed-form CLMM formulas, and live CoinGecko endpoint provenance.* |

---

## Attribution & Disclaimer

Market and pool data powered by [CoinGecko API](https://www.coingecko.com/en/api).  
RangeDrift is an analytical simulation and planning tool for informational purposes only — it does not custody funds or provide financial advice.
