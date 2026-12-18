import assert from "node:assert/strict";
import test from "node:test";
import { fetchCompanyIncomeChart, parseCompanyIncomeChart } from "./incomechart.js";

test("parses full company income history and per-stock amounts", () => {
  const chart = parseCompanyIncomeChart({
    incomechart: {
      chart: [{
        timestamp: 1767312000,
        income: 1200,
        stock: [{ id: 5, income: 700, amount: 3 }],
      }],
      totals: { income: 1200, amount: 3 },
    },
  });

  assert.equal(chart.points[0].day, new Date(1767312000 * 1000).toISOString().slice(0, 10));
  assert.equal(chart.points[0].income, 1200);
  assert.deepEqual(chart.points[0].stock.map(({ id, income, amount }) => ({ id, income, amount })), [
    { id: "5", income: 700, amount: 3 },
  ]);
  assert.equal(chart.totalIncome, 1200);
  assert.throws(() => parseCompanyIncomeChart({ error: { code: 16, error: "Access denied" } }), /Access denied/);
  assert.throws(() => parseCompanyIncomeChart({ incomechart: { chart: [{}] } }), /valid timestamp/);
});

test("requests the full income chart with the configured user agent and auth header", async () => {
  const originalFetch = globalThis.fetch;
  const requests: { url: URL; headers: Headers }[] = [];
  globalThis.fetch = async (input, init) => {
    requests.push({
      url: new URL(input instanceof Request ? input.url : String(input)),
      headers: new Headers(init?.headers),
    });
    return new Response(JSON.stringify({
      incomechart: {
        chart: [{ timestamp: 1767312000, income: 1200, stock: [] }],
        totals: { income: 1200, amount: 0 },
      },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    await fetchCompanyIncomeChart("test-key");
    const request = requests[0];
    assert.ok(request);
    assert.equal(request.url.pathname, "/v2/company/incomechart");
    assert.equal(request.url.searchParams.get("cat"), "full");
    assert.equal(request.url.searchParams.get("sort"), "ASC");
    assert.equal(request.headers.get("authorization"), "ApiKey test-key");
    assert.equal(request.headers.get("user-agent"), "TornCompanyReport by TheDawgLives");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
