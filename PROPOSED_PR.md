# Proposed PR: feat: complete tracker pipeline with dedup, fee normalization, and batch writes

## Summary
- Extracts shared types into `src/types.ts` and wires fee normalization (`normalizeFees`) as a post-extraction step so Claude never handles math
- Adds `getSeenOrderIds()` + `appendTransactionBatch()` to `src/sheets.ts` — one Sheets read for dedup (cache-aside), one Sheets write for all rows per run
- Introduces `src/types.ts` as the single source of truth for `ResellTransaction`, `PnlSummary`, `RawEmail`, and `FeeTable`

## Files Changed

| File | Status | What it introduces |
|------|--------|-------------------|
| `src/types.ts` | New | `ResellTransaction`, `PnlSummary`, `RawEmail`, `FeeCalculator`, `FeeTable` shared interfaces |
| `src/config.ts` | Modified | Adds `FEE_RATES: FeeTable` — per-platform fee calculator functions; `RESELL_SENDERS` extracted as named constant |
| `src/extractor.ts` | Modified | Removes inline `ResellTransaction` definition (now imported from types.ts); adds `normalizeFees()` post-extraction step |
| `src/sheets.ts` | Modified | Adds `getSeenOrderIds(): Promise<Set<string>>` for cache-aside dedup; adds `appendTransactionBatch()` for batched row writes |
| `src/tracker.ts` | Modified | Calls `getSeenOrderIds()` once before loop; collects new transactions; calls `appendTransactionBatch()` after loop; extracts `fetchSaleEmails()` and `extractText()` as named functions |
| `src/report.ts` | Modified | Extracts `buildReportHtml()` as a pure function (testable without API calls) |
| `src/auth.ts` | Modified | Adds `getAuthUrl()` and `exchangeCodeForToken()` to complete the OAuth setup flow as callable functions |

## Testing Checklist

- [ ] Run `npm run setup` — confirm OAuth flow prints a URL, opens browser, and saves token.json
- [ ] Place a sample Grailed sale email in Gmail inbox without the `resell-tracked` label and run `npm run tracker` — confirm the row appears in the sheet with correct fees
- [ ] Run `npm run tracker` a second time with the same email — confirm no duplicate row is added
- [ ] Manually add a row with the same Order # to the sheet, then run — confirm dedup catches it
- [ ] Delete `purchasePrice` from a test email body — confirm the sheet row has a blank Purchase Price and blank Net Profit (not zero)
- [ ] Run `npm run report` — confirm a P&L email arrives in captain's inbox with correct totals
- [ ] Change a fee rate in `config.ts` — confirm subsequent rows use the new rate without touching extractor.ts or the Claude prompt
- [ ] Trigger more than 10 new emails in one run — confirm all are written in a single `batchUpdate` call (check Sheets API quota dashboard)

## Notes for Captain

1. **eBay integration** — `ebay.com` is in `RESELL_SENDERS` but the email format has not been tested against Claude extraction yet. Flag any eBay rows in the sheet that look wrong.
2. **Purchase price workflow** — For Grailed sales (where cost is not in the email), `purchasePrice` will be blank. The captain should fill this in the sheet to get accurate P&L. A future enhancement could parse purchase confirmation emails separately.
3. **`newer_than:1d` filter** — Any sale emails that arrived before the first run will be missed. To backfill, temporarily change the filter to `newer_than:30d` and run once.
4. **Fee rate maintenance** — When StockX or Grailed change their fees, update the corresponding function in `src/config.ts` and commit. Old rows are unaffected (append-only). The captain should decide whether to add a `FEE_VERSION` column for auditability.
5. **PM2 vs cron** — The current `index.ts` uses node-cron (in-process). For a server deployment, consider switching to system cron (`crontab`) calling `npm run tracker` directly so the process doesn't stay resident.
