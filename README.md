# solana-agent-kit-blockchainiq

Solana Agent Kit (v2) plugin for the [Blockchain IQ](https://www.blockchainiq.co/agents)
x402 API: pay-per-call crypto market data in USDC on Solana or Base. No account, no API key.

Built for the [Blockchain IQ Happy Holidays Build Contest](https://www.blockchainiq.co/happy-holidays)
— **Solana Agent Kit slot**. Entry is a public repo + license + README + an integration
that makes at least one paid call to the x402 API. The full API catalog (resources and
prices) is at <https://www.blockchainiq.co/api/x402/v1>.

## Actions

| Action | Resource | Price | What it does |
|---|---|---|---|
| `BLOCKCHAINIQ_MARKET_BRIEF` | `GET /brief` | $0.01 | BTC, ETH, SOL, XRP prices and moves, events in the next 48h, risk flags |
| `BLOCKCHAINIQ_EVENT_RISK` | `GET /event-risk` | $0.05 | Market-moving events for the next 7 days (CPI, jobs, FOMC, ECB, BoJ, crypto milestones) |
| `BLOCKCHAINIQ_SOLANA_NETWORK` | `GET /network/sol` | $0.03 | Solana transactions, active addresses, week-over-week change, analyst read |
| `BLOCKCHAINIQ_COIN_RESEARCH` | `GET /research/{coin}` | $0.05 | The full Blockchain IQ research piece for one coin (`sol`, `btc`, `eth`, `xrp`, …) |
| `BLOCKCHAINIQ_PRE_TRADE_CHECK` | brief + event-risk (+ network) | $0.06 / $0.09 | GO / CAUTION / WAIT verdict before a trade (see below) |

Every action returns `{ success, text, data, settlement, costUsd, explorerUrl }`.
`settlement.transaction` is the on-chain payment (a Solana signature or a Base tx hash);
`explorerUrl` links it on Solscan or BaseScan. Data is market data, not investment advice.

### Pre-trade check

The point of the plugin: a Solana agent checks conditions *before* it acts, instead of
trading blind into a macro event. `BLOCKCHAINIQ_PRE_TRADE_CHECK` buys the brief ($0.01)
+ event risk ($0.05) and Solana network health ($0.03, unless `includeNetwork: false`)
and returns a verdict:

- **WAIT** — a high-importance event lands in the next 48h.
- **CAUTION** — a risk flag is set, a major coin is down 5%+ in 24h, or Solana weekly
  transactions fell 10%+ week over week.
- **GO** — none of the above.

It advises only. It never places a trade.

## Install

```sh
npm install
```

Node 20+ required. No build step — the package is plain ESM JavaScript.

## Configure — how the $0.01 gets paid

The API answers every paid resource with HTTP 402 and a `payment-required` header
(x402 v2). Payment is USDC on Base (`eip155:8453`) or on Solana
(`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`). Exactly one route is active, in this
priority order:

| Route | Set | Pays on |
|---|---|---|
| Binance Agentic Wallet | `BLOCKCHAINIQ_SIGNER=binance` | Base, via the `baw` CLI (`npm i -g @binance/agentic-wallet`, then `baw auth signin`). Keys stay in Binance's MPC wallet. |
| Solana key (slot-native) | `SOLANA_PRIVATE_KEY=<base58, or JSON array of 64 bytes, or 32-byte seed>` | Solana rail, from the agent's own Solana keypair. Use a dedicated wallet with a little USDC + a little SOL for fees. |
| EVM key | `BLOCKCHAINIQ_PRIVATE_KEY=0x...` (or `AGENT_PRIVATE_KEY`) | Base rail. Use a dedicated wallet with a little USDC on Base. |

`BLOCKCHAINIQ_MAX_USD_PER_CALL` caps every single payment (default `0.10`). A call
whose price is over the cap is refused before anything is signed.

```sh
cp .env.example .env   # then fill in ONE route; never commit .env
```

## Verify without spending

```sh
npm run dry-run
```

Fetches `/brief` and reports the 402 it returns — which rails are offered, which option
this environment would pay, and the route/cap in force — without signing or paying
anything. Then fetches the free `/sample` resource end to end. Works with no keys at all.

## Run one paid call ($0.01)

```sh
SOLANA_PRIVATE_KEY=<...> npm run demo
```

Runs `BLOCKCHAINIQ_MARKET_BRIEF` once through the kit (`executeAction`) and prints the
settlement transaction + explorer link. On Solana the $0.01 USDC is the only cost
besides the usual ~0.000005 SOL network fee; on Base settlement is gasless for the payer.

## Use it in an agent

```js
import { SolanaAgentKit, KeypairWallet, createLangchainTools } from "solana-agent-kit";
import { Keypair } from "@solana/web3.js";
import blockchainIQPlugin from "@peeranky/solana-agent-kit-blockchainiq";

const agent = new SolanaAgentKit(
  new KeypairWallet(Keypair.fromSecretKey(/* ... */), "https://api.mainnet-beta.solana.com"),
  "https://api.mainnet-beta.solana.com",
  {},
).use(blockchainIQPlugin);

// LangChain tools, Vercel AI SDK tools, or direct method calls:
const tools = createLangchainTools(agent, agent.actions);
const brief = await agent.methods.getMarketBrief();
const check = await agent.methods.preTradeCheck({ includeNetwork: true });
```

The method functions (`getMarketBrief`, `getEventRisk`, `getSolanaNetwork`,
`getCoinResearch`, `preTradeCheck`) are also exported directly and work without the kit.

## Tests

```sh
npm test          # offline: 17 tests, no network, no money
npm run test:live # + 3 live checks (402 handshake + free /sample; still spends nothing)
```

## Prior work

This is the third Blockchain IQ integration by the same author, after the ElizaOS plugin
([peeranky-alt/plugin-blockchainiq](https://github.com/peeranky-alt/plugin-blockchainiq))
and the LangChain tools
([peeranky-alt/langchain-blockchainiq](https://github.com/peeranky-alt/langchain-blockchainiq)),
both built 2026-10-26. Both passed Blockchain IQ's check with verified paid calls on Base;
both missed the bounty because each framework slot pays once, to the first passing claim
in arrival order, and earlier claims had already taken the slots. The payment machinery
here is the same proven approach (x402 client + spend cap, plus the `baw` route), extended
with the Solana rail (`@x402/svm`) that this slot is about.

## Verified paid call

Run on 2026-12-09: one $0.01 paid x402 call to `/brief` with the `peeranky`
partner tag, settled in USDC on Base.

- Settlement tx: [`0x690323ec1db419fe0ee4019fbe2cd46c3ba2a1341daa6af2417e5f3cbdbea3e5`](https://basescan.org/tx/0x690323ec1db419fe0ee4019fbe2cd46c3ba2a1341daa6af2417e5f3cbdbea3e5)
- Blockchain IQ confirmed receipt of this entry on 2026-12-09, with the paid
  call credited to the `peeranky` partner tag.

## Security

- No private key, seed phrase, API key or credential is in this repo, in any commit,
  or in any log. Keys come from the environment only.
- Payments are capped per call and go to the payee named in the server's own 402
  response — the code never hard-codes a recipient.
- Use a dedicated wallet with a little USDC for these calls, not a wallet holding
  anything you care about.

## License

MIT. See [LICENSE](LICENSE).
