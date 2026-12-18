import "dotenv/config";
import { openDatabase } from "./database.js";
import { collectOnce } from "./collector.js";

const apiKey = process.env.TORN_API_KEY;
if (!apiKey) throw new Error("TORN_API_KEY is required. Copy .env.example to .env and configure it.");

const db = openDatabase(process.env.DATABASE_PATH ?? "./data/company.sqlite");
collectOnce(db, apiKey)
  .then(() => db.close())
  .catch((error: unknown) => {
    db.close();
    process.exitCode = 1;
    console.error(error instanceof Error ? error.message : "Collection failed.");
  });
