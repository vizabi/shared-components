Data export without a table
===========================

Data export is independent of table presentation:

    marker.filterRequired -> createMarkerExportView -> downloadData / serializeData
                                                   -> spreadsheet renderer

The data view and file serializers have no dependency on D3, CSS, document,
window, or a table component. Only the download adapter calls the browser's
file-saving library. A small Download Data dialog in another chart can call:

```js
const view = createMarkerExportView(marker, {
  encodings: ["label", "x", "y"], // omit to include all defined, unique concepts
  shape: "wide",                 // or "long"
  headings: "names",             // or "ids"
  primaryDim: "geo"
});
downloadData(view, "csv", getDataExportFilename(view));
```

No table component, hidden table, preview, or render call is involved.
These APIs are exported by `@vizabi/shared-components`; source modules are
`src/data/create-data-view.js`, `src/data-export/export-data.js`, and the separate
browser adapter `src/data-export/download-data.js`.

`createDataView(options)` accepts an already joined and filtered Vizabi DataFrame.
The caller supplies the appropriate stage of its chart's existing data pipeline;
this module does not query data or implement its own entity/time filtering.
`createMarkerExportView` reads core's existing `filterRequired` frame map and
`frame.domainValues`. This retains data joining, projections, aggregation,
gap filling, extrapolation, and entity filtering, before trails and single-frame
playback interpolation. It does not replay those transformations or mutate rows.
The Data export dialog in More options and spreadsheet's existing download links
use this same builder and preferences. Spreadsheet keeps its own DOM renderer.

Long output orders columns as primary dimension, label, other dimensions
alphabetically, frame, then variables alphabetically by encoding ID. Wide output
uses the same identifier prefix, an extra `variable` column when multiple value
variables are selected, and one column per core frame. Headings and variable
cells use concept `name` or IDs, according to the selected mode. A single value
variable supplies the filename; otherwise the local date and variable count do.

`createDataView` remains available for callers that already supply a DataFrame
and an explicit low-level column layout.

Options:

- `dataFrame`: the source DataFrame; its rows, keys, and order are preserved.
- `encodings`: ordered `{ name, concept }` objects; `name` is the row field and
  `concept` is the column heading.
- `frameConcept`, `frameValues`, `pivot`: the time dimension and ordered steps
  for optional time-in-columns output. Pivoting is a data layout transformation,
  available to exporters even without a visual table.
- `labelConcept`, `getLabel(row)`: label heading and label accessor.
- `formatTime(value)`: optional formatting for time headings and dimension cells.

The view contains `columns`, `pivoted`, and a repeatable `rows()` iterator. Rows
are projected on demand, retaining `key`, representative `datum`, and raw
`values`. Creating a view does not copy all data cells or create DOM nodes.
Pivot grouping uses Vizabi's DataFrame grouping, when the iterator is consumed.
`dataViewToRows(view)` iterates over headers followed by raw cell arrays.

`serializeData(view, "csv" | "xlsx", fileName)` returns a Blob;
`downloadData(...)` saves that Blob. `createDataWorkbook(view, fileName)` returns
the XLSX workbook. Export preserves zeros and booleans and leaves nullish values
empty. CSV writes UTF-8 text without a BOM directly from rows, without a workbook.
Blob's `endings: "native"` converts record separators and newlines inside quoted
fields to the host OS's convention: LF on macOS/Linux, CRLF on Windows.
XLSX adds rows to a worksheet without first allocating a second full matrix.
Both still hold the resulting file in memory; XLSX also holds its worksheet.

Run `npm run test:data-export` for headless tests, including 4,000 entities across
20 years (80,000 values) in CSV and XLSX. The renderer is not imported by those
tests. The separate renderer tests live in spreadsheet: `npm run test:data-table`.
