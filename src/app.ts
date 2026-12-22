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
        SELECT c.day, c.captured_at AS capturedAt, c.company_id AS companyId,
          c.company_name AS companyName, c.advertising_budget AS advertisingBudget,
          c.stock_price AS stockPrice, c.stock_amount AS stockAmount,
          c.stock_sold AS stockSold, c.total_sales AS totalSales,
          (
            SELECT SUM(e.drug_addiction)
            FROM employee_snapshots e
            WHERE e.day = c.day
              AND e.drug_addiction IS NOT NULL
              AND LOWER(TRIM(COALESCE(e.role, ''))) <> 'director'
          ) AS totalAddiction
        FROM company_snapshots c ORDER BY c.day
      `)
      .all();
    const latest = db
      .prepare(`
        SELECT day, company_type_id AS companyTypeId, company_type_name AS companyTypeName
        FROM company_snapshots ORDER BY day DESC LIMIT 1
      `)
      .get() as { day: string; companyTypeId: number | null; companyTypeName: string | null } | undefined;
    const roleRequirements = latest?.companyTypeId !== null && latest?.companyTypeId !== undefined
      ? db
          .prepare(`
            SELECT company_type_id AS companyTypeId, company_type_name AS companyTypeName,
              position_id AS positionId, position_name AS positionName,
              required_manual_labor AS requiredManualLabor,
              required_intelligence AS requiredIntelligence,
              required_endurance AS requiredEndurance
            FROM company_role_requirements
            WHERE company_type_id = ?
            ORDER BY position_name
          `)
          .all(latest.companyTypeId)
      : [];
    const observedRoles = latest?.companyTypeId !== null && latest?.companyTypeId !== undefined
      ? db
          .prepare(`
            SELECT DISTINCT company.company_type_id AS companyTypeId,
              employee.position_id AS positionId,
              COALESCE(NULLIF(TRIM(employee.role), ''), 'Position ' || employee.position_id) AS positionName
            FROM employee_snapshots AS employee
            JOIN company_snapshots AS company ON company.day = employee.day
            WHERE company.company_type_id = ?
              AND employee.position_id IS NOT NULL
              AND LOWER(TRIM(COALESCE(employee.role, ''))) <> 'director'
            ORDER BY positionName
          `)
          .all(latest.companyTypeId)
      : [];
    const employeeRows = latest
      ? db
          .prepare(`
            SELECT employee.employee_id AS id, employee.name, employee.role,
              employee.manual_labor AS manualLabor, employee.intelligence, employee.endurance,
              employee.drug_addiction AS drugAddiction,
              employee.effectiveness,
              employee.working_stats_effectiveness AS workingStatsEffectiveness,
              employee.inactivity,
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
          workingStatsEffectiveness: number | null;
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
      companyType: latest?.companyTypeId
        ? { id: latest.companyTypeId, name: latest.companyTypeName }
        : null,
      roleRequirements,
      observedRoles,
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
    const historyRows = db
      .prepare(`
        SELECT day, name, role, manual_labor AS manualLabor, intelligence,
          endurance, drug_addiction AS drugAddiction, effectiveness,
          working_stats_effectiveness AS workingStatsEffectiveness, inactivity,
          raw_json AS rawJson
        FROM employee_snapshots AS employee
        WHERE employee.employee_id = ?
          AND NOT EXISTS (
            SELECT 1 FROM employee_snapshots AS director
            WHERE director.employee_id = employee.employee_id
              AND LOWER(TRIM(COALESCE(director.role, ''))) = 'director'
          )
        ORDER BY day
      `)
      .all(employeeId) as {
      day: string;
      name: string;
      role: string | null;
      manualLabor: number | null;
      intelligence: number | null;
      endurance: number | null;
      drugAddiction: number | null;
      effectiveness: number | null;
      workingStatsEffectiveness: number | null;
      inactivity: number | null;
      rawJson: string;
    }[];
    const history = historyRows.map(({ rawJson, ...entry }) => {
      const boosts = parseEffectivenessBoosts(JSON.parse(rawJson));
      return {
        ...entry,
        managerBoost: boosts?.manager ?? null,
        directorBoost: boosts?.director ?? null,
        bookBoost: boosts?.book ?? null,
      };
    });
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
