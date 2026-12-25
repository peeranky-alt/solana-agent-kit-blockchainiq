// No-spend verification of the paid path. Fetches the $0.01 /brief endpoint
// and reports the 402 it returns — which rails are offered, which option
// this environment would pay, and the route/cap in force — without signing
// or paying anything. Then fetches the free /sample resource end to end.
//
//   node examples/dry-run.js
//   SOLANA_PRIVATE_KEY=... node examples/dry-run.js   (also shows the route)
import { dryRunPaidGet, resolveConfig, BASE_URL } from "../src/index.js";

const config = resolveConfig();
console.log("route:", config.route, "| spend cap per call: $", config.maxUsd);

const dry = await dryRunPaidGet("/brief");
console.log(JSON.stringify(dry, null, 2));
if (dry.paid && !dry.wouldPay) {
  console.log("NOTE: nothing payable under the cap on this route — check the cap or the route.");
}

const sample = await fetch(`${BASE_URL}/sample`);
console.log("GET /sample status:", sample.status);
const body = await sample.json().catch(() => null);
if (sample.ok && body?.data) {
  console.log("sample:", JSON.stringify(body.data, null, 2).slice(0, 500));
} else {
  console.log("sample: free /sample unavailable right now (upstream status above); the 402 check above is the paid-path verification.");
}
console.log("Dry run complete. Nothing was paid.");
