import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import {
  resolveConfig,
  parseSolanaPrivateKey,
  parsePaymentRequired,
  selectPayableOptions,
  explorerLink,
} from "../src/pay.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const paymentRequired = JSON.parse(
  readFileSync(join(fixtures, "payment-required-brief.json"), "utf8"),
);

test("resolveConfig: binance beats keys, solana beats evm, none when empty", () => {
  assert.equal(resolveConfig({ BLOCKCHAINIQ_SIGNER: "binance", SOLANA_PRIVATE_KEY: "x" }).route, "binance");
  assert.equal(resolveConfig({ SOLANA_PRIVATE_KEY: "x", BLOCKCHAINIQ_PRIVATE_KEY: "0xabc" }).route, "solana");
  assert.equal(resolveConfig({ BLOCKCHAINIQ_PRIVATE_KEY: "0xabc" }).route, "evm");
  assert.equal(resolveConfig({ AGENT_PRIVATE_KEY: "0xabc" }).route, "evm");
  assert.equal(resolveConfig({}).route, "none");
  assert.equal(resolveConfig({ BLOCKCHAINIQ_MAX_USD_PER_CALL: "0.05" }).maxUsd, 0.05);
  assert.throws(() => resolveConfig({ BLOCKCHAINIQ_MAX_USD_PER_CALL: "0" }), /positive/);
  assert.throws(() => resolveConfig({ BLOCKCHAINIQ_MAX_USD_PER_CALL: "abc" }), /positive/);
});

test("parseSolanaPrivateKey: base58 64-byte, JSON array, 32-byte seed", () => {
  const kp = Keypair.generate();
  const fromB58 = parseSolanaPrivateKey(bs58.encode(kp.secretKey));
  assert.equal(Buffer.from(fromB58).toString("hex"), Buffer.from(kp.secretKey).toString("hex"));
  const fromJson = parseSolanaPrivateKey(JSON.stringify([...kp.secretKey]));
  assert.equal(Buffer.from(fromJson).toString("hex"), Buffer.from(kp.secretKey).toString("hex"));
  const seed = Buffer.from(kp.secretKey.subarray(0, 32));
  const fromSeed = parseSolanaPrivateKey(bs58.encode(seed));
  assert.equal(Buffer.from(fromSeed).toString("hex"), Buffer.from(kp.secretKey).toString("hex"));
  assert.throws(() => parseSolanaPrivateKey(""), /empty/);
  assert.throws(() => parseSolanaPrivateKey(bs58.encode(new Uint8Array(10))), /32 or 64/);
});

test("parsePaymentRequired + selectPayableOptions: live 402 fixture", () => {
  // The fixture is a real 402 captured from GET /brief (no payment made).
  assert.equal(paymentRequired.x402Version, 2);
  assert.equal(paymentRequired.accepts.length, 2);

  const solana = selectPayableOptions(paymentRequired, { networkPrefix: "solana:", maxUsd: 0.1 });
  assert.equal(solana.length, 1);
  assert.equal(solana[0].network, "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");
  assert.equal(solana[0].amountUsd, 0.01);
  assert.equal(solana[0].payTo, "473o2o4QaubXvvAFr9jikTCEirA6xhpzMSBxJpbTocLf");

  const base = selectPayableOptions(paymentRequired, { networkPrefix: "eip155:", maxUsd: 0.1 });
  assert.equal(base.length, 1);
  assert.equal(base[0].network, "eip155:8453");
  assert.equal(base[0].amountUsd, 0.01);

  // A cap below the price pays nothing — the spend cap is enforced before signing.
  assert.equal(selectPayableOptions(paymentRequired, { networkPrefix: "solana:", maxUsd: 0.005 }).length, 0);
  // No solana option exists under an evm-only prefix filter.
  assert.equal(selectPayableOptions(paymentRequired, { networkPrefix: "eip155:999", maxUsd: 0.1 }).length, 0);
});

test("parsePaymentRequired: the fixture round-trips through base64", () => {
  const header = Buffer.from(JSON.stringify(paymentRequired)).toString("base64");
  assert.deepEqual(parsePaymentRequired(header), paymentRequired);
  assert.throws(() => parsePaymentRequired(null), /No payment-required/);
});

test("explorerLink: Base hash -> basescan, Solana sig -> solscan", () => {
  assert.equal(
    explorerLink({ transaction: `0x${"a".repeat(64)}` }),
    `https://basescan.org/tx/0x${"a".repeat(64)}`,
  );
  const sig = bs58.encode(Buffer.alloc(64, 7));
  assert.equal(explorerLink({ transaction: sig }), `https://solscan.io/tx/${sig}`);
  assert.equal(explorerLink(null), null);
  assert.equal(explorerLink({}), null);
});
