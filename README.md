# Torn Company Report

A local-first TypeScript application that saves one daily Torn company snapshot at **19:00 UTC** and serves historical reports at `http://127.0.0.1:3000`.

## Torn API data and key disclosure

| Data storage | Data sharing | Purpose | Key storage and sharing | Key access |
| --- | --- | --- | --- | --- |
| Persistent locally in SQLite until the database is deleted | Nobody; the dashboard is local-only | Non-malicious statistical analysis of company performance, employee stats, and advertising | Stored locally in `.env`; not shared | Custom: company profile and employee selections; use the least access that supports them |

The API key is used only for Torn company API requests. The app does not request Torn passwords. Do not expose the dashboard publicly or share its database without adding appropriate access controls and obtaining any needed consent.

## Setup

Requirements: Node.js 20 or newer.

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env` and set `TORN_API_KEY` to a Torn API key with company profile and employee access.
3. Start the dashboard and daily scheduler: `npm run dev`
4. Open `http://127.0.0.1:3000`

The service binds to loopback only. Keep it that way unless you add authentication and secure remote access. The API key is read from `.env`, never written into the database or logged. SQLite data is stored at `./data/company.sqlite` by default; set `DATABASE_PATH` to change it. Set `PORT` to change the HTTP port.

Run a first collection immediately with `npm run collect:once`. This is also useful to verify the API key and permissions. A second collection on the same UTC date is skipped so daily history cannot be overwritten. Scheduled runs start when the app is running; missed runs are not backfilled.

## What is collected

The app requests only Torn's company `profile` and `employees` selections. Each successful daily snapshot saves the raw response and the fields returned by Torn, alongside employee role, M/I/E stats, addiction, boosts, and effectiveness when those values are present. Historical employee snapshots are retained. The roster is compared with the previous snapshot to record first observations, joins, and departures; change times are the time first observed, not necessarily the actual in-game change time.

The Torn API controls which fields are available for the key and endpoint. Advertising spend, stock metrics, sales, addiction, boosts, or effectiveness may not be present in a response. These values remain blank rather than being inferred. Check **View latest raw API response** and the API key's access level if fields are missing. Raw responses are stored locally in SQLite along with the normalized daily records.

The dashboard includes daily company charts, employee records, membership changes, an employee addiction/effectiveness plot, and exploratory analyses. With at least 5 days of varying company sales and average employee addiction, it shows their company-level correlation. With at least 8 complete employee observations it fits a multiple linear regression for M/I/E effectiveness and allows estimates for entered stats. With at least 8 days and 4 distinct advertising levels, it estimates an in-range advertising optimum only when the fitted sales curve is concave. These are exploratory associations, not causal findings; the advertising model assumes the returned sales values are comparable across days. The employee model uses repeated employee-day observations and reports in-sample fit, not a validated prediction guarantee. Models withhold results when evidence is insufficient or the fitted advertising optimum is outside the observed spend range.

## Local data and API terms

This tool is intended for use by one company owner on their own machine. It stores the API response and report data persistently in a local SQLite database. The API key is stored locally in `.env` and used only to make Torn API requests. The dashboard is bound to the local machine and no company data is intentionally sent to another service. The chart library is served locally, with system fonts.

Use an API key with only the access needed for the company selections. Never publish `.env` or share the database containing employee data. This application does not request Torn passwords.

## Development

- `npm run dev` — run the HTTP dashboard and 19:00 UTC scheduler
- `npm run collect:once` — perform one collection now
- `npm test` — run focused parsing and history tests
- `npm run build` — type-check and compile to `dist/`
- `npm start` — run the compiled application
