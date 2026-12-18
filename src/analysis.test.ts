import assert from "node:assert/strict";
import test from "node:test";
import { fitAdvertisingModel, fitEffectivenessModel } from "./analysis.js";

test("fits an employee effectiveness model and withholds it for too little data", () => {
  const rows = Array.from({ length: 12 }, (_, index) => {
    const manualLabor = (index % 4) + 1;
    const intelligence = Math.floor(index / 4) + 1;
    const endurance = ((index * 7) % 5) + 1;
    return {
      manualLabor,
      intelligence,
      endurance,
      effectiveness: 2 + 3 * manualLabor - 2 * intelligence + 0.5 * endurance,
    };
  });
  const model = fitEffectivenessModel(rows);

  assert.equal(model.ready, true);
  assert.ok(Math.abs(model.coefficients!.manualLabor - 3) < 1e-8);
  assert.ok(Math.abs(model.coefficients!.intelligence + 2) < 1e-8);
  assert.ok(Math.abs(model.coefficients!.endurance - 0.5) < 1e-8);
  assert.ok(Math.abs(model.rSquared! - 1) < 1e-8);
  assert.equal(fitEffectivenessModel(rows.slice(0, 7)).ready, false);
});

test("estimates only an in-range concave advertising optimum", () => {
  const rows = Array.from({ length: 8 }, (_, index) => {
    const advertisingBudget = 1 + index * 2;
    return { advertisingBudget, totalSales: 100 + 10 * advertisingBudget - 0.5 * advertisingBudget ** 2 };
  });

  const model = fitAdvertisingModel(rows);
  assert.equal(model.ready, true);
  assert.ok(Math.abs(model.estimatedOptimum! - 10) < 1e-8);
  assert.equal(
    fitAdvertisingModel(
      rows.map((row) => ({ ...row, totalSales: row.advertisingBudget ** 2 })),
    ).ready,
    false,
  );
});
