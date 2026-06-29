import "dotenv/config";
export const config = {
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? "http://localhost:3000/oauth/callback",
    scopes: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/spreadsheets"],
  },
  anthropic: { apiKey: process.env.ANTHROPIC_API_KEY! },
  yourEmail: process.env.YOUR_EMAIL ?? "kamerondear@gmail.com",
  sheetId: process.env.GOOGLE_SHEET_ID!,
  resellSenders: ["grailed.com", "stockx.com", "goat.com", "unds.com", "depop.com"],
};
