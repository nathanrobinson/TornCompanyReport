import "dotenv/config";
import cron from "node-cron";
import { openDatabase } from "./database.js";
import { collectOnce } from "./collector.js";
import { createApp } from "./app.js";

const apiKey = process.env.TORN_API_KEY;
if (!apiKey) throw new Error("TORN_API_KEY is required. Copy .env.example to .env and configure it.");

const db = openDatabase(process.env.DATABASE_PATH ?? "./data/company.sqlite");
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3000);
const app = createApp(db);

cron.schedule(
  "0 19 * * *",
  () => {
    void collectOnce(db, apiKey).catch(() => undefined);
  },
  { timezone: "Etc/UTC" },
);

app.listen(port, host, () => {
  console.info(`Torn Company Report is running at http://${host}:${port}`);
  console.info("Daily collection is scheduled for 19:00 UTC.");
});
