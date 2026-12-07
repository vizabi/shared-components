import { getDataLabel } from "../data/create-data-view.js";

const alphabetical = (a, b) => a < b ? -1 : a > b ? 1 : 0;

// Core's existing all-frame stage: includes joining, projection, aggregation,
// gap filling/extrapolation and required-data filtering, before visual trails
// and fractional playback-frame interpolation. Never replay that pipeline here.
export function getExportDataFrame(marker) {
  return marker.transformations?.some(step => step.name === "filterRequired")
    ? marker.getTransformedDataMap("filterRequired") : marker.dataMapCache;
}

// Resolve encoding aliases before deduplication. Prefer actual channels over
// helper encodings such as order, which commonly references size's data.
export function getExportVariables(marker) {
  const dimensions = marker.data.space;
  const candidates = Object.entries(marker.encoding)
    .filter(([, encoding]) => typeof encoding.data?.concept === "string" && encoding.data.concept && !encoding.data.isConstant)
    .map(([id, encoding]) => ({
      id, concept: encoding.data.concept, props: encoding.data.conceptProps || {},
      reference: !!encoding.config?.data?.ref,
      label: id === "label" || id === "name" || ["name", "label"].includes(encoding.data.concept),
      dimension: dimensions.includes(encoding.data.concept)
    }))
    .sort((a, b) => Number(a.reference) - Number(b.reference) ||
      Number(!["label", "name"].includes(a.id)) - Number(!["label", "name"].includes(b.id)) || alphabetical(a.id, b.id));
  const concepts = new Set();
  return candidates.filter(variable => {
    if (concepts.has(variable.concept)) return false;
    concepts.add(variable.concept);
    return true;
  }).sort((a, b) => alphabetical(a.id, b.id));
}

function conceptProps(marker, concept) {
  const encoding = Object.values(marker.encoding).find(encoding => encoding.data?.concept === concept);
  return encoding?.data.conceptProps || marker.data.source?.getConcept(concept) || {};
}

// Shared by the Data export dialog and spreadsheet. Dimensions are row
// identifiers, not optional value columns. Wide output stacks variables into
// separate rows, so even many variables use just one column per frame.
export function createMarkerExportView(marker, {
  encodings = null, shape = "wide", headings = "names", primaryDim, formatTime
} = {}) {
  const data = getExportDataFrame(marker);
  const frame = marker.encoding.frame;
  const formatFrame = formatTime || (value => frame?.formatValue ? frame.formatValue(value) : value);
  const frameConcept = frame?.data.concept;
  const dimensions = marker.data.space.filter(dim => dim !== frameConcept).sort(alphabetical);
  const primary = dimensions.includes(primaryDim) ? primaryDim : dimensions[0];
  const orderedDimensions = primary ? [primary, ...dimensions.filter(dim => dim !== primary)] : dimensions;
  const available = getExportVariables(marker);
  const chosen = available.filter(variable => !variable.dimension && (encodings == null || encodings.includes(variable.id)));
  const variables = chosen.filter(variable => !variable.label);
  const label = chosen.find(variable => variable.label);
  const sample = data.rows().next().value;
  const fallbackLabel = !available.some(variable => variable.label) && sample && (sample.label != null || sample.name != null);
  const title = (concept, props = conceptProps(marker, concept)) => headings === "ids" ? concept : props.name || concept;
  const columns = [];
  const addDimension = dim => columns.push({ key: dim, header: title(dim), type: "key" });
  if (primary) addDimension(primary);
  if (label || fallbackLabel) columns.push({ key: label?.id || "label", header: title(label?.concept || "name"), type: "label" });
  orderedDimensions.slice(1).forEach(addDimension);
  const prefix = row => columns.filter(column => column.type === "key" || column.type === "label").map(column => {
    if (column.type === "label") {
      const field = label?.id || (row.label != null ? "label" : "name");
      return getDataLabel({ ...row, label: row[field] }, marker.data.space, frameConcept);
    }
    return row[column.key];
  });
  const frameMap = data.type === "Group" && !!frame;
  const hasFrame = marker.data.space.includes(frameConcept);
  const pivoted = shape === "wide" && hasFrame && frameMap;
  const steps = frameMap ? frame.domainValues : [];
  const getFrame = step => data.get(data.keyFn({ [frame.name]: step }));
  if (pivoted) {
    if (variables.length > 1) columns.push({ key: "variable", header: "variable", type: "variable" });
    steps.forEach(step => columns.push({ key: "value", header: formatFrame(step), step, type: "value" }));
  } else {
    if (hasFrame) columns.push({ key: frameConcept, header: title(frameConcept), type: "frame" });
    variables.forEach(variable => columns.push({ key: variable.id, header: title(variable.concept, variable.props), type: "value" }));
  }

  return {
    columns, pivoted, variables, headings,
    *rows() {
      if (pivoted && frameMap) {
        // Only collect entity keys for the wide layout. Values remain in core's
        // existing frame maps; no flattened/rekeyed dataset or chart-row copies.
        const entities = new Map();
        for (const step of steps) {
          for (const [key, datum] of getFrame(step)?.entries() || []) {
            if (!entities.has(key)) entities.set(key, datum);
          }
        }
        for (const [key, datum] of entities) {
          for (const variable of variables.length ? variables : [null]) {
            const values = prefix(datum);
            if (variables.length > 1) values.push(title(variable.concept, variable.props));
            steps.forEach(step => values.push(variable ? getFrame(step)?.getByStr(key)?.[variable.id] : undefined));
            yield { key, datum, values };
          }
        }
      } else {
        const frames = frameMap ? steps.map(getFrame).filter(Boolean) : [data];
        for (const frameData of frames) {
          for (const [key, datum] of frameData.entries()) {
            const values = prefix(datum);
            if (hasFrame) values.push(formatFrame(datum[frameConcept]));
            variables.forEach(variable => values.push(datum[variable.id]));
            yield { key, datum, values };
          }
        }
      }
    }
  };
}

export function getDataExportFilename(view, date = new Date()) {
  if (view.variables.length === 1) {
    const variable = view.variables[0];
    return (view.headings === "ids" ? variable.concept : variable.props.name || variable.concept)
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
  }
  const stamp = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  return `${stamp} - Vizabi data export - ${view.variables.length} variables`;
}
