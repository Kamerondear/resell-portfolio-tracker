# Resell Portfolio Tracker — System Design

A personal automation that ingests resale transaction confirmation emails from Grailed, StockX, eBay, and Depop, extracts structured data via Claude, normalizes platform fees from a config table, appends rows to a Google Sheet, and sends a weekly P&L report email.

---

## What is it?

A Node.js cron process (no web server) that runs on a schedule:
- **Daily** — polls Gmail for new sale confirmation emails, extracts transactions, deduplicates, and appends to Google Sheets
- **Weekly (Sunday 9am)** — reads the sheet, computes P&L, sends a summary email to the captain

The entire database is a single Google Sheet. No external DB, no message queue.

---

## Requirements

### Functional
- Parse sale confirmation emails from Grailed, StockX, eBay, and Depop
- Extract structured transaction data (item, brand, size, sale price, order number, buyer) via Claude
- Normalize fees per platform using a config-driven fee table (not Claude)
- Append transactions to a Google Sheet in append-only fashion
- Prevent duplicate rows using Order ID deduplication
- Send a weekly HTML P&L report email via Gmail API

### Non-functional
- **Idempotent** — processing the same email twice must never create a duplicate row
- **Auditable** — fee rate history is stored in config, rows are never mutated
- **Low cost** — one Claude call per email; fee math stays in code, not in the prompt
- **Resilient** — Claude extraction failures are logged and labeled; the run continues
- P&L report must compute in under 2 seconds across up to 1,000 rows

### Out of scope (v1)
- Real-time inventory tracking or purchase email parsing
- Purchase price auto-discovery (captain fills in manually if missing)
- Multi-currency support
- Web UI or dashboard
- eBay integration (sender in config, but email format not yet tested)

---

## Data Flow

```mermaid
flowchart TD
    A[Gmail Inbox] -->|newer_than:1d resell senders| B[fetchSaleEmails]
    B -->|raw subject + body| C[extractTransaction\nClaude claude-sonnet-4-6]
    C -->|ResellTransaction JSON or null| D{Valid transaction?}
    D -->|null / not a sale| E[Skip]
    D -->|transaction| F[Dedup Check\ncache-aside pattern]
    F -->|already seen orderId| E
    F -->|new| G[appendTransaction\nbatchUpdate]
    G --> H[(Google Sheets\nTransactions tab)]
    G --> I[labelTracked Gmail API\nadd resell-tracked label]

    H -->|Sunday 9am cron| J[getPnlSummary]
    J -->|aggregated numbers| K[sendWeeklyReport\nGmail API send]
    K --> L[Captain Inbox]

    style C fill:#f5a623,color:#000
    style H fill:#0f9d58,color:#fff
```

---

## Data Model

### TypeScript interfaces

```typescript
/** Canonical transaction shape returned by Claude extraction */
interface ResellTransaction {
  platform: "Grailed" | "StockX" | "GOAT" | "Depop" | "Other";
  type: "sale" | "purchase" | "bid" | "offer";
  item: string;
  brand: string;
  size: string | null;
  salePrice: number | null;
  purchasePrice: number | null;  // null if not present in email
  fees: number | null;           // platform fee + payment processing
  netProfit: number | null;      // salePrice - purchasePrice - fees; null if cost unknown
  date: string;                  // ISO 8601 YYYY-MM-DD
  orderNumber: string | null;    // dedup key
  buyer: string | null;
}

/** In-memory P&L aggregate returned by getPnlSummary */
interface PnlSummary {
  totalSales: number;
  totalCost: number;
  totalFees: number;
  netProfit: number;
  transactions: number;
}

/** Platform fee calculator function type */
type FeeCalculator = (salePrice: number) => number;

/** Fee table shape in config */
interface FeeTable {
  Grailed: FeeCalculator;
  StockX: FeeCalculator;
  Depop: FeeCalculator;
  eBay: FeeCalculator;
  GOAT: FeeCalculator;
  Other: FeeCalculator;
}
```

### Google Sheet columns (Transactions tab)

| Column | Letter | Type | Notes |
|--------|--------|------|-------|
| Date | A | Date string | Sale completion date (ISO 8601) |
| Platform | B | string | Grailed / StockX / Depop / eBay / GOAT |
| Type | C | string | "sale" — used to filter in P&L |
| Item | D | string | Full item name from email |
| Brand | E | string | Extracted brand |
| Size | F | string | Size label or empty |
| Sale Price | G | number | What buyer paid |
| Purchase Price | H | number | Cost basis (null if unknown) |
| Fees | I | number | Platform + payment processing fee |
| Net Profit | J | number | G - H - I (null if H is null) |
| Order # | K | string | Platform order ID — dedup key |
| Buyer | L | string | Buyer username (optional) |

### Fee table (config, not in sheet)

| Platform | Fee Structure | v1 Rate |
|----------|--------------|---------|
| Grailed | 9% + 2.9% PayPal | ~11.9% |
| StockX | 8–9.5% seller fee + $5 processing | ~9% flat v1 |
| Depop | 10% flat | 10% |
| eBay | 13.25% up to $7,500 | 13.25% |
| GOAT | 9.5% + $5 + shipping | ~15% |
| Other | 0% (manual) | 0% |

> Fee rates live in `src/config.ts` as pure functions. Update the function, not the prompt, when platforms change rates.

---

## API / Integration Surface

### Gmail query (inbound polling)
```
from:(grailed.com OR stockx.com OR goat.com OR unds.com OR depop.com)
newer_than:1d
-label:resell-tracked
maxResults: 30
```

### Claude extraction prompt schema
```typescript
// Prompt asks Claude to return this JSON or the literal string "null"
interface ClaudeExtractionOutput {
  platform: string;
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
```

