import type { CompanySnapshot, EmployeeSnapshot } from "./types.js";

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function firstValue(objects: unknown[], keys: string[]): unknown {
  for (const object of objects) {
    if (!isObject(object)) continue;
    for (const key of keys) {
      if (object[key] !== undefined && object[key] !== null) return object[key];
    }
  }
  return undefined;
}

function firstNumber(objects: unknown[], keys: string[]): number | null {
  return asNumber(firstValue(objects, keys));
}

function firstString(objects: unknown[], keys: string[]): string | null {
  const value = firstValue(objects, keys);
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseEmployee(id: string, value: unknown): EmployeeSnapshot {
  const employee = isObject(value) ? value : {};
  const stats = employee.stats;
  const workStats = employee.working_stats ?? employee.work_stats;
  const effectiveness = employee.effectiveness;
  const employeeSources = [stats, workStats, employee];

  const boosts = firstValue([employee], ["boosts", "boost"]);
  let serializedBoosts: string | null = null;
  if (boosts !== undefined) {
    serializedBoosts = typeof boosts === "string" ? boosts : JSON.stringify(boosts);
  }

  return {
    id: String(employee.id ?? employee.ID ?? id),
    name: firstString([employee], ["name", "full_name"]) ?? id,
    role: firstString([employee], ["position", "role"]),
    manualLabor: firstNumber(employeeSources, ["manual_labor", "manualLabor"]),
    intelligence: firstNumber(employeeSources, ["intelligence"]),
    endurance: firstNumber(employeeSources, ["endurance"]),
    drugAddiction: firstNumber([employee, stats], ["drug_addiction", "drugAddiction", "drug addiction", "addiction"]),
    boosts: serializedBoosts,
    effectiveness:
      asNumber(isObject(effectiveness) ? effectiveness.total : effectiveness) ??
      firstNumber([employee], ["total_effectiveness"]),
    raw: value,
  };
}

export function parseCompanyResponse(payload: unknown, now = new Date()): CompanySnapshot {
  if (!isObject(payload)) throw new Error("Torn API returned an unexpected response.");

  const apiError = payload.error;
  if (isObject(apiError)) {
    const code = apiError.code;
    const message = typeof apiError.error === "string" ? apiError.error : "Unknown API error";
    throw new Error(`Torn API error ${String(code)}: ${message}`);
  }

  const company = isObject(payload.company) ? payload.company : payload;
  const employeeData = payload.employees ?? company.employees;
  if (!isObject(employeeData) && !Array.isArray(employeeData)) {
    throw new Error("Torn API response did not include employee data.");
  }

  const employeeEntries = Array.isArray(employeeData)
    ? employeeData.map((employee, index) => [String(index), employee] as const)
    : Object.entries(employeeData);
  const employees = employeeEntries.map(([id, employee]) => parseEmployee(id, employee));

  const capturedAt = now.toISOString();
  const companySources = [company, payload];
  const companyId = firstValue(companySources, ["ID", "id"]);
  return {
    capturedAt,
    day: capturedAt.slice(0, 10),
    companyId:
      typeof companyId === "string" || typeof companyId === "number" ? String(companyId) : null,
    companyName: firstString(companySources, ["name"]),
    advertisingBudget: firstNumber(companySources, ["advertising_budget", "ad_budget", "advertising"]),
    stockPrice: firstNumber(companySources, ["stock_price", "price_per_stock"]),
    stockAmount: firstNumber(companySources, ["stock_amount", "stock_quantity", "stock"]),
    stockSold: firstNumber(companySources, ["stock_sold", "stock_sold_today", "daily_stock_sold"]),
    totalSales: firstNumber(companySources, ["total_sales", "sales_total"]),
    employees,
    raw: payload,
  };
}

export async function fetchCompanySnapshot(apiKey: string): Promise<CompanySnapshot> {
  const url = new URL("https://api.torn.com/company/");
  url.searchParams.set("selections", "profile,employees");
  url.searchParams.set("key", apiKey);

  const response = await fetch(url, {
    headers: { "User-Agent": "TornCompanyReport by TheDawgLives" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Torn API request failed with HTTP ${response.status}.`);
  }
  return parseCompanyResponse(await response.json());
}
