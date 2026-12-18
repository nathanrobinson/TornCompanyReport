import express from "express";
import { resolve } from "node:path";
import type { CompanyDatabase } from "./database.js";
import { analyzeCompany } from "./analysis.js";

export function createApp(db: CompanyDatabase): express.Express {
  const app = express();
  app.use(express.static(resolve(process.cwd(), "public")));
  app.use("/vendor/chart.js", express.static(resolve(process.cwd(), "node_modules/chart.js/dist")));

  app.get("/api/report", (_request, response) => {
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
    const employees = latest
      ? db
          .prepare(`
            SELECT employee_id AS id, name, role, manual_labor AS manualLabor,
              intelligence, endurance, drug_addiction AS drugAddiction,
              boosts, effectiveness
            FROM employee_snapshots WHERE day = ? ORDER BY name
          `)
          .all(latest.day)
      : [];
    const events = db
      .prepare(`
        SELECT employee_id AS employeeId, employee_name AS employeeName,
          event_type AS eventType, observed_at AS observedAt
        FROM employee_events ORDER BY observed_at DESC, id DESC LIMIT 25
      `)
      .all();
    const latestRun = db
      .prepare(`
        SELECT started_at AS startedAt, finished_at AS finishedAt, status, message
        FROM collection_runs ORDER BY id DESC LIMIT 1
      `)
      .get() ?? null;
    response.json({
      snapshots,
      latestDay: latest?.day ?? null,
      employees,
      events,
      latestRun,
      analysis: analyzeCompany(db),
    });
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
