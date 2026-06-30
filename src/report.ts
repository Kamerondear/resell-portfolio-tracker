import { google } from "googleapis";
import { fileURLToPath } from "url";
import { createOAuthClient, loadSavedToken } from "./auth.js";
import { getPnlSummary } from "./sheets.js";
import { config } from "./config.js";
import type { PnlSummary } from "./types.js";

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
export async function sendWeeklyReport(): Promise<void> {
  const auth = createOAuthClient();
  if (!(await loadSavedToken(auth))) {
    console.error("No saved token found. Run: npm run setup");
    process.exit(1);
  }

  const gmail = google.gmail({ version: "v1", auth });
  const pnl = await getPnlSummary(auth);

  const date = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const html = buildReportHtml(pnl, date);

  const subject = `Resell Report — $${pnl.netProfit.toFixed(2)} net this week`;
  const rawMessage = [
    `To: ${config.yourEmail}`,
    "Content-Type: text/html; charset=utf-8",
    "MIME-Version: 1.0",
    `Subject: ${subject}`,
    "",
    html,
  ].join("\n");

  await gmail.users.messages.send({
    userId: "me",
    requestBody: { raw: Buffer.from(rawMessage).toString("base64url") },
  });

  console.log(`Weekly report sent to ${config.yourEmail}. Net profit: $${pnl.netProfit.toFixed(2)}`);
}

/**
 * Builds the HTML string for the weekly report email.
 * Pure function — no API calls, no side effects.
 *
 * @param pnl - Aggregate P&L figures from getPnlSummary()
 * @param date - Display date string for the report header
 * @returns HTML string ready to be base64url-encoded and sent
 */
function buildReportHtml(pnl: PnlSummary, date: string): string {
  const profitColor = pnl.netProfit >= 0 ? "#16a34a" : "#dc2626";
  const sheetUrl = `https://docs.google.com/spreadsheets/d/${config.sheetId}`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /></head>
<body style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#111;">
  <h2 style="margin:0 0 4px;">Weekly Resell Report</h2>
  <p style="margin:0 0 20px;color:#666;font-size:13px;">${date}</p>

  <table style="width:100%;border-collapse:collapse;font-size:15px;">
    <tr style="background:#f8f8f8;">
      <td style="padding:12px 14px;font-weight:600;">Total Sales Revenue</td>
      <td style="padding:12px 14px;text-align:right;">$${pnl.totalSales.toFixed(2)}</td>
    </tr>
    <tr>
      <td style="padding:12px 14px;">Total Cost Basis</td>
      <td style="padding:12px 14px;text-align:right;color:#555;">−$${pnl.totalCost.toFixed(2)}</td>
    </tr>
    <tr style="background:#f8f8f8;">
      <td style="padding:12px 14px;">Platform Fees</td>
      <td style="padding:12px 14px;text-align:right;color:#555;">−$${pnl.totalFees.toFixed(2)}</td>
    </tr>
    <tr style="background:#f0fdf4;font-weight:700;font-size:16px;">
      <td style="padding:14px;border-top:2px solid #d1fae5;">Net Profit</td>
      <td style="padding:14px;text-align:right;color:${profitColor};border-top:2px solid #d1fae5;">
        $${pnl.netProfit.toFixed(2)}
      </td>
    </tr>
    <tr>
      <td style="padding:12px 14px;color:#666;font-size:13px;">Transactions logged</td>
      <td style="padding:12px 14px;text-align:right;color:#666;font-size:13px;">${pnl.transactions}</td>
    </tr>
  </table>

  <p style="margin-top:24px;font-size:11px;color:#bbb;">
    resell-portfolio-tracker &middot; <a href="${sheetUrl}" style="color:#bbb;">View full sheet</a>
  </p>
</body>
</html>`;
}

// Run directly when executed as a script (npm run report / tsx src/report.ts)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  sendWeeklyReport().catch(console.error);
}
