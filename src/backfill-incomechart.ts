import "dotenv/config";
import { openDatabase, saveCompanyIncomeChart } from "./database.js";
import { fetchCompanyIncomeChart } from "./incomechart.js";

const apiKey = process.env.TORN_API_KEY;
if (!apiKey) throw new Error("TORN_API_KEY is required. Copy .env.example to .env and configure it.");

async function backfillIncomeChart(key: string): Promise<void> {
  const db = openDatabase(process.env.DATABASE_PATH ?? "./data/company.sqlite");
  try {
    const chart = await fetchCompanyIncomeChart(key);
    saveCompanyIncomeChart(db, chart);
    console.info(`Backfilled ${chart.points.length} income chart points from Torn.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Income chart backfill failed.");
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

void backfillIncomeChart(apiKey);
