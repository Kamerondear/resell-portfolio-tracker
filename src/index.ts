import cron from "node-cron";
import { runTracker } from "./tracker.js";
import { sendWeeklyReport } from "./report.js";

cron.schedule("*/15 * * * *", () => runTracker().catch(console.error));
cron.schedule("0 9 * * 0", () => sendWeeklyReport().catch(console.error)); // Sunday 9am
console.log("resell-portfolio-tracker running.");
