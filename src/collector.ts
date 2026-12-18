import type { CompanyDatabase } from "./database.js";
import { finishRun, recordRunStart, saveSnapshot } from "./database.js";
import { fetchCompanySnapshot } from "./torn.js";

export async function collectOnce(db: CompanyDatabase, apiKey: string): Promise<void> {
  const startedAt = new Date().toISOString();
  const runId = recordRunStart(db, startedAt);
  try {
    const currentDay = new Date().toISOString().slice(0, 10);
    if (db.prepare("SELECT 1 FROM company_snapshots WHERE day = ?").get(currentDay)) {
      finishRun(db, runId, "skipped", new Date().toISOString(), "Today's snapshot already exists.");
      return;
    }
    const snapshot = await fetchCompanySnapshot(apiKey);
    const alreadyCollected = db
      .prepare("SELECT 1 FROM company_snapshots WHERE day = ?")
      .get(snapshot.day);
    if (alreadyCollected) {
      finishRun(db, runId, "skipped", new Date().toISOString(), "Today's snapshot already exists.");
      return;
    }
    saveSnapshot(db, snapshot);
    finishRun(db, runId, "success", new Date().toISOString());
    console.info(`Collected company snapshot for ${snapshot.day}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected collection error.";
    finishRun(db, runId, "failed", new Date().toISOString(), message);
    console.error(`Company data collection failed: ${message}`);
    throw error;
  }
}
