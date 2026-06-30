import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import fs from "fs/promises";
import path from "path";
import { config } from "./config.js";

const TOKEN_PATH = path.join(process.cwd(), "token.json");

/**
 * Creates a new Google OAuth2 client configured with credentials from config.
 * Does not load a token — call loadSavedToken() after.
 *
 * @returns A fresh OAuth2Client instance with client ID/secret set
 */
export function createOAuthClient(): OAuth2Client {
  return new google.auth.OAuth2(
    config.google.clientId,
    config.google.clientSecret,
    config.google.redirectUri,
  );
}

/**
 * Attempts to load a previously saved OAuth2 token from disk (token.json).
 * Sets credentials on the client if found and returns true.
 * Returns false if the file does not exist or is unparseable.
 *
 * @param auth - The OAuth2Client to populate with saved credentials
 * @returns true if token was loaded successfully, false otherwise
 */
export async function loadSavedToken(auth: OAuth2Client): Promise<boolean> {
  try {
    const raw = await fs.readFile(TOKEN_PATH, "utf-8");
    auth.setCredentials(JSON.parse(raw));
    return true;
  } catch {
    return false;
  }
}

/**
 * Persists the current OAuth2 client credentials to disk (token.json).
 * Called after the initial OAuth flow completes.
 *
 * @param auth - The OAuth2Client with credentials to persist
 */
export async function saveToken(auth: OAuth2Client): Promise<void> {
  await fs.writeFile(TOKEN_PATH, JSON.stringify(auth.credentials, null, 2));
}

/**
 * Generates the Google OAuth2 authorization URL for the initial setup flow.
 * Prints the URL to stdout for the captain to visit.
 *
 * @param auth - The OAuth2Client to generate the URL for
 * @returns The authorization URL string
 */
export function getAuthUrl(auth: OAuth2Client): string {
  return auth.generateAuthUrl({
    access_type: "offline",
    scope: config.google.scopes,
    prompt: "consent", // force refresh token even if user already authorized an earlier scope set
  });
}

/**
 * Exchanges an authorization code (from the OAuth callback) for credentials
 * and saves the token to disk.
 *
 * @param auth - The OAuth2Client to exchange the code with
 * @param code - The authorization code from the OAuth2 redirect
 */
export async function exchangeCodeForToken(auth: OAuth2Client, code: string): Promise<void> {
  const { tokens } = await auth.getToken(code);
  auth.setCredentials(tokens);
  await saveToken(auth);
}
