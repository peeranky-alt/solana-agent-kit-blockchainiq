// Runs the BLOCKCHAINIQ_MARKET_BRIEF action once ($0.01) and prints the
// x402 settlement transaction + explorer link.
//
//   SOLANA_PRIVATE_KEY=<base58 or JSON array> node examples/paid-call.js
//   BLOCKCHAINIQ_PRIVATE_KEY=0x... node examples/paid-call.js
//   BLOCKCHAINIQ_SIGNER=binance node examples/paid-call.js   (needs `baw` signed in)
//
// The brief is bought on the Solana rail when SOLANA_PRIVATE_KEY is set,
// otherwise on the Base rail. Settlement is gasless for the payer on Base;
// on Solana it costs the usual ~0.000005 SOL network fee on top of the $0.01.
import { Keypair } from "@solana/web3.js";
import { SolanaAgentKit, KeypairWallet, executeAction } from "solana-agent-kit";
import bs58 from "bs58";
import plugin, { resolveConfig } from "../src/index.js";

const config = resolveConfig();
if (config.route === "none") {
  throw new Error(
    "Set SOLANA_PRIVATE_KEY, BLOCKCHAINIQ_PRIVATE_KEY, or BLOCKCHAINIQ_SIGNER=binance first.",
  );
}

// The kit needs a Solana wallet object; for the Base/binance routes it is
// only a placeholder — the demo never asks it to sign.
const keypair = config.route === "solana"
  ? Keypair.fromSecretKey(
      config.solanaPrivateKey.trim().startsWith("[")
        ? Uint8Array.from(JSON.parse(config.solanaPrivateKey))
        : bs58.decode(config.solanaPrivateKey.trim()),
    )
  : Keypair.generate();
const agent = new SolanaAgentKit(
  new KeypairWallet(keypair, "https://api.mainnet-beta.solana.com"),
  "https://api.mainnet-beta.solana.com",
  {},
).use(plugin);

const action = agent.actions.find((a) => a.name === "BLOCKCHAINIQ_MARKET_BRIEF");
const result = await executeAction(action, agent, {});
if (!result.success) {
  console.error("Paid call failed:", result.error ?? result.text);
  process.exit(1);
}
console.log("agent says:", result.text);
console.log("cost: $", result.costUsd);
console.log("settlement:", JSON.stringify(result.settlement, null, 2));
if (result.explorerUrl) console.log(result.explorerUrl);
