// Guards the homepage Weekly availability list (#25): published start-time windows,
// day grouping, en-dashes, and omitting an unavailable day (Sunday), matching the
// section's existing style.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const home = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

function availabilityRows() {
  const block = home.match(/<h3>Weekly availability<\/h3>\s*<ul class="avail-list">([\s\S]*?)<\/ul>/);
  assert.ok(block, "expected the Weekly availability list");
  const rows = [...block[1].matchAll(/<li><span class="day">([^<]*)<\/span><span>([^<]*)<\/span><\/li>/g)];
  assert.ok(rows.length > 0, "expected at least one availability row");
  return rows.map((row) => [row[1], row[2]]);
}

test("the homepage Weekly availability list publishes the current start-time windows", () => {
  const rows = availabilityRows();
  assert.deepEqual(rows, [
    ["Mon – Tue", "8:00 AM – 6:00 PM"],
    ["Wed", "8:00 AM – 5:00 PM"],
    ["Thu", "8:00 AM – 7:00 PM"],
    ["Fri", "8:00 AM – 12:00 PM"],
    ["Sat", "10:00 AM – 7:00 PM"],
  ]);
  // Sunday is unavailable; the section previously omitted Monday the same way.
  assert.equal(
    rows.some(([day]) => /\bSun\b/.test(day)),
    false,
    "Sunday should be omitted, not listed as available",
  );
});
