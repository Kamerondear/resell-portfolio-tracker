/**
 * One-time OAuth setup flow.
 *
 * Run with: npm run setup
 *
 * This script:
 * 1. Generates an authorization URL and prints it
 * 2. Starts a local HTTP server on port 3000 to capture the OAuth callback
 * 3. Exchanges the authorization code for tokens and saves them to token.json
 *
 * After this runs successfully, the app can use loadSavedToken() on every run.
 */
import http from "http";
import { URL } from "url";
import { createOAuthClient, getAuthUrl, exchangeCodeForToken } from "./auth.js";

async function runSetup(): Promise<void> {
  const auth = createOAuthClient();
  const authUrl = getAuthUrl(auth);

  console.log("\n=== Resell Portfolio Tracker — Google OAuth Setup ===\n");
  console.log("1. Open this URL in your browser:\n");
  console.log(`   ${authUrl}\n`);
  console.log("2. Authorize the app and you will be redirected to localhost.");
  console.log("   Waiting for callback on http://localhost:3000/oauth/callback ...\n");

  await new Promise<void>((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        if (!req.url) {
          res.writeHead(400);
          res.end("Bad request.");
          return;
        }

        const callbackUrl = new URL(req.url, "http://localhost:3000");
        const error = callbackUrl.searchParams.get("error");
        if (error) {
          res.writeHead(400, { "Content-Type": "text/html" });
          res.end(`<h1>Authorization failed</h1><p>${error}</p>`);
          server.close();
          reject(new Error(`OAuth error: ${error}`));
          return;
        }

        const code = callbackUrl.searchParams.get("code");
        if (!code) {
          // Ignore requests that aren't the OAuth callback (e.g. favicon)
          res.writeHead(404);
          res.end();
          return;
        }

        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(
          `<html><body style="font-family:sans-serif;padding:40px;">
            <h1>Setup complete!</h1>
            <p>Token saved. You can close this tab and return to the terminal.</p>
          </body></html>`,
        );

        server.close();
        await exchangeCodeForToken(auth, code);
        console.log("Token saved to token.json.");
        console.log("Setup complete! Run `npm run dev` to start the tracker.\n");
        resolve();
      } catch (err) {
        server.close();
        reject(err);
      }
    });

    server.listen(3000, () => {
      // Server is ready — URL was already printed above
    });

    server.on("error", (err) => {
      reject(new Error(`Server error: ${err.message}`));
    });
  });
}

runSetup().catch((err) => {
  console.error("\nSetup failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
