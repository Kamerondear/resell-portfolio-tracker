import { google } from "googleapis";
import { createOAuthClient, loadSavedToken } from "./auth.js";
import { getPnlSummary } from "./sheets.js";
import { config } from "./config.js";

export async function sendWeeklyReport(): Promise<void> {
  const auth = createOAuthClient();
  if (!await loadSavedToken(auth)) { console.error("Run: npm run setup"); process.exit(1); }

  const gmail = google.gmail({ version: "v1", auth });
  const pnl = await getPnlSummary(auth);

  const html = `
<!DOCTYPE html><html><body style="font-family:sans-serif;max-width:500px;margin:0 auto;padding:24px;">
<h2>Weekly Resell Report</h2>
<p style="color:#666;font-size:13px;">${new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</p>
<table style="width:100%;border-collapse:collapse;margin-top:16px;">
  <tr style="background:#f8f8f8;"><td style="padding:12px;font-weight:600;">Total Sales Revenue</td><td style="padding:12px;text-align:right;">$${pnl.totalSales.toFixed(2)}</td></tr>
  <tr><td style="padding:12px;">Total Cost Basis</td><td style="padding:12px;text-align:right;">-$${pnl.totalCost.toFixed(2)}</td></tr>
  <tr><td style="padding:12px;">Platform Fees</td><td style="padding:12px;text-align:right;">-$${pnl.totalFees.toFixed(2)}</td></tr>
  <tr style="background:#f0fdf4;font-weight:700;"><td style="padding:12px;">Net Profit</td><td style="padding:12px;text-align:right;color:${pnl.netProfit >= 0 ? "#16a34a" : "#dc2626"};">$${pnl.netProfit.toFixed(2)}</td></tr>
  <tr><td style="padding:12px;color:#666;">Transactions</td><td style="padding:12px;text-align:right;color:#666;">${pnl.transactions}</td></tr>
</table>
<p style="margin-top:24px;font-size:11px;color:#ccc;">resell-portfolio-tracker · <a href="https://docs.google.com/spreadsheets/d/${config.sheetId}">View full sheet</a></p>
</body></html>`;

  const msg = [`To: ${config.yourEmail}`, "Content-Type: text/html; charset=utf-8", "MIME-Version: 1.0", `Subject: Resell Report — $${pnl.netProfit.toFixed(2)} net this week`, "", html].join("\n");
  await gmail.users.messages.send({ userId: "me", requestBody: { raw: Buffer.from(msg).toString("base64url") } });
  console.log(`Weekly report sent. Net profit: $${pnl.netProfit.toFixed(2)}`);
}

sendWeeklyReport().catch(console.error);