### Google Sheets API calls
- `spreadsheets.get` — check if Transactions sheet exists
- `spreadsheets.batchUpdate` — create sheet or append rows (batched)
- `spreadsheets.values.get` — read all rows for P&L and dedup

### Gmail send (outbound report)
- `users.messages.send` with base64url-encoded HTML email
- Subject: `Resell Report — $X.XX net this week`

---

## High-Level Design

```mermaid
flowchart LR
    subgraph Process ["Node.js Process (PM2 or cron)"]
        direction TB
        CRON_D["node-cron\ndaily 10am\nrunTracker()"]
        CRON_W["node-cron\nSunday 9am\nsendWeeklyReport()"]

        subgraph Tracker
            FETCH["fetchSaleEmails()"]
            EXTRACT["extractTransaction()\nClaude"]
            DEDUP["isDuplicate()\ncache-aside: orderId Set"]
            APPEND["appendTransaction()\nbatchUpdate"]
            LABEL["labelTracked()\nGmail label"]
        end

        subgraph Report
            PNL["getPnlSummary()"]
            SEND["sendWeeklyReport()"]
        end

        CRON_D --> Tracker
        CRON_W --> Report
    end

    subgraph External
        GMAIL_R[("Gmail API\nread")]
        GMAIL_S[("Gmail API\nsend")]
        SHEETS[("Google Sheets API")]
        CLAUDE[("Anthropic API\nClaude claude-sonnet-4-6")]
    end

    FETCH --> GMAIL_R
    EXTRACT --> CLAUDE
    APPEND --> SHEETS
    LABEL --> GMAIL_R
    PNL --> SHEETS
    SEND --> GMAIL_S
```

---

## Detailed Design

### Deduplication — Cache-Aside Pattern
On each run of `runTracker()`:
1. Read all Order # values (column K) from the sheet into a `Set<string>` — one API call
2. Before appending any transaction, check `seenOrderIds.has(tx.orderNumber)`
3. Add the new order number to the set immediately after appending (local update, no re-read)

This is the **cache-aside pattern** (load into local cache on miss, use cache for subsequent checks within the same run). It reduces Sheets API calls from O(n transactions) to O(1) per run.

```typescript
// Pseudocode — see src/tracker.ts for implementation
const seenOrderIds = await getSeenOrderIds(auth); // one read
for (const email of emails) {
  const tx = await extractTransaction(email.subject, email.body);
  if (!tx?.orderNumber || seenOrderIds.has(tx.orderNumber)) continue;
  await appendTransaction(auth, tx);
  seenOrderIds.add(tx.orderNumber); // local cache update
  await labelTracked(gmail, email.id);
}
```

### Fee Calculation — Config-Driven, Not Claude
Claude extracts raw values only. Fee math runs in code after extraction:
```typescript
// Fee rates are pure functions in config.ts
const FEE_RATES: FeeTable = {
  Grailed: (price) => price * 0.119,
  StockX: (price) => price * 0.09 + 5,
  Depop: (price) => price * 0.10,
  eBay: (price) => price * 0.1325,
  GOAT: (price) => price * 0.095 + 5,
  Other: () => 0,
};
```
This keeps fee logic auditable, versionable in git, and changeable without modifying the Claude prompt.

### Append-Only Rows
Rows are never updated. If a sale price changes or Claude misextracts, the captain deletes the bad row manually and the corrected email will be re-processed (after removing the `resell-tracked` label). This keeps the audit trail clean.

### Batch Sheets Writes
`appendTransaction` uses `values.append` (single row per call currently). To avoid the 100 requests/100s rate limit, `runTracker` should batch all new rows into a single `batchUpdate` call. See Bottlenecks below.

### Missing Purchase Price
If `purchasePrice` is null (common on Grailed where cost is not in the sale email), `netProfit` is written as empty. Captain fills it in manually. The P&L summary skips null-profit rows for net calculation but still counts them in `transactions`.

---

## Known Bottlenecks & Trade-offs

| Decision | Reason | Trade-off |
|----------|---------|-----------|
| Google Sheets as DB | Zero infra, captain already uses it | No indexing; P&L scan is O(rows); slow at >10k rows |
| Append-only rows | Simple, auditable, no update logic needed | Sheet grows unbounded; manual cleanup required |
| Fee rates in config as functions | Auditable, git-versioned, updatable without prompt changes | Requires redeploy when platforms change rates |
| Claude for extraction | Handles all email format variations across platforms | Tokens cost money; needs fallback for API errors |
| Cache-aside for dedup | One Sheets read per run instead of per transaction | In-memory only — across-run dedup still requires sheet read |
| Gmail label `resell-tracked` | Prevents re-processing on next run | Label must not be manually removed; easy to accidentally reprocess |
| `newer_than:1d` Gmail filter | Limits scope per run | Sales older than 1 day when first deployed may be missed |

---

## Identify and Resolve Bottlenecks

- **Sheet scan becomes slow at >5k rows** — Add a monthly aggregation sheet: roll each calendar month into one summary row. P&L reads from the summary sheet, not raw transactions.

- **Fee rates change without notice** — Add a `FEE_VERSION` column to each row. When rates change, bump the version constant. A one-time migration script can recalculate fees for affected rows by version.

- **Claude extraction fails or returns garbage** — Label the email with `resell-extraction-failed` (separate Gmail label), skip it, log a warning. On the next run, skip already-labeled messages. Captain reviews the labeled folder periodically.

- **Sheets API rate limit hit (100 req / 100s)** — Replace per-row `values.append` calls with a single `batchUpdate` that writes all new rows in one request per run. Already noted in design; this is the next implementation step.

- **Google OAuth token expiry** — Refresh tokens are persisted to `token.json`. Add a pre-run check that proactively refreshes if the token is within 5 minutes of expiry.
