// Solana Agent Kit actions for Blockchain IQ. Each action is a plain object
// in the kit's v2 Action shape: { name, similes, description, examples,
// schema (zod), handler(agent, input) }. The handler's `agent` argument is
// the SolanaAgentKit instance; payment comes from the environment (see
// src/pay.js), because the kit's wallet interface never exposes a secret key.
import { z } from "zod";
import {
  COSTS,
  getMarketBrief,
  getEventRisk,
  getSolanaNetwork,
  getCoinResearch,
  preTradeCheck,
} from "./methods.js";

function wrap(fn) {
  return async (_agent, input) => {
    try {
      const result = await fn(input);
      return { success: true, ...result };
    } catch (error) {
      return { success: false, error: error.message, text: `Blockchain IQ call failed: ${error.message}` };
    }
  };
}

export const marketBriefAction = {
  name: "BLOCKCHAINIQ_MARKET_BRIEF",
  similes: ["CRYPTO_MARKET_BRIEF", "MARKET_BRIEF", "CHECK_CRYPTO_MARKET"],
  description:
    `Buy the Blockchain IQ market brief ($${COSTS.brief.toFixed(2)} USDC via x402): ` +
    "BTC, ETH, SOL, XRP prices and moves, events in the next 48h, and risk flags. " +
    "Paid in USDC on Solana (or Base) from the configured wallet; nothing is charged for a failed call.",
  examples: [
    [
      {
        input: {},
        output: { success: true, text: "Market brief as of ...: BTC $..., SOL $... Risk flags: none." },
        explanation: "The agent asks what the crypto market is doing, and the action buys the brief.",
      },
    ],
  ],
  schema: z.object({}),
  handler: wrap(() => getMarketBrief()),
};

export const eventRiskAction = {
  name: "BLOCKCHAINIQ_EVENT_RISK",
  similes: ["EVENT_RISK", "ECONOMIC_CALENDAR", "UPCOMING_MARKET_EVENTS"],
  description:
    `Buy Blockchain IQ event risk ($${COSTS.eventRisk.toFixed(2)} USDC via x402): ` +
    "market-moving events for the next 7 days (CPI, jobs, FOMC, ECB, BoJ, auctions, crypto milestones) " +
    "with importance and sources. Narrow with days (1-90) and minImportance (1-3).",
  examples: [
    [
      {
        input: { days: 7, minImportance: 3 },
        output: { success: true, text: "Next 7 days (1 high-importance): 2026-10-14 08:30 ET Consumer Price Index (CPI) (importance 3)." },
        explanation: "The agent checks for big macro events before trading this week.",
      },
    ],
  ],
  schema: z.object({
    days: z.number().int().min(1).max(90).default(7),
    minImportance: z.number().int().min(1).max(3).default(1),
  }),
  handler: wrap((input) => getEventRisk(input)),
};

export const solanaNetworkAction = {
  name: "BLOCKCHAINIQ_SOLANA_NETWORK",
  similes: ["SOLANA_NETWORK", "SOLANA_ACTIVITY", "SOLANA_CHAIN_HEALTH"],
  description:
    `Buy the Solana network snapshot ($${COSTS.network.toFixed(2)} USDC via x402): ` +
    "Solana transactions, active addresses and week-over-week change, plus the analyst's read. " +
    "The on-chain health check before a Solana agent acts.",
  examples: [
    [
      {
        input: {},
        output: { success: true, text: "Solana network as of ...: Transactions per week ... Active addresses ..." },
        explanation: "The agent checks Solana chain activity before a trade.",
      },
    ],
  ],
  schema: z.object({}),
  handler: wrap(() => getSolanaNetwork()),
};

export const coinResearchAction = {
  name: "BLOCKCHAINIQ_COIN_RESEARCH",
  similes: ["COIN_RESEARCH", "RESEARCH_COIN", "COIN_BRIEF"],
  description:
    `Buy a Blockchain IQ coin research brief ($${COSTS.research.toFixed(2)} USDC via x402): ` +
    "the full research piece for one coin — use a slug like 'sol', 'btc', 'eth' or 'xrp', " +
    "or a CoinGecko id like 'bitcoin'.",
  examples: [
    [
      {
        input: { coin: "sol" },
        output: { success: true, text: "Solana (SOL) — ... Full piece: https://www.blockchainiq.co/research/sol" },
        explanation: "The agent wants the research behind a coin before touching it.",
      },
    ],
  ],
  schema: z.object({
    coin: z.string().trim().min(1).describe("Research slug (sol, btc, eth, xrp) or CoinGecko id (bitcoin)."),
  }),
  handler: wrap((input) => getCoinResearch(input.coin)),
};

export const preTradeCheckAction = {
  name: "BLOCKCHAINIQ_PRE_TRADE_CHECK",
  similes: ["PRE_TRADE_CHECK", "SHOULD_I_TRADE", "TRADE_SAFETY_CHECK"],
  description:
    "Pre-trade check for a Solana agent: buys the market brief ($0.01) + event risk ($0.05) " +
    "and Solana network health ($0.03, unless includeNetwork is false) and returns a GO / CAUTION / WAIT " +
    "verdict with reasons. WAIT when a high-importance event lands in the next 48h; CAUTION on a risk flag, " +
    "a major coin down 5%+ in 24h, or Solana activity down 10%+ week over week. " +
    "This action advises only — it never places a trade.",
  examples: [
    [
      {
        input: { includeNetwork: true },
        output: {
          success: true,
          verdict: "CAUTION",
          reasons: ["Market brief flags: 1 high-importance event in the next 48h: ..."],
        },
        explanation: "The agent checks conditions before swapping, and holds off when the calendar says wait.",
      },
    ],
  ],
  schema: z.object({
    includeNetwork: z.boolean().default(true),
  }),
  handler: wrap((input) => preTradeCheck(input)),
};

export const blockchainIQActions = [
  marketBriefAction,
  eventRiskAction,
  solanaNetworkAction,
  coinResearchAction,
  preTradeCheckAction,
];
