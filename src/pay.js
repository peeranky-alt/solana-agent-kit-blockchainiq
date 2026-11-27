// Payment layer for the Blockchain IQ x402 API.
//
// The API answers every paid resource with HTTP 402 and a `payment-required`
// header (x402 v2). Payment is USDC, on Base (eip155:8453) or on Solana
// (solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp). Exactly one route is active,
// chosen from the environment in this priority order:
//
//   1. BLOCKCHAINIQ_SIGNER=binance  -> pay through a Binance Agentic Wallet
//      (the `baw` CLI signs; keys stay in Binance's MPC wallet).
//   2. SOLANA_PRIVATE_KEY           -> pay on the Solana rail with the agent's
//      own Solana keypair (base58, or a JSON array of 64 bytes, or a 32-byte
//      seed). This is the slot-native route for a Solana Agent Kit agent.
//   3. BLOCKCHAINIQ_PRIVATE_KEY (or AGENT_PRIVATE_KEY)
//                                    -> pay on the Base rail with an EVM key.
//
// BLOCKCHAINIQ_MAX_USD_PER_CALL (default 0.10) caps every single payment.
// BLOCKCHAINIQ_DRY_RUN=1 never signs: dryRunPaidGet() reports what WOULD be
// paid, so the paid path can be verified without spending anything.
import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";
import { createKeyPairSignerFromBytes } from "@solana/kit";
import { privateKeyToAccount } from "viem/accounts";
import { wrapFetchWithPayment, x402Client, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { ExactSvmScheme, SOLANA_MAINNET_CAIP2 } from "@x402/svm";
import { createBinanceAgenticFetch } from "./binance-signer.js";

export const BASE_URL = "https://www.blockchainiq.co/api/x402/v1";
export const SOLANA_NETWORK = SOLANA_MAINNET_CAIP2; // solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp
export const BASE_NETWORK = "eip155:8453";
export const USDC_DECIMALS = 6;

/** Which payment route the environment selects. Pure: takes an env-like object. */
export function resolveConfig(env = process.env) {
  const maxUsd = Number(env.BLOCKCHAINIQ_MAX_USD_PER_CALL ?? 0.1);
  if (Number.isNaN(maxUsd) || maxUsd <= 0) {
    throw new Error("BLOCKCHAINIQ_MAX_USD_PER_CALL must be a positive number.");
  }
  if (String(env.BLOCKCHAINIQ_SIGNER ?? "").toLowerCase() === "binance") {
    return { route: "binance", maxUsd };
  }
  if (env.SOLANA_PRIVATE_KEY) {
    return { route: "solana", maxUsd, solanaPrivateKey: env.SOLANA_PRIVATE_KEY };
  }
  const evmKey = env.BLOCKCHAINIQ_PRIVATE_KEY ?? env.AGENT_PRIVATE_KEY;
  if (evmKey) {
    return { route: "evm", maxUsd, evmPrivateKey: evmKey };
  }
  return { route: "none", maxUsd };
}

/** Parse a Solana private key in any of the usual shapes into 64 keypair bytes. */
export function parseSolanaPrivateKey(raw) {
  const text = String(raw ?? "").trim();
  if (!text) throw new Error("SOLANA_PRIVATE_KEY is empty.");
  // JSON array of bytes, e.g. [12,34,...] (the format `solana-keygen` prints).
  if (text.startsWith("[")) {
    const bytes = Uint8Array.from(JSON.parse(text));
    if (bytes.length === 64) return bytes;
    if (bytes.length === 32) return Keypair.fromSeed(bytes).secretKey;
    throw new Error(`SOLANA_PRIVATE_KEY JSON array must hold 32 or 64 bytes, got ${bytes.length}.`);
  }
  // Base58 (the format wallets export). 64-byte secretKey, or a 32-byte seed.
  const bytes = bs58.decode(text);
  if (bytes.length === 64) return bytes;
  if (bytes.length === 32) return Keypair.fromSeed(bytes).secretKey;
  throw new Error(`SOLANA_PRIVATE_KEY must decode to 32 or 64 bytes, got ${bytes.length}.`);
}

/** Decode a `payment-required` header value (base64 JSON) into its object form. */
export function parsePaymentRequired(headerValue) {
  if (!headerValue) throw new Error("No payment-required header on the 402 response.");
  return JSON.parse(Buffer.from(headerValue, "base64").toString("utf8"));
}

/**
 * Pick the payable option(s) from a parsed 402 body.
 * `networkPrefix` is "solana:" or "eip155:"; only options at or under the
 * spend cap are returned, cheapest first. Amounts are atomic USDC (6 decimals).
 */
export function selectPayableOptions(requirements, { networkPrefix, maxUsd }) {
  const maxAtomic = BigInt(Math.round(maxUsd * 10 ** USDC_DECIMALS));
  return (requirements.accepts ?? [])
    .filter((a) => String(a.network ?? "").startsWith(networkPrefix))
    .map((a) => ({
      network: a.network,
      asset: a.asset,
      amountAtomic: BigInt(a.amount),
      amountUsd: Number(a.amount) / 10 ** USDC_DECIMALS,
      payTo: a.payTo,
      scheme: a.scheme,
    }))
    .filter((o) => o.amountAtomic <= maxAtomic)
    .sort((a, b) => (a.amountAtomic < b.amountAtomic ? -1 : 1));
}

async function buildPayFetch(config) {
  if (config.route === "binance") {
    return createBinanceAgenticFetch({ network: BASE_NETWORK, maxUsdPerCall: config.maxUsd });
  }
  if (config.route === "solana") {
    const signer = await createKeyPairSignerFromBytes(
      parseSolanaPrivateKey(config.solanaPrivateKey),
    );
    return wrapFetchWithPayment(fetch, x402Client.fromConfig({
      schemes: [{ network: "solana:*", client: new ExactSvmScheme(signer) }],
      spendControls: { maxAmountPerPayment: config.maxUsd },
    }));
  }
  if (config.route === "evm") {
    const key = config.evmPrivateKey.startsWith("0x")
      ? config.evmPrivateKey
      : `0x${config.evmPrivateKey}`;
    const account = privateKeyToAccount(key);
    return wrapFetchWithPayment(fetch, x402Client.fromConfig({
      schemes: [{ network: "eip155:*", client: new ExactEvmScheme(account) }],
      spendControls: { maxAmountPerPayment: config.maxUsd },
    }));
  }
  throw new Error(
    "No payment route configured. Set SOLANA_PRIVATE_KEY (Solana rail), " +
    "BLOCKCHAINIQ_PRIVATE_KEY (Base rail), or BLOCKCHAINIQ_SIGNER=binance.",
  );
}

// One pay-fetch per route, so repeated calls don't rebuild signers.
// The cache holds promises: building a Solana signer is async.
const payFetchCache = new Map();

export function getPayFetch(env = process.env) {
  const config = resolveConfig(env);
  const key = `${config.route}:${config.maxUsd}`;
  if (!payFetchCache.has(key)) payFetchCache.set(key, buildPayFetch(config));
  return payFetchCache.get(key);
}

// Test seam: tests inject a stub fetch here instead of paying. Production
// code never sets it.
let paidGetOverride = null;
export function __setPaidGetForTests(fn) {
  paidGetOverride = fn;
}

/**
 * GET a paid (or free) resource. Returns { data, settlement, raw } where
 * `settlement` is the decoded payment-response header ({ transaction, ... })
 * or null for free resources. Throws on HTTP errors.
 */
export async function paidGet(path, { env = process.env } = {}) {
  if (paidGetOverride) return paidGetOverride(path, { env });
  const payFetch = await getPayFetch(env);
  const res = await payFetch(`${BASE_URL}${path}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Blockchain IQ ${path}: HTTP ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
  }
  const header = res.headers.get("payment-response");
  return {
    data: body.data,
    settlement: header ? decodePaymentResponseHeader(header) : null,
    raw: body,
  };
}

/** Block-explorer link for a settlement, Base or Solana. */
export function explorerLink(settlement) {
  const tx = settlement?.transaction;
  if (!tx) return null;
  if (tx.startsWith("0x")) return `https://basescan.org/tx/${tx}`;
  return `https://solscan.io/tx/${tx}`;
}

/**
 * Dry run: fetch a paid resource WITHOUT signing or paying. Reports the 402
 * the server returns, which option this environment would pay, and the route
 * and cap in force. Nothing is spent and no transaction is built.
 */
export async function dryRunPaidGet(path, { env = process.env } = {}) {
  const config = resolveConfig(env);
  const res = await fetch(`${BASE_URL}${path}`);
  if (res.status !== 402) {
    return {
      paid: false,
      status: res.status,
      route: config.route,
      maxUsd: config.maxUsd,
      note: "Server did not ask for payment for this resource.",
    };
  }
  const requirements = parsePaymentRequired(res.headers.get("payment-required"));
  const networkPrefix = config.route === "solana" ? "solana:" : "eip155:";
  const options = selectPayableOptions(requirements, { networkPrefix, maxUsd: config.maxUsd });
  // Plain JSON shape (no BigInt) so the result prints and serializes cleanly.
  const plain = options.map((o) => ({
    network: o.network,
    asset: o.asset,
    amountUsd: o.amountUsd,
    payTo: o.payTo,
  }));
  return {
    paid: true,
    status: 402,
    x402Version: requirements.x402Version,
    route: config.route,
    maxUsd: config.maxUsd,
    acceptsCount: (requirements.accepts ?? []).length,
    payableOptions: plain,
    wouldPay: plain[0] ?? null,
  };
}
