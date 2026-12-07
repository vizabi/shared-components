import assert from "node:assert/strict";
import { test } from "node:test";
import { EOL } from "node:os";
import { createDataView } from "../src/data/create-data-view.js";
import { createDataWorkbook, serializeData } from "../src/data-export/export-data.js";
import { require, prepare, frameValues, fixtures, toRows, rowsOf, DataFrame } from "./data-fixtures.mjs";
const XLSX = require("xlsx");

test("data views do not visit source rows until consumed and can be iterated again", () => {
  let visits = 0;
  const dataFrame = {
    key: ["geo"],
    *entries() { visits++; yield ["swe", { geo: "swe", number: 0 }]; }
  };
  const view = createDataView({ dataFrame, encodings: [{ name: "number", concept: "value" }] });
  assert.equal(visits, 0);
  assert.equal(rowsOf(view)[0].values[2], 0);
  assert.equal(visits, 1);
  assert.equal(rowsOf(view)[0].values[2], 0);
  assert.equal(visits, 2);
});

test("exports preserve false, zero, and missing values in both formats", async () => {
  const view = prepare({
    rows: [{ geo: "swe", label: "Sweden", x: false, y: 0, z: undefined }], keys: ["geo"],
    encodings: [{ name: "x", concept: "flag" }, { name: "y", concept: "value" }, { name: "z", concept: "missing" }]
  });
  const csv = await serializeData(view, "csv", "values").text();
  assert.equal(csv, ["geo,name,flag,value,missing", "swe,Sweden,FALSE,0,", ""].join(EOL));
  const workbook = createDataWorkbook(view, "values");
  assert.equal(workbook.Sheets.values.C2.v, false);
  assert.equal(workbook.Sheets.values.D2.v, 0);
  assert.equal(workbook.Sheets.values.E2.v, "");
});

test("4,000 entities across 20 years export without a DOM or a table renderer", async () => {
  assert.equal(typeof document, "undefined");
  assert.equal(typeof window, "undefined");
  const years = Array.from({ length: 20 }, (_, i) => new Date(Date.UTC(2000 + i, 0, 1)));
  const source = [];
  for (let entity = 0; entity < 4000; entity++) {
    for (let year = 0; year < 20; year++) {
      source.push({ geo: `entity_${entity}`, label: `Entity ${entity}`, time: years[year], number: entity * 20 + year });
    }
  }
  const view = createDataView({
    dataFrame: DataFrame(source, ["geo", "time"]), encodings: [{ name: "number", concept: "indicator" }],
    pivot: true, frameConcept: "time", frameValues: years, formatTime: date => date.getUTCFullYear()
  });
  const csv = await serializeData(view, "csv", "large").text();
  const lines = csv.trimEnd().split(EOL);
  assert.equal(lines.length, 4001);
  assert.equal(lines[1].split(",")[2], "0");
  assert.equal(lines.at(-1).split(",").at(-1), "79999");
  const workbook = XLSX.read(Buffer.from(await serializeData(view, "xlsx", "large").arrayBuffer()), { type: "buffer" });
  assert.equal(workbook.Sheets.large["!ref"], "A1:V4001");
  assert.equal(workbook.Sheets.large.V4001.v, 79999);
});

test("flat layout keeps dimensions, row keys, raw values, and label order", () => {
  const table = prepare();
  assert.deepEqual(toRows(table), [
    ["gender", "geo", "time", "name", "indicator"],
    ["female", "swe", 2000, "Sverige, Women", 0],
    ["female", "swe", 2001, "Sverige, Women", 12.5],
    ["male", "jpn", 2000, "日本, Men", ""]
  ]);
  assert.equal(rowsOf(table)[0].key, rowsOf(table)[0].datum[Symbol.for("key")]);
});

test("pivot uses the frame concept even when it is not the last key", () => {
  // Core sorts dimension names, so use a dimension that sorts after time.
  const table = prepare({
    pivot: true, keys: ["geo", "time", "zone"],
    rows: fixtures.map(({ gender, label, ...row }) => ({ ...row, zone: gender, label: { geo: label.geo, zone: label.gender } }))
  });
  assert.equal(table.pivoted, true);
  assert.deepEqual(toRows(table), [
    ["geo", "zone", "name", 2000, 2001],
    ["swe", "female", "Sverige, Women", 0, 12.5],
    ["jpn", "male", "日本, Men", "", ""]
  ]);
  assert.equal(rowsOf(table)[0].key, "swe¬female");
});

test("existing filters and frame range are used without adding rows or time steps", () => {
  const table = prepare({ rows: fixtures.filter(row => row.geo === "swe"), pivot: true, frameValues: [frameValues[1]] });
  assert.equal(rowsOf(table).length, 1);
  assert.deepEqual(rowsOf(table)[0].values, ["female", "swe", "Sverige, Women", 12.5]);
});

test("empty frames and frames without time render without inventing a pivot", () => {
  assert.equal(rowsOf(prepare({ rows: [], pivot: true })).length, 0);
  const table = prepare({ rows: [{ geo: "swe", label: "Sweden", number: 0 }], keys: ["geo"], pivot: true });
  assert.equal(table.pivoted, false);
  assert.deepEqual(rowsOf(table)[0].values, ["swe", "Sweden", 0]);
});

test("encoding names are inputs rather than a hardcoded number field", () => {
  const table = prepare({
    rows: [{ geo: "swe", time: frameValues[0], label: "Sweden", x: 0, y: false }],
    keys: ["geo", "time"], encodings: [{ name: "x", concept: "income" }, { name: "y", concept: "category" }]
  });
  assert.deepEqual(toRows(table), [["geo", "time", "name", "income", "category"], ["swe", 2000, "Sweden", 0, false]]);
});

test("CSV and XLSX round trip raw values, quoting, newlines, and Unicode", async () => {
  const table = prepare({ rows: [{ geo: "日本", time: frameValues[0], label: 'a, "quote"\n日本', number: 0 }], keys: ["geo", "time"] });
  for (const type of ["csv", "xlsx"]) {
    const blob = serializeData(table, type, "indicator");
    const buffer = Buffer.from(await blob.arrayBuffer());
    if (type === "csv") {
      assert.notEqual(buffer.subarray(0, 3).toString("hex"), "efbbbf");
      assert.equal(new TextDecoder("utf-8", { fatal: true }).decode(buffer),
        ["geo,time,name,indicator", '日本,2000,"a, ""quote""' + EOL + '日本",0', ""].join(EOL));
    }
    // CSV has no BOM to advertise its encoding; decode its verified UTF-8 bytes
    // explicitly before parsing, rather than relying on SheetJS's heuristics.
    const workbook = type === "csv"
      ? XLSX.read(new TextDecoder("utf-8", { fatal: true }).decode(buffer), { type: "string" })
      : XLSX.read(buffer, { type: "buffer" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const expected = toRows(table);
    if (type === "csv") expected[1][2] = expected[1][2].replace(/\n/g, EOL);
    assert.deepEqual(XLSX.utils.sheet_to_json(sheet, { header: 1 }), expected);
    if (type === "xlsx") assert.equal(sheet.D2.t, "n");
  }
});

test("worksheet names are valid and limited to 31 characters", () => {
  const workbook = createDataWorkbook(prepare(), "'a/b:c*d?e[f]g\\h and a very long indicator'");
  assert.equal(workbook.SheetNames[0].length, 31);
  assert.doesNotMatch(workbook.SheetNames[0], /[\\/?*[\]:]/);
  assert.throws(() => serializeData(prepare(), "pdf", "indicator"), /Unsupported/);
});

