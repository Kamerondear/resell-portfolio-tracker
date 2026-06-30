# Resell Portfolio Tracker — Code Map

Function signatures, types, and interfaces for every source file. No implementation bodies — intent is described in JSDoc only.

---

## `src/config.ts`

```
// ENV VARS READ BY THIS FILE:
// GOOGLE_CLIENT_ID        — OAuth2 client ID from Google Cloud Console
// GOOGLE_CLIENT_SECRET    — OAuth2 client secret
// GOOGLE_REDIRECT_URI     — OAuth2 callback URL (default: http://localhost:3000/oauth/callback)
// GOOGLE_SHEET_ID         — Target spreadsheet ID from the Google Sheets URL
// ANTHROPIC_API_KEY       — Anthropic API key for Claude extraction
// YOUR_EMAIL              — Destination email for weekly report (default: kamerondear@gmail.com)
```

```typescript
import type { FeeTable } from "./types.js";

/**
 * Platform fee calculators — pure functions keyed by platform name.
 * Update these functions (not the Claude prompt) when platforms change their fee structures.
 * Each function accepts the gross sale price and returns the total fee in dollars.
 */
export const FEE_RATES: FeeTable;

/**
 * Gmail sender domains used to build the inbox query filter.
 * Add new platforms here — no other changes needed.
 */
export const RESELL_SENDERS: string[];

/**
 * Validated, typed configuration object assembled from environment variables.
 * Throws at startup if required env vars are missing.
 */
export const config: {
  google: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    scopes: string[];
  };
  anthropic: {
    apiKey: string;
  };
  yourEmail: string;
  sheetId: string;
  resellSenders: string[];
  feeRates: FeeTable;
};
```

---

## `src/auth.ts`

```
// ENV VARS READ BY THIS FILE: none (reads from config.ts)
// SIDE EFFECTS: reads/writes token.json in process.cwd()
```

```typescript
import { OAuth2Client } from "google-auth-library";

/**
 * Creates a new Google OAuth2 client configured with credentials from config.
 * Does not load a token — call loadSavedToken() after.
 *
 * @returns A fresh OAuth2Client instance with client ID/secret set
 */
export function createOAuthClient(): OAuth2Client {}

/**
 * Attempts to load a previously saved OAuth2 token from disk (token.json).
 * Sets credentials on the client if found and returns true.
 * Returns false if the file does not exist or is unparseable.
 *
 * @param auth - The OAuth2Client to populate with saved credentials
 * @returns true if token was loaded successfully, false otherwise
 */
export async function loadSavedToken(auth: OAuth2Client): Promise<boolean> {}

/**
 * Persists the current OAuth2 client credentials to disk (token.json).
 * Called after the initial OAuth flow completes.
 *
 * @param auth - The OAuth2Client with credentials to persist
 */
export async function saveToken(auth: OAuth2Client): Promise<void> {}

/**
 * Generates the Google OAuth2 authorization URL for the initial setup flow.
 * Prints the URL to stdout for the captain to visit.
 *
 * @param auth - The OAuth2Client to generate the URL for
 * @returns The authorization URL string
 */
export function getAuthUrl(auth: OAuth2Client): string {}

/**
 * Exchanges an authorization code (from the OAuth callback) for credentials
 * and saves the token to disk.
 *
 * @param auth - The OAuth2Client to exchange the code with
 * @param code - The authorization code from the OAuth2 redirect
 */
export async function exchangeCodeForToken(auth: OAuth2Client, code: string): Promise<void> {}
```

---

## `src/extractor.ts`

```
// ENV VARS READ BY THIS FILE: none (reads ANTHROPIC_API_KEY via config.ts)
```

