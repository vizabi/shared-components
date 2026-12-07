import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { require } from "./data-fixtures.mjs";

function environment() {
  const dom = new JSDOM('<div id="root" class="vzb-tool"><div id="dialog" data-dlg="dataexport"></div></div>',
    { runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/" });
  const win = dom.window;
  Object.defineProperties(win.HTMLElement.prototype, { clientWidth: { get: () => 600 }, clientHeight: { get: () => 600 } });
  win.Blob = Blob;
  const downloads = [];
  win.URL.createObjectURL = blob => { downloads.push(blob); return "blob:export"; };
  win.URL.revokeObjectURL = () => {};
  win.HTMLAnchorElement.prototype.dispatchEvent = () => true;
  for (const path of [require.resolve("d3/dist/d3.js"), require.resolve("mobx/lib/mobx.umd.js"),
    require.resolve("@vizabi/core/dist/Dataframe.js"), new URL("../build/VizabiSharedComponents.js", import.meta.url)]) {
    win.eval(readFileSync(path, "utf8"));
  }
  win.eval(`
    const time = [new Date("2000-01-01Z"), new Date("2001-01-01Z")];
    const rows = time.map((date, i) => ({geo:"swe",time:date,frame:date,label:"Sweden",color:"europe",size:i,x:i*10,y:80+i}));
    const data = Dataframe.DataFrame(rows, ["geo","time"]);
    const frames = data.groupBy(["frame"], ["geo"]);
    const enc = (concept, name, extra = {}) => ({data:{concept,conceptProps:{name,...extra}},config:{}});
    window.marker = {
      state:"fulfilled", data:{space:["geo","time"],source:{getConcept:id=>({name:id==="geo"?"Country":"Year"})}},
      dataMapCache:data, transformations:[{name:"filterRequired"}], getTransformedDataMap:()=>frames,
      encoding:{color:enc("region","Region"),size:enc("pop","Population"),x:enc("gdp","Income",{name_catalog:"Catalog income",name_short:"Short income"}),
        y:enc("lex","Life expectancy"),label:enc("name","Name"),selected:enc(undefined),
        frame:{...enc("time","Year"),name:"frame",domainValues:time,formatValue:date=>String(date.getUTCFullYear())}}
    };
    window.root = {element:d3.select("#root"),ui:{chart:{},dialogs:{markercontrols:{primaryDim:"geo"}}}};
    window.services = {
      locale:{status:"fulfilled",auto:()=>key=>key},
      layout:{status:"fulfilled",size:{},profile:"SMALL",getProfileConstants:()=>({})}
    };
    window.dialog = new VizabiSharedComponents.DataExport({placeholder:"#dialog",id:"test-export",model:marker,root,
      services,ui:mobx.observable({}),default_ui:{}});
  `);
  return { dom, win, downloads, shared: win.VizabiSharedComponents, dialog: win.dialog };
}

test("Data export is registered and shows deduplicated variables and the requested controls", () => {
  const { dom, win, shared, dialog } = environment();
  try {
    assert.equal(shared.Dialog.get("dataexport"), shared.DataExport);
    assert.equal(dialog.element.select(".vzb-dialog-title span").text(), "Data export");
    assert.deepEqual(Array.from(win.document.querySelectorAll('input[type="checkbox"]'), input => input.getAttribute("aria-label")),
      ["color", "label", "size", "x", "y"]);
    assert.equal(win.document.querySelectorAll('input[type="checkbox"]:checked').length, 5);
    assert.equal(dialog.element.selectAll("table").size(), 0);
    assert(dialog.element.text().includes("Catalog income"));
    assert.deepEqual(Array.from(win.document.querySelectorAll("legend"), legend => legend.textContent),
      ["Variables:", "Table shape", "Column headings", "Save as"]);
    assert.equal(win.document.querySelector('input[value="wide"]').checked, true);
    assert.equal(win.document.querySelector('input[value="names"]').checked, true);
  } finally { dialog.deconstruct(); dom.window.close(); }
});

test("dialog checkboxes and radios control actual CSV/XLSX exports without rendering tables", async () => {
  const { dom, win, dialog, downloads } = environment();
  try {
    for (const input of win.document.querySelectorAll('input[type="checkbox"]')) {
      if (!["x", "label"].includes(input.getAttribute("aria-label"))) input.click();
    }
    win.document.querySelector('input[value="long"]').click();
    win.document.querySelector('input[value="ids"]').click();
    win.document.querySelector('button[data-format="csv"]').click();
    assert.equal(dialog.shape, "long");
    assert.equal(dialog.ui.headings, "ids");
    assert.equal(await downloads[0].text(), "geo,name,time,gdp\nswe,Sweden,2000,0\nswe,Sweden,2001,10\n");
    win.document.querySelector('button[data-format="xlsx"]').click();
    const XLSX = require("xlsx");
    const book = XLSX.read(Buffer.from(await downloads[1].arrayBuffer()), { type: "buffer" });
    assert.deepEqual(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 }),
      [["geo", "name", "time", "gdp"], ["swe", "Sweden", "2000", 0], ["swe", "Sweden", "2001", 10]]);
    assert.equal(win.document.querySelectorAll("table").length, 0);
    for (const input of win.document.querySelectorAll('input[type="checkbox"]:checked')) input.click();
    assert.equal(win.document.querySelector('button[data-format="csv"]').disabled, true);
  } finally { dialog.deconstruct(); dom.window.close(); }
});

test("More options includes Data export once, even when it is already configured", () => {
  const { dom, win, shared, dialog } = environment();
  dialog.deconstruct();
  try {
    // Unrelated button-list behavior is covered by the tool integration check.
    shared.OptionsButtonList.prototype.setup = function() {};
    shared.OptionsButtonList.prototype.draw = function() {};
    win.eval(`window.more = new VizabiSharedComponents.MoreOptions({placeholder:"#dialog",id:"more",model:marker,root,services,
      parent:{element:root.element,ui:{dialogs:{moreoptions:["dataexport"],popup:[]}}},ui:mobx.observable({}),default_ui:{}});`);
    assert.equal(win.more.children.filter(child => child.name === "dataexport").length, 1);
    win.more.deconstruct();
    win.eval(`window.more = new VizabiSharedComponents.MoreOptions({placeholder:"#dialog",id:"more",model:marker,root,services,
      parent:{element:root.element,ui:{dialogs:{moreoptions:[],popup:[]}}},ui:mobx.observable({}),default_ui:{}});`);
    assert.equal(win.more.children.filter(child => child.name === "dataexport").length, 1);
    win.more.deconstruct();
  } finally { dom.window.close(); }
});
