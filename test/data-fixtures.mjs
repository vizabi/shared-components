import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createDataView, getDataLabel, dataViewToRows } from "../src/data/create-data-view.js";

export const require = createRequire(import.meta.url);
// Core ships its actual UMD DataFrame bundle under type:module.
export function loadUMD(path) {
  const module = { exports: {} };
  new Function("require", "module", "exports", readFileSync(path, "utf8"))(require, module, module.exports);
  return module.exports;
}
const { DataFrame } = loadUMD(require.resolve("@vizabi/core/dist/Dataframe.js"));
export { DataFrame };

export const frameValues = [new Date("2000-01-01Z"), new Date("2001-01-01Z")];
export const toRows = view => Array.from(dataViewToRows(view));
export const rowsOf = view => Array.from(view.rows());
export const fixtures = [
  { geo: "swe", gender: "female", time: frameValues[0], label: { gender: "Women", geo: "Sverige" }, number: 0 },
  { geo: "swe", gender: "female", time: frameValues[1], label: { gender: "Women", geo: "Sverige" }, number: 12.5 },
  { geo: "jpn", gender: "male", time: frameValues[0], label: { geo: "日本", gender: "Men" }, number: null }
];

export function prepare({ rows = fixtures, keys = ["geo", "gender", "time"], ...options } = {}) {
  return createDataView({
    dataFrame: DataFrame(rows.map(row => ({ ...row })), keys),
    encodings: [{ name: "number", concept: "indicator" }],
    frameConcept: "time", frameValues, labelConcept: "name",
    formatTime: date => date.getUTCFullYear(),
    getLabel: row => getDataLabel(row, keys, "time"),
    ...options
  });
}

