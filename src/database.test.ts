import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, saveCompanyIncomeChart, saveSnapshot } from "./database.js";
import type { CompanySnapshot } from "./types.js";
import { parseCompanyIncomeChart } from "./incomechart.js";

function snapshot(day: string, ids: string[]): CompanySnapshot {
  return {
    capturedAt: `${day}T19:00:00.000Z`,
    day,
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
    employees: ids.map((id) => ({
      id,
      positionId: null,
      name: `Employee ${id}`,
      role: "Worker",
      manualLabor: null,
      intelligence: null,
      endurance: null,
      drugAddiction: null,
      boosts: null,
      effectiveness: null,
      workingStatsEffectiveness: null,
      inactivity: null,
      raw: {},
    })),
    stockItems: [{
      name: "Product",
      cost: 1,
      inStock: 4,
      onOrder: 0,
      price: 9,
      rrp: 10,
      soldAmount: 2,
      soldWorth: 18,
      raw: {},
    }],
    raw: {},
  };
}

test("stores daily employee history and observes joins and departures", () => {
  const db = openDatabase(":memory:");
  try {
    saveSnapshot(db, snapshot("2026-01-01", ["1", "2"]));
    saveSnapshot(db, snapshot("2026-01-02", ["2", "3"]));

    const events = db
      .prepare("SELECT employee_id, event_type FROM employee_events ORDER BY id")
      .all() as { employee_id: string; event_type: string }[];
    assert.deepEqual(events, [
      { employee_id: "1", event_type: "first_observed" },
      { employee_id: "2", event_type: "first_observed" },
      { employee_id: "3", event_type: "joined" },
      { employee_id: "1", event_type: "left" },
    ]);

    const count = (db.prepare("SELECT COUNT(*) AS count FROM employee_snapshots").get() as { count: number })
      .count;
    assert.equal(count, 4);
    const stockCount = (
      db.prepare("SELECT COUNT(*) AS count FROM company_stock_snapshots").get() as { count: number }
    ).count;
    assert.equal(stockCount, 2);
    assert.throws(() => saveSnapshot(db, snapshot("2026-01-02", ["2"])), /already exists/);

    const refreshed = snapshot("2026-01-02", ["2", "3"]);
    refreshed.advertisingBudget = 750;
    refreshed.stockItems[0].price = 99;
    saveSnapshot(db, refreshed, true);
    const updated = db
      .prepare("SELECT advertising_budget AS advertisingBudget FROM company_snapshots WHERE day = ?")
      .get("2026-01-02") as { advertisingBudget: number };
    assert.equal(updated.advertisingBudget, 750);
    assert.equal(
      (db.prepare("SELECT COUNT(*) AS count FROM employee_events").get() as { count: number }).count,
      4,
    );
    assert.equal(
      (db.prepare("SELECT price FROM company_stock_snapshots WHERE day = ?").get("2026-01-02") as { price: number })
        .price,
      99,
    );
  } finally {
    db.close();
  }
});

test("does not create employee membership events for the Director", () => {
  const db = openDatabase(":memory:");
  try {
    const first = snapshot("2026-01-01", ["director", "1"]);
    first.employees[0].role = "Director";
    first.employees[0].name = "Company Director";
    saveSnapshot(db, first);
    saveSnapshot(db, snapshot("2026-01-02", ["1"]));

    const events = db
      .prepare("SELECT employee_id, event_type FROM employee_events ORDER BY id")
      .all() as { employee_id: string; event_type: string }[];
    assert.deepEqual(events, [{ employee_id: "1", event_type: "first_observed" }]);
  } finally {
    db.close();
  }
});

