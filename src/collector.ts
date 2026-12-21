import type { CompanyDatabase } from "./database.js";
import { finishRun, recordRunStart, saveSnapshot } from "./database.js";
import { companyDay } from "./company-day.js";
import { fetchCompanySnapshot } from "./torn.js";

function hasCompleteEmployeeStats(apiResponses: unknown): boolean {
  if (typeof apiResponses !== "object" || apiResponses === null) return false;
  const responses = apiResponses as Record<string, unknown>;
  if (
    responses.employeeAuth !== "authorization_header" ||
    typeof responses.employees !== "object" ||
    responses.employees === null
  ) {
    return false;
  }

  const payload = responses.employees as Record<string, unknown>;
  const companyProfile = responses.companyProfile;
  const companyTypes = responses.tornCompanies;
  if (
    typeof companyProfile !== "object" || companyProfile === null ||
    typeof companyTypes !== "object" || companyTypes === null
  ) {
    return false;
  }
  const data = payload.employees ?? payload.company_employees;
  const employees = Array.isArray(data)
    ? data
    : typeof data === "object" && data !== null
      ? Object.values(data)
      : null;
  if (!employees) return false;
  return employees.every((value) => {
    if (typeof value !== "object" || value === null) return false;
    const employee = value as Record<string, unknown>;
    const stats = employee.stats;
    const effectiveness = employee.effectiveness;
    if (typeof stats !== "object" || stats === null || typeof effectiveness !== "object" || effectiveness === null) {
      return false;
    }
    const employeeStats = stats as Record<string, unknown>;
    const employeeEffectiveness = effectiveness as Record<string, unknown>;
    return (
      typeof employeeStats.manual_labor === "number" &&
      typeof employeeStats.intelligence === "number" &&
      typeof employeeStats.endurance === "number" &&
      typeof employeeEffectiveness.working_stats === "number" &&
      typeof employeeEffectiveness.addiction === "number" &&
      typeof employeeEffectiveness.inactivity === "number" &&
      typeof employeeEffectiveness.total === "number"
    );
  });
}

export async function collectOnce(db: CompanyDatabase, apiKey: string): Promise<void> {
  const startedAt = new Date().toISOString();
  const runId = recordRunStart(db, startedAt);
  try {
    const currentDay = companyDay();
    const existing = db
      .prepare("SELECT raw_json AS rawJson FROM company_snapshots WHERE day = ?")
      .get(currentDay) as { rawJson: string } | undefined;
    let refreshExisting = false;
    if (existing) {
      const raw = JSON.parse(existing.rawJson) as Record<string, unknown>;
      const hasDetailed = Object.hasOwn(raw, "company_detailed") || Object.hasOwn(raw, "detailed");
      const hasStock = Object.hasOwn(raw, "company_stock") || Object.hasOwn(raw, "stock");
      const apiResponses = raw.api_responses;
      const hasV2Employees = hasCompleteEmployeeStats(apiResponses);
      refreshExisting = !hasDetailed || !hasStock || !hasV2Employees;
    }
    if (existing && !refreshExisting) {
      finishRun(db, runId, "skipped", new Date().toISOString(), "Today's snapshot already exists.");
      return;
    }
    const snapshot = await fetchCompanySnapshot(apiKey);
    const alreadyCollected = db.prepare("SELECT 1 FROM company_snapshots WHERE day = ?").get(snapshot.day);
    if (alreadyCollected && !refreshExisting) {
      finishRun(db, runId, "skipped", new Date().toISOString(), "Today's snapshot already exists.");
      return;
    }
    saveSnapshot(db, snapshot, refreshExisting);
    finishRun(db, runId, "success", new Date().toISOString());
    console.info(`Collected company snapshot for ${snapshot.day}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected collection error.";
    finishRun(db, runId, "failed", new Date().toISOString(), message);
    console.error(`Company data collection failed: ${message}`);
    throw error;
  }
}
