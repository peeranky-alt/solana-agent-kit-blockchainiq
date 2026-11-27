// solana-agent-kit-blockchainiq
//
// Solana Agent Kit (v2) plugin for the Blockchain IQ x402 API: pay-per-call
// crypto market data in USDC on Solana or Base. No account, no API key.
//
//   import { SolanaAgentKit, KeypairWallet, createLangchainTools } from "solana-agent-kit";
//   import { Keypair } from "@solana/web3.js";
//   import blockchainIQPlugin from "@peeranky/solana-agent-kit-blockchainiq";
//
//   const agent = new SolanaAgentKit(
//     new KeypairWallet(Keypair.fromSecretKey(...), "https://api.mainnet-beta.solana.com"),
//     "https://api.mainnet-beta.solana.com",
//     {},
//   ).use(blockchainIQPlugin);
//   const tools = createLangchainTools(agent, agent.actions);
//
// Payment comes from the environment (see src/pay.js):
//   SOLANA_PRIVATE_KEY           pay on the Solana rail (slot-native)
//   BLOCKCHAINIQ_PRIVATE_KEY     pay on the Base rail (EVM key)
//   BLOCKCHAINIQ_SIGNER=binance  pay through a Binance Agentic Wallet (baw CLI)
// BLOCKCHAINIQ_MAX_USD_PER_CALL caps every single payment (default 0.10).
// Data is market data, not investment advice.
import { blockchainIQActions } from "./actions.js";
import * as methods from "./methods.js";

export const blockchainIQPlugin = {
  name: "blockchainiq",
  // The kit binds every method to the agent, so methods must all be
  // functions. COSTS is exported from this package, not a method.
  methods: {
    getMarketBrief: methods.getMarketBrief,
    getEventRisk: methods.getEventRisk,
    getSolanaNetwork: methods.getSolanaNetwork,
    getCoinResearch: methods.getCoinResearch,
    preTradeCheck: methods.preTradeCheck,
  },
  actions: blockchainIQActions,
  initialize: () => {},
};

export default blockchainIQPlugin;
export { blockchainIQActions } from "./actions.js";
export {
  COSTS,
  getMarketBrief,
  getEventRisk,
  getSolanaNetwork,
  getCoinResearch,
  preTradeCheck,
} from "./methods.js";
export {
  resolveConfig,
  dryRunPaidGet,
  paidGet,
  explorerLink,
  BASE_URL,
  SOLANA_NETWORK,
  BASE_NETWORK,
} from "./pay.js";
