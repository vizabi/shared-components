import { BaseComponent } from "../base-component.js";
import { decorate, runInAction } from "mobx";
import { ICON_CLOSE as iconClose } from "../../icons/iconset.js";
import "./marker-contextmenu.scss";

const KEY = Symbol.for("key");

class MarkerContextmenu extends BaseComponent {

  constructor(config) {
    config.subcomponents = [];

    config.template = `
      <div class="vzb-mkcm-container">
        <div class="vzb-marker-contextmenu-title"></div>
        <div class="vzb-marker-contextmenu-item vzb-marker-contextmenu-item-fold vzb-clickable"></div>
        <div class="vzb-marker-contextmenu-item vzb-marker-contextmenu-item-explode vzb-clickable"></div>
        <div class="vzb-marker-contextmenu-close"></div>
      </div>
    `;
    super(config);
  }


  setup() {
    this.DOM = {
      container: this.element.select(".vzb-mkcm-container"),
      title: this.element.select(".vzb-marker-contextmenu-title"),
      closecross: this.element.select(".vzb-marker-contextmenu-close"),
      fold: this.element.select(".vzb-marker-contextmenu-item-fold")
    };


    this.DOM.contextDialog;
    this.element
      .on("mouseleave", () => {
        this.hide();
      })
      .on("contextmenu", (e) => {
        e.preventDefault();
      });
    this.DOM.closecross
      .html(iconClose)
      .on("click", () => this.hide());

    this.hide();

    //warm up drillcatalog
    this.model.data.source.enableDrillup = true;
  }

  draw() {
    this.localise = this.services.locale.auto();
  }

  hide(){
    this.element.classed("vzb-hidden", true);
  }

  show(d, xy = {x: 0, y: 0}){
    this._bindContextDialogItems(d);
    this.element.classed("vzb-hidden", false)
      .style("top", xy.y + "px")
      .style("left", xy.x + "px");
  }

  _updateContextDialogUiStrings(name, nameFold) {
    const t = this.localise;
    this.DOM.title.text(name);
    this.DOM.fold.text("❇️ " + t("dialogs/find/fold") + " " + nameFold);
  }

  _getPrimaryDim() {
    return this.ui.primaryDim || this.model.data.space[0];
  }

  _getDrilldownProps() {
    return this.ui.drilldown?.split?.(".") || [];
  }

  _findDrillProps(d) {
    const dim = this._getPrimaryDim();
    return Promise.all([
      this.model.data.source.drillup({ dim, entity: d[KEY] }),
      this.model.data.source.drilldown({ dim, entity: d[KEY] }).then( drillDown => {
        return Object.keys(drillDown).find(prop => {
          return drillDown[prop].includes(d[KEY]);
        });
      })
    ]);
  }

  _bindContextDialogItems(_d) {

    // ADD FOLD AND EXPLODE 
    
    //const _this = this;
    this._findDrillProps(_d).then(props => {
      const d = Object.assign({}, _d, props[0]);
      d.prop = props[1];
      const drilldownProps = this._getDrilldownProps();
      const index = drilldownProps.indexOf(d.prop);
      const foldPropName = [drilldownProps[index - 1]].map(prop => prop ? this.model.data.source.getConcept(prop)?.name : null)[0];
      
      this._updateContextDialogUiStrings(d.name, foldPropName);

      this.DOM.fold
        .classed("vzb-hidden", () => this._interact().disableFold(d))
        .on("click", () => {
          this._interact().clickToFold(d);
          this.hide();
        });

      this.DOM.container.selectAll(".vzb-marker-contextmenu-item-explode").remove();
      this.DOM.container.selectAll(".vzb-marker-contextmenu-item-explode").data(this._getExplodeProps(d))
        .join("div")
        .classed("vzb-marker-contextmenu-item vzb-marker-contextmenu-item-explode vzb-clickable", true)
        .text(d => "✳️ " + this.localise("dialogs/find/explode") + " " + d.explodePropName)
        .on("click", (event, d) => {
          this._interact().clickToExplode(d);
          this.hide();
        });
    });
  }

