import { Dialog } from "../dialog";
import { runInAction } from "mobx";
import { getExportVariables, createMarkerExportView, getDataExportFilename } from "../../../data-export/marker-export.js";
import { downloadData } from "../../../data-export/download-data.js";
import "./dataexport.scss";

// Settings only: opening this dialog never constructs a data table or workbook.
export class DataExport extends Dialog {
  constructor(config) {
    config.template = `
      <div class="vzb-dialog-modal">
        <div class="vzb-dialog-title"><span data-export-text="title"></span></div>
        <div class="vzb-dialog-content">
          <fieldset><legend data-export-text="variables"></legend><div class="vzb-dataexport-variables"></div></fieldset>
          <fieldset><legend data-export-text="shape"></legend>
            <label><input type="radio" name="${config.id}-shape" value="wide"><span data-export-text="wide"></span></label>
            <label><input type="radio" name="${config.id}-shape" value="long"><span data-export-text="long"></span></label>
          </fieldset>
          <fieldset><legend data-export-text="headings"></legend>
            <label><input type="radio" name="${config.id}-headings" value="names"><span data-export-text="names"></span></label>
            <label><input type="radio" name="${config.id}-headings" value="ids"><span data-export-text="ids"></span></label>
          </fieldset>
          <fieldset><legend data-export-text="saveas"></legend>
            <button type="button" data-format="csv">CSV</button>
            <button type="button" data-format="xlsx">XLSX</button>
          </fieldset>
          <div class="vzb-dataexport-status" role="status"></div>
        </div>
      </div>`;
    super(config);
  }

  setup() {
    super.setup();
    this.DOM.variables = this.DOM.content.select(".vzb-dataexport-variables");
    this.DOM.status = this.DOM.content.select(".vzb-dataexport-status");
    this.DOM.content.selectAll("input[type=radio]").on("change", event => {
      runInAction(() => {
        this.ui[event.target.name.endsWith("-shape") ? "shape" : "headings"] = event.target.value;
        this.state.error = null;
      });
    });
    this.DOM.content.selectAll("button[data-format]").on("click", event => this.export(event.currentTarget.dataset.format));
  }

  draw() {
    super.draw();
    this.addReaction(this._updateVariables);
    this.addReaction(this._updateControls);
  }

  get shape() {
    return this.ui.shape || (this.root.ui.chart?.pivot === false ? "long" : "wide");
  }

  _updateVariables() {
    const variables = getExportVariables(this.model).filter(variable => !variable.dimension);
    const items = this.DOM.variables.selectAll("label").data(variables, variable => variable.id)
      .join(enter => {
        const label = enter.append("label");
        label.append("input").attr("type", "checkbox");
        const text = label.append("span");
        text.append("span").attr("class", "vzb-dataexport-encoding");
        text.append("span").attr("class", "vzb-dataexport-concept");
        return label;
      });
    items.select(".vzb-dataexport-encoding").text(variable => variable.id);
    items.select(".vzb-dataexport-concept")
      .text(variable => variable.props.name_catalog || variable.props.name_short || variable.props.name || variable.concept);
    items.select("input")
      .property("checked", variable => this.ui.variables == null || this.ui.variables.includes(variable.id))
      .attr("aria-label", variable => variable.id)
      .on("change", (event, variable) => runInAction(() => {
        const selected = this.ui.variables || variables.map(variable => variable.id);
        this.ui.variables = event.target.checked ? [...new Set([...selected, variable.id])] : selected.filter(id => id !== variable.id);
        this.state.error = null;
      }));
  }

  _updateControls() {
    const thisDialog = this;
    const text = {
      title: "Data export", variables: "Variables:", shape: "Table shape",
      wide: "Wide", long: "Long", headings: "Column headings", names: "Variable names", ids: "IDs", saveas: "Save as"
    };
    this.DOM.content.selectAll("input[type=radio]")
      .property("checked", function() { return this.value === (this.name.endsWith("-shape") ? thisDialog.shape : thisDialog.ui.headings); });
    // Missing keys in a host's external locale file fall back to English.
    this.element.selectAll("[data-export-text]").each(function() {
      const key = this.dataset.exportText;
      const translated = thisDialog.localise("dataexport/" + key);
      this.textContent = translated && translated !== "dataexport/" + key ? translated : text[key];
    });
    const selected = getExportVariables(this.model).filter(variable => !variable.dimension &&
      (this.ui.variables == null || this.ui.variables.includes(variable.id)));
    this.DOM.content.selectAll("button[data-format]").property("disabled", !selected.length);
    this.DOM.status.text(this.state.error || "");
  }

  export(type) {
    try {
      const view = createMarkerExportView(this.model, {
        encodings: this.ui.variables, shape: this.shape, headings: this.ui.headings,
        primaryDim: this.root.ui.dialogs?.markercontrols?.primaryDim
      });
      downloadData(view, type, getDataExportFilename(view));
      runInAction(() => this.state.error = null);
    } catch (error) {
      runInAction(() => this.state.error = error.message);
    }
  }
}

DataExport.DEFAULT_UI = { variables: null, shape: null, headings: "names" };
Dialog.add("dataexport", DataExport);
