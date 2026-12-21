import Database from "better-sqlite3";
import { dirname, resolve } from "node:path";
import { mkdirSync } from "node:fs";
import { isDirectorRole } from "./employee-utils.js";
import type { CompanyIncomeChart } from "./incomechart.js";
import { parseWorkingStatsEffectiveness } from "./torn.js";
import type { CompanySnapshot } from "./types.js";

function parseJsonObject(rawJson: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(rawJson);
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : {};
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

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
      company_type_id INTEGER,
      company_type_name TEXT,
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
      position_id INTEGER,
      name TEXT NOT NULL,
      role TEXT,
      manual_labor REAL,
      intelligence REAL,
      endurance REAL,
      drug_addiction REAL,
      boosts TEXT,
      effectiveness REAL,
      working_stats_effectiveness REAL,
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
    CREATE TABLE IF NOT EXISTS company_role_requirements (
      company_type_id INTEGER NOT NULL,
      company_type_name TEXT NOT NULL,
      position_id INTEGER NOT NULL,
      position_name TEXT NOT NULL,
      required_manual_labor REAL NOT NULL,
      required_intelligence REAL NOT NULL,
      required_endurance REAL NOT NULL,
      PRIMARY KEY (company_type_id, position_id)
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
  const companyColumns = db.prepare("PRAGMA table_info(company_snapshots)").all() as { name: string }[];
  if (!companyColumns.some((column) => column.name === "company_type_id")) {
    db.exec("ALTER TABLE company_snapshots ADD COLUMN company_type_id INTEGER");
  }
  if (!companyColumns.some((column) => column.name === "company_type_name")) {
    db.exec("ALTER TABLE company_snapshots ADD COLUMN company_type_name TEXT");
  }
  const employeeColumns = db.prepare("PRAGMA table_info(employee_snapshots)").all() as { name: string }[];
  if (!employeeColumns.some((column) => column.name === "position_id")) {
    db.exec("ALTER TABLE employee_snapshots ADD COLUMN position_id INTEGER");
  }
  if (!employeeColumns.some((column) => column.name === "working_stats_effectiveness")) {
    db.exec("ALTER TABLE employee_snapshots ADD COLUMN working_stats_effectiveness REAL");
  }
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
        const employee = parseJsonObject(row.rawJson);
        const effectiveness = employee.effectiveness;
        const value =
          typeof effectiveness === "object" && effectiveness !== null
            ? (effectiveness as Record<string, unknown>).inactivity
            : employee.inactivity;
        updateInactivity.run(asFiniteNumber(value), row.day, row.employeeId);
      }
    })();
  }
  backfillMetadataFromRawJson(db, companyColumns.some((column) => column.name === "raw_json"));
  return db;
}

