import { google } from "googleapis";
import { createOAuthClient, loadSavedToken } from "./auth.js";
import { extractTransaction } from "./extractor.js";
import { ensureSheet, appendTransaction } from "./sheets.js";
import { config } from "./config.js";

export async function runTracker(): Promise<void> {
  const auth = createOAuthClient();
  if (!await loadSavedToken(auth)) { console.error("Run: npm run setup"); process.exit(1); }

  const gmail = google.gmail({ version: "v1", auth });
  await ensureSheet(auth);

  const query = `(${config.resellSenders.map((s) => `from:${s}`).join(" OR ")}) newer_than:1d -label:resell-tracked`;
  const listRes = await gmail.users.messages.list({ userId: "me", q: query, maxResults: 30 });
  const messages = listRes.data.messages ?? [];

  console.log(`Found ${messages.length} potential resell emails.`);
  let added = 0;

  for (const msg of messages) {
    const full = await gmail.users.messages.get({ userId: "me", id: msg.id!, format: "full" });
    const headers = full.data.payload?.headers ?? [];
    const subject = headers.find((h: any) => h.name === "Subject")?.value ?? "";
    const body = extractText(full.data.payload);

    const tx = await extractTransaction(subject, body);
    if (!tx) continue;

    await appendTransaction(auth, tx);
    await labelTracked(gmail, msg.id!);
    console.log(`  Logged: ${tx.platform} ${tx.type} — ${tx.item} ($${tx.netProfit ?? 0} profit)`);
    added++;
  }

  console.log(`Done. ${added} transactions logged.`);
}

async function labelTracked(gmail: any, msgId: string): Promise<void> {
  const labelsRes = await gmail.users.labels.list({ userId: "me" });
  let labelId = labelsRes.data.labels?.find((l: any) => l.name === "resell-tracked")?.id;
  if (!labelId) {
    const c = await gmail.users.labels.create({ userId: "me", requestBody: { name: "resell-tracked", labelListVisibility: "labelHide", messageListVisibility: "hide" } });
    labelId = c.data.id;
  }
  await gmail.users.messages.modify({ userId: "me", id: msgId, requestBody: { addLabelIds: [labelId] } });
}

function extractText(payload: any): string {
  if (!payload) return "";
  if (payload.body?.data) return Buffer.from(payload.body.data, "base64").toString("utf-8");
  if (payload.parts) {
    for (const p of payload.parts) { if (p.mimeType === "text/plain" && p.body?.data) return Buffer.from(p.body.data, "base64").toString("utf-8"); }
    for (const p of payload.parts) { const r = extractText(p); if (r) return r; }
  }
  return "";
}

runTracker().catch(console.error);
