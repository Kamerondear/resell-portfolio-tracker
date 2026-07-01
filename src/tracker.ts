import { google, gmail_v1 } from "googleapis";
import { fileURLToPath } from "url";
import { createOAuthClient, loadSavedToken } from "./auth.js";
import { extractTransaction, normalizeFees } from "./extractor.js";
import { ensureSheet, appendTransactionBatch, getSeenOrderIds } from "./sheets.js";
import { config } from "./config.js";
import type { ResellTransaction, RawEmail } from "./types.js";

// Cache Gmail label IDs across the run to avoid repeated list() calls
const labelIdCache = new Map<string, string>();

/**
 * Main orchestration function. Runs the full tracker pipeline:
 * 1. Authenticate with Google
 * 2. Ensure Transactions sheet exists
 * 3. Load seen order IDs into cache (cache-aside pattern — one Sheets read)
 * 4. Query Gmail for untracked resell emails
 * 5. For each email: extract → normalize fees → dedup check → collect
 * 6. Batch-write all new rows in a single Sheets API call
 * 7. Label each processed email as resell-tracked
 *
 * Called by node-cron daily at 10am.
 */
export async function runTracker(): Promise<void> {
  const auth = createOAuthClient();
  if (!(await loadSavedToken(auth))) {
    console.error("No saved token found. Run: npm run setup");
    process.exit(1);
  }

  const gmail = google.gmail({ version: "v1", auth });

  await ensureSheet(auth);

  // Cache-aside: load all seen order IDs in one Sheets read up front
  const seenOrderIds = await getSeenOrderIds(auth);
  console.log(`Loaded ${seenOrderIds.size} existing order IDs for dedup.`);

  const emails = await fetchSaleEmails(gmail);
  console.log(`Found ${emails.length} potential resell emails to process.`);

  const newTransactions: Array<{ tx: ResellTransaction; emailId: string }> = [];

  for (const email of emails) {
    try {
      const raw = await extractTransaction(email.subject, email.body);
      if (!raw) {
        console.log(`  Skipped (not a sale): ${email.subject}`);
        continue;
      }

      const tx = normalizeFees(raw);

      // Dedup check against in-memory cache
      if (tx.orderNumber && seenOrderIds.has(tx.orderNumber)) {
        console.log(`  Duplicate order ${tx.orderNumber} — skipping`);
        continue;
      }

      newTransactions.push({ tx, emailId: email.id });

      // Update local cache immediately so subsequent emails in the same run dedup correctly
      if (tx.orderNumber) seenOrderIds.add(tx.orderNumber);
    } catch (err) {
      // Claude API error or unexpected failure — label email for captain review
      console.error(`  Extraction failed for email ${email.id} ("${email.subject}"):`, err);
      try {
        await applyLabel(gmail, email.id, "resell-extraction-failed");
      } catch (labelErr) {
        console.error(`  Could not apply extraction-failed label:`, labelErr);
      }
    }
  }

  // Batch-write all new rows in a single Sheets API call
  if (newTransactions.length > 0) {
    try {
      await appendTransactionBatch(auth, newTransactions.map((n) => n.tx));
    } catch (err) {
      // If the Sheets write fails, bail out WITHOUT labeling emails as tracked.
      // Leaving them unlabeled means the next run will re-fetch and retry them,
      // preventing silent data loss. If we labeled them on write failure, those
      // transactions would be permanently lost.
      console.error(
        `  Sheets batch write failed — ${newTransactions.length} transactions NOT written. ` +
        `Emails left unlabeled so the next run can retry.`,
        err
      );
      return;
    }

    // Label each successfully processed email as tracked
    for (const { tx, emailId } of newTransactions) {
      try {
        await applyLabel(gmail, emailId, "resell-tracked");
      } catch (err) {
        console.error(`  Failed to label email ${emailId}:`, err);
      }
      const profit = tx.netProfit != null ? `$${tx.netProfit.toFixed(2)}` : "? (cost unknown)";
      console.log(`  Logged: [${tx.platform}] ${tx.item} — ${profit} profit`);
    }
  }

  console.log(`Done. ${newTransactions.length} new transactions logged.`);
}

