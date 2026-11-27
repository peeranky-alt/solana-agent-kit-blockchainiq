import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import {
  SolanaAgentKit,
  KeypairWallet,
  createLangchainTools,
  executeAction,
} from "solana-agent-kit";
import blockchainIQPlugin, { blockchainIQActions } from "../src/index.js";
import {
  getMarketBrief,
  getEventRisk,
  getSolanaNetwork,
  getCoinResearch,
  preTradeCheck,
} from "../src/methods.js";
import { __setPaidGetForTests } from "../src/pay.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const load = (name) => JSON.parse(readFileSync(join(fixtures, name), "utf8"));
const brief = load("brief-example.json");
const eventRisk = load("event-risk-example.json");
const network = load("network-example.json");
const research = load("research-example.json");

const FAKE_BASE_TX = `0x${"b".repeat(64)}`;
const FAKE_SOL_TX = bs58.encode(Buffer.alloc(64, 9));

// Stub paidGet: no network, no money. Routes by path.
function stubPaidGet() {
  __setPaidGetForTests(async (path) => {
    if (path === "/brief") return { data: brief.data, settlement: { transaction: FAKE_BASE_TX }, raw: brief };
    if (path.startsWith("/event-risk")) return { data: eventRisk.data, settlement: { transaction: FAKE_BASE_TX }, raw: eventRisk };
    if (path === "/network/sol") return { data: network.data, settlement: { transaction: FAKE_SOL_TX }, raw: network };
    if (path.startsWith("/research/")) return { data: research.data, settlement: { transaction: FAKE_BASE_TX }, raw: research };
    throw new Error(`unexpected path in stub: ${path}`);
  });
}

test("plugin shape: 5 actions, methods, initialize; registers on a real kit", () => {
  assert.equal(blockchainIQPlugin.name, "blockchainiq");
  assert.equal(blockchainIQActions.length, 5);
  for (const action of blockchainIQActions) {
    assert.equal(typeof action.name, "string");
    assert.ok(Array.isArray(action.similes) && action.similes.length > 0, `${action.name} similes`);
    assert.equal(typeof action.description, "string");
    assert.ok(Array.isArray(action.examples) && action.examples.length > 0, `${action.name} examples`);
    assert.equal(typeof action.schema?.parse, "function", `${action.name} zod schema`);
    assert.equal(typeof action.handler, "function", `${action.name} handler`);
  }
  assert.equal(typeof blockchainIQPlugin.initialize, "function");
  assert.equal(typeof blockchainIQPlugin.methods.getMarketBrief, "function");
  assert.equal(typeof blockchainIQPlugin.methods.preTradeCheck, "function");

  const agent = new SolanaAgentKit(
    new KeypairWallet(Keypair.generate(), "https://api.mainnet-beta.solana.com"),
    "https://api.mainnet-beta.solana.com",
    {},
  ).use(blockchainIQPlugin);
  assert.equal(agent.actions.length, 5);
  assert.deepEqual(
    agent.actions.map((a) => a.name).sort(),
    [
      "BLOCKCHAINIQ_COIN_RESEARCH",
      "BLOCKCHAINIQ_EVENT_RISK",
      "BLOCKCHAINIQ_MARKET_BRIEF",
      "BLOCKCHAINIQ_PRE_TRADE_CHECK",
      "BLOCKCHAINIQ_SOLANA_NETWORK",
    ],
  );
  assert.equal(typeof agent.methods.getMarketBrief, "function");

  const tools = createLangchainTools(agent, agent.actions);
  assert.equal(tools.length, 5);
  assert.deepEqual(tools.map((t) => t.name).sort(), agent.actions.map((a) => a.name).sort());
});

