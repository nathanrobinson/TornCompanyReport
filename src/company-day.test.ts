import assert from "node:assert/strict";
import test from "node:test";
import { companyDay } from "./company-day.js";

test("company day rolls over at 18:30 UTC", () => {
  assert.equal(companyDay(new Date("2026-12-18T17:30:00.000Z")), "2026-12-18");
  assert.equal(companyDay(new Date("2026-12-18T18:29:59.999Z")), "2026-12-18");
  assert.equal(companyDay(new Date("2026-12-18T18:30:00.000Z")), "2026-12-19");
});
