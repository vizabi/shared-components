import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EOL } from "node:os";
import { require, prepare } from "./data-fixtures.mjs";

function captureDownload(BlobClass = Blob) {
  let downloadedBlob;
  const browser = {
    document: { createElementNS: () => ({ download: "", dispatchEvent() {} }) },
    HTMLElement: function() {},
    URL: { createObjectURL(blob) { downloadedBlob = blob; return "blob:download"; } }
  };
  const module = { exports: {} };
  // Exercise the built browser adapter, including FileSaver's auto-BOM behavior.
  // Capture the browser download boundary without opening a browser or writing a file.
  new Function("require", "module", "exports", "window", "navigator", "Blob", "setTimeout",
    readFileSync(new URL("../build/VizabiSharedComponents.js", import.meta.url), "utf8"))(
    require, module, module.exports, browser, { userAgent: "test" }, BlobClass, () => 0
  );
  return {
    downloadData: module.exports.downloadData,
    getBlob: () => downloadedBlob
  };
}

test("CSV download preserves BOM-free UTF-8 bytes through the real FileSaver adapter", async () => {
  const { downloadData, getBlob } = captureDownload();
  const view = prepare({ rows: [{ geo: "日本", label: "Sverige Åä 日本 🧭", number: 0 }], keys: ["geo"] });
  downloadData(view, "csv", "indicator");
  assert(getBlob(), "The download adapter did not pass a Blob to the browser");
  assert.equal(getBlob().type, "text/csv;charset=utf-8");
  const bytes = Buffer.from(await getBlob().arrayBuffer());
  const expected = ["geo,name,indicator", "日本,Sverige Åä 日本 🧭,0", ""].join(EOL);
  assert.deepEqual(bytes, Buffer.from(expected, "utf8"));
  assert.equal(new TextDecoder("utf-8", { fatal: true }).decode(bytes), expected);
});

for (const [platform, nativeEOL] of [["macOS", "\n"], ["Linux", "\n"], ["Windows", "\r\n"]]) {
  test(`CSV requests ${platform} native line endings, including quoted multiline fields`, async () => {
    let endings;
    // Emulate the browser's native conversion on each OS, independent of the
    // test host. The serializer must request it explicitly via Blob options.
    class PlatformBlob extends Blob {
      constructor(parts, options = {}) {
        endings = options.endings;
        const converted = parts.map(part => typeof part === "string" && options.endings === "native"
          ? part.replace(/\r\n|\r|\n/g, nativeEOL) : part);
        super(converted, { ...options, endings: "transparent" });
      }
    }
    const { downloadData, getBlob } = captureDownload(PlatformBlob);
    const view = prepare({ rows: [{ geo: "swe", label: "A\nB\rC\r\nD", number: 0 }], keys: ["geo"] });
    downloadData(view, "csv", "indicator");
    assert.equal(endings, "native");
    assert.equal(await getBlob().text(), ["geo,name,indicator", 'swe,"A', "B", "C", 'D",0', ""].join(nativeEOL));
  });
}