```typescript
import type { ResellTransaction } from "./types.js";

/**
 * Canonical transaction shape returned by Claude extraction.
 * Fields map directly to Google Sheet columns.
 */
export interface ResellTransaction {
  platform: "Grailed" | "StockX" | "GOAT" | "Depop" | "Other";
  type: "sale" | "purchase" | "bid" | "offer";
  item: string;
  brand: string;
  size: string | null;
  salePrice: number | null;
  purchasePrice: number | null;   // null if not present in email
  fees: number | null;            // will be overwritten by normalizeFees()
  netProfit: number | null;       // will be overwritten after fee normalization
  date: string;                   // ISO 8601 YYYY-MM-DD
  orderNumber: string | null;     // dedup key — null if Claude cannot find it
  buyer: string | null;
}

/**
 * Sends an email's subject + body to Claude claude-sonnet-4-6 and extracts a structured
 * ResellTransaction. Returns null if the email is not a resell sale confirmation.
 *
 * Strategy: prompt instructs Claude to return JSON matching ResellTransaction or
 * the literal string "null". Parses the first JSON object found in the response.
 *
 * @param subject - Email subject line
 * @param body - Plain text email body (truncated to 2000 chars)
 * @returns Extracted transaction or null if not a resell email
 */
export async function extractTransaction(
  subject: string,
  body: string
): Promise<ResellTransaction | null> {}

/**
 * Overrides the fees and netProfit fields on a transaction using the config-driven
 * fee table. Called after extractTransaction so fee math never goes through Claude.
 *
 * @param tx - Transaction with raw salePrice from extraction
 * @returns New transaction object with fees and netProfit recalculated
 */
export function normalizeFees(tx: ResellTransaction): ResellTransaction {}
```

---

## `src/sheets.ts`

```
// ENV VARS READ BY THIS FILE: none (reads GOOGLE_SHEET_ID via config.ts)
```

```typescript
import { OAuth2Client } from "google-auth-library";
import type { ResellTransaction, PnlSummary } from "./types.js";

/** Name of the target sheet tab */
export const SHEET_NAME = "Transactions";

/** Ordered column headers — order must match appendTransaction row array */
export const HEADERS: string[];

/**
 * Ensures the Transactions sheet tab exists with the correct headers.
 * If the tab does not exist, creates it and writes the header row.
 * Idempotent — safe to call on every run.
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 */
export async function ensureSheet(auth: OAuth2Client): Promise<void> {}

/**
 * Appends a single transaction as a new row to the Transactions sheet.
 * Uses values.append (not batchUpdate) — see tracker.ts for batched variant.
 * Does NOT check for duplicates — caller must dedup before calling.
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 * @param tx - Normalized transaction to write
 */
export async function appendTransaction(
  auth: OAuth2Client,
  tx: ResellTransaction
): Promise<void> {}

/**
 * Batched variant of appendTransaction — writes multiple rows in a single
 * batchUpdate call to avoid Sheets API rate limits (100 req / 100s).
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 * @param transactions - Array of normalized transactions to write
 */
export async function appendTransactionBatch(
  auth: OAuth2Client,
  transactions: ResellTransaction[]
): Promise<void> {}

/**
 * Reads all rows from the Transactions sheet and computes aggregate P&L figures.
 * Filters to rows where Type === "sale". Skips rows with null Net Profit.
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 * @returns Aggregate P&L summary across all logged sales
 */
export async function getPnlSummary(auth: OAuth2Client): Promise<PnlSummary> {}

/**
 * Reads all Order # values (column K) from the Transactions sheet and returns
 * them as a Set for O(1) dedup lookups. Called once per runTracker() invocation
 * (cache-aside pattern — avoids per-transaction reads).
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 * @returns Set of all order numbers already in the sheet
 */
export async function getSeenOrderIds(auth: OAuth2Client): Promise<Set<string>> {}
```

---

## `src/tracker.ts`

```
// ENV VARS READ BY THIS FILE: none (reads via config.ts)
// SIDE EFFECTS: writes rows to Google Sheet; applies Gmail label; logs to stdout
```

