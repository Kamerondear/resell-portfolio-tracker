import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import fs from "fs/promises";
import path from "path";
import { config } from "./config.js";

const TOKEN_PATH = path.join(process.cwd(), "token.json");
export function createOAuthClient(): OAuth2Client {
  return new google.auth.OAuth2(config.google.clientId, config.google.clientSecret, config.google.redirectUri);
}
export async function loadSavedToken(auth: OAuth2Client): Promise<boolean> {
  try { auth.setCredentials(JSON.parse(await fs.readFile(TOKEN_PATH, "utf-8"))); return true; } catch { return false; }
}
export async function saveToken(auth: OAuth2Client): Promise<void> {
  await fs.writeFile(TOKEN_PATH, JSON.stringify(auth.credentials));
}
