import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  formatBrief,
  formatEventRisk,
  formatNetwork,
  formatResearch,
  preTradeVerdict,
} from "../src/format.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const load = (name) => JSON.parse(readFileSync(join(fixtures, name), "utf8"));
const brief = load("brief-example.json");
const eventRisk = load("event-risk-example.json");
const network = load("network-example.json");
const research = load("research-example.json");

test("formatBrief: catalog example", () => {
  const text = formatBrief(brief.data);
  assert.match(text, /Market brief as of 2026-10-10T07:10:24\.000Z/);
  assert.match(text, /BTC \$82655 \(24h \+0\.21%, 7d -4\.1%, 30d -8\.7%\)/);
  assert.match(text, /Producer Price Index \(PPI\)/);
});

test("formatEventRisk: catalog example", () => {
  const text = formatEventRisk(eventRisk.data, 7, 1);
  assert.match(text, /Next 7 days \(1 high-importance\)/);
  assert.match(text, /2026-10-14 08:30 ET Consumer Price Index \(CPI\) \(importance 3\)/);
  assert.equal(
    formatEventRisk({ events: [], highImportance: 0 }, 7, 3),
    "No events of importance 3+ in the next 7 days.",
  );
});

test("formatNetwork: catalog example", () => {
  const text = formatNetwork(network.data);
  assert.match(text, /Bitcoin network as of/);
  assert.match(text, /Transactions per week 4,612,338 \(was 4,781,414, -3\.54% WoW\)/);
  assert.match(text, /Analyst:/);
});

test("formatResearch: catalog example", () => {
  const text = formatResearch(research.data);
  assert.match(text, /Bitcoin \(BTC\)/);
  assert.match(text, /https:\/\/www\.blockchainiq\.co\/research\/btc/);
});

test("preTradeVerdict: WAIT when a high-importance event is inside 48h", () => {
  // Brief asOf is 2026-10-10T07:10Z; the PPI event is 2026-10-10 08:30 ET.
  const verdict = preTradeVerdict({
    brief: brief.data,
    eventRisk: eventRisk.data,
    network: null,
    now: new Date("2026-10-10T07:10:24.000Z"),
  });
  assert.equal(verdict.verdict, "WAIT");
  assert.match(verdict.reasons.join(" "), /Producer Price Index/);
  assert.equal(verdict.costsUsd, 0.06);
});

test("preTradeVerdict: CAUTION on a flag or a 5%+ 24h drop", () => {
  const flagged = preTradeVerdict({
    brief: { ...brief.data, events: [], flags: ["Something moved"] },
    eventRisk: { events: [] },
    network: null,
    now: new Date("2026-10-20T00:00:00.000Z"),
  });
  assert.equal(flagged.verdict, "CAUTION");
  assert.match(flagged.reasons.join(" "), /Something moved/);

  const dumped = preTradeVerdict({
    brief: {
      asOf: "2026-10-20T00:00:00.000Z",
      coins: [{ symbol: "sol", price: 100, change24h: -6.2, change7d: 0, change30d: 0 }],
      events: [],
      flags: [],
    },
    eventRisk: { events: [] },
    network: null,
    now: new Date("2026-10-20T00:00:00.000Z"),
  });
  assert.equal(dumped.verdict, "CAUTION");
  assert.match(dumped.reasons.join(" "), /SOL -6\.2%/);
});

test("preTradeVerdict: GO on a clean board", () => {
  const verdict = preTradeVerdict({
    brief: {
      asOf: "2026-10-20T00:00:00.000Z",
      coins: [{ symbol: "sol", price: 100, change24h: 1.5, change7d: 2, change30d: 3 }],
      events: [],
      flags: [],
    },
    eventRisk: { events: [] },
    network: { metrics: [{ title: "Transactions per week", latest: { v: 100 }, prior: { v: 100 }, change7dPct: 0 }] },
    now: new Date("2026-10-20T00:00:00.000Z"),
  });
  assert.equal(verdict.verdict, "GO");
  assert.equal(verdict.costsUsd, 0.09);
});
