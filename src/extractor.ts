import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";
import type { ResellTransaction } from "./types.js";

// Re-export so existing imports from "./extractor.js" keep working
export type { ResellTransaction };

const client = new Anthropic({ apiKey: config.anthropic.apiKey });

/**
 * Sends an email's subject + body to Claude claude-sonnet-4-6 and extracts a structured
 * ResellTransaction. Returns null if the email is not a resell sale confirmation.
 *
 * Strategy: prompt instructs Claude to return JSON matching ResellTransaction or
 * the literal string "null". Parses the first JSON object found in the response.
 *
 * Note: fees and netProfit in the returned object are ignored — normalizeFees()
 * overwrites them using config-driven rates after this function returns.
 *
 * @param subject - Email subject line
 * @param body - Plain text email body (truncated to 2000 chars)
 * @returns Extracted transaction or null if not a resell email
 */
export async function extractTransaction(
  subject: string,
  body: string,
): Promise<ResellTransaction | null> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    messages: [
      {
        role: "user",
        content: `You are a resell transaction parser. Extract structured data from this email.

Return a single JSON object if this is a resale sale confirmation (sold item, completed sale).
Return the literal string null (no quotes) if this is NOT a resale sale confirmation
(e.g. shipping updates, offers, bids, purchase confirmations, marketing emails).

Fields to extract:
- platform: one of "Grailed", "StockX", "GOAT", "Depop", "eBay", "Other"
- type: one of "sale", "purchase", "bid", "offer"
- item: full item name from the email
- brand: brand name
- size: size label or null
- salePrice: numeric sale price in USD or null
- purchasePrice: null (leave null — not in sale emails)
- fees: null (leave null — calculated separately)
- netProfit: null (leave null — calculated separately)
- date: ISO 8601 date YYYY-MM-DD of the sale or today's date if not found
- orderNumber: platform order/transaction ID string or null
- buyer: buyer username or null

Subject: ${subject}
Body: ${body.slice(0, 2000)}

Respond with only the JSON object or the word null.`,
      },
    ],
  });

  const text =
    response.content[0].type === "text" ? response.content[0].text.trim() : "";

  if (text === "null" || text === "") return null;

  try {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    return JSON.parse(match[0]) as ResellTransaction;
  } catch {
    return null;
  }
}

/**
 * Overrides the fees and netProfit fields on a transaction using the config-driven
 * fee table. Called after extractTransaction so fee math never goes through Claude.
 *
 * If salePrice is null, fees stays null.
 * If purchasePrice is null, netProfit stays null (captain fills in sheet manually).
 *
 * @param tx - Transaction with raw salePrice from extraction
 * @returns New transaction object with fees and netProfit recalculated
 */
export function normalizeFees(tx: ResellTransaction): ResellTransaction {
  const calc = config.feeRates[tx.platform] ?? config.feeRates.Other;
  const fees =
    tx.salePrice != null
      ? Math.round(calc(tx.salePrice) * 100) / 100
      : null;
  const netProfit =
    tx.salePrice != null && tx.purchasePrice != null && fees != null
      ? Math.round((tx.salePrice - tx.purchasePrice - fees) * 100) / 100
      : null;
  return { ...tx, fees, netProfit };
}
