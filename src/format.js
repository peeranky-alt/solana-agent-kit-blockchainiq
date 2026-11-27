// Pure formatters for Blockchain IQ responses, and the pre-trade verdict.
// Nothing here touches the network or a wallet, so it is fully unit-testable
// against the catalog's own example responses (see test/fixtures/).

const fmtPct = (v) => (v == null ? "n/a" : `${v > 0 ? "+" : ""}${v}%`);

/** "Market brief as of ...: BTC $82,655 (24h +0.21%, 7d -4.1%, 30d -8.7%); ..." */
export function formatBrief(data) {
  const coins = (data?.coins ?? [])
    .map(
      (c) =>
        `${String(c.symbol ?? "").toUpperCase()} $${c.price} ` +
        `(24h ${fmtPct(c.change24h)}, 7d ${fmtPct(c.change7d)}, 30d ${fmtPct(c.change30d)})`,
    )
    .join("; ");
  const flags = (data?.flags ?? []).join(" | ") || "none";
  return `Market brief as of ${data?.asOf ?? "unknown"}: ${coins || "no coins"}. Risk flags: ${flags}.`;
}

/** "Next 7 days: 2026-10-14 08:30 ET Consumer Price Index (CPI) (importance 3); ..." */
export function formatEventRisk(data, days = 7, minImportance = 1) {
  const list = (data?.events ?? []).map(
    (e) => `${e.date}${e.time ? ` ${e.time} ET` : ""} ${e.title} (importance ${e.importance})`,
  );
  if (!list.length) return `No events of importance ${minImportance}+ in the next ${days} days.`;
  return `Next ${days} days (${data?.highImportance ?? list.length} high-importance): ${list.join("; ")}.`;
}

/** "Solana network: Transactions per week 4,612,338 (was 4,781,414, -3.54% WoW); ..." */
export function formatNetwork(data) {
  const metrics = (data?.metrics ?? [])
    .map(
      (m) =>
        `${m.title} ${Number(m.latest?.v ?? 0).toLocaleString("en-US")} ` +
        `(was ${Number(m.prior?.v ?? 0).toLocaleString("en-US")}, ${fmtPct(m.change7dPct)} WoW)`,
    )
    .join("; ");
  const reads = Object.values(data?.analystReads ?? {}).join(" ");
  return `${data?.title ?? "Network"} as of ${data?.refreshedAt ?? "unknown"}: ${metrics || "no metrics"}.` +
    (reads ? ` Analyst: ${reads}` : "");
}

/** "Bitcoin (BTC) — <lede>. Full piece: <url>" */
export function formatResearch(data) {
  return `${data?.title ?? "Research"} — ${data?.lede ?? ""} Full piece: ${data?.url ?? ""}`.trim();
}

/**
 * Combine a market brief, event risk and (optionally) Solana network health
 * into a pre-trade verdict for a Solana agent about to act.
 *
 *   WAIT    — a high-importance event lands in the next 48h.
 *   CAUTION — a risk flag is set, a major coin is down 5%+ in 24h, or Solana
 *             weekly transactions fell 10%+ week over week.
 *   GO      — none of the above.
 *
 * Returns { verdict, reasons[], costsUsd } and never executes a trade.
 */
export function preTradeVerdict({ brief, eventRisk, network, now = new Date() } = {}) {
  const reasons = [];
  let verdict = "GO";

  const in48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const upcoming = [
    ...(brief?.events ?? []),
    ...(eventRisk?.events ?? []),
  ].filter((e) => e.importance === 3);
  const imminent = upcoming.filter((e) => {
    if (!e.date) return false;
    const when = new Date(`${e.date}T${e.time ?? "00:00"}:00-04:00`);
    return when <= in48h && when >= now;
  });
  if (imminent.length) {
    verdict = "WAIT";
    reasons.push(
      `${imminent.length} high-importance event(s) in the next 48h: ` +
      imminent.map((e) => `${e.title} (${e.date}${e.time ? ` ${e.time} ET` : ""})`).join("; "),
    );
  }

  const flags = brief?.flags ?? [];
  if (flags.length) {
    if (verdict === "GO") verdict = "CAUTION";
    reasons.push(`Market brief flags: ${flags.join(" | ")}`);
  }
  const down = (brief?.coins ?? []).filter((c) => (c.change24h ?? 0) <= -5);
  if (down.length) {
    if (verdict === "GO") verdict = "CAUTION";
    reasons.push(
      `Down 5%+ in 24h: ${down.map((c) => `${String(c.symbol).toUpperCase()} ${fmtPct(c.change24h)}`).join(", ")}`,
    );
  }
  const txMetric = (network?.metrics ?? []).find((m) =>
    /transaction/i.test(m.title ?? ""),
  );
  if (txMetric && (txMetric.change7dPct ?? 0) <= -10) {
    if (verdict === "GO") verdict = "CAUTION";
    reasons.push(`Solana weekly transactions down ${fmtPct(txMetric.change7dPct)} week over week.`);
  }

  if (verdict === "GO") reasons.push("No high-importance event in 48h, no brief flags, no major 24h drop.");
  // Integer cents, so 0.01 + 0.05 is exactly 0.06 (float addition is not).
  return { verdict, reasons, costsUsd: (1 + 5 + (network ? 3 : 0)) / 100 };
}