test("migrates the inactivity component from existing raw employee snapshots", () => {
  const directory = mkdtempSync(join(tmpdir(), "torn-company-report-"));
  const path = join(directory, "legacy.sqlite");
  const legacyDb = new Database(path);
  legacyDb.exec(`
    CREATE TABLE company_snapshots (day TEXT PRIMARY KEY);
    CREATE TABLE employee_snapshots (
      day TEXT NOT NULL REFERENCES company_snapshots(day),
      employee_id TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT,
      manual_labor REAL,
      intelligence REAL,
      endurance REAL,
      drug_addiction REAL,
      boosts TEXT,
      effectiveness REAL,
      raw_json TEXT NOT NULL,
      PRIMARY KEY (day, employee_id)
    );
    INSERT INTO company_snapshots (day) VALUES ('2026-01-01');
    INSERT INTO employee_snapshots (day, employee_id, name, raw_json)
    VALUES ('2026-01-01', '123', 'Employee', '{"effectiveness":{"inactivity":-0.5}}');
  `);
  legacyDb.close();

  const db = openDatabase(path);
  try {
    const row = db
      .prepare("SELECT inactivity FROM employee_snapshots WHERE employee_id = ?")
      .get("123") as { inactivity: number };
    assert.equal(row.inactivity, -0.5);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("backfills company type, position ID, and working-stats effectiveness from existing raw snapshots", () => {
  const directory = mkdtempSync(join(tmpdir(), "torn-company-report-"));
  const path = join(directory, "legacy-meta.sqlite");
  const legacyDb = new Database(path);
  legacyDb.exec(`
    CREATE TABLE company_snapshots (
      day TEXT PRIMARY KEY,
      captured_at TEXT NOT NULL,
      company_id TEXT,
      company_name TEXT,
      company_type_id INTEGER,
      company_type_name TEXT,
      advertising_budget REAL,
      stock_price REAL,
      stock_amount REAL,
      stock_sold REAL,
      total_sales REAL,
      raw_json TEXT NOT NULL
    );
    CREATE TABLE employee_snapshots (
      day TEXT NOT NULL REFERENCES company_snapshots(day),
      employee_id TEXT NOT NULL,
      position_id INTEGER,
      name TEXT NOT NULL,
      role TEXT,
      manual_labor REAL,
      intelligence REAL,
      endurance REAL,
      drug_addiction REAL,
      boosts TEXT,
      effectiveness REAL,
      inactivity REAL,
      raw_json TEXT NOT NULL,
      PRIMARY KEY (day, employee_id)
    );
    INSERT INTO company_snapshots (day, captured_at, company_type_id, company_type_name, raw_json)
    VALUES ('2026-01-01', '2026-01-01T19:00:00.000Z', NULL, NULL, '{"company":{"company_type":32}}');
    INSERT INTO employee_snapshots (day, employee_id, position_id, name, raw_json)
    VALUES ('2026-01-01', '123', NULL, 'Employee', '{"position":{"id":271,"name":"Salesperson"},"effectiveness":{"working_stats":122,"total":127,"addiction":-2}}');
  `);
  legacyDb.close();

  const db = openDatabase(path);
  try {
    const company = db
      .prepare("SELECT company_type_id AS companyTypeId FROM company_snapshots WHERE day = ?")
      .get("2026-01-01") as { companyTypeId: number | null };
    const employee = db
      .prepare("SELECT position_id AS positionId, working_stats_effectiveness AS workingStatsEffectiveness FROM employee_snapshots WHERE employee_id = ?")
      .get("123") as { positionId: number | null; workingStatsEffectiveness: number | null };
    assert.equal(company.companyTypeId, 32);
    assert.equal(employee.positionId, 271);
    assert.equal(employee.workingStatsEffectiveness, 122);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("upserts income chart history without changing company snapshots", () => {
  const db = openDatabase(":memory:");
  try {
    saveSnapshot(db, snapshot("2026-01-01", ["1"]));
    const chart = parseCompanyIncomeChart({
      incomechart: {
        chart: [{
          timestamp: Date.parse("2026-01-02T00:00:00.000Z") / 1000,
          income: 1200,
          stock: [{ id: 5, income: 700, amount: 3 }],
        }],
        totals: { income: 1200, amount: 3 },
      },
    });
    saveCompanyIncomeChart(db, chart, "2026-01-03T00:00:00.000Z");
    const updatedChart = parseCompanyIncomeChart({
      incomechart: {
        chart: [{
          timestamp: Date.parse("2026-01-02T00:00:00.000Z") / 1000,
          income: 1500,
          stock: [{ id: 5, income: 900, amount: 4 }],
        }],
        totals: { income: 1500, amount: 4 },
      },
    });
    saveCompanyIncomeChart(db, updatedChart, "2026-01-04T00:00:00.000Z");

    const point = db
      .prepare("SELECT day, income, stock_json AS stockJson FROM company_income_points")
      .get() as { day: string; income: number; stockJson: string };
    assert.equal(point.day, "2026-01-02");
    assert.equal(point.income, 1500);
    assert.equal(JSON.parse(point.stockJson)[0].amount, 4);
    assert.equal(
      (db.prepare("SELECT COUNT(*) AS count FROM company_income_points").get() as { count: number }).count,
      1,
    );
    assert.equal(
      (db.prepare("SELECT COUNT(*) AS count FROM incomechart_backfill_runs").get() as { count: number }).count,
      2,
    );
    assert.equal(
      (db.prepare("SELECT COUNT(*) AS count FROM company_snapshots").get() as { count: number }).count,
      1,
    );
  } finally {
    db.close();
  }
});
