import assert from "node:assert/strict";
import test from "node:test";
import { fetchCompanySnapshot, parseCompanyResponse } from "./torn.js";

test("parses employee values and preserves fields returned by Torn", () => {
  const snapshot = parseCompanyResponse(
    {
      company: { ID: 42, name: "Example Co", advertising_budget: 500 },
      company_detailed: { advertising_budget: 500 },
      company_employees: {
        123: {
          name: "Alice",
          position: "Analyst",
          manual_labor: 12,
          intelligence: 34,
          endurance: 56,
          boosts: ["training"],
          effectiveness: {
            working_stats: 80,
            total: 89,
            addiction: 7,
            inactivity: -0.5,
            management: 4,
            director_education: 2,
            book: 3,
          },
        },
      },
      company_stock: {
        "Product A": {
          cost: 10,
          in_stock: 7,
          on_order: 3,
          price: 20,
          rrp: 25,
          sold_amount: 5,
          sold_worth: 100,
        },
      },
    },
    new Date("2026-01-02T17:30:00.000Z"),
  );

  assert.equal(snapshot.day, "2026-01-02");
  assert.equal(snapshot.companyId, "42");
  assert.equal(snapshot.advertisingBudget, 500);
  assert.equal(snapshot.stockPrice, 20);
  assert.equal(snapshot.stockAmount, 7);
  assert.equal(snapshot.stockSold, 5);
  assert.equal(snapshot.totalSales, 100);
  assert.deepEqual(snapshot.employees[0], {
    id: "123",
    positionId: null,
    name: "Alice",
    role: "Analyst",
    manualLabor: 12,
    intelligence: 34,
    endurance: 56,
    drugAddiction: 7,
    boosts: { manager: 4, director: 2, book: 3 },
    effectiveness: 89,
    workingStatsEffectiveness: 80,
    inactivity: -0.5,
    raw: {
      name: "Alice",
      position: "Analyst",
      manual_labor: 12,
      intelligence: 34,
      endurance: 56,
      boosts: ["training"],
      effectiveness: {
        working_stats: 80,
        total: 89,
        addiction: 7,
        inactivity: -0.5,
        management: 4,
        director_education: 2,
        book: 3,
      },
    },
  });
  assert.equal(snapshot.stockItems[0].name, "Product A");
  assert.equal(snapshot.stockItems[0].soldWorth, 100);

  const nextCompanyDay = parseCompanyResponse(
    { company: { ID: 42, name: "Example Co", employees: {} } },
    new Date("2026-01-02T18:30:00.000Z"),
  );
  assert.equal(nextCompanyDay.day, "2026-01-03");
});

test("reports Torn API errors and rejects responses without employee data", () => {
  assert.throws(
    () => parseCompanyResponse({ error: { code: 16, error: "Access level too low" } }),
    /Torn API error 16/,
  );
  assert.throws(() => parseCompanyResponse({ company: { name: "Example Co" } }), /did not include employee data/);
});

test("requests the selections needed for company metrics with the configured user agent", async () => {
  const originalFetch = globalThis.fetch;
  const requests: { url: URL; headers: Headers }[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    requests.push({ url, headers: new Headers(init?.headers) });
    const payload = url.pathname === "/v2/company/employees"
      ? {
          employees: [{
            id: 123,
            name: "Alice",
            position: { id: 101, name: "Analyst" },
            stats: { manual_labor: 12, intelligence: 34, endurance: 56 },
            effectiveness: { working_stats: 82, total: 89, addiction: 7, inactivity: -0.5 },
          }],
        }
      : url.pathname === "/v2/company/profile"
        ? { profile: { id: 42, name: "Example Co", type: { id: 1, name: "Retail Store" } } }
        : url.pathname === "/v2/torn/companies"
          ? {
              companies: [{
                id: 1,
                name: "Retail Store",
                positions: [{
                  id: 101,
                  name: "Analyst",
                  working_stats: {
                    required: { manual_labor: 10, intelligence: 20, endurance: 30 },
                    daily_gains: { manual_labor: 1, intelligence: 2, endurance: 3 },
                  },
                }],
              }],
            }
      : {
          company: { ID: 42, name: "Example Co" },
          company_employees: { 123: { name: "Alice", position: "Analyst" } },
          company_detailed: {},
          company_stock: {},
        };
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const snapshot = await fetchCompanySnapshot("test-key");
    assert.equal(requests.length, 4);
    assert.equal(requests[0].url.searchParams.get("selections"), "profile,employees,detailed,stock");
    assert.equal(requests[1].url.pathname, "/v2/company/employees");
    assert.equal(requests[2].url.pathname, "/v2/company/profile");
    assert.equal(requests[3].url.pathname, "/v2/torn/companies");
    assert.equal(requests[0].headers.get("user-agent"), "TornCompanyReport by TheDawgLives");
    assert.equal(requests[1].headers.get("user-agent"), "TornCompanyReport by TheDawgLives");
    assert.equal(requests[1].headers.get("authorization"), "ApiKey test-key");
    assert.equal(requests[2].headers.get("authorization"), "ApiKey test-key");
    assert.equal(requests[3].headers.get("authorization"), "ApiKey test-key");
    assert.equal(requests[1].url.searchParams.has("key"), false);
    assert.equal(snapshot.companyTypeId, 1);
    assert.equal(snapshot.companyTypeName, "Retail Store");
    assert.deepEqual(snapshot.roleRequirements, [{
      companyTypeId: 1,
      companyTypeName: "Retail Store",
      positionId: 101,
      positionName: "Analyst",
      requiredManualLabor: 10,
      requiredIntelligence: 20,
      requiredEndurance: 30,
    }]);
    assert.equal(snapshot.employees[0].manualLabor, 12);
    assert.equal(snapshot.employees[0].positionId, 101);
    assert.equal(snapshot.employees[0].drugAddiction, 7);
    assert.equal(snapshot.employees[0].workingStatsEffectiveness, 82);
    assert.equal(snapshot.employees[0].inactivity, -0.5);
    assert.equal(snapshot.employees[0].role, "Analyst");
    assert.ok("api_responses" in (snapshot.raw as Record<string, unknown>));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
