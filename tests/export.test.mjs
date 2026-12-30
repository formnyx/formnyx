import cells from "./csv-cells.json" with { type: "json" };
import { responseCsv } from "../shared/export.ts";
import test from "node:test";
import assert from "node:assert/strict";
test("CSV unifies mixed fields and protects header and cell formulas", () => {
  const csv = responseCsv([
    {
      id: "one",
      created: 0,
      payload: { "=header": " +formula", notes: 'Two "words", comma' },
    },
    {
      id: "two",
      created: 1,
      payload: { constructor: "own", tags: ["red", "blue"] },
    },
  ]);
  const lines = csv.split("\r\n");
  assert.equal(
    lines[0],
    `"id","received","'=header","notes","constructor","tags"`,
  );
  assert.equal(
    lines[1],
    `"one","1970-01-01T00:00:00.000Z","' +formula","Two ""words"", comma","",""`,
  );
  assert.equal(
    lines[2],
    `"two","1970-01-01T00:00:00.001Z","","","own","[""red"",""blue""]"`,
  );
});

test("dashboard and vault share CSV cell expectations", () => {
  for (const [value, expected] of cells) {
    const row = { id: "one", created: 0, payload: { value } };
    assert.ok(
      responseCsv([row]).endsWith(',"' + expected.replaceAll('"', '""') + '"'),
    );
  }
});
