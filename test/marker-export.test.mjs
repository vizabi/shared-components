import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkerExportView, getExportVariables, getExportDataFrame, getDataExportFilename } from "../src/data-export/marker-export.js";
import { DataFrame, loadUMD, require } from "./data-fixtures.mjs";

const years = [new Date("2000-01-01Z"), new Date("2001-01-01Z")];
const props = {
  geo: { name: "Country" }, age: { name: "Age" }, gender: { name: "Gender" }, time: { name: "Year" },
  name: { name: "Name" }, region: { name: "Region" }, pop: { name: "Population" },
  gdp: { name: "Income", name_short: "Income short", name_catalog: "Income catalog" }, lex: { name: "Life expectancy" }
};
function fixture() {
  const rows = years.map((time, index) => ({
    geo: "swe", age: 30, gender: "female", time, frame: time,
    label: { geo: "Sweden", gender: "Women", age: 30 }, color: "europe", size: index,
    x: index * 10, y: 80 + index, order: index
  }));
  const data = DataFrame(rows, ["age", "geo", "gender", "time"]);
  const frames = data.groupBy(["frame"], ["age", "geo", "gender"]);
  const enc = (concept, config = {}) => ({ data: { concept, conceptProps: props[concept] || {} }, config });
  const marker = {
    data: { space: ["age", "geo", "gender", "time"], source: { getConcept: id => props[id] || {} } },
    dataMapCache: data,
    encoding: {
      highlighted: enc(undefined), selected: enc(undefined),
      frame: { ...enc("time"), name: "frame", domainValues: years, formatValue: value => String(value.getUTCFullYear()) },
      color: enc("region"), label: enc("name"), size: enc("pop"), x: enc("gdp"), y: enc("lex"),
      order: enc("pop", { data: { ref: "size" } }), otherX: enc("gdp", { data: { ref: "x" } }), age: enc("age")
    },
    transformations: [{ name: "frame.interpolate" }, { name: "frame.extrapolate" }, { name: "filterRequired" },
      { name: "trail.addTrails" }, { name: "frame.currentFrame" }],
    getTransformedDataMap(name) { assert.equal(name, "filterRequired"); return frames; }
  };
  return { marker, frames, rows };
}
const values = view => [view.columns.map(column => column.header), ...Array.from(view.rows(), row => row.values.map(value => value ?? ""))];

test("variables require defined concepts, deduplicate aliases, and sort by encoding ID", () => {
  const { marker } = fixture();
  marker.encoding.constant = { data: { concept: "something", isConstant: true } };
  assert.deepEqual(getExportVariables(marker).map(variable => variable.id), ["age", "color", "frame", "label", "size", "x", "y"]);
});

test("long columns use primary dimension, label, other dimensions, frame, then variables", () => {
  const { marker } = fixture();
  const rows = values(createMarkerExportView(marker, { primaryDim: "geo", shape: "long" }));
  assert.deepEqual(rows[0], ["Country", "Name", "Age", "Gender", "Year", "Region", "Population", "Income", "Life expectancy"]);
  assert.deepEqual(rows[1], ["swe", "age: 30, Sweden, Women", 30, "female", "2000", "europe", 0, 0, 80]);
});

test("wide columns stack multiple variables into rows with one column per frame", () => {
  const { marker } = fixture();
  const rows = values(createMarkerExportView(marker, { primaryDim: "geo", shape: "wide", headings: "ids" }));
  assert.deepEqual(rows[0], ["geo", "name", "age", "gender", "variable", "2000", "2001"]);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[1], ["swe", "age: 30, Sweden, Women", 30, "female", "region", "europe", "europe"]);
  assert.deepEqual(rows[2].slice(-3), ["pop", 0, 1]);
  assert.deepEqual(rows[3].slice(-3), ["gdp", 0, 10]);
});

test("one variable omits the variable column; names/IDs also apply to wide cell labels", () => {
  const { marker } = fixture();
  const view = createMarkerExportView(marker, { encodings: ["x", "label"], primaryDim: "geo" });
  assert.deepEqual(values(view)[0], ["Country", "Name", "Age", "Gender", "2000", "2001"]);
  assert.deepEqual(values(view)[1].slice(-2), [0, 10]);
  const multiple = values(createMarkerExportView(marker, { encodings: ["x", "y"], primaryDim: "geo" }));
  assert.deepEqual(multiple[0], ["Country", "Age", "Gender", "variable", "2000", "2001"]);
  assert.equal(multiple[1][3], "Income");
});

