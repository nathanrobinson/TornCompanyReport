import type {
  CompanySnapshot,
  CompanyRoleRequirement,
  EmployeeEffectivenessBoosts,
  EmployeeSnapshot,
  StockItemSnapshot,
} from "./types.js";
import { companyDay } from "./company-day.js";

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

export function parseEffectivenessBoosts(value: unknown): EmployeeEffectivenessBoosts | null {
  if (!isObject(value)) return null;
  const effectiveness = isObject(value.effectiveness) ? value.effectiveness : value;
  const boosts = {
    manager: asNumber(effectiveness.management),
    director: asNumber(effectiveness.director_education),
    book: asNumber(effectiveness.book),
  };
  return Object.values(boosts).some((boost) => boost !== null) ? boosts : null;
}

export function parseWorkingStatsEffectiveness(value: unknown): number | null {
  if (!isObject(value)) return null;
  const effectiveness = isObject(value.effectiveness) ? value.effectiveness : value;
  return asNumber(effectiveness.working_stats);
}

export function parseTornCompanyRequirements(payload: unknown): CompanyRoleRequirement[] {
  if (!isObject(payload) || !Array.isArray(payload.companies)) {
    throw new Error("Torn company reference data did not include company types.");
  }
  const requirements: CompanyRoleRequirement[] = [];
  for (const companyValue of payload.companies) {
    if (!isObject(companyValue)) throw new Error("Torn company reference data contains an invalid company type.");
    const companyTypeId = asNumber(companyValue.id);
    if (companyTypeId === null || typeof companyValue.name !== "string" || !Array.isArray(companyValue.positions)) {
      throw new Error("Torn company reference data contains an invalid company type.");
    }
    for (const positionValue of companyValue.positions) {
      if (!isObject(positionValue) || typeof positionValue.name !== "string") {
        throw new Error(`Torn company type ${companyValue.name} contains an invalid position.`);
      }
      const positionId = asNumber(positionValue.id);
      const workingStats = positionValue.working_stats;
      const required = isObject(workingStats) ? workingStats.required : null;
      const manualLabor = isObject(required) ? asNumber(required.manual_labor) : null;
      const intelligence = isObject(required) ? asNumber(required.intelligence) : null;
      const endurance = isObject(required) ? asNumber(required.endurance) : null;
      if (
        positionId === null ||
        manualLabor === null ||
        intelligence === null ||
        endurance === null
      ) {
        throw new Error(`Torn position ${positionValue.name} is missing its public minimum requirements.`);
      }
      requirements.push({
        companyTypeId,
        companyTypeName: companyValue.name,
        positionId,
        positionName: positionValue.name,
        requiredManualLabor: manualLabor,
        requiredIntelligence: intelligence,
        requiredEndurance: endurance,
      });
    }
  }
  if (!requirements.length) throw new Error("Torn company reference data contains no position requirements.");
  return requirements;
}

function parseEmployee(id: string, value: unknown): EmployeeSnapshot {
  const employee = isObject(value) ? value : {};
  const stats = employee.stats;
  const workStats = employee.working_stats ?? employee.work_stats;
  const effectiveness = employee.effectiveness;
  const employeeSources = [stats, workStats, employee];
  const position = employee.position;

  return {
    id: String(employee.id ?? employee.ID ?? id),
    positionId: isObject(position) ? asNumber(position.id) : null,
    name: firstString([employee], ["name", "full_name"]) ?? id,
    role:
      firstString([employee], ["role"]) ??
      firstString([position], ["name"]) ??
      firstString([employee], ["position"]),
    manualLabor: firstNumber(employeeSources, ["manual_labor", "manualLabor"]),
    intelligence: firstNumber(employeeSources, ["intelligence"]),
    endurance: firstNumber(employeeSources, ["endurance"]),
    drugAddiction: firstNumber(
      [employee, effectiveness, stats],
      ["drug_addiction", "drugAddiction", "drug addiction", "addiction"],
    ),
    boosts: parseEffectivenessBoosts(effectiveness),
    effectiveness:
      asNumber(isObject(effectiveness) ? effectiveness.total : effectiveness) ??
      firstNumber([employee], ["total_effectiveness"]),
    workingStatsEffectiveness: parseWorkingStatsEffectiveness(effectiveness),
    inactivity: firstNumber([effectiveness, employee], ["inactivity"]),
    raw: value,
  };
}

function entries(value: unknown): [string, unknown][] {
  if (Array.isArray(value)) {
    return value.map((employee, index) => {
      const id = isObject(employee) ? employee.id ?? employee.ID ?? index : index;
      return [String(id), employee];
    });
  }
  return isObject(value) ? Object.entries(value) : [];
}

