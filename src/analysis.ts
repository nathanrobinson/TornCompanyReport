import type { CompanyDatabase } from "./database.js";

type EffectivenessRow = {
  manualLabor: number;
  intelligence: number;
  endurance: number;
  effectiveness: number;
};

type AdvertisingRow = { advertisingBudget: number; totalSales: number };

export interface EffectivenessModel {
  observations: number;
  ready: boolean;
  reason: string | null;
  intercept: number | null;
  coefficients: { manualLabor: number; intelligence: number; endurance: number } | null;
  rSquared: number | null;
}

export type EffectivenessModelsByPosition = Record<string, EffectivenessModel>;

export interface AdvertisingModel {
  observations: number;
  ready: boolean;
  reason: string | null;
  estimatedOptimum: number | null;
  observedRange: [number, number] | null;
}

export interface AddictionSalesAnalysis {
  days: number;
  correlation: number | null;
  reason: string | null;
  points: { day: string; meanAddiction: number; totalSales: number }[];
}

function solve(matrix: number[][], values: number[]): number[] | null {
  const rows = matrix.map((row, index) => [...row, values[index]]);
  const size = values.length;
  for (let column = 0; column < size; column++) {
    let pivot = column;
    for (let row = column + 1; row < size; row++) {
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    }
    if (Math.abs(rows[pivot][column]) < 1e-10) return null;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    const divisor = rows[column][column];
    for (let entry = column; entry <= size; entry++) rows[column][entry] /= divisor;
    for (let row = 0; row < size; row++) {
      if (row === column) continue;
      const factor = rows[row][column];
      for (let entry = column; entry <= size; entry++) {
        rows[row][entry] -= factor * rows[column][entry];
      }
    }
  }
  return rows.map((row) => row[size]);
}

function fitLeastSquares(features: number[][], outcomes: number[]): number[] | null {
  const width = features[0]?.length ?? 0;
  const gram = Array.from({ length: width }, () => Array(width).fill(0) as number[]);
  const target = Array(width).fill(0) as number[];
  for (let row = 0; row < features.length; row++) {
    for (let i = 0; i < width; i++) {
      target[i] += features[row][i] * outcomes[row];
      for (let j = 0; j < width; j++) gram[i][j] += features[row][i] * features[row][j];
    }
  }
  return solve(gram, target);
}

export function fitEffectivenessModel(rows: EffectivenessRow[]): EffectivenessModel {
  if (rows.length < 8) {
    return {
      observations: rows.length,
      ready: false,
      reason: "At least 8 complete employee observations are needed.",
      intercept: null,
      coefficients: null,
      rSquared: null,
    };
  }
  const columns = ["manualLabor", "intelligence", "endurance"] as const;
  const means = columns.map((key) => rows.reduce((sum, row) => sum + row[key], 0) / rows.length);
  const scales = columns.map((key, index) => {
    const variance = rows.reduce((sum, row) => sum + (row[key] - means[index]) ** 2, 0) / rows.length;
    return Math.sqrt(variance);
  });
  if (scales.some((scale) => scale === 0)) {
    return {
      observations: rows.length,
      ready: false,
      reason: "The employee stats do not vary enough to fit a model.",
      intercept: null,
      coefficients: null,
      rSquared: null,
    };
  }
  const features = rows.map((row) => [
    1,
    ...columns.map((key, index) => (row[key] - means[index]) / scales[index]),
  ]);
  const scaledCoefficients = fitLeastSquares(features, rows.map((row) => row.effectiveness));
  if (!scaledCoefficients) {
    return {
      observations: rows.length,
      ready: false,
      reason: "The employee stats are too closely related to separate their effects.",
      intercept: null,
      coefficients: null,
      rSquared: null,
    };
  }

  const coefficients = scaledCoefficients.slice(1).map((coefficient, index) => coefficient / scales[index]);
  const intercept = scaledCoefficients[0] - coefficients.reduce((sum, coefficient, index) => sum + coefficient * means[index], 0);
  const meanOutcome = rows.reduce((sum, row) => sum + row.effectiveness, 0) / rows.length;
  const residuals = rows.map((row, index) => {
    const predicted = intercept + columns.reduce((sum, key, column) => sum + coefficients[column] * row[key], 0);
    return { squaredError: (row.effectiveness - predicted) ** 2, totalError: (row.effectiveness - meanOutcome) ** 2, index };
  });
  const totalError = residuals.reduce((sum, row) => sum + row.totalError, 0);
  const residualError = residuals.reduce((sum, row) => sum + row.squaredError, 0);
  return {
    observations: rows.length,
    ready: true,
    reason: null,
    intercept,
    coefficients: {
      manualLabor: coefficients[0],
      intelligence: coefficients[1],
      endurance: coefficients[2],
    },
    rSquared: totalError === 0 ? null : 1 - residualError / totalError,
  };
}

