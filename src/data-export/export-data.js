import XLSX from "xlsx/dist/xlsx.mini.min.js";
import { dataViewToRows } from "../data/create-data-view.js";

export function createDataWorkbook(view, fileName) {
  const sheetName = (fileName.replace(/[\\/?*[\]:]/g, "_").replace(/^'+|'+$/g, "").slice(0, 31)) || "Data";
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([]);
  let rowIndex = 0;
  // Avoid allocating an additional full array-of-arrays before writing cells.
  for (const values of dataViewToRows(view)) {
    XLSX.utils.sheet_add_aoa(sheet, [values], { origin: rowIndex++ });
  }
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  return workbook;
}

function csvCell(value) {
  const text = value instanceof Date ? value.toISOString() : typeof value === "boolean" ? String(value).toUpperCase() : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export function serializeData(view, type, fileName) {
  if (type === "csv") {
    // CSV does not need a workbook or a rendered table. Only retain output text.
    const parts = [];
    for (const values of dataViewToRows(view)) parts.push(values.map(csvCell).join(",") + "\n");
    // Blob encodes strings as UTF-8. Let the browser use the host OS's newline
    // convention (including newlines inside quoted fields), without a BOM.
    return new Blob(parts, { type: "text/csv;charset=utf-8", endings: "native" });
  }
  if (type === "xlsx") {
    return new Blob([XLSX.write(createDataWorkbook(view, fileName), { bookType: type, bookSST: true, type: "array" })],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  throw new Error("Unsupported data format: " + type);
}