test("schemas: valid input parses, bad input is rejected", () => {
  const eventRiskAction = blockchainIQActions.find((a) => a.name === "BLOCKCHAINIQ_EVENT_RISK");
  assert.deepEqual(eventRiskAction.schema.parse({}), { days: 7, minImportance: 1 });
  assert.throws(() => eventRiskAction.schema.parse({ days: 0 }), /days/);
  assert.throws(() => eventRiskAction.schema.parse({ days: 91 }), /days/);
  assert.throws(() => eventRiskAction.schema.parse({ minImportance: 4 }), /minImportance/);

  const researchAction = blockchainIQActions.find((a) => a.name === "BLOCKCHAINIQ_COIN_RESEARCH");
  assert.throws(() => researchAction.schema.parse({ coin: "  " }), /coin/);
  assert.deepEqual(researchAction.schema.parse({ coin: "sol" }), { coin: "sol" });
});

test("methods: each buys its resource and returns text + settlement + cost", async (t) => {
  stubPaidGet();
  t.after(() => __setPaidGetForTests(null));

  const briefRes = await getMarketBrief();
  assert.match(briefRes.text, /Market brief as of/);
  assert.equal(briefRes.costUsd, 0.01);
  assert.equal(briefRes.settlement.transaction, FAKE_BASE_TX);
  assert.equal(briefRes.explorerUrl, `https://basescan.org/tx/${FAKE_BASE_TX}`);

  const riskRes = await getEventRisk({ days: 7, minImportance: 1 });
  assert.match(riskRes.text, /Next 7 days/);
  assert.equal(riskRes.costUsd, 0.05);

  const netRes = await getSolanaNetwork();
  assert.match(netRes.text, /Bitcoin network as of/);
  assert.equal(netRes.costUsd, 0.03);
  assert.equal(netRes.explorerUrl, `https://solscan.io/tx/${FAKE_SOL_TX}`);

  const researchRes = await getCoinResearch("btc");
  assert.match(researchRes.text, /Bitcoin \(BTC\)/);
  assert.equal(researchRes.costUsd, 0.05);
});

test("methods: preTradeCheck composes brief + risk + network into a verdict", async (t) => {
  stubPaidGet();
  t.after(() => __setPaidGetForTests(null));

  // The brief fixture's asOf is 2026-10-10T07:10Z and its PPI event is
  // 08:30 ET the same day, so a real "now" is long past it. The verdict
  // logic is covered in format.test.js; here we check composition.
  const res = await preTradeCheck({ includeNetwork: true });
  assert.ok(["GO", "CAUTION", "WAIT"].includes(res.verdict));
  assert.equal(res.costUsd, 0.09);
  assert.equal(res.settlements.length, 3);
  assert.equal(res.explorerUrls.length, 3);
  assert.ok(res.data.brief && res.data.eventRisk && res.data.network);

  const noNet = await preTradeCheck({ includeNetwork: false });
  assert.equal(noNet.costUsd, 0.06);
  assert.equal(noNet.settlements.length, 2);
  assert.equal(noNet.data.network, null);
});

test("actions: handler success path via executeAction, and failure without a route", async (t) => {
  stubPaidGet();
  t.after(() => __setPaidGetForTests(null));

  const agent = new SolanaAgentKit(
    new KeypairWallet(Keypair.generate(), "https://api.mainnet-beta.solana.com"),
    "https://api.mainnet-beta.solana.com",
    {},
  ).use(blockchainIQPlugin);
  const action = agent.actions.find((a) => a.name === "BLOCKCHAINIQ_MARKET_BRIEF");
  const ok = await executeAction(action, agent, {});
  assert.equal(ok.success, true);
  assert.match(ok.text, /Market brief as of/);

  // With no stub and no payment route configured, the handler fails cleanly
  // instead of throwing. Scrub the payment env vars first so this test can
  // never spend, even if the shell happens to carry a key.
  __setPaidGetForTests(null);
  for (const k of ["SOLANA_PRIVATE_KEY", "BLOCKCHAINIQ_PRIVATE_KEY", "AGENT_PRIVATE_KEY", "BLOCKCHAINIQ_SIGNER"]) {
    delete process.env[k];
  }
  const bad = await executeAction(action, agent, {});
  assert.equal(bad.success, false);
  assert.match(bad.text, /No payment route configured/);
});