test("core frame domain controls frame order and time filtering in both shapes", () => {
  const { marker } = fixture();
  marker.encoding.frame.domainValues = [years[1]];
  assert.equal(values(createMarkerExportView(marker, { shape: "long" })).length, 2);
  assert.equal(values(createMarkerExportView(marker))[0].at(-1), "2001");
  marker.encoding.frame.domainValues = [years[1], years[0]];
  assert.deepEqual(values(createMarkerExportView(marker))[0].slice(-2), ["2001", "2000"]);
});

test("exports reuse the all-frame pipeline stage and leave chart rows and keys intact", () => {
  const { marker, frames, rows } = fixture();
  const snapshot = rows.map(row => ({ ...row }));
  assert.equal(getExportDataFrame(marker), frames);
  Array.from(createMarkerExportView(marker).rows());
  Array.from(createMarkerExportView(marker, { shape: "long" }).rows());
  assert.deepEqual(rows, snapshot);
});

test("labels can fall back to a name field and optional labels can be unchecked", () => {
  const { marker, rows } = fixture();
  delete marker.encoding.label;
  rows.forEach(row => { delete row.label; row.name = "Sweden"; });
  assert.equal(values(createMarkerExportView(marker, { primaryDim: "geo" }))[1][1], "Sweden");
  const { marker: other } = fixture();
  assert.equal(createMarkerExportView(other, { encodings: ["x"], shape: "long" }).columns.some(column => column.type === "label"), false);
});

test("single-variable filenames use names/IDs; multiple variables use the local date", () => {
  const { marker } = fixture();
  assert.equal(getDataExportFilename(createMarkerExportView(marker, { encodings: ["x", "label"] })), "Income");
  assert.equal(getDataExportFilename(createMarkerExportView(marker, { encodings: ["x"], headings: "ids" })), "gdp");
  const view = createMarkerExportView(marker, { encodings: ["x", "y", "size", "label"] });
  assert.equal(getDataExportFilename(view, new Date(2026, 11, 7)), "2026-12-07 - Vizabi data export - 3 variables");
});

test("unframed markers use long output and alphabetical dimensions when primary is absent", () => {
  const { marker } = fixture();
  marker.data.space = ["geo", "age"];
  delete marker.encoding.frame;
  marker.transformations = [];
  marker.dataMapCache = DataFrame([{ geo: "swe", age: 30, x: 0 }], ["geo", "age"]);
  const view = createMarkerExportView(marker, { encodings: ["x"], primaryDim: "missing" });
  assert.equal(view.pivoted, false);
  assert.deepEqual(values(view), [["Age", "Country", "Income"], [30, "swe", 0]]);
});

test("real core pipeline retains gap filling and entity filtering, independent of playback value", async () => {
  const Vizabi = loadUMD(require.resolve("@vizabi/core"));
  const marker = Vizabi.marker({
    requiredEncodings: ["x"],
    data: { source: { keyConcepts: ["geo", "time"], dtypes: { time: "year" }, values: [
      { geo: "swe", time: "2000", income: 0 }, { geo: "swe", time: "2002", income: 20 },
      { geo: "jpn", time: "2000", income: 99 }, { geo: "jpn", time: "2002", income: 100 }
    ] }, space: ["geo", "time"], filter: { dimensions: { geo: { geo: { $in: ["swe"] } } } } },
    encoding: { x: { data: { concept: "income" } }, frame: { modelType: "frame", value: "2001", data: { concept: "time" } } }
  });
  const dispose = require("mobx").autorun(() => marker.state);
  try {
    for (let i = 0; i < 100 && marker.state !== "fulfilled"; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(marker.state, "fulfilled");
    const result = values(createMarkerExportView(marker, { shape: "long", headings: "ids" }));
    assert.deepEqual(result, [["geo", "time", "income"], ["swe", "2000", 0], ["swe", "2001", 10], ["swe", "2002", 20]]);
    marker.encoding.frame.config.value = "2002";
    assert.deepEqual(values(createMarkerExportView(marker, { shape: "long", headings: "ids" })), result);
  } finally { dispose(); Vizabi.disposeAll(); }
});
