import assert from "node:assert/strict";
import test from "node:test";
import { collectOnce } from "./collector.js";
import { openDatabase, saveSnapshot } from "./database.js";

test("skips a second collection on the same UTC day without calling Torn", async () => {
  const db = openDatabase(":memory:");
  const today = new Date().toISOString().slice(0, 10);
  saveSnapshot(db, {
    capturedAt: `${today}T19:00:00.000Z`,
    day: today,
    companyId: "42",
    companyName: "Example Co",
    advertisingBudget: null,
    stockPrice: null,
    stockAmount: null,
    stockSold: null,
    totalSales: null,
    employees: [],
    raw: {},
  });

  try {
    await collectOnce(db, "unused");
    const run = db.prepare("SELECT status, message FROM collection_runs").get() as {
      status: string;
      message: string;
    };
    assert.equal(run.status, "skipped");
    assert.equal(run.message, "Today's snapshot already exists.");
  } finally {
    db.close();
  }
});
