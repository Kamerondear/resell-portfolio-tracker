import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";

const client = new Anthropic({ apiKey: config.anthropic.apiKey });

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

export async function extractTransaction(subject: string, body: string): Promise<ResellTransaction | null> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    messages: [{
      role: "user",
      content: `Extract resell transaction details from this email. Return JSON or null if not a resell transaction.

Subject: ${subject}
Body: ${body.slice(0, 2000)}

Return JSON:
{"platform":"Grailed","type":"sale","item":"Nike Dunk Low Panda","brand":"Nike","size":"10","salePrice":180,"purchasePrice":110,"fees":18,"netProfit":52,"date":"2026-06-20","orderNumber":"GR-12345","buyer":"buyer123"}

If not a resell email, return: null`,
    }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text.trim() : "";
  if (text === "null") return null;
  try { const m = text.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; }
  catch { return null; }
}
