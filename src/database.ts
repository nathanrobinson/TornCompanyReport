import Database from "better-sqlite3";
import { dirname, resolve } from "node:path";
import { mkdirSync } from "node:fs";
import { isDirectorRole } from "./employee-utils.js";
import type { CompanyIncomeChart } from "./incomechart.js";
import type { CompanySnapshot } from "./types.js";

export type CompanyDatabase = Database.Database;

export function openDatabase(path: string): CompanyDatabase {
  if (path !== ":memory:") {
    const resolvedPath = resolve(path);
    mkdirSync(dirname(resolvedPath), { recursive: true });
    path = resolvedPath;
  }
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS company_snapshots (
      day TEXT PRIMARY KEY,
      captured_at TEXT NOT NULL,
      company_id TEXT,
      company_name TEXT,
      advertising_budget REAL,
      stock_price REAL,
      stock_amount REAL,
      stock_sold REAL,
      total_sales REAL,
      raw_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS employee_snapshots (
      day TEXT NOT NULL REFERENCES company_snapshots(day) ON DELETE CASCADE,
      employee_id TEXT NOT NULL,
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
    CREATE TABLE IF NOT EXISTS company_stock_snapshots (
      day TEXT NOT NULL REFERENCES company_snapshots(day) ON DELETE CASCADE,
      item_name TEXT NOT NULL,
      cost REAL,
      in_stock REAL,
      on_order REAL,
      price REAL,
      rrp REAL,
      sold_amount REAL,
      sold_worth REAL,
      raw_json TEXT NOT NULL,
      PRIMARY KEY (day, item_name)
    );
    CREATE TABLE IF NOT EXISTS company_income_points (
      timestamp INTEGER PRIMARY KEY,
      day TEXT NOT NULL,
      income REAL,
      stock_json TEXT NOT NULL,
      raw_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS company_income_points_day_idx ON company_income_points(day);
    CREATE TABLE IF NOT EXISTS incomechart_backfill_runs (
      id INTEGER PRIMARY KEY,
      fetched_at TEXT NOT NULL,
      total_income REAL,
      total_amount REAL,
      raw_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS employee_events (
      id INTEGER PRIMARY KEY,
      employee_id TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      event_type TEXT NOT NULL CHECK (event_type IN ('first_observed', 'joined', 'left')),
      observed_at TEXT NOT NULL,
      day TEXT NOT NULL REFERENCES company_snapshots(day) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS employee_events_day_idx ON employee_events(day);
    CREATE TABLE IF NOT EXISTS collection_runs (
      id INTEGER PRIMARY KEY,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      status TEXT NOT NULL CHECK (status IN ('running', 'success', 'failed', 'skipped')),
      message TEXT
    );
  `);
  const employeeColumns = db.prepare("PRAGMA table_info(employee_snapshots)").all() as { name: string }[];
  if (!employeeColumns.some((column) => column.name === "inactivity")) {
    db.exec("ALTER TABLE employee_snapshots ADD COLUMN inactivity REAL");
    const rows = db
      .prepare("SELECT day, employee_id AS employeeId, raw_json AS rawJson FROM employee_snapshots")
      .all() as { day: string; employeeId: string; rawJson: string }[];
    const updateInactivity = db.prepare(
      "UPDATE employee_snapshots SET inactivity = ? WHERE day = ? AND employee_id = ?",
    );
    db.transaction(() => {
      for (const row of rows) {
        const parsed: unknown = JSON.parse(row.rawJson);
        const employee =
          typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
            ? parsed as Record<string, unknown>
            : {};
        const effectiveness = employee.effectiveness;
        const value =
          typeof effectiveness === "object" && effectiveness !== null
            ? (effectiveness as Record<string, unknown>).inactivity
            : employee.inactivity;
        const inactivity =
          typeof value === "number" && Number.isFinite(value)
            ? value
            : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))
              ? Number(value)
              : null;
        updateInactivity.run(inactivity, row.day, row.employeeId);
      }
    })();
  }
  return db;
}

export function saveCompanyIncomeChart(
  db: CompanyDatabase,
  chart: CompanyIncomeChart,
  fetchedAt = new Date().toISOString(),
): void {
  const upsertPoint = db.prepare(`
    INSERT INTO company_income_points (timestamp, day, income, stock_json, raw_json)
    VALUES (@timestamp, @day, @income, @stockJson, @rawJson)
    ON CONFLICT(timestamp) DO UPDATE SET
      day = excluded.day, income = excluded.income,
      stock_json = excluded.stock_json, raw_json = excluded.raw_json
  `);
  const insertRun = db.prepare(`
    INSERT INTO incomechart_backfill_runs (fetched_at, total_income, total_amount, raw_json)
    VALUES (?, ?, ?, ?)
  `);
  db.transaction(() => {
    for (const point of chart.points) {
      upsertPoint.run({
        ...point,
        stockJson: JSON.stringify(point.stock),
        rawJson: JSON.stringify(point.raw),
      });
    }
    insertRun.run(
      fetchedAt,
      chart.totalIncome,
      chart.totalAmount,
      JSON.stringify(chart.raw),
    );
  })();
}

export function saveSnapshot(
  db: CompanyDatabase,
  snapshot: CompanySnapshot,
  refreshExisting = false,
): void {
  const existing = db.prepare("SELECT 1 FROM company_snapshots WHERE day = ?").get(snapshot.day);
  if (existing && !refreshExisting) {
    throw new Error(`A snapshot for ${snapshot.day} already exists.`);
  }
  const latest = db
    .prepare("SELECT day FROM company_snapshots WHERE day < ? ORDER BY day DESC LIMIT 1")
    .get(snapshot.day) as { day: string } | undefined;

  const previousEmployees = latest
    ? (db.prepare("SELECT employee_id, name, role FROM employee_snapshots WHERE day = ?").all(latest.day) as {
        employee_id: string;
        name: string;
        role: string | null;
      }[])
    : [];
  const previousIds = new Set(previousEmployees.map((employee) => employee.employee_id));
  const currentIds = new Set(snapshot.employees.map((employee) => employee.id));

  const insertSnapshot = db.prepare(`
    INSERT INTO company_snapshots (
      day, captured_at, company_id, company_name, advertising_budget,
      stock_price, stock_amount, stock_sold, total_sales, raw_json
    ) VALUES (
      @day, @capturedAt, @companyId, @companyName, @advertisingBudget,
      @stockPrice, @stockAmount, @stockSold, @totalSales, @rawJson
    )
  `);
  const updateSnapshot = db.prepare(`
    UPDATE company_snapshots SET
      captured_at = @capturedAt, company_id = @companyId, company_name = @companyName,
      advertising_budget = @advertisingBudget, stock_price = @stockPrice,
      stock_amount = @stockAmount, stock_sold = @stockSold,
      total_sales = @totalSales, raw_json = @rawJson
    WHERE day = @day
  `);
  const insertEmployee = db.prepare(`
    INSERT INTO employee_snapshots (
      day, employee_id, name, role, manual_labor, intelligence, endurance,
      drug_addiction, boosts, effectiveness, inactivity, raw_json
    ) VALUES (
      @day, @id, @name, @role, @manualLabor, @intelligence, @endurance,
      @drugAddiction, @boosts, @effectiveness, @inactivity, @rawJson
    )
  `);
  const insertStockItem = db.prepare(`
    INSERT INTO company_stock_snapshots (
      day, item_name, cost, in_stock, on_order, price, rrp, sold_amount, sold_worth, raw_json
    ) VALUES (
      @day, @name, @cost, @inStock, @onOrder, @price, @rrp, @soldAmount, @soldWorth, @rawJson
    )
  `);
  const insertEvent = db.prepare(`
    INSERT INTO employee_events (employee_id, employee_name, event_type, observed_at, day)
    VALUES (?, ?, ?, ?, ?)
  `);

  db.transaction(() => {
    const snapshotValues = { ...snapshot, rawJson: JSON.stringify(snapshot.raw) };
    if (existing) {
      updateSnapshot.run(snapshotValues);
      db.prepare("DELETE FROM employee_snapshots WHERE day = ?").run(snapshot.day);
      db.prepare("DELETE FROM company_stock_snapshots WHERE day = ?").run(snapshot.day);
    } else {
      insertSnapshot.run(snapshotValues);
    }
    for (const employee of snapshot.employees) {
      insertEmployee.run({
        ...employee,
        boosts: employee.boosts ? JSON.stringify(employee.boosts) : null,
        day: snapshot.day,
        rawJson: JSON.stringify(employee.raw),
      });
      if (!existing && !isDirectorRole(employee.role) && !previousIds.has(employee.id)) {
        insertEvent.run(
          employee.id,
          employee.name,
          latest ? "joined" : "first_observed",
          snapshot.capturedAt,
          snapshot.day,
        );
      }
    }
    for (const item of snapshot.stockItems) {
      insertStockItem.run({
        ...item,
        day: snapshot.day,
        rawJson: JSON.stringify(item.raw),
      });
    }
    if (latest && !existing) {
      for (const employee of previousEmployees) {
        if (!isDirectorRole(employee.role) && !currentIds.has(employee.employee_id)) {
          insertEvent.run(employee.employee_id, employee.name, "left", snapshot.capturedAt, snapshot.day);
        }
      }
    }
  })();
}

export function recordRunStart(db: CompanyDatabase, startedAt: string): number {
  const result = db
    .prepare("INSERT INTO collection_runs (started_at, status) VALUES (?, 'running')")
    .run(startedAt);
  return Number(result.lastInsertRowid);
}

export function finishRun(
  db: CompanyDatabase,
  id: number,
  status: "success" | "failed" | "skipped",
  finishedAt: string,
  message: string | null = null,
): void {
  db.prepare(
    "UPDATE collection_runs SET finished_at = ?, status = ?, message = ? WHERE id = ?",
  ).run(finishedAt, status, message, id);
}
