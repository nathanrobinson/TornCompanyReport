import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "./app.js";
import { openDatabase, saveCompanyIncomeChart, saveSnapshot } from "./database.js";
import { parseCompanyIncomeChart } from "./incomechart.js";
import type { CompanySnapshot } from "./types.js";

function snapshot(
  day: string,
  manualLabor: number,
  drugAddiction = 4,
  inactivity = 0,
): CompanySnapshot {
  return {
    capturedAt: `${day}T19:00:00.000Z`,
    day,
    companyId: "42",
    companyName: "Example Co",
    companyTypeId: 1,
    companyTypeName: "Retail Store",
    roleRequirements: [],
    advertisingBudget: null,
    stockPrice: null,
    stockAmount: null,
    stockSold: null,
    totalSales: null,
    employees: [{
      id: "123",
      positionId: 7,
      name: "Example Employee",
      role: "Worker",
      manualLabor,
      intelligence: 200,
      endurance: 300,
      drugAddiction,
      boosts: null,
      effectiveness: 85,
      workingStatsEffectiveness: 76,
      inactivity,
      raw: { effectiveness: { working_stats: 76, management: 4, director_education: 2, book: 3 } },
    }],
    stockItems: [],
    raw: {},
  };
}

test("serves an employee's daily history and reports unknown employees", async () => {
  const db = openDatabase(":memory:");
  const server = createApp(db).listen(0);
  try {
    await new Promise<void>((resolve) => server.once("listening", resolve));
    saveSnapshot(db, snapshot("2026-01-01", 100));
    saveSnapshot(db, snapshot("2026-01-02", 150));

    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const response = await fetch(`${baseUrl}/api/employees/123/history`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      employeeId: "123",
      history: [
        {
          day: "2026-01-01",
          name: "Example Employee",
          role: "Worker",
          manualLabor: 100,
          intelligence: 200,
          endurance: 300,
          drugAddiction: 4,
          effectiveness: 85,
          workingStatsEffectiveness: 76,
          inactivity: 0,
          managerBoost: 4,
          directorBoost: 2,
          bookBoost: 3,
        },
        {
          day: "2026-01-02",
          name: "Example Employee",
          role: "Worker",
          manualLabor: 150,
          intelligence: 200,
          endurance: 300,
          drugAddiction: 4,
          effectiveness: 85,
          workingStatsEffectiveness: 76,
          inactivity: 0,
          managerBoost: 4,
          directorBoost: 2,
          bookBoost: 3,
        },
      ],
    });

    const missingResponse = await fetch(`${baseUrl}/api/employees/999/history`);
    assert.equal(missingResponse.status, 404);

    const daysAgo = (days: number) =>
      new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    saveSnapshot(db, snapshot(daysAgo(8), 100, -11));
    const recentSnapshot = snapshot(daysAgo(2), 150, -8, -0.5);
    recentSnapshot.employees.push({
      ...recentSnapshot.employees[0],
      id: "456",
      name: "Threshold Employee",
      drugAddiction: -10.01,
      inactivity: 0,
    });
    saveSnapshot(db, recentSnapshot);
    const todaySnapshot = snapshot(daysAgo(0), 200, -10);
    todaySnapshot.employees.push({
      ...todaySnapshot.employees[0],
      id: "456",
      name: "Threshold Employee",
      drugAddiction: -8,
    });
    todaySnapshot.employees.push({
      ...todaySnapshot.employees[0],
      id: "789",
      name: "Company Director",
      role: "Director",
      drugAddiction: -99,
      inactivity: -1,
    });
    saveSnapshot(db, todaySnapshot);
    const directorHistoryResponse = await fetch(`${baseUrl}/api/employees/789/history`);
    assert.equal(directorHistoryResponse.status, 404);

    const reportResponse = await fetch(`${baseUrl}/api/report`);
    const report = await reportResponse.json() as {
      snapshots: { day: string; totalAddiction: number | null }[];
      employees: Record<string, unknown>[];
      observedRoles: { companyTypeId: number; positionId: number; positionName: string }[];
      events: Record<string, unknown>[];
      analysis: {
        effectiveness: { observations: number };
        effectivenessByPosition: Record<string, { observations: number }>;
      };
      incomeChart: {
        points: { day: string; income: number; stock: { id: string; amount: number }[] }[];
        latestBackfill: { fetchedAt: string };
      };
    };
    assert.equal(reportResponse.status, 200);
    assert.equal(report.snapshots.at(-1)?.totalAddiction, -18);
    assert.equal(report.employees.length, 2);
    assert.equal(report.employees.some((employee) => employee.name === "Company Director"), false);
    assert.equal(report.employees[0].drugAddiction, -10);
    assert.equal(report.employees[0].addictionAlert, false);
    assert.equal(report.employees[0].inactiveWithin7Days, true);
    assert.equal(report.employees[1].addictionAlert, true);
    assert.equal(report.employees[1].inactiveWithin7Days, false);
    assert.equal(report.events.some((event) => event.employeeName === "Company Director"), false);
    assert.equal(report.analysis.effectiveness.observations, 7);
    assert.equal(report.analysis.effectivenessByPosition["1:7"].observations, 7);
    assert.deepEqual(report.observedRoles, [{ companyTypeId: 1, positionId: 7, positionName: "Worker" }]);
    assert.equal(report.employees[0].workingStatsEffectiveness, 76);
    assert.deepEqual(report.employees[0].boosts, { manager: 4, director: 2, book: 3 });
    saveCompanyIncomeChart(db, parseCompanyIncomeChart({
      incomechart: {
        chart: [{
          timestamp: Date.parse("2026-01-02T00:00:00.000Z") / 1000,
          income: 1200,
          stock: [{ id: 5, income: 700, amount: 3 }],
        }],
        totals: { income: 1200, amount: 3 },
      },
    }), "2026-01-03T00:00:00.000Z");
    const incomeReportResponse = await fetch(`${baseUrl}/api/report`);
    const incomeReport = await incomeReportResponse.json() as typeof report;
    assert.deepEqual(incomeReport.incomeChart.points, [{
      timestamp: Date.parse("2026-01-02T00:00:00.000Z") / 1000,
      day: "2026-01-02",
      income: 1200,
      stock: [{
        id: "5",
        income: 700,
        amount: 3,
        raw: { id: 5, income: 700, amount: 3 },
      }],
    }]);
    assert.equal(incomeReport.incomeChart.latestBackfill.fetchedAt, "2026-01-03T00:00:00.000Z");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    db.close();
  }
});