/**
 * Queries Gmail for untracked resell emails from configured sender domains.
 * Uses the query: from:(domain1 OR domain2 ...) newer_than:1d -label:resell-tracked
 * Fetches full message content for each result.
 *
 * @param gmail - Authenticated Gmail API client
 * @returns Array of raw email objects with id, subject, and decoded body
 */
async function fetchSaleEmails(gmail: gmail_v1.Gmail): Promise<RawEmail[]> {
  const senders = config.resellSenders.join(" OR ");
  const query = `from:(${senders}) newer_than:1d -label:resell-tracked`;

  const listRes = await gmail.users.messages.list({
    userId: "me",
    q: query,
    maxResults: 30,
  });
  const messages = listRes.data.messages ?? [];

  const emails: RawEmail[] = [];
  for (const msg of messages) {
    const full = await gmail.users.messages.get({
      userId: "me",
      id: msg.id!,
      format: "full",
    });
    const headers = full.data.payload?.headers ?? [];
    const subject =
      headers.find((h) => h.name?.toLowerCase() === "subject")?.value ?? "";
    const body = extractText(full.data.payload).slice(0, 2000);
    emails.push({ id: msg.id!, subject, body });
  }

  return emails;
}

/**
 * Looks up or creates a Gmail label by name, caches the ID, and applies it
 * to the given message.
 *
 * @param gmail - Authenticated Gmail API client
 * @param msgId - Gmail message ID to label
 * @param labelName - Name of the label to apply
 */
async function applyLabel(
  gmail: gmail_v1.Gmail,
  msgId: string,
  labelName: string,
): Promise<void> {
  let labelId = labelIdCache.get(labelName);

  if (!labelId) {
    // Look for existing label first
    const labelsRes = await gmail.users.labels.list({ userId: "me" });
    const existing = labelsRes.data.labels?.find((l) => l.name === labelName);
    if (existing?.id) {
      labelId = existing.id;
    } else {
      // Create label hidden from sidebar and message list
      const created = await gmail.users.labels.create({
        userId: "me",
        requestBody: {
          name: labelName,
          labelListVisibility: "labelHide",
          messageListVisibility: "hide",
        },
      });
      labelId = created.data.id!;
    }
    labelIdCache.set(labelName, labelId);
  }

  await gmail.users.messages.modify({
    userId: "me",
    id: msgId,
    requestBody: { addLabelIds: [labelId] },
  });
}

/**
 * Applies the "resell-tracked" Gmail label to a message so it is skipped
 * on future runs. Creates the label if it does not yet exist.
 * The label is hidden from the inbox (messageListVisibility: "hide").
 *
 * @param gmail - Authenticated Gmail API client
 * @param msgId - Gmail message ID to label
 */
async function labelTracked(gmail: gmail_v1.Gmail, msgId: string): Promise<void> {
  return applyLabel(gmail, msgId, "resell-tracked");
}

/**
 * Recursively extracts plain-text content from a Gmail message payload.
 * Prefers text/plain parts; falls back to recursive part traversal.
 *
 * @param payload - Gmail message payload object
 * @returns Decoded plain-text string, or empty string if none found
 */
function extractText(
  payload: gmail_v1.Schema$MessagePart | undefined,
): string {
  if (!payload) return "";

  // Direct body data on this part
  if (payload.body?.data) {
    return Buffer.from(payload.body.data, "base64").toString("utf-8");
  }

  if (payload.parts) {
    // First pass — prefer text/plain
    for (const part of payload.parts) {
      if (part.mimeType === "text/plain" && part.body?.data) {
        return Buffer.from(part.body.data, "base64").toString("utf-8");
      }
    }
    // Second pass — recurse into nested parts (e.g. multipart/alternative)
    for (const part of payload.parts) {
      const result = extractText(part);
      if (result) return result;
    }
  }

  return "";
}

// Run directly when executed as a script (npm run run-once / tsx src/tracker.ts)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runTracker().catch(console.error);
}