function backfillMetadataFromRawJson(db: CompanyDatabase, hasCompanyRawJson: boolean): void {
  if (hasCompanyRawJson) {
    const companyRows = db
      .prepare(`
        SELECT day, company_type_id AS companyTypeId, company_type_name AS companyTypeName, raw_json AS rawJson
        FROM company_snapshots
        WHERE company_type_id IS NULL OR company_type_name IS NULL
      `)
      .all() as { day: string; companyTypeId: number | null; companyTypeName: string | null; rawJson: string }[];
    if (companyRows.length) {
      const updateCompany = db.prepare(
        "UPDATE company_snapshots SET company_type_id = ?, company_type_name = ? WHERE day = ?",
      );
      db.transaction(() => {
        for (const row of companyRows) {
          const payload = parseJsonObject(row.rawJson);
          const company =
            typeof payload.company === "object" && payload.company !== null && !Array.isArray(payload.company)
              ? payload.company as Record<string, unknown>
              : payload;
          const companyProfile =
            typeof payload.company_profile === "object" && payload.company_profile !== null && !Array.isArray(payload.company_profile)
              ? payload.company_profile as Record<string, unknown>
              : {};
          const profile =
            typeof companyProfile.profile === "object" && companyProfile.profile !== null && !Array.isArray(companyProfile.profile)
              ? companyProfile.profile as Record<string, unknown>
              : companyProfile;
          const companyType =
            typeof profile.type === "object" && profile.type !== null && !Array.isArray(profile.type)
              ? profile.type as Record<string, unknown>
              : {};
          const nextTypeId = row.companyTypeId ?? asFiniteNumber(companyType.id) ?? asFiniteNumber(profile.company_type) ?? asFiniteNumber(company.company_type);
          const nextTypeName = row.companyTypeName ?? asNonEmptyString(companyType.name);
          if (nextTypeId !== row.companyTypeId || nextTypeName !== row.companyTypeName) {
            updateCompany.run(nextTypeId, nextTypeName, row.day);
          }
        }
      })();
    }
  }

  const employeeRows = db
    .prepare(`
      SELECT day, employee_id AS employeeId, position_id AS positionId,
        working_stats_effectiveness AS workingStatsEffectiveness, raw_json AS rawJson
      FROM employee_snapshots
      WHERE position_id IS NULL OR working_stats_effectiveness IS NULL
    `)
    .all() as {
    day: string;
    employeeId: string;
    positionId: number | null;
    workingStatsEffectiveness: number | null;
    rawJson: string;
  }[];
  if (employeeRows.length) {
    const updateEmployee = db.prepare(
      "UPDATE employee_snapshots SET position_id = ?, working_stats_effectiveness = ? WHERE day = ? AND employee_id = ?",
    );
    db.transaction(() => {
      for (const row of employeeRows) {
        const employee = parseJsonObject(row.rawJson);
        const position =
          typeof employee.position === "object" && employee.position !== null && !Array.isArray(employee.position)
            ? employee.position as Record<string, unknown>
            : null;
        const nextPositionId = row.positionId ?? (position ? asFiniteNumber(position.id) : null);
        const nextWorkingStatsEffectiveness =
          row.workingStatsEffectiveness ?? parseWorkingStatsEffectiveness(employee);
        if (
          nextPositionId !== row.positionId ||
          nextWorkingStatsEffectiveness !== row.workingStatsEffectiveness
        ) {
          updateEmployee.run(nextPositionId, nextWorkingStatsEffectiveness, row.day, row.employeeId);
        }
      }
    })();
  }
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
      day, captured_at, company_id, company_name, company_type_id, company_type_name, advertising_budget,
      stock_price, stock_amount, stock_sold, total_sales, raw_json
    ) VALUES (
      @day, @capturedAt, @companyId, @companyName, @companyTypeId, @companyTypeName, @advertisingBudget,
      @stockPrice, @stockAmount, @stockSold, @totalSales, @rawJson
    )
  `);
  const updateSnapshot = db.prepare(`
    UPDATE company_snapshots SET
      captured_at = @capturedAt, company_id = @companyId, company_name = @companyName,
      company_type_id = @companyTypeId, company_type_name = @companyTypeName,
      advertising_budget = @advertisingBudget, stock_price = @stockPrice,
      stock_amount = @stockAmount, stock_sold = @stockSold,
      total_sales = @totalSales, raw_json = @rawJson
    WHERE day = @day
  `);
  const insertEmployee = db.prepare(`
    INSERT INTO employee_snapshots (
      day, employee_id, position_id, name, role, manual_labor, intelligence, endurance,
      drug_addiction, boosts, effectiveness, working_stats_effectiveness, inactivity, raw_json
    ) VALUES (
      @day, @id, @positionId, @name, @role, @manualLabor, @intelligence, @endurance,
      @drugAddiction, @boosts, @effectiveness, @workingStatsEffectiveness, @inactivity, @rawJson
    )
  `);
  const insertStockItem = db.prepare(`
    INSERT INTO company_stock_snapshots (
      day, item_name, cost, in_stock, on_order, price, rrp, sold_amount, sold_worth, raw_json
    ) VALUES (
      @day, @name, @cost, @inStock, @onOrder, @price, @rrp, @soldAmount, @soldWorth, @rawJson
    )
  `);
  const deleteRequirements = db.prepare("DELETE FROM company_role_requirements");
  const insertRequirement = db.prepare(`
    INSERT INTO company_role_requirements (
      company_type_id, company_type_name, position_id, position_name,
      required_manual_labor, required_intelligence, required_endurance
    ) VALUES (
      @companyTypeId, @companyTypeName, @positionId, @positionName,
      @requiredManualLabor, @requiredIntelligence, @requiredEndurance
    )
  `);
  const insertEvent = db.prepare(`
    INSERT INTO employee_events (employee_id, employee_name, event_type, observed_at, day)
    VALUES (?, ?, ?, ?, ?)
  `);

  db.transaction(() => {
    if (snapshot.roleRequirements.length) {
      deleteRequirements.run();
      for (const requirement of snapshot.roleRequirements) insertRequirement.run(requirement);
    }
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
