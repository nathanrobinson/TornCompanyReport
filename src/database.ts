import Database from "better-sqlite3";
import { dirname, resolve } from "node:path";
import { mkdirSync } from "node:fs";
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
      raw_json TEXT NOT NULL,
      PRIMARY KEY (day, employee_id)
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
  return db;
}

export function saveSnapshot(db: CompanyDatabase, snapshot: CompanySnapshot): void {
  const latest = db
    .prepare("SELECT day FROM company_snapshots ORDER BY day DESC LIMIT 1")
    .get() as { day: string } | undefined;
  if (db.prepare("SELECT 1 FROM company_snapshots WHERE day = ?").get(snapshot.day)) {
    throw new Error(`A snapshot for ${snapshot.day} already exists.`);
  }

  const previousEmployees = latest
    ? (db.prepare("SELECT employee_id, name FROM employee_snapshots WHERE day = ?").all(latest.day) as {
        employee_id: string;
        name: string;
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
  const insertEmployee = db.prepare(`
    INSERT INTO employee_snapshots (
      day, employee_id, name, role, manual_labor, intelligence, endurance,
      drug_addiction, boosts, effectiveness, raw_json
    ) VALUES (
      @day, @id, @name, @role, @manualLabor, @intelligence, @endurance,
      @drugAddiction, @boosts, @effectiveness, @rawJson
    )
  `);
  const insertEvent = db.prepare(`
    INSERT INTO employee_events (employee_id, employee_name, event_type, observed_at, day)
    VALUES (?, ?, ?, ?, ?)
  `);

  db.transaction(() => {
    insertSnapshot.run({
      ...snapshot,
      rawJson: JSON.stringify(snapshot.raw),
    });
    for (const employee of snapshot.employees) {
      insertEmployee.run({
        ...employee,
        day: snapshot.day,
        rawJson: JSON.stringify(employee.raw),
      });
      if (!previousIds.has(employee.id)) {
        insertEvent.run(
          employee.id,
          employee.name,
          latest ? "joined" : "first_observed",
          snapshot.capturedAt,
          snapshot.day,
        );
      }
    }
    if (latest) {
      for (const employee of previousEmployees) {
        if (!currentIds.has(employee.employee_id)) {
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
