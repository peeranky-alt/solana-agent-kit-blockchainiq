// Live checks. Skipped unless BLOCKCHAINIQ_LIVE_TESTS=1.
// They hit the real Blockchain IQ API but spend NOTHING: the 402 handshake
// is only read, and /sample is free.
import test from "node:test";
import assert from "node:assert/strict";
import { dryRunPaidGet, paidGet, BASE_URL } from "../src/index.js";

const live = { skip: !process.env.BLOCKCHAINIQ_LIVE_TESTS };

test("live: dry run of /brief sees the 402 and a payable Solana option", live, async () => {
  const dry = await dryRunPaidGet("/brief", {
    env: { SOLANA_PRIVATE_KEY: "x", BLOCKCHAINIQ_MAX_USD_PER_CALL: "0.1" },
  });
  assert.equal(dry.paid, true);
  assert.equal(dry.status, 402);
  assert.equal(dry.x402Version, 2);
  assert.equal(dry.route, "solana");
  assert.ok(dry.acceptsCount >= 2);
  assert.ok(dry.wouldPay, "expected a payable option under the $0.10 cap");
  assert.equal(dry.wouldPay.amountUsd, 0.01);
  assert.match(dry.wouldPay.network, /^solana:/);
});

test("live: free /sample returns data through the plain fetch path", live, async () => {
  const res = await fetch(`${BASE_URL}/sample`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.data, "expected a data payload");
  assert.equal(body.data.chain, "btc");
});

test("live: free /sample through paidGet with no route still works", live, async () => {
  // paidGet with no configured route throws before fetching, so this
  // documents the boundary: free resources need no payment, but paidGet
  // itself requires a route. The dry-run path is the no-key check.
  await assert.rejects(
    () => paidGet("/sample", { env: {} }),
    /No payment route configured/,
  );
});
