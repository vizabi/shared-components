const KEY = Symbol.for("key");

// Describe data independently of either a renderer or a file format. Rows are
// projected on demand; creating a view does not copy all cells into an array.
export function createDataView({
  dataFrame, encodings, frameConcept, frameValues = [], pivot = false,
  labelConcept = "label", getLabel = row => row.label,
  formatTime = value => value
}) {
  const pivoted = pivot && dataFrame.key.includes(frameConcept);
  const keys = pivoted ? dataFrame.key.filter(key => key !== frameConcept) : dataFrame.key;
  const columns = keys.map(key => ({ key, header: key, type: "key" }));
  columns.push({ key: "label", header: labelConcept, type: "label" });

  for (const step of pivoted ? frameValues : [undefined]) {
    for (const encoding of encodings) {
      const header = pivoted
        ? (encodings.length === 1 ? formatTime(step) : `${encoding.concept} (${formatTime(step)})`)
        : encoding.concept;
      columns.push({ key: encoding.name, header, type: "value", step });
    }
  }

  return {
    columns,
    pivoted,
    // A repeatable iterator lets export and display consume the same data
    // without either requiring the other. Group only when rows are requested.
    *rows() {
      const data = pivoted ? dataFrame.groupBy(keys, [frameConcept]) : dataFrame;
      for (const [key, value] of data.entries()) {
        const datum = pivoted ? value.values().next().value : value;
        const values = columns.map(column => {
          if (column.type === "label") return getLabel(datum);
          if (column.type === "key") {
            return column.key === frameConcept ? formatTime(datum[column.key]) : datum[column.key];
          }
          return pivoted ? value.get({ [frameConcept]: column.step })?.[column.key] : datum[column.key];
        });
        yield { key, datum, values };
      }
    }
  };
}

export function getDataLabel(row, markerSpace, frameConcept) {
  if (row.label != null && typeof row.label === "object") {
    return Object.entries(row.label)
      .filter(([key]) => key !== frameConcept)
      .sort(([a], [b]) => markerSpace.indexOf(a) - markerSpace.indexOf(b))
      .map(([key, value]) => typeof value === "number" || value instanceof Number ? `${key}: ${value}` : value)
      .join(", ");
  }
  return row.label != null ? String(row.label) : row[KEY];
}

// Headers and raw cells for file writers, with no marker/UI metadata.
export function* dataViewToRows(view) {
  yield view.columns.map(column => column.header ?? "");
  for (const row of view.rows()) yield row.values.map(value => value ?? "");
}
