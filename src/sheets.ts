import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import { config } from "./config.js";
import type { ResellTransaction, PnlSummary } from "./types.js";

/** Name of the target sheet tab */
export const SHEET_NAME = "Transactions";

/** Ordered column headers — order must match the row array built in appendTransaction */
export const HEADERS: string[] = [
  "Date",           // A — ISO 8601
  "Platform",       // B
  "Type",           // C — "sale" used to filter in P&L
  "Item",           // D
  "Brand",          // E
  "Size",           // F
  "Sale Price",     // G
  "Purchase Price", // H — blank if unknown (captain fills manually)
  "Fees",           // I
  "Net Profit",     // J — blank if Purchase Price is blank
  "Order #",        // K — dedup key
  "Buyer",          // L
];

/**
 * Ensures the Transactions sheet tab exists with the correct headers.
 * If the tab does not exist, creates it and writes the header row.
 * Idempotent — safe to call on every run.
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 */
export async function ensureSheet(auth: OAuth2Client): Promise<void> {
  const sheets = google.sheets({ version: "v4", auth });
  const meta = await sheets.spreadsheets.get({ spreadsheetId: config.sheetId });
  const exists = meta.data.sheets?.some(
    (s) => s.properties?.title === SHEET_NAME,
  );

  if (!exists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: config.sheetId,
      requestBody: {
        requests: [{ addSheet: { properties: { title: SHEET_NAME } } }],
      },
    });
    await sheets.spreadsheets.values.update({
      spreadsheetId: config.sheetId,
      range: `${SHEET_NAME}!A1`,
      valueInputOption: "RAW",
      requestBody: { values: [HEADERS] },
    });
    console.log(`Created sheet tab "${SHEET_NAME}" with headers.`);
  }
}

/**
 * Builds a sheet row array from a transaction in HEADERS column order.
 * Leaves fees and netProfit blank when null so Sheets shows an empty cell
 * rather than a 0 (prevents captain from thinking cost or profit is zero).
 */
function txToRow(tx: ResellTransaction): (string | number)[] {
  return [
    tx.date,
    tx.platform,
    tx.type,
    tx.item,
    tx.brand,
    tx.size ?? "",
    tx.salePrice  ?? "",
    tx.purchasePrice ?? "",
    tx.fees       ?? "",
    tx.netProfit  ?? "",
    tx.orderNumber ?? "",
    tx.buyer      ?? "",
  ];
}

/**
 * Appends a single transaction as a new row to the Transactions sheet.
 * Uses values.append — see appendTransactionBatch for batched writes.
 * Does NOT check for duplicates — caller must dedup before calling.
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 * @param tx - Normalized transaction to write
 */
export async function appendTransaction(
  auth: OAuth2Client,
  tx: ResellTransaction,
): Promise<void> {
  const sheets = google.sheets({ version: "v4", auth });
  await sheets.spreadsheets.values.append({
    spreadsheetId: config.sheetId,
    range: `${SHEET_NAME}!A1`,
    valueInputOption: "RAW",
    requestBody: { values: [txToRow(tx)] },
  });
}

/**
 * Batched variant of appendTransaction — writes all rows in a single API call
 * to avoid Sheets API rate limits (100 requests / 100 seconds per user).
 * Prefer this over calling appendTransaction in a loop.
 * No-op if the array is empty.
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 * @param transactions - Array of normalized transactions to write
 */
export async function appendTransactionBatch(
  auth: OAuth2Client,
  transactions: ResellTransaction[],
): Promise<void> {
  if (transactions.length === 0) return;
  const sheets = google.sheets({ version: "v4", auth });
  await sheets.spreadsheets.values.append({
    spreadsheetId: config.sheetId,
    range: `${SHEET_NAME}!A1`,
    valueInputOption: "RAW",
    requestBody: { values: transactions.map(txToRow) },
  });
}

/**
 * Reads all rows from the Transactions sheet and computes aggregate P&L figures.
 * Filters to rows where Type (col C, index 2) === "sale".
 * Rows with a blank Net Profit (null purchasePrice) are counted in transactions
 * but excluded from the netProfit sum.
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 * @returns Aggregate P&L summary across all logged sales
 */
export async function getPnlSummary(auth: OAuth2Client): Promise<PnlSummary> {
  const sheets = google.sheets({ version: "v4", auth });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: config.sheetId,
    range: `${SHEET_NAME}!A2:L`,
  });
  const rows = res.data.values ?? [];
  const sales = rows.filter((r) => r[2] === "sale");

  return {
    totalSales:   sales.reduce((sum, r) => sum + (parseFloat(r[6]) || 0), 0),
    totalCost:    sales.reduce((sum, r) => sum + (parseFloat(r[7]) || 0), 0),
    totalFees:    sales.reduce((sum, r) => sum + (parseFloat(r[8]) || 0), 0),
    netProfit:    sales.reduce((sum, r) => sum + (parseFloat(r[9]) || 0), 0),
    transactions: sales.length,
  };
}

/**
 * Reads all Order # values (column K, index 10) from the Transactions sheet and
 * returns them as a Set for O(1) dedup lookups. Called once per runTracker()
 * invocation (cache-aside pattern — avoids per-transaction Sheets reads).
 *
 * @param auth - Authenticated OAuth2Client with Sheets scope
 * @returns Set of all order numbers already in the sheet
 */
export async function getSeenOrderIds(auth: OAuth2Client): Promise<Set<string>> {
  const sheets = google.sheets({ version: "v4", auth });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: config.sheetId,
    range: `${SHEET_NAME}!K2:K`, // Order # column only
  });
  const rows = res.data.values ?? [];
  const ids = rows.flat().filter((v): v is string => typeof v === "string" && v.length > 0);
  return new Set(ids);
}
