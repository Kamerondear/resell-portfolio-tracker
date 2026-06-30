/**
 * Canonical transaction shape — shared between extractor, sheets, and report modules.
 * Fields map directly to Google Sheet columns (see SYSTEM_DESIGN.md).
 */
export interface ResellTransaction {
  platform: "Grailed" | "StockX" | "GOAT" | "Depop" | "eBay" | "Other";
  type: "sale" | "purchase" | "bid" | "offer";
  item: string;
  brand: string;
  size: string | null;
  salePrice: number | null;
  purchasePrice: number | null; // null if not present in email
  fees: number | null;          // overwritten by normalizeFees() after extraction
  netProfit: number | null;     // overwritten after fee normalization; null if purchasePrice unknown
  date: string;                 // ISO 8601 YYYY-MM-DD
  orderNumber: string | null;   // dedup key — null if Claude cannot find it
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
  id: string;      // Gmail message ID
  subject: string;
  body: string;    // decoded plain text, truncated to 2000 chars
}

/** Fee calculator function — accepts sale price, returns fee in dollars */
export type FeeCalculator = (salePrice: number) => number;

/** Fee table keyed by platform name */
export type FeeTable = Record<ResellTransaction["platform"], FeeCalculator>;
