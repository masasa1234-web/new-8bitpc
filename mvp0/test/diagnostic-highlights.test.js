import test from "node:test";
import assert from "node:assert/strict";
import { analyzeProgram } from "../src/basic.js";
import {
  appendDiagnosticText,
  getRowDiagnosticRanges,
  splitTextByDiagnosticRanges
} from "../app/diagnostic-highlights.js";

test("diagnostic text wraps a requested range and preserves the source", () => {
  assert.deepEqual(
    splitTextByDiagnosticRanges("abcdef", [{ start: 1, end: 4, kind: "warning" }]),
    [
      { kind: null, text: "a" },
      { kind: "warning", text: "bcd" },
      { kind: null, text: "ef" }
    ]
  );
});

test("diagnostic text supports multiple and adjacent ranges", () => {
  assert.deepEqual(
    splitTextByDiagnosticRanges("abcdef", [
      { start: 0, end: 2, kind: "warning" },
      { start: 2, end: 4, kind: "warning" },
      { start: 5, end: 6, kind: "error" }
    ]),
    [
      { kind: "warning", text: "abcd" },
      { kind: null, text: "e" },
      { kind: "error", text: "f" }
    ]
  );
});

test("overlapping ranges use error precedence", () => {
  assert.deepEqual(
    splitTextByDiagnosticRanges("abcdef", [
      { start: 1, end: 5, kind: "warning" },
      { start: 3, end: 6, kind: "error" }
    ]),
    [
      { kind: null, text: "a" },
      { kind: "warning", text: "bc" },
      { kind: "error", text: "def" }
    ]
  );
});

test("empty, reversed, invalid, and out-of-bounds ranges are safe", () => {
  assert.deepEqual(
    splitTextByDiagnosticRanges("abc", [
      { start: 1, end: 1, kind: "warning" },
      { start: 2, end: 1, kind: "error" },
      { start: -5, end: 1, kind: "warning" },
      { start: 2, end: 20, kind: "error" },
      { start: 0, end: 2, kind: "other" }
    ]),
    [
      { kind: "warning", text: "a" },
      { kind: null, text: "b" },
      { kind: "error", text: "c" }
    ]
  );
});

test("range boundaries inside a surrogate pair expand to preserve the character", () => {
  assert.deepEqual(
    splitTextByDiagnosticRanges("A😀B", [{ start: 2, end: 3, kind: "warning" }]),
    [
      { kind: null, text: "A" },
      { kind: "warning", text: "😀" },
      { kind: null, text: "B" }
    ]
  );
});

test("HTML special characters are inserted as text nodes, not parsed markup", () => {
  const document = {
    createTextNode(text) {
      return { nodeType: 3, textContent: text };
    },
    createElement(tagName) {
      return {
        tagName,
        children: [],
        append(child) { this.children.push(child); },
        set textContent(value) { this._textContent = value; },
        get textContent() {
          return this._textContent ?? this.children.map(child => child.textContent).join("");
        }
      };
    }
  };
  const parent = {
    ownerDocument: document,
    children: [],
    append(child) { this.children.push(child); }
  };
  const source = "<script>&";

  appendDiagnosticText(parent, source, [{ start: 0, end: 9, kind: "warning" }]);
  assert.equal(parent.children[0].tagName, "span");
  assert.equal(parent.children[0].textContent, source);
  assert.equal(parent.children[0].children[0].nodeType, 3);
  assert.equal(parent.children[0].innerHTML, undefined);
});

test("same unsupported statement text maps to its consecutive source occurrences", () => {
  const row = analyzeProgram("10 FOO:FOO").rows[0];
  assert.deepEqual(getRowDiagnosticRanges(row), [
    { start: 3, end: 6, kind: "warning" },
    { start: 7, end: 10, kind: "warning" }
  ]);
});

test("quoted colons do not prevent locating a later unsupported statement", () => {
  const row = analyzeProgram('10 PRINT "A:B":FOO').rows[0];
  assert.deepEqual(getRowDiagnosticRanges(row), [
    { start: 15, end: 18, kind: "warning" }
  ]);
});

test("IF sequence highlights only unsupported leaf statements", () => {
  const row = analyzeProgram("10 IF A=1 THEN FOO:BAR").rows[0];
  assert.deepEqual(getRowDiagnosticRanges(row), [
    { start: 15, end: 18, kind: "warning" },
    { start: 19, end: 22, kind: "warning" }
  ]);
});

test("ambiguous statement text falls back to the unhighlighted whole source", () => {
  const row = analyzeProgram("10 IF FOO=1 THEN FOO:BAR").rows[0];
  assert.deepEqual(getRowDiagnosticRanges(row), []);
});

test("unsupported ELSE syntax falls back to highlighting the whole IF", () => {
  const row = analyzeProgram('10 IF A=1 THEN PRINT "Y" ELSE PRINT "N"').rows[0];
  assert.deepEqual(getRowDiagnosticRanges(row), [
    { start: 3, end: row.sourceText.length, kind: "warning" }
  ]);
});

test("parse errors use error highlighting while understood statements remain plain", () => {
  const errorRow = analyzeProgram("10 PRINT (").rows[0];
  assert.deepEqual(getRowDiagnosticRanges(errorRow), [
    { start: 3, end: errorRow.sourceText.length, kind: "error" }
  ]);
  const understoodRow = analyzeProgram('10 PRINT "OK"').rows[0];
  assert.deepEqual(getRowDiagnosticRanges(understoodRow), []);
});