export function fitAdvertisingModel(rows: AdvertisingRow[]): AdvertisingModel {
  const budgets = rows.map((row) => row.advertisingBudget);
  const min = budgets.length ? Math.min(...budgets) : null;
  const max = budgets.length ? Math.max(...budgets) : null;
  const unavailable = (reason: string): AdvertisingModel => ({
    observations: rows.length,
    ready: false,
    reason,
    estimatedOptimum: null,
    observedRange: min === null || max === null ? null : [min, max],
  });

  if (rows.length < 8) return unavailable("At least 8 comparable daily observations are needed.");
  if (new Set(budgets).size < 4) return unavailable("Advertising spend needs at least 4 distinct observed levels.");
  const center = rows.reduce((sum, row) => sum + row.advertisingBudget, 0) / rows.length;
  const scale = Math.sqrt(
    rows.reduce((sum, row) => sum + (row.advertisingBudget - center) ** 2, 0) / rows.length,
  );
  const coefficients = fitLeastSquares(
    rows.map((row) => {
      const normalized = (row.advertisingBudget - center) / scale;
      return [1, normalized, normalized * normalized];
    }),
    rows.map((row) => row.totalSales),
  );
  if (!coefficients) return unavailable("The advertising observations do not support a stable fit.");
  const [, linear, quadratic] = coefficients;
  if (quadratic >= 0) {
    return unavailable("Observed sales do not show a concave response to advertising.");
  }
  const optimum = center + scale * (-linear / (2 * quadratic));
  if (min === null || max === null || optimum < min || optimum > max) {
    return unavailable("The fitted optimum falls outside the observed advertising range.");
  }
  return {
    observations: rows.length,
    ready: true,
    reason: null,
    estimatedOptimum: optimum,
    observedRange: [min, max],
  };
}

function correlation(rows: { x: number; y: number }[]): number | null {
  if (rows.length < 5) return null;
  const meanX = rows.reduce((sum, row) => sum + row.x, 0) / rows.length;
  const meanY = rows.reduce((sum, row) => sum + row.y, 0) / rows.length;
  const covariance = rows.reduce((sum, row) => sum + (row.x - meanX) * (row.y - meanY), 0);
  const varianceX = rows.reduce((sum, row) => sum + (row.x - meanX) ** 2, 0);
  const varianceY = rows.reduce((sum, row) => sum + (row.y - meanY) ** 2, 0);
  if (varianceX === 0 || varianceY === 0) return null;
  return covariance / Math.sqrt(varianceX * varianceY);
}

export function analyzeCompany(db: CompanyDatabase): {
  effectiveness: EffectivenessModel;
  effectivenessByPosition: EffectivenessModelsByPosition;
  advertising: AdvertisingModel;
  addictionSales: AddictionSalesAnalysis;
} {
  const effectivenessRows = db
    .prepare(`
      SELECT manual_labor AS manualLabor, intelligence, endurance,
        working_stats_effectiveness AS effectiveness
      FROM employee_snapshots
      WHERE manual_labor IS NOT NULL AND intelligence IS NOT NULL
        AND endurance IS NOT NULL AND working_stats_effectiveness IS NOT NULL
        AND LOWER(TRIM(COALESCE(role, ''))) <> 'director'
    `)
    .all() as EffectivenessRow[];
  const positionRows = db
    .prepare(`
      SELECT company.company_type_id AS companyTypeId,
        employee.position_id AS positionId, employee.manual_labor AS manualLabor,
        employee.intelligence, employee.endurance,
        employee.working_stats_effectiveness AS effectiveness
      FROM employee_snapshots AS employee
      JOIN company_snapshots AS company ON company.day = employee.day
      WHERE employee.manual_labor IS NOT NULL AND employee.intelligence IS NOT NULL
        AND employee.endurance IS NOT NULL AND employee.working_stats_effectiveness IS NOT NULL
        AND employee.position_id IS NOT NULL AND company.company_type_id IS NOT NULL
        AND LOWER(TRIM(COALESCE(employee.role, ''))) <> 'director'
    `)
    .all() as (EffectivenessRow & { companyTypeId: number; positionId: number })[];
  const positionGroups = new Map<string, EffectivenessRow[]>();
  for (const { companyTypeId, positionId, ...row } of positionRows) {
    const key = `${companyTypeId}:${positionId}`;
    const group = positionGroups.get(key) ?? [];
    group.push(row);
    positionGroups.set(key, group);
  }
  const effectivenessByPosition = Object.fromEntries(
    [...positionGroups].map(([key, rows]) => [key, fitEffectivenessModel(rows)]),
  );
  const advertisingRows = db
    .prepare(`
      SELECT advertising_budget AS advertisingBudget, total_sales AS totalSales
      FROM company_snapshots
      WHERE advertising_budget IS NOT NULL AND total_sales IS NOT NULL
    `)
    .all() as AdvertisingRow[];
  const addictionSalesRows = db
    .prepare(`
      SELECT c.day, c.total_sales AS totalSales, AVG(e.drug_addiction) AS meanAddiction
      FROM company_snapshots c
      JOIN employee_snapshots e ON e.day = c.day
      WHERE c.total_sales IS NOT NULL AND e.drug_addiction IS NOT NULL
        AND LOWER(TRIM(COALESCE(e.role, ''))) <> 'director'
      GROUP BY c.day
    `)
    .all() as { day: string; totalSales: number; meanAddiction: number }[];
  const addictionCorrelation = correlation(
    addictionSalesRows.map((row) => ({ x: row.meanAddiction, y: row.totalSales })),
  );
  return {
    effectiveness: fitEffectivenessModel(effectivenessRows),
    effectivenessByPosition,
    advertising: fitAdvertisingModel(advertisingRows),
    addictionSales: {
      days: addictionSalesRows.length,
      correlation: addictionCorrelation,
      reason:
        addictionCorrelation === null
          ? "At least 5 days with varying addiction and sales values are needed."
          : null,
      points: addictionSalesRows.map((row) => ({
        day: row.day,
        meanAddiction: row.meanAddiction,
        totalSales: row.totalSales,
      })),
    },
  };
}