function sumStockField(items: StockItemSnapshot[], key: "inStock" | "soldAmount" | "soldWorth"): number | null {
  const values = items.map((item) => item[key]).filter((value): value is number => value !== null);
  return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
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
  const companyProfile = isObject(payload.company_profile) ? payload.company_profile : {};
  const profile = isObject(companyProfile.profile) ? companyProfile.profile : companyProfile;
  const companyType = isObject(profile.type) ? profile.type : {};
  const employeeData = payload.company_employees ?? payload.employees;
  const profileEmployeeData = company.employees;
  if (
    !isObject(employeeData) &&
    !Array.isArray(employeeData) &&
    !isObject(profileEmployeeData) &&
    !Array.isArray(profileEmployeeData)
  ) {
    throw new Error("Torn API response did not include employee data.");
  }

  const employeeMap = new Map<string, unknown>();
  for (const [id, employee] of entries(profileEmployeeData)) employeeMap.set(id, employee);
  for (const [id, employee] of entries(employeeData)) {
    const previous = employeeMap.get(id);
    employeeMap.set(id, isObject(previous) && isObject(employee) ? { ...previous, ...employee } : employee);
  }
  const employees = [...employeeMap].map(([id, employee]) => parseEmployee(id, employee));

  const stockData = payload.company_stock ?? payload.stock;
  const stockItems: StockItemSnapshot[] = entries(stockData).map(([name, value]) => {
    const item = isObject(value) ? value : {};
    return {
      name,
      cost: firstNumber([item], ["cost"]),
      inStock: firstNumber([item], ["in_stock"]),
      onOrder: firstNumber([item], ["on_order"]),
      price: firstNumber([item], ["price"]),
      rrp: firstNumber([item], ["rrp"]),
      soldAmount: firstNumber([item], ["sold_amount"]),
      soldWorth: firstNumber([item], ["sold_worth"]),
      raw: value,
    };
  });
  const detailed = payload.company_detailed ?? payload.detailed;
  const stockPrices = stockItems.map((item) => item.price).filter((value): value is number => value !== null);

  const capturedAt = now.toISOString();
  const companySources = [company, payload];
  const detailedSources = [detailed, company, payload];
  const companyId = firstValue(companySources, ["ID", "id"]);
  return {
    capturedAt,
    day: companyDay(now),
    companyId:
      typeof companyId === "string" || typeof companyId === "number" ? String(companyId) : null,
    companyName: firstString(companySources, ["name"]),
    companyTypeId: asNumber(companyType.id) ?? firstNumber([profile, company], ["company_type"]),
    companyTypeName: firstString([companyType], ["name"]),
    roleRequirements: payload.torn_companies === undefined ? [] : parseTornCompanyRequirements(payload.torn_companies),
    advertisingBudget: firstNumber(detailedSources, ["advertising_budget", "ad_budget"]),
    stockPrice: stockPrices.length
      ? stockPrices.reduce((sum, price) => sum + price, 0) / stockPrices.length
      : firstNumber(companySources, ["stock_price", "price_per_stock"]),
    stockAmount: sumStockField(stockItems, "inStock") ?? firstNumber(companySources, ["stock_amount", "stock_quantity"]),
    stockSold: sumStockField(stockItems, "soldAmount") ?? firstNumber(companySources, ["stock_sold", "stock_sold_today"]),
    totalSales: sumStockField(stockItems, "soldWorth") ?? firstNumber(companySources, ["total_sales", "sales_total"]),
    employees,
    stockItems,
    raw: payload,
  };
}

export async function fetchCompanySnapshot(apiKey: string): Promise<CompanySnapshot> {
  const headers = { "User-Agent": "TornCompanyReport by TheDawgLives" };
  const companyUrl = new URL("https://api.torn.com/company/");
  companyUrl.searchParams.set("selections", "profile,employees,detailed,stock");
  companyUrl.searchParams.set("key", apiKey);

  const companyResponse = await fetch(companyUrl, {
    headers,
    signal: AbortSignal.timeout(20_000),
  });
  if (!companyResponse.ok) {
    throw new Error(`Torn API company request failed with HTTP ${companyResponse.status}.`);
  }
  const companyPayload: unknown = await companyResponse.json();
  const companySnapshot = parseCompanyResponse(companyPayload);
  if (!companySnapshot.companyId) {
    throw new Error("Torn API company response did not include a company ID.");
  }

  const authorizedHeaders = { ...headers, Authorization: `ApiKey ${apiKey}` };
  const employeeUrl = new URL("https://api.torn.com/v2/company/employees");
  const profileUrl = new URL("https://api.torn.com/v2/company/profile");
  const companiesUrl = new URL("https://api.torn.com/v2/torn/companies");
  const [employeePayload, profilePayload, companiesPayload] = await Promise.all([
    fetchV2Payload(employeeUrl, authorizedHeaders, "employee"),
    fetchV2Payload(profileUrl, authorizedHeaders, "company profile"),
    fetchV2Payload(companiesUrl, authorizedHeaders, "company reference"),
  ]);
  const roleRequirements = parseTornCompanyRequirements(companiesPayload);
  const profile = isObject(profilePayload.profile) ? profilePayload.profile : null;
  const companyType = profile && isObject(profile.type) ? profile.type : null;
  const companyTypeId = companyType ? asNumber(companyType.id) : null;
  if (companyTypeId === null) throw new Error("Torn company profile did not include a company type ID.");
  if (!roleRequirements.some((requirement) => requirement.companyTypeId === companyTypeId)) {
    throw new Error(`Torn company reference data did not include company type ${companyTypeId}.`);
  }

  const employees = employeePayload.employees ?? employeePayload.company_employees;
  if (!isObject(employees) && !Array.isArray(employees)) {
    throw new Error("Torn API employee endpoint did not include employee stats.");
  }
  const mergedPayload = {
    ...(companyPayload as JsonObject),
    company_employees: employees,
    company_profile: profilePayload,
    torn_companies: companiesPayload,
    api_responses: {
      company: companyPayload,
      employees: employeePayload,
      companyProfile: profilePayload,
      tornCompanies: companiesPayload,
      employeeAuth: "authorization_header",
    },
  };
  return parseCompanyResponse(mergedPayload);
}

async function fetchV2Payload(
  url: URL,
  headers: Record<string, string>,
  requestName: string,
): Promise<JsonObject> {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Torn ${requestName} request failed with HTTP ${response.status}.`);
  }
  const payload: unknown = await response.json();
  if (!isObject(payload)) {
    throw new Error(`Torn ${requestName} endpoint returned an unexpected response.`);
  }
  if (isObject(payload.error)) {
    const code = payload.error.code;
    const message = typeof payload.error.error === "string" ? payload.error.error : "Unknown API error";
    throw new Error(`Torn ${requestName} error ${String(code)}: ${message}`);
  }
  return payload;
}
