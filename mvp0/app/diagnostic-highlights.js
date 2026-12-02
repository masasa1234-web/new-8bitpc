const DIAGNOSTIC_STATUSES = new Map([
  ["誤り", "error"],
  ["未解釈", "warning"]
]);

function collectDiagnosticLeaves(statement, leaves) {
  if (statement.instruction?.type === "if-sequence") {
    for (const child of statement.instruction.thenStatements) {
      collectDiagnosticLeaves(child, leaves);
    }
    return;
  }
  if (statement.instruction?.type === "if" && statement.instruction.thenInstruction) {
    if (statement.status !== "理解済み") leaves.push(statement);
    return;
  }
  if (statement.status !== "理解済み") leaves.push(statement);
}

function getSurrogateSafeStart(text, index) {
  if (index > 0 && index < text.length &&
      /[\uDC00-\uDFFF]/.test(text[index]) &&
      /[\uD800-\uDBFF]/.test(text[index - 1])) {
    return index - 1;
  }
  return index;
}

function getSurrogateSafeEnd(text, index) {
  if (index > 0 && index < text.length &&
      /[\uD800-\uDBFF]/.test(text[index - 1]) &&
      /[\uDC00-\uDFFF]/.test(text[index])) {
    return index + 1;
  }
  return index;
}

function normalizeRange(text, range) {
  if (!range || !Number.isInteger(range.start) || !Number.isInteger(range.end)) return null;
  if (range.end <= range.start) return null;
  if (range.kind !== "error" && range.kind !== "warning") return null;

  const start = getSurrogateSafeStart(text, Math.max(0, Math.min(text.length, range.start)));
  const end = getSurrogateSafeEnd(text, Math.max(0, Math.min(text.length, range.end)));
  if (end <= start) return null;
  return { start, end, kind: range.kind };
}

export function splitTextByDiagnosticRanges(text, ranges) {
  const normalized = ranges
    .map(range => normalizeRange(text, range))
    .filter(Boolean);
  const boundaries = [...new Set(
    normalized.flatMap(({ start, end }) => [start, end])
  )].sort((left, right) => left - right);
  const segments = [];

  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    const active = normalized.filter(range => range.start < end && range.end > start);
    if (active.length === 0) continue;

    const kind = active.some(range => range.kind === "error") ? "error" : "warning";
    const previous = segments.at(-1);
    if (previous?.end === start && previous.kind === kind) {
      previous.end = end;
      previous.text += text.slice(start, end);
    } else {
      segments.push({ start, end, kind, text: text.slice(start, end) });
    }
  }

  const result = [];
  let cursor = 0;
  for (const segment of segments) {
    if (cursor < segment.start) {
      result.push({ kind: null, text: text.slice(cursor, segment.start) });
    }
    result.push({ kind: segment.kind, text: segment.text });
    cursor = segment.end;
  }
  if (cursor < text.length) result.push({ kind: null, text: text.slice(cursor) });
  if (result.length === 0 && text.length > 0) result.push({ kind: null, text });
  return result;
}

export function appendDiagnosticText(parent, text, ranges) {
  const document = parent.ownerDocument;
  for (const segment of splitTextByDiagnosticRanges(text, ranges)) {
    if (segment.kind === null) {
      parent.append(document.createTextNode(segment.text));
      continue;
    }
    const mark = document.createElement("span");
    mark.className = `diagnostic-highlight diagnostic-highlight--${segment.kind}`;
    mark.append(document.createTextNode(segment.text));
    parent.append(mark);
  }
}

export function getRowDiagnosticRanges(row) {
  const candidates = [];
  if (row.statements?.length) {
    for (const statement of row.statements) {
      collectDiagnosticLeaves(statement, candidates);
    }
  } else if (DIAGNOSTIC_STATUSES.has(row.status)) {
    candidates.push({ sourceText: row.sourceText, status: row.status });
  }

  const diagnostics = candidates.map(candidate => ({
    sourceText: candidate.sourceText,
    kind: DIAGNOSTIC_STATUSES.get(candidate.status)
  }));
  let searchFrom = 0;
  const ranges = [];

  for (let index = 0; index < diagnostics.length; index += 1) {
    const diagnostic = diagnostics[index];
    const remainingSameText = diagnostics
      .slice(index)
      .filter(candidate => candidate.sourceText === diagnostic.sourceText).length;
    let occurrences = 0;
    let found = -1;
    let cursor = searchFrom;
    while ((cursor = row.sourceText.indexOf(diagnostic.sourceText, cursor)) !== -1) {
      occurrences += 1;
      if (found === -1) found = cursor;
      cursor += Math.max(1, diagnostic.sourceText.length);
    }

    if (!diagnostic.sourceText || found === -1 || occurrences > remainingSameText) return [];
    ranges.push({
      start: found,
      end: found + diagnostic.sourceText.length,
      kind: diagnostic.kind
    });
    searchFrom = found + diagnostic.sourceText.length;
  }
  return ranges;
}
