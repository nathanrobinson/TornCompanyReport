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
          employees: [{
            stats: { manual_labor: 1, intelligence: 1, endurance: 1 },
            effectiveness: { addiction: 0, inactivity: 0, total: 1 },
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
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        company: { ID: 42, name: "Example Co" },
        company_employees: {},
        company_detailed: { advertising_budget: 750 },
        company_stock: {
          Product: { cost: 5, in_stock: 4, on_order: 0, price: 10, rrp: 12, sold_amount: 2, sold_worth: 20 },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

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
