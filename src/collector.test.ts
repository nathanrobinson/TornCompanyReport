import assert from "node:assert/strict";
import test from "node:test";
import { companyDay } from "./company-day.js";
import { collectOnce } from "./collector.js";
import { openDatabase, saveSnapshot } from "./database.js";

test("skips a second collection on the same company day without calling Torn", async () => {
  const db = openDatabase(":memory:");
  const today = companyDay();
  saveSnapshot(db, {
    capturedAt: `${today}T19:00:00.000Z`,
    day: today,
    companyId: "42",
    companyName: "Example Co",
    companyTypeId: null,
    companyTypeName: null,
    roleRequirements: [],
    advertisingBudget: null,
    stockPrice: null,
    stockAmount: null,
    stockSold: null,
    totalSales: null,
    employees: [],
    stockItems: [],
    raw: {
      company_detailed: {},
      company_stock: {},
      api_responses: {
        company: {},
        companyProfile: {},
        tornCompanies: {},
        employees: {
          employees: [{
            stats: { manual_labor: 1, intelligence: 1, endurance: 1 },
            effectiveness: { working_stats: 1, addiction: 0, inactivity: 0, total: 1 },
          }],
        },
        employeeAuth: "authorization_header",
      },
    },
  });

  try {
    await collectOnce(db, "unused");
    const run = db.prepare("SELECT status, message FROM collection_runs").get() as {
      status: string;
      message: string;
    };
    assert.equal(run.status, "skipped");
    assert.equal(run.message, "Today's snapshot already exists.");
  } finally {
    db.close();
  }
});

test("refreshes today's old snapshot with newly requested company selections", async () => {
  const db = openDatabase(":memory:");
  const today = companyDay();
  saveSnapshot(db, {
    capturedAt: `${today}T18:00:00.000Z`,
    day: today,
    companyId: "42",
    companyName: "Example Co",
    companyTypeId: null,
    companyTypeName: null,
    roleRequirements: [],
    advertisingBudget: null,
    stockPrice: null,
    stockAmount: null,
    stockSold: null,
    totalSales: null,
    employees: [],
    stockItems: [],
    raw: {
      company_detailed: {},
      company_stock: {},
      api_responses: {
        company: {},
        employees: {
          employees: [{ id: 1, name: "Employee", position: { name: "Worker" } }],
        },
        employeeAuth: "authorization_header",
      },
    },
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const payload = url.pathname === "/v2/company/employees"
      ? { employees: [] }
      : url.pathname === "/v2/company/profile"
        ? { profile: { id: 42, name: "Example Co", type: { id: 1, name: "Retail Store" } } }
        : url.pathname === "/v2/torn/companies"
          ? { companies: [{
              id: 1,
              name: "Retail Store",
              positions: [{
                id: 1,
                name: "Worker",
                working_stats: {
                  required: { manual_labor: 1, intelligence: 1, endurance: 1 },
                  daily_gains: { manual_labor: 0, intelligence: 0, endurance: 0 },
                },
              }],
            }] }
      : {
        company: { ID: 42, name: "Example Co" },
        company_employees: {},
        company_detailed: { advertising_budget: 750 },
        company_stock: {
          Product: { cost: 5, in_stock: 4, on_order: 0, price: 10, rrp: 12, sold_amount: 2, sold_worth: 20 },
        },
      };
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    await collectOnce(db, "test-key");
    const updated = db
      .prepare("SELECT advertising_budget AS advertisingBudget FROM company_snapshots WHERE day = ?")
      .get(today) as { advertisingBudget: number };
    assert.equal(updated.advertisingBudget, 750);
    assert.equal(
      (db.prepare("SELECT COUNT(*) AS count FROM company_stock_snapshots").get() as { count: number }).count,
      1,
    );
    assert.equal(
      (db.prepare("SELECT COUNT(*) AS count FROM employee_events").get() as { count: number }).count,
      0,
    );
  } finally {
    globalThis.fetch = originalFetch;
    db.close();
  }
});
