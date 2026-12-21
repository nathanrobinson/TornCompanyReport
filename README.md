# Torn Company Report

A local-first TypeScript application that saves one daily Torn company snapshot at **19:00 UTC** and serves historical reports at `http://127.0.0.1:3000`. Company-day labels roll over at **18:30 UTC**: a 17:30 UTC update belongs to that UTC date, while an 18:30 UTC update belongs to the following date. This accounts for Torn's company update window between 18:00 and 18:30 UTC.

## Torn API data and key disclosure

| Data storage | Data sharing | Purpose | Key storage and sharing | Key access |
| --- | --- | --- | --- | --- |
| Persistent locally in SQLite until the database is deleted | Nobody; the dashboard is local-only | Non-malicious statistical analysis of company performance, employee stats, and advertising | Stored locally in `.env`; not shared | Custom: company `profile`, `employees`, `detailed`, `stock`, `incomechart` (director access + sensitive data), and `torn` `companies` |

The API key is used only for Torn company API requests. The app does not request Torn passwords. Do not expose the dashboard publicly or share its database without adding appropriate access controls and obtaining any needed consent.

## Setup

Requirements: Node.js 20 or newer.

1. Install dependencies: `npm install`
2. Create a [CompanyReport custom key with the required selections](https://www.torn.com/preferences.php#tab=api?step=addNewKey&title=CompanyReport&sensitiveData=1&company=employees,profile,incomechart,stock,detailed&torn=companies), then copy `.env.example` to `.env` and set `TORN_API_KEY` to that key.
3. Start the dashboard and daily scheduler: `npm run dev`
4. Open `http://127.0.0.1:3000`

The service binds to loopback only. Keep it that way unless you add authentication and secure remote access. The API key is read from `.env`, never written into the database or logged. SQLite data is stored at `./data/company.sqlite` by default; set `DATABASE_PATH` to change it. Set `PORT` to change the HTTP port.

Run a first collection immediately with `npm run collect:once`. This is also useful to verify the API key and permissions. A second collection on the same company day is skipped once the company selections and complete authenticated v2 employee stats are present. A same-day snapshot missing those stats is refreshed in place after the key permissions are corrected. Scheduled runs start when the app is running; missed runs are not backfilled.

To import Torn's full company income chart history once, run `npm run backfill:incomechart`. This uses the v2 `/company/incomechart` endpoint with `cat=full`, requires a limited-access key owned by the company director, and upserts the returned timestamped points without changing daily company snapshots. You can rerun it safely to refresh returned points. The imported income history is available in the dashboard and `GET /api/report`; it does not provide historical advertising budgets.

## What is collected

The app requests the Torn company `profile`, `employees`, `detailed`, and `stock` selections, and the v2 `GET /company/employees` endpoint for full employee stats. The v2 request sends the key in Torn's `Authorization: ApiKey …` header; the `key` query parameter is for Public keys and may return only a basic roster. Full M/I/E and effectiveness data requires a company director's key. Limited and Full keys include sensitive data; for a Custom key, enable **Include sensitive data** (`/key/info` should report `access.sensitive_data: true`). A Custom key without this option can return only basic employee records. `detailed` (advertising budget) and `stock` (per-product inventory, price, quantity sold, and sales value) are also director-only. Configure a Custom key with these company selections and use a key owned by the company director. Stock amount and sold quantity are summed across products; sales is the sum of product `sold_worth`; average stock price is the mean of current product prices. Each successful daily snapshot saves the raw responses and fields returned by Torn, alongside employee role, M/I/E stats, addiction, effectiveness, and the Manager, Director, and book effectiveness gains when present. Historical employee snapshots are retained. The roster is compared with the previous snapshot to record first observations, joins, and departures; change times are when the change was first observed, not necessarily the actual in-game change time.

The Torn API controls which fields are available for the key and endpoint. Advertising spend and stock data require director access; addiction, boosts, or effectiveness may also be absent. Missing values remain blank rather than being inferred. Check **View latest raw API response** and the API key's access level if fields are missing. Raw responses are stored locally in SQLite along with normalized daily records.

The dashboard includes daily company charts, clickable employee records with separate daily charts for manual labor, intelligence, endurance, addiction, effectiveness, ideal (working-stats) effectiveness, inactivity, and Manager, Director, and book gains, membership changes, an employee addiction/effectiveness plot, and exploratory analyses. The Director is excluded from employee counts, history, alerts, events, and employee-based models. The roster highlights employees whose addiction value was below -10 or whose Torn `effectiveness.inactivity` value was nonzero in any daily snapshot from the last 7 company days, using the 18:30 UTC boundary. With at least 5 days of varying company sales and average employee addiction, it shows their company-level correlation. With at least 8 complete observations for a Torn position it fits a role-specific multiple linear regression from M/I/E to ideal (working-stats) effectiveness—using Torn's `effectiveness.working_stats` component so modifiers like addiction, inactivity, settled-in, merits, wrong gender, and Manager, Director, and book boosts are excluded—and allows estimates for entered stats, warning when inputs are below the role's published minimums (when available via Torn `torn.companies` access). With at least 8 days and 4 distinct advertising levels, it estimates an in-range advertising optimum only when the fitted sales curve is concave. These are exploratory associations, not causal findings; the advertising model assumes the returned sales values are comparable across days. The employee model uses repeated employee-day observations and reports in-sample fit, not a validated prediction guarantee. Models withhold results when evidence is insufficient or the fitted advertising optimum is outside the observed spend range.

## Local data and API terms

This tool is intended for use by one company owner on their own machine. It stores the API response and report data persistently in a local SQLite database. The API key is stored locally in `.env` and used only to make Torn API requests. The dashboard is bound to the local machine and no company data is intentionally sent to another service. The chart library is served locally, with system fonts.

Use an API key with only the access needed for the company selections. Never publish `.env` or share the database containing employee data. This application does not request Torn passwords.

## Development

- `npm run dev` — run the HTTP dashboard and 19:00 UTC scheduler; snapshots use the 18:30 UTC company-day boundary
- `npm run collect:once` — perform one collection now
- `npm test` — run focused parsing and history tests
- `npm run build` — type-check and compile to `dist/`
- `npm start` — run the compiled application
