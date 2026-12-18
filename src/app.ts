import express from "express";
import { resolve } from "node:path";
import type { CompanyDatabase } from "./database.js";
import { analyzeCompany } from "./analysis.js";
import { companyDay } from "./company-day.js";
import { parseEffectivenessBoosts } from "./torn.js";

export function createApp(db: CompanyDatabase): express.Express {
  const app = express();
  app.use(express.static(resolve(process.cwd(), "public")));
  app.use("/vendor/chart.js", express.static(resolve(process.cwd(), "node_modules/chart.js/dist")));

  app.get("/api/report", (_request, response) => {
    const now = new Date();
    const latestCompanyDay = companyDay(now);
    const firstRecentCompanyDay = companyDay(new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000));
    const snapshots = db
      .prepare(`
        SELECT day, captured_at AS capturedAt, company_id AS companyId,
          company_name AS companyName, advertising_budget AS advertisingBudget,
          stock_price AS stockPrice, stock_amount AS stockAmount,
          stock_sold AS stockSold, total_sales AS totalSales
        FROM company_snapshots ORDER BY day
      `)
      .all();
    const latest = db
      .prepare("SELECT day FROM company_snapshots ORDER BY day DESC LIMIT 1")
      .get() as { day: string } | undefined;
    const employeeRows = latest
      ? db
          .prepare(`
            SELECT employee.employee_id AS id, employee.name, employee.role,
              employee.manual_labor AS manualLabor, employee.intelligence, employee.endurance,
              employee.drug_addiction AS drugAddiction,
              employee.effectiveness, employee.inactivity,
              employee.raw_json AS rawJson,
              EXISTS (
                SELECT 1 FROM employee_snapshots AS recentAddiction
                WHERE recentAddiction.employee_id = employee.employee_id
                  AND recentAddiction.day >= ?
                  AND recentAddiction.day <= ?
                  AND recentAddiction.drug_addiction < -10
              ) AS addictionAlert,
              EXISTS (
                SELECT 1 FROM employee_snapshots AS recent
                WHERE recent.employee_id = employee.employee_id
                  AND recent.day >= ?
                  AND recent.day <= ?
                  AND recent.inactivity IS NOT NULL
                  AND recent.inactivity != 0
              ) AS inactiveWithin7Days
            FROM employee_snapshots AS employee
            WHERE employee.day = ?
              AND LOWER(TRIM(COALESCE(employee.role, ''))) <> 'director'
            ORDER BY employee.name
          `)
          .all(firstRecentCompanyDay, latestCompanyDay, firstRecentCompanyDay, latestCompanyDay, latest.day) as {
          id: string;
          name: string;
          role: string | null;
          manualLabor: number | null;
          intelligence: number | null;
          endurance: number | null;
          drugAddiction: number | null;
          effectiveness: number | null;
          inactivity: number | null;
          rawJson: string;
          addictionAlert: number;
          inactiveWithin7Days: number;
        }[]
      : [];
    const employees = employeeRows.map(({ addictionAlert, inactiveWithin7Days, rawJson, ...employee }) => ({
      ...employee,
      boosts: parseEffectivenessBoosts(JSON.parse(rawJson)),
      addictionAlert: addictionAlert === 1,
      inactiveWithin7Days: inactiveWithin7Days === 1,
    }));
    const stockItems = latest
      ? db
          .prepare(`
            SELECT item_name AS name, cost, in_stock AS inStock, on_order AS onOrder,
              price, rrp, sold_amount AS soldAmount, sold_worth AS soldWorth
            FROM company_stock_snapshots WHERE day = ? ORDER BY item_name
          `)
          .all(latest.day)
      : [];
    const events = db
      .prepare(`
        SELECT employee_id AS employeeId, employee_name AS employeeName,
          event_type AS eventType, observed_at AS observedAt
        FROM employee_events
        WHERE employee_id NOT IN (
          SELECT DISTINCT employee_id FROM employee_snapshots
          WHERE LOWER(TRIM(COALESCE(role, ''))) = 'director'
        )
        ORDER BY observed_at DESC, id DESC LIMIT 25
      `)
      .all();
    const latestRun = db
      .prepare(`
        SELECT started_at AS startedAt, finished_at AS finishedAt, status, message
        FROM collection_runs ORDER BY id DESC LIMIT 1
      `)
      .get() ?? null;
    const incomePoints = db
      .prepare(`
        SELECT timestamp, day, income, stock_json AS stockJson
        FROM company_income_points ORDER BY timestamp
      `)
      .all() as { timestamp: number; day: string; income: number | null; stockJson: string }[];
    const incomeBackfill = db
      .prepare(`
        SELECT fetched_at AS fetchedAt, total_income AS totalIncome,
          total_amount AS totalAmount
        FROM incomechart_backfill_runs ORDER BY id DESC LIMIT 1
      `)
      .get() ?? null;
    response.json({
      snapshots,
      latestDay: latest?.day ?? null,
      employees,
      stockItems,
      events,
      latestRun,
      incomeChart: {
        points: incomePoints.map(({ stockJson, ...point }) => ({
          ...point,
          stock: JSON.parse(stockJson),
        })),
        latestBackfill: incomeBackfill,
      },
      analysis: analyzeCompany(db),
    });
  });

  app.get("/api/employees/:employeeId/history", (request, response) => {
    const employeeId = request.params.employeeId;
    const history = db
      .prepare(`
        SELECT day, name, role, manual_labor AS manualLabor, intelligence,
          endurance, drug_addiction AS drugAddiction, effectiveness, inactivity
        FROM employee_snapshots AS employee
        WHERE employee.employee_id = ?
          AND NOT EXISTS (
            SELECT 1 FROM employee_snapshots AS director
            WHERE director.employee_id = employee.employee_id
              AND LOWER(TRIM(COALESCE(director.role, ''))) = 'director'
          )
        ORDER BY day
      `)
      .all(employeeId);
    if (!history.length) {
      response.status(404).json({ error: "No daily history found for this employee." });
      return;
    }
    response.json({ employeeId, history });
  });

  app.get("/api/raw/latest", (_request, response) => {
    const row = db
      .prepare("SELECT raw_json AS rawJson FROM company_snapshots ORDER BY day DESC LIMIT 1")
      .get() as { rawJson: string } | undefined;
    if (!row) {
      response.status(404).json({ error: "No company snapshot has been collected yet." });
      return;
    }
    response.type("application/json").send(row.rawJson);
  });

  app.get("/api/health", (_request, response) => {
    const latest = db
      .prepare("SELECT MAX(day) AS latestDay FROM company_snapshots")
      .get() as { latestDay: string | null };
    response.json({ status: "ok", latestSnapshotDay: latest.latestDay });
  });

  return app;
}
