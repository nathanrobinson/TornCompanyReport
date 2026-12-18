import assert from "node:assert/strict";
import test from "node:test";
import { openDatabase, saveSnapshot } from "./database.js";
import type { CompanySnapshot } from "./types.js";

function snapshot(day: string, ids: string[]): CompanySnapshot {
  return {
    capturedAt: `${day}T19:00:00.000Z`,
    day,
    companyId: "42",
    companyName: "Example Co",
    advertisingBudget: null,
    stockPrice: null,
    stockAmount: null,
    stockSold: null,
    totalSales: null,
    employees: ids.map((id) => ({
      id,
      name: `Employee ${id}`,
      role: "Worker",
      manualLabor: null,
      intelligence: null,
      endurance: null,
      drugAddiction: null,
      boosts: null,
      effectiveness: null,
      raw: {},
    })),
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
    assert.throws(() => saveSnapshot(db, snapshot("2026-01-02", ["2"])), /already exists/);
  } finally {
    db.close();
  }
});
