import "dotenv/config";
import type { FeeTable } from "./types.js";

/**
 * Reads a required environment variable and throws a descriptive error at
 * startup if it is missing or empty. TypeScript's ! non-null assertion is
 * compile-time only; it does not throw at runtime, so callers would receive
 * undefined silently. This function makes the failure loud and early.
 */
function requireEnv(name: string): string {
  const val = process.env[name];
  if (!val) {
    throw new Error(
      `Missing required environment variable: ${name}. ` +
      `Copy .env.example to .env and fill in all required values.`
    );
  }
  return val;
}

/**
 * Platform fee calculators — pure functions keyed by platform name.
 * Update these functions (not the Claude prompt) when platforms change their fee structures.
 * Each function accepts the gross sale price and returns the total fee in dollars.
 *
 * Rates (v1):
 *   Grailed — 9% seller fee + 2.9% payment processing = 11.9% flat
 *   StockX  — 9% flat (simplified for v1)
 *   Depop   — 10% flat
 *   eBay    — 13.25% flat (up to $7,500)
 *   GOAT    — 15% flat (includes shipping estimate)
 *   Other   — 0% (captain fills in manually)
 */
export const FEE_RATES: FeeTable = {
  Grailed: (price) => price * 0.119,
  StockX:  (price) => price * 0.09,
  Depop:   (price) => price * 0.10,
  eBay:    (price) => price * 0.1325,
  GOAT:    (price) => price * 0.15,
  Other:   ()      => 0,
};

/**
 * Gmail sender domains used to build the inbox query filter.
 * Add new platforms here — no other changes needed.
 */
export const RESELL_SENDERS: string[] = [
  "grailed.com",
  "stockx.com",
  "goat.com",
  "unds.com",
  "depop.com",
  "ebay.com",
];

/**
 * Validated, typed configuration object assembled from environment variables.
 * requireEnv() throws at process startup if any required variable is absent —
 * this surfaces misconfiguration immediately rather than causing cryptic API
 * errors deep in the call stack.
 */
export const config = {
  google: {
    clientId:     requireEnv("GOOGLE_CLIENT_ID"),
    clientSecret: requireEnv("GOOGLE_CLIENT_SECRET"),
    redirectUri:  process.env.GOOGLE_REDIRECT_URI ?? "http://localhost:3000/oauth/callback",
    scopes: [
      "https://www.googleapis.com/auth/gmail.modify", // read emails + apply labels
      "https://www.googleapis.com/auth/gmail.send",   // send weekly report
      "https://www.googleapis.com/auth/spreadsheets", // read/write sheet
    ],
  },
  anthropic: {
    apiKey: requireEnv("ANTHROPIC_API_KEY"),
  },
  yourEmail:     process.env.YOUR_EMAIL ?? "kamerondear@gmail.com",
  sheetId:       requireEnv("GOOGLE_SHEET_ID"),
  resellSenders: RESELL_SENDERS,
  feeRates:      FEE_RATES,
};
