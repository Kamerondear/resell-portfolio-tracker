import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import { config } from "./config.js";
import type { ResellTransaction } from "./extractor.js";

const SHEET_NAME = "Transactions";
const HEADERS = ["Date", "Platform", "Type", "Item", "Brand", "Size", "Sale Price", "Purchase Price", "Fees", "Net Profit", "Order #", "Buyer"];

export async function ensureSheet(auth: OAuth2Client): Promise<void> {
  const sheets = google.sheets({ version: "v4", auth });
  const meta = await sheets.spreadsheets.get({ spreadsheetId: config.sheetId });
  const exists = meta.data.sheets?.some((s) => s.properties?.title === SHEET_NAME);

  if (!exists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: config.sheetId,
      requestBody: { requests: [{ addSheet: { properties: { title: SHEET_NAME } } }] },
    });
    await sheets.spreadsheets.values.update({
      spreadsheetId: config.sheetId,
      range: `${SHEET_NAME}!A1`,
      valueInputOption: "RAW",
      requestBody: { values: [HEADERS] },
    });
  }
}

export async function appendTransaction(auth: OAuth2Client, tx: ResellTransaction): Promise<void> {
  const sheets = google.sheets({ version: "v4", auth });
  const row = [tx.date, tx.platform, tx.type, tx.item, tx.brand, tx.size ?? "", tx.salePrice ?? "", tx.purchasePrice ?? "", tx.fees ?? "", tx.netProfit ?? "", tx.orderNumber ?? "", tx.buyer ?? ""];
  await sheets.spreadsheets.values.append({
    spreadsheetId: config.sheetId,
    range: `${SHEET_NAME}!A1`,
    valueInputOption: "RAW",
    requestBody: { values: [row] },
  });
}

export async function getPnlSummary(auth: OAuth2Client): Promise<{ totalSales: number; totalCost: number; totalFees: number; netProfit: number; transactions: number }> {
  const sheets = google.sheets({ version: "v4", auth });
  const res = await sheets.spreadsheets.values.get({ spreadsheetId: config.sheetId, range: `${SHEET_NAME}!A2:L1000` });
  const rows = res.data.values ?? [];
  const sales = rows.filter((r) => r[2] === "sale");

  return {
    totalSales: sales.reduce((s, r) => s + (parseFloat(r[6]) || 0), 0),
    totalCost: sales.reduce((s, r) => s + (parseFloat(r[7]) || 0), 0),
    totalFees: sales.reduce((s, r) => s + (parseFloat(r[8]) || 0), 0),
    netProfit: sales.reduce((s, r) => s + (parseFloat(r[9]) || 0), 0),
    transactions: sales.length,
  };
}