  _getExplodeProps(d) {
    const drilldownProps = this._getDrilldownProps();
    const allowExplodeTo = this.ui.allowExplodeTo;
    const index = drilldownProps.indexOf(d.prop);
    return index == -1 ? [] : drilldownProps.slice(index + 1)
      .filter(prop => !allowExplodeTo || allowExplodeTo.includes(prop))
      .map(prop => {
        return ({
          [KEY]: d[KEY],
          prop: d.prop,
          explodeProp: prop,
          explodePropName: this.model.data.source.getConcept(prop)?.name || prop
        });
      });
  }

  _getSelectedFilter() {
    return this.model.encoding.selected.data.filter;
  }

  _getChildKeys({dim, parentKey, targetProp}) {
    return this.model.data.source.drilldown({dim, entity: parentKey}).then(drilldown => {
      const keys = drilldown?.[targetProp] || [];
      return Array.isArray(keys) ? keys : [keys];
    });
  }

  _transferSelectionOnExplode({dim, parentKey, targetProp}) {
    const selectedFilter = this._getSelectedFilter();
    if (!selectedFilter.has({[KEY]: parentKey})) return;
    this._getChildKeys({dim, parentKey, targetProp}).then(childKeys => {
      runInAction(() => {
        childKeys.forEach(key => selectedFilter.set({[KEY]: key}));
        selectedFilter.delete({[KEY]: parentKey});
      });
    });
  }

  _transferSelectionOnFold({foldValue}) {
    this._getSelectedFilter().set({[KEY]: foldValue});
  }

  _fixAncestorNorOnFold({dim, foldProp, foldValue}) {
    const filter = this.model.data.filter;
    const isness = "is--" + foldProp;
    const norClauses = filter.config.dimensions?.[dim]?.$nor || [];
    const candidateClauses = norClauses.filter(clause => {
      if (!clause[isness]) return false;
      const gateProp = Object.keys(clause).find(k => k !== isness && clause[k]?.$in);
      return gateProp && gateProp !== dim; // ancestor-level gate (not reader-limited dim)
    });

    if (candidateClauses.length === 0) return;

    const concept = this.model.data.source.concepts.get(dim);
    const catalogDim = concept?.domain || dim;

    this.model.data.source.drillupCatalog.then(catalog => {
      // catalog[catalogDim][foldProp] is a Map: ancestorValue → DataFrame of children
      const childTable = catalog?.[catalogDim]?.[foldProp];
      if (!childTable) return;

      for (const clause of candidateClauses) {
        const ancestorProp = Object.keys(clause).find(k => k !== isness && clause[k]?.$in);
        const ancestorKeys = clause[ancestorProp]?.$in || [];

        for (const ancestorKey of ancestorKeys) {
          const childMap = childTable.get(ancestorKey);
          if (!childMap || !childMap.has(foldValue)) continue;

          // foldValue belongs to this ancestorKey — restructure the $nor
          const siblings = [...childMap.keys()].filter(k => typeof k !== "symbol" && k !== foldValue);

          runInAction(() => {
            // 1. Remove ancestorKey from ancestor-gated $nor (other ancestor keys stay)
            filter.addUsingLimitedStructure({dim, isness, prop: ancestorProp, key: ancestorKey});
            // 2. Re-exclude siblings at foldProp level (they remain exploded to deeper levels)
            if (siblings.length > 0) {
              filter.deleteUsingLimitedStructure({dim, isness, prop: foldProp, key: siblings});
            }
            // 3. Remove redundant $or entry for foldValue added by the primary fold
            //    (the catchall is--<foldProp>:true already makes it visible)
            filter.deleteUsingLimitedStructure({dim, isness, prop: foldProp, key: foldValue});
          });
          return; // processed
        }
      }
    });
  }

  _deselectChildrenOnFold({dim, parentKey, childProp}) {
    this._getChildKeys({dim, parentKey, targetProp: childProp}).then(childKeys => {
      runInAction(() => {
        const selectedFilter = this._getSelectedFilter();
        childKeys.forEach(key => selectedFilter.delete({[KEY]: key}));
      });
    });
  }

