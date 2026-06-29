# resell-portfolio-tracker

Monitors your Gmail for Grailed sale notifications and StockX activity. Builds a running P&L in Google Sheets. Sends a weekly resell report every Sunday.

## What it does

1. Scans Gmail every 15 minutes for Grailed/StockX/GOAT/Depop emails
2. Claude extracts: item, brand, size, sale price, purchase price, fees, net profit
3. Appends each transaction to your Google Sheet (auto-creates if missing)
4. Sends a weekly P&L summary every Sunday at 9am

## Setup

```sh
npm install
cp .env.example .env
# Create a Google Sheet, copy its ID from the URL into GOOGLE_SHEET_ID
npm run setup          # OAuth browser flow
npm run run-once       # test scanner
npm run report         # test weekly report
npm run dev            # start the tracker
```

**Google Cloud:** Enable Gmail API + Google Sheets API. OAuth 2.0 Client ID (Desktop app).

## Sheet columns

| Date | Platform | Type | Item | Brand | Size | Sale Price | Purchase Price | Fees | Net Profit | Order # | Buyer |
