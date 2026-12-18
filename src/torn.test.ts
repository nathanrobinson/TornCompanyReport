import assert from "node:assert/strict";
import test from "node:test";
import { parseCompanyResponse } from "./torn.js";

test("parses employee values and preserves fields returned by Torn", () => {
  const snapshot = parseCompanyResponse(
    {
      company: { ID: 42, name: "Example Co", advertising_budget: 500 },
      employees: {
        123: {
          name: "Alice",
          position: "Analyst",
          stats: { manual_labor: 12, intelligence: 34, endurance: 56 },
          addiction: 7,
          boosts: ["training"],
          effectiveness: { total: 89 },
        },
      },
    },
    new Date("2026-01-02T19:00:00.000Z"),
  );

  assert.equal(snapshot.day, "2026-01-02");
  assert.equal(snapshot.companyId, "42");
  assert.equal(snapshot.advertisingBudget, 500);
  assert.deepEqual(snapshot.employees[0], {
    id: "123",
    name: "Alice",
    role: "Analyst",
    manualLabor: 12,
    intelligence: 34,
    endurance: 56,
    drugAddiction: 7,
    boosts: '["training"]',
    effectiveness: 89,
    raw: {
      name: "Alice",
      position: "Analyst",
      stats: { manual_labor: 12, intelligence: 34, endurance: 56 },
      addiction: 7,
      boosts: ["training"],
      effectiveness: { total: 89 },
    },
  });
  assert.equal(snapshot.stockPrice, null);
});

test("reports Torn API errors and rejects responses without employee data", () => {
  assert.throws(
    () => parseCompanyResponse({ error: { code: 16, error: "Access level too low" } }),
    /Torn API error 16/,
  );
  assert.throws(() => parseCompanyResponse({ company: { name: "Example Co" } }), /did not include employee data/);
});
