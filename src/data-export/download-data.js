import { saveAs } from "file-saver";
import { serializeData } from "./export-data.js";

// The only browser-specific part of export; no chart or table component needed.
export function downloadData(view, type, fileName) {
  // FileSaver 1.x uses its third argument to disable automatic BOM insertion.
  // Keep the serializer's BOM-free UTF-8 output intact.
  saveAs(serializeData(view, type, fileName), `${fileName}.${type}`, true);
}