  _interact() {
    const _this = this;

    return {
      disableFold(d) {
        const drilldownProps = _this._getDrilldownProps();
        const index = drilldownProps.indexOf(d.prop);
        const foldProp = drilldownProps[index - 1];
        if (!foldProp) return true;
        const allowFoldTo = _this.ui.allowFoldTo;
        if (allowFoldTo && !allowFoldTo.includes(foldProp)) return true;
        return false;
      },
      clickToExplode(d) {
        const dim = _this._getPrimaryDim();
        const prop = d.prop;
        const explodeProp = d.explodeProp;
        const drilldownProps = _this._getDrilldownProps();
        const propIndex = drilldownProps.indexOf(prop);
        const explodeIndex = drilldownProps.indexOf(explodeProp);

        // Snapshot which isnesses are currently active in the filter before making changes.
        // Used to determine which intermediate levels need to be removed without creating
        // stale $nor entries for levels that aren't even shown.
        const currentIsnesses = [].concat(_this.model.data.filter.findOutIsnessUsingLimitedStructure({dim}) || []);

        _this._transferSelectionOnExplode({dim, parentKey: d[KEY], targetProp: explodeProp});

        // Compact form always works: every entity carries the full chain of ancestor properties.
        // Add the target level, then remove every intermediate level (from prop up to, but not
        // including, explodeProp) that is currently active in the filter. This handles both
        // single-step and cross-level skips correctly, e.g.:
        //   region→regso from {is--komun:true}: removes is--komun gated by region key,
        //   so kommuns of that region disappear alongside the region entity itself.
        runInAction(() => {
          _this.model.data.filter.addUsingLimitedStructure({dim, isness: "is--" + explodeProp, prop, key: d[KEY]});
          for (let i = propIndex; i < explodeIndex; i++) {
            const isness = "is--" + drilldownProps[i];
            if (currentIsnesses.includes(isness)) {
              _this.model.data.filter.deleteUsingLimitedStructure({dim, isness, prop, key: d[KEY]});
            }
          }
        });
      },
      clickToFold(d) {
        const dim = _this._getPrimaryDim();
        const prop = d.prop;
        const drilldownProps = _this._getDrilldownProps();
        const foldProp = drilldownProps[drilldownProps.indexOf(prop) - 1];
        const foldValue = d[foldProp];
        const nextProp = drilldownProps[drilldownProps.indexOf(prop) + 1];

        _this._deselectChildrenOnFold({dim, parentKey: foldValue, childProp: prop});

        // Compact primary fold: symmetric inverse of clickToExplode.
        // Gate is always foldProp/foldValue (the parent entity's own key).
        // This correctly finds the $or clause (stored with foldProp as gate) and the
        // $nor clause (stored with reader-limited dim as gate) without needing a drilldown call.
        runInAction(() => {
          _this.model.data.filter.deleteUsingLimitedStructure({dim, isness: "is--" + prop, prop: foldProp, key: foldValue});
          _this.model.data.filter.addUsingLimitedStructure({dim, isness: "is--" + foldProp, prop: foldProp, key: foldValue});
          // Always select the fold destination so the user gets a visual cue of where they landed.
          _this._transferSelectionOnFold({foldValue});
        });

        // If folding back is blocked by an ancestor-level $nor (e.g. the fold is within a
        // group that was exploded at a higher level), restructure that $nor via sibling enumeration.
        _this._fixAncestorNorOnFold({dim, foldProp, foldValue});

        // Cleanup: remove any deeper-level entries that were individually exploded from
        // prop-level entities belonging to foldValue. Those entries are gated by prop-level
        // child keys, so we must enumerate them via drilldown.
        if (nextProp) {
          _this.model.data.source.drilldown({dim, entity: foldValue}).then(drilldown => {
            runInAction(() => {
              // Remove nextProp-level $or entries (e.g. regsos exploded from kommuns of this region)
              _this.model.data.filter.deleteUsingLimitedStructure({dim, isness: "is--" + nextProp, prop: prop, key: drilldown[prop]});
              // Undo prop-level $nor entries created when those prop entities were individually exploded
              // Note: must use addUsingLimitedStructure (not delete) so that the reader-limited lookup
              // finds and removes the $nor entries rather than creating new ones.
              _this.model.data.filter.addUsingLimitedStructure({dim, isness: "is--" + prop, prop: prop, key: drilldown[prop]});
            });
          });
        }
      }
    };
  }
}

MarkerContextmenu.DEFAULT_UI = {
  "primaryDim": null,
  "drilldown": null,
  "allowExplodeTo": [],
  "allowFoldTo": []
};

const decorated = decorate(MarkerContextmenu, {
});
export { decorated as MarkerContextmenu };