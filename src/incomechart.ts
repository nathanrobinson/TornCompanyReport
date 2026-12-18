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

export interface IncomeChartStock {
  id: string;
  income: number | null;
  amount: number | null;
  raw: unknown;
}

export interface IncomeChartPoint {
  timestamp: number;
  day: string;
  income: number | null;
  stock: IncomeChartStock[];
  raw: unknown;
}

export interface CompanyIncomeChart {
  points: IncomeChartPoint[];
  totalIncome: number | null;
  totalAmount: number | null;
  raw: unknown;
}

export function parseCompanyIncomeChart(payload: unknown): CompanyIncomeChart {
  if (!isObject(payload)) throw new Error("Torn income chart returned an unexpected response.");
  if (isObject(payload.error)) {
    const message = typeof payload.error.error === "string" ? payload.error.error : "Unknown API error";
    throw new Error(`Torn income chart error ${String(payload.error.code)}: ${message}`);
  }
  const chart = payload.incomechart;
  if (!isObject(chart) || !Array.isArray(chart.chart)) {
    throw new Error("Torn income chart response did not include chart data.");
  }
  const points = chart.chart.map((value): IncomeChartPoint => {
    if (!isObject(value)) throw new Error("Torn income chart contains an invalid chart point.");
    const timestamp = asNumber(value.timestamp);
    if (timestamp === null || timestamp <= 0) {
      throw new Error("Torn income chart contains a point without a valid timestamp.");
    }
    const stock = Array.isArray(value.stock)
      ? value.stock.map((item): IncomeChartStock => {
          if (!isObject(item) || (typeof item.id !== "string" && typeof item.id !== "number")) {
            throw new Error("Torn income chart contains an invalid stock entry.");
          }
          return {
            id: String(item.id),
            income: asNumber(item.income),
            amount: asNumber(item.amount),
            raw: item,
          };
        })
      : [];
    return {
      timestamp,
      day: companyDay(new Date(timestamp * 1000)),
      income: asNumber(value.income),
      stock,
      raw: value,
    };
  });
  const totals = isObject(chart.totals) ? chart.totals : {};
  return {
    points,
    totalIncome: asNumber(totals.income),
    totalAmount: asNumber(totals.amount),
    raw: payload,
  };
}

export async function fetchCompanyIncomeChart(apiKey: string): Promise<CompanyIncomeChart> {
  const url = new URL("https://api.torn.com/v2/company/incomechart");
  url.searchParams.set("cat", "full");
  url.searchParams.set("sort", "ASC");
  const response = await fetch(url, {
    headers: {
      "User-Agent": "TornCompanyReport by TheDawgLives",
      Authorization: `ApiKey ${apiKey}`,
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Torn income chart request failed with HTTP ${response.status}.`);
  }
  return parseCompanyIncomeChart(await response.json());
}