```typescript
import { gmail_v1 } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import type { RawEmail } from "./types.js";

/**
 * Main orchestration function. Runs the full tracker pipeline:
 * 1. Authenticate with Google
 * 2. Ensure Transactions sheet exists
 * 3. Load seen order IDs into cache (cache-aside pattern)
 * 4. Query Gmail for untracked resell emails
 * 5. For each email: extract → normalize fees → dedup check → append → label
 * 6. Batch-write all new rows in a single Sheets API call
 *
 * Called by node-cron daily at 10am.
 */
export async function runTracker(): Promise<void> {}

/**
 * Queries Gmail for untracked resell emails from configured sender domains.
 * Uses the query: from:(domain1 OR domain2 ...) newer_than:1d -label:resell-tracked
 * Fetches full message content for each result.
 *
 * @param gmail - Authenticated Gmail API client
 * @returns Array of raw email objects with id, subject, and decoded body
 */
async function fetchSaleEmails(gmail: gmail_v1.Gmail): Promise<RawEmail[]> {}

/**
 * Applies the "resell-tracked" Gmail label to a message so it is skipped
 * on future runs. Creates the label if it does not yet exist.
 * The label is hidden from the inbox (messageListVisibility: "hide").
 *
 * @param gmail - Authenticated Gmail API client
 * @param msgId - Gmail message ID to label
 */
async function labelTracked(gmail: gmail_v1.Gmail, msgId: string): Promise<void> {}

/**
 * Recursively extracts plain-text content from a Gmail message payload.
 * Prefers text/plain parts; falls back to recursive part traversal.
 *
 * @param payload - Gmail message payload object
 * @returns Decoded plain-text string, or empty string if none found
 */
function extractText(payload: gmail_v1.Schema$MessagePart | undefined): string {}
```

---

## `src/report.ts`

```
// ENV VARS READ BY THIS FILE: none (reads via config.ts)
// SIDE EFFECTS: sends email via Gmail API; logs to stdout
```

```typescript
/**
 * Fetches the current P&L summary from Google Sheets and sends a formatted
 * HTML email report to the captain's email address.
 *
 * Email format: revenue, cost basis, platform fees, net profit, transaction count.
 * Net profit is colored green (positive) or red (negative).
 * Subject: "Resell Report — $X.XX net this week"
 *
 * Called by node-cron every Sunday at 9am.
 */
export async function sendWeeklyReport(): Promise<void> {}

/**
 * Builds the HTML string for the weekly report email.
 * Pure function — no API calls, no side effects.
 *
 * @param pnl - Aggregate P&L figures from getPnlSummary()
 * @param date - Display date string for the report header
 * @returns HTML string ready to be base64url-encoded and sent
 */
function buildReportHtml(pnl: PnlSummary, date: string): string {}
```

---

## `src/index.ts`

```
// ENV VARS READ BY THIS FILE: none (reads via config.ts)
// SIDE EFFECTS: starts two node-cron schedules; logs startup message
```

```typescript
/**
 * Application entry point. Registers two cron jobs and keeps the process alive:
 * - Every 15 minutes: runTracker() (development cadence; change to daily in prod)
 * - Every Sunday at 9am: sendWeeklyReport()
 *
 * Run with: npm start (or pm2 start dist/index.js)
 */
```

---

## `src/types.ts` (proposed — extract shared types from extractor.ts)

```typescript
/**
 * Canonical transaction shape — shared between extractor, sheets, and report modules.
 */
export interface ResellTransaction {
  platform: "Grailed" | "StockX" | "GOAT" | "Depop" | "Other";
  type: "sale" | "purchase" | "bid" | "offer";
  item: string;
  brand: string;
  size: string | null;
  salePrice: number | null;
  purchasePrice: number | null;
  fees: number | null;
  netProfit: number | null;
  date: string;
  orderNumber: string | null;
  buyer: string | null;
}

/** Aggregate P&L figures returned by getPnlSummary */
export interface PnlSummary {
  totalSales: number;
  totalCost: number;
  totalFees: number;
  netProfit: number;
  transactions: number;
}

/** Raw email data fetched from Gmail before extraction */
export interface RawEmail {
  id: string;           // Gmail message ID
  subject: string;
  body: string;         // decoded plain text, truncated to 2000 chars
}

/** Fee calculator function — accepts sale price, returns fee in dollars */
export type FeeCalculator = (salePrice: number) => number;

/** Fee table keyed by platform name */
export type FeeTable = Record<ResellTransaction["platform"], FeeCalculator>;
```

---

## Dependency Graph

```
src/index.ts
  └── src/tracker.ts
        ├── src/auth.ts
        ├── src/extractor.ts   ── Anthropic SDK
        ├── src/sheets.ts      ── googleapis
        └── src/config.ts
  └── src/report.ts
        ├── src/auth.ts
        ├── src/sheets.ts
        └── src/config.ts

src/auth.ts
  └── src/config.ts

src/extractor.ts
  └── src/config.ts
  └── src/types.ts

src/sheets.ts
  └── src/config.ts
  └── src/types.ts

src/config.ts
  (no internal imports — reads from process.env)

src/types.ts
  (no internal imports — type definitions only)
```
