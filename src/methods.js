// Method functions: plain async functions any agent can call, with or
// without the Solana Agent Kit. Each one buys exactly one Blockchain IQ
// resource (costs in COSTS) and returns { text, data, settlement, costUsd,
// explorerUrl }. Nothing here executes a trade.
import { paidGet, explorerLink } from "./pay.js";
import {
  formatBrief,
  formatEventRisk,
  formatNetwork,
  formatResearch,
  preTradeVerdict,
} from "./format.js";

export const COSTS = {
  brief: 0.01,
  eventRisk: 0.05,
  network: 0.03,
  research: 0.05,
};

/** Market brief: BTC, ETH, SOL, XRP prices and moves, events in the next 48h, risk flags. $0.01. */
export async function getMarketBrief(opts = {}) {
  const { data, settlement } = await paidGet("/brief", opts);
  return {
    text: formatBrief(data),
    data,
    settlement,
    costUsd: COSTS.brief,
    explorerUrl: explorerLink(settlement),
  };
}

/** Event risk: market-moving events for the next `days` days. $0.05. */
export async function getEventRisk({ days = 7, minImportance = 1 } = {}, opts = {}) {
  const { data, settlement } = await paidGet(
    `/event-risk?days=${days}&minImportance=${minImportance}`,
    opts,
  );
  return {
    text: formatEventRisk(data, days, minImportance),
    data,
    settlement,
    costUsd: COSTS.eventRisk,
    explorerUrl: explorerLink(settlement),
  };
}

/** Solana network activity: transactions, active addresses, analyst reads. $0.03. */
export async function getSolanaNetwork(opts = {}) {
  const { data, settlement } = await paidGet("/network/sol", opts);
  return {
    text: formatNetwork(data),
    data,
    settlement,
    costUsd: COSTS.network,
    explorerUrl: explorerLink(settlement),
  };
}

/** Coin research brief: the full Blockchain IQ research piece for one coin. $0.05. */
export async function getCoinResearch(coin, opts = {}) {
  const slug = encodeURIComponent(String(coin ?? "").trim().toLowerCase());
  if (!slug) throw new Error("coin is required (e.g. 'sol', 'btc', 'eth', 'xrp').");
  const { data, settlement } = await paidGet(`/research/${slug}`, opts);
  return {
    text: formatResearch(data),
    data,
    settlement,
    costUsd: COSTS.research,
    explorerUrl: explorerLink(settlement),
  };
}

/**
 * Pre-trade check: buys the brief ($0.01) + event risk ($0.05) and, unless
 * includeNetwork is false, Solana network health ($0.03), then returns a
 * GO / CAUTION / WAIT verdict with reasons. It advises; it never trades.
 */
export async function preTradeCheck({ includeNetwork = true } = {}, opts = {}) {
  const [brief, risk, net] = await Promise.all([
    getMarketBrief(opts),
    getEventRisk({ days: 7, minImportance: 1 }, opts),
    includeNetwork ? getSolanaNetwork(opts) : Promise.resolve(null),
  ]);
  const verdict = preTradeVerdict({
    brief: brief.data,
    eventRisk: risk.data,
    network: net?.data ?? null,
  });
  const settlements = [brief.settlement, risk.settlement, net?.settlement].filter(Boolean);
  return {
    verdict: verdict.verdict,
    reasons: verdict.reasons,
    text:
      `Pre-trade check: ${verdict.verdict}. ${verdict.reasons.join(" ")} ` +
      `Data cost $${verdict.costsUsd.toFixed(2)}. ${brief.text} ${risk.text}` +
      (net ? ` ${net.text}` : ""),
    costUsd: verdict.costsUsd,
    data: { brief: brief.data, eventRisk: risk.data, network: net?.data ?? null },
    settlements,
    explorerUrls: [brief.explorerUrl, risk.explorerUrl, net?.explorerUrl].filter(Boolean),
  };
}
