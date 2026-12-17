export const RowStatus = Object.freeze({
  understood: "理解済み",
  error: "誤り",
  uninterpreted: "未解釈",
  referenceWaiting: "参照待ち"
});

const MAX_EXPRESSION_DEPTH = 64;
const DEFAULT_SCREEN_WIDTH = 80;
const DEFAULT_SCREEN_HEIGHT = 25;
export const DEFAULT_RANDOM_SEED = 0x2f6e2b1;
export const TEST_RANDOM_SEED = 0x12345678;

export function normalizeRandomSeed(value) {
  const integer = Math.floor(Number(value));
  if (!Number.isFinite(integer)) return DEFAULT_RANDOM_SEED;
  return integer >>> 0;
}

export function acquireRandomSeed() {
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const values = new Uint32Array(1);
    globalThis.crypto.getRandomValues(values);
    return values[0];
  }
  return normalizeRandomSeed(Date.now() ^ Math.floor(Math.random() * 0xffffffff));
}

export function createRandomGenerator(seed) {
  const normalizedSeed = normalizeRandomSeed(seed);
  return { seed: normalizedSeed, state: normalizedSeed };
}

export function nextRandomValue(generator) {
  let state = normalizeRandomSeed(generator.state);
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  state = normalizeRandomSeed(state);
  return {
    generator: { seed: generator.seed, state },
    value: state / 0x100000000
  };
}

class ExpressionParser {
  constructor(text) {
    this.text = text;
    this.tokens = tokenizeExpression(text);
    this.position = 0;
    this.recursionDepth = 0;
    this.hasUnsupportedFunction = false;
  }

  parse() {
    if (!this.tokens || this.tokens.length === 0) return { status: "error" };
    const expression = this.parseComparison();
    if (!expression || this.position !== this.tokens.length ||
        !isExpressionWithinDepth(expression)) return { status: "error" };
    return {
      status: this.hasUnsupportedFunction ? "uninterpreted" : "understood",
      expression
    };
  }

  withRecursionDepth(parser) {
    if (this.recursionDepth >= MAX_EXPRESSION_DEPTH) return null;
    this.recursionDepth += 1;
    try {
      return parser();
    } finally {
      this.recursionDepth -= 1;
    }
  }

  parseComparison() {
    let left = this.parseAdditive();
    if (!left) return null;
    while (this.position < this.tokens.length) {
      const operator = this.tokens[this.position];
      if (!["=", "<>", "<", "<=", ">", ">="].includes(operator.value)) break;
      this.position += 1;
      const right = this.parseAdditive();
      if (!right) return null;
      left = { type: "binary", operator: operator.value, left, right };
    }
    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    if (!left) return null;
    while (this.position < this.tokens.length) {
      const operator = this.tokens[this.position];
      if (operator.value !== "+" && operator.value !== "-") break;
      this.position += 1;
      const right = this.parseMultiplicative();
      if (!right) return null;
      left = { type: "binary", operator: operator.value, left, right };
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parseUnary();
    if (!left) return null;
    while (this.position < this.tokens.length) {
      const operator = this.tokens[this.position];
      if (operator.value !== "*" && operator.value !== "/") break;
      this.position += 1;
      const right = this.parseUnary();
      if (!right) return null;
      left = { type: "binary", operator: operator.value, left, right };
    }
    return left;
  }

  parseUnary() {
    if (this.position < this.tokens.length && this.tokens[this.position].value === "-") {
      this.position += 1;
      const operand = this.withRecursionDepth(() => this.parseUnary());
      if (!operand) return null;
      return { type: "unary-minus", operand };
    }
    return this.parsePrimary();
  }

  parsePrimary() {
    if (this.position >= this.tokens.length) return null;
    const token = this.tokens[this.position];
    this.position += 1;
    if (token.type === "string") {
      return { type: "string", value: token.value };
    }
    if (token.type === "number") {
      return { type: "number", value: token.value };
    }
    if (token.type === "identifier") {
      const name = token.value.toUpperCase();
      if (this.tokens[this.position]?.value === "(") {
        this.position += 1;
        return this.withRecursionDepth(() => this.parseFunction(name));
      }
      if (name === "RND") {
        return {
          type: "function",
          name,
          argument: { type: "number", value: 1 }
        };
      }
      return { type: "variable", name: token.value.toUpperCase() };
    }
    if (token.value === "(") {
      const expression = this.withRecursionDepth(() => this.parseComparison());
      if (!expression) return null;
      if (this.position >= this.tokens.length || this.tokens[this.position].value !== ")") return null;
      this.position += 1;
      return expression;
    }
    this.position -= 1;
    return null;
  }

  parseFunction(name) {
    if (name === "RND") {
      let depth = 1;
      let sawComma = false;
      for (let index = this.position; index < this.tokens.length; index += 1) {
        if (this.tokens[index].value === "(") depth += 1;
        if (this.tokens[index].value === ")") {
          depth -= 1;
          if (depth === 0) break;
        }
        if (this.tokens[index].value === "," && depth === 1) sawComma = true;
      }
      if (this.tokens[this.position]?.value === ",") sawComma = true;
      if (sawComma) {
        const closeIndex = this.tokens.findIndex((token, index) =>
          index >= this.position && token.value === ")"
        );
        if (closeIndex === -1) return null;
        this.position = closeIndex + 1;
        this.hasUnsupportedFunction = true;
        return { type: "unsupported-function" };
      }
      if (this.tokens[this.position]?.value === ")") {
        this.position += 1;
        this.hasUnsupportedFunction = true;
        return { type: "unsupported-function" };
      }
      const argument = this.parseComparison();
      if (!argument || this.position >= this.tokens.length ||
          this.tokens[this.position].value !== ")") return null;
      this.position += 1;
      if (argument.type === "number" && argument.value === 1) {
        return { type: "function", name, argument };
      }
      this.hasUnsupportedFunction = true;
      return { type: "unsupported-function" };
    }
    if (name !== "INT" && name !== "ABS") {
      let depth = 1;
      while (this.position < this.tokens.length) {
        const token = this.tokens[this.position];
        this.position += 1;
        if (token.value === "(") {
          depth += 1;
          if (depth > MAX_EXPRESSION_DEPTH) return null;
        } else if (token.value === ")") {
          depth -= 1;
          if (depth === 0) {
            this.hasUnsupportedFunction = true;
            return { type: "unsupported-function" };
          }
        }
      }
      return null;
    }

    const argument = this.parseComparison();
    if (!argument || this.position >= this.tokens.length ||
        this.tokens[this.position].value !== ")") return null;
    this.position += 1;
    return { type: "function", name, argument };
  }
}

function isExpressionWithinDepth(expression) {
  const pending = [[expression, 0]];
  while (pending.length > 0) {
    const [current, depth] = pending.pop();
    if (depth > MAX_EXPRESSION_DEPTH) return false;
    if (current.type === "unary-minus") {
      pending.push([current.operand, depth + 1]);
    } else if (current.type === "function") {
      pending.push([current.argument, depth + 1]);
    } else if (current.type === "binary") {
      pending.push([current.left, depth + 1], [current.right, depth + 1]);
    }
  }
  return true;
}

function tokenizeExpression(text) {
  const tokens = [];
  let position = 0;
  while (position < text.length) {
    const character = text[position];
    if (/\s/.test(character)) {
      position += 1;
      continue;
    }
    if (character === '"') {
      position += 1;
      let value = "";
      let closed = false;
      while (position < text.length) {
        if (text[position] !== '"') {
          value += text[position];
          position += 1;
        } else if (text[position + 1] === '"') {
          value += '"';
          position += 2;
        } else {
          position += 1;
          closed = true;
          break;
        }
      }
      if (!closed) return null;
      tokens.push({ type: "string", value });
      continue;
    }
    if (/[0-9]/.test(character) || (character === "." && /[0-9]/.test(text[position + 1] ?? ""))) {
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(text.slice(position));
      if (!match) return null;
      const value = Number(match[0]);
      if (!Number.isFinite(value)) return null;
      tokens.push({ type: "number", value });
      position += match[0].length;
      continue;
    }
    if (/[A-Za-z]/.test(character)) {
      const match = /^[A-Za-z][A-Za-z0-9]*\$?/.exec(text.slice(position));
      if (!match) return null;
      tokens.push({ type: "identifier", value: match[0] });
      position += match[0].length;
      continue;
    }
    const twoCharacters = text.slice(position, position + 2);
    if ([ "<>", "<=", ">="].includes(twoCharacters)) {
      tokens.push({ type: "operator", value: twoCharacters });
      position += 2;
      continue;
    }
    if ("+-*/()=<>,".includes(character)) {
      tokens.push({ type: "operator", value: character });
      position += 1;
      continue;
    }
    return null;
  }
  return tokens;
}

function parseExpression(text) {
  const parser = new ExpressionParser(text.trim());
  return parser.parse();
}

function evaluateExpression(expression, variables, depth = 0, randomState) {
  if (depth > MAX_EXPRESSION_DEPTH) {
    return { ok: false, error: "式の再帰深度が上限を超えています。" };
  }
  const generator = randomState ?? createRandomGenerator(DEFAULT_RANDOM_SEED);
  if (expression.type === "number") {
    return { ok: true, value: expression.value, randomState: generator };
  }
  if (expression.type === "string") {
    return { ok: true, value: expression.value, randomState: generator };
  }
  if (expression.type === "variable") {
    if (!Object.prototype.hasOwnProperty.call(variables, expression.name)) {
      return { ok: false, error: `変数${expression.name}は未定義です。` };
    }
    return { ok: true, value: variables[expression.name], randomState: generator };
  }
  if (expression.type === "function") {
    if (expression.name === "RND") {
      const next = nextRandomValue(generator);
      return { ok: true, value: next.value, randomState: next.generator };
    }
    const argument = evaluateExpression(expression.argument, variables, depth + 1, generator);
    if (!argument.ok) return argument;
    if (typeof argument.value !== "number") {
      return { ok: false, error: "暫定: 数値関数の引数は数値でなければなりません。" };
    }
    const value = expression.name === "INT"
      ? Math.floor(argument.value)
      : Math.abs(argument.value);
    return { ok: true, value, randomState: argument.randomState };
  }
  if (expression.type === "unary-minus") {
    const operand = evaluateExpression(expression.operand, variables, depth + 1, generator);
    if (!operand.ok) return operand;
    if (typeof operand.value !== "number") {
      return { ok: false, error: "暫定: 数値と文字列の型が一致しません。" };
    }
    return { ok: true, value: -operand.value, randomState: operand.randomState };
  }
  const left = evaluateExpression(expression.left, variables, depth + 1, generator);
  if (!left.ok) return left;
  const right = evaluateExpression(expression.right, variables, depth + 1, left.randomState);
  if (!right.ok) return right;
  const leftIsString = typeof left.value === "string";
  const rightIsString = typeof right.value === "string";
  if (leftIsString !== rightIsString) {
    return { ok: false, error: "暫定: 数値と文字列の型が一致しません。" };
  }
  if (leftIsString) {
    if (expression.operator === "+") {
      return {
        ok: true,
        value: left.value + right.value,
        randomState: right.randomState
      };
    }
    if (expression.operator === "=" || expression.operator === "<>") {
      const equal = left.value === right.value;
      return {
        ok: true,
        value: (expression.operator === "=" ? equal : !equal) ? -1 : 0,
        randomState: right.randomState
      };
    }
    if (["<", "<=", ">", ">="].includes(expression.operator)) {
      return { ok: false, error: "文字列の大小比較は未対応です。" };
    }
    return { ok: false, error: "暫定: 数値と文字列の型が一致しません。" };
  }
  let value;
  switch (expression.operator) {
    case "+": value = left.value + right.value; break;
    case "-": value = left.value - right.value; break;
    case "*": value = left.value * right.value; break;
    case "/":
      if (right.value === 0) return { ok: false, error: "0で除算することはできません。" };
      value = left.value / right.value;
      break;
    case "=": value = left.value === right.value ? -1 : 0; break;
    case "<>": value = left.value !== right.value ? -1 : 0; break;
    case "<": value = left.value < right.value ? -1 : 0; break;
    case "<=": value = left.value <= right.value ? -1 : 0; break;
    case ">": value = left.value > right.value ? -1 : 0; break;
    case ">=": value = left.value >= right.value ? -1 : 0; break;
    default: return { ok: false, error: `未対応の演算子${expression.operator}です。` };
  }
  return Number.isFinite(value)
    ? { ok: true, value, randomState: right.randomState }
    : { ok: false, error: "式の計算結果が数値の範囲外です。" };
}

function formatPrintNumber(value) {
  const text = String(value);
  return `${value >= 0 ? " " : ""}${text} `;
}

function evaluatePrintItems(items, variables, randomState, screenWidth) {
  let value = "";
  let nextRandomState = randomState;
  for (const item of items) {
    if (item.type === "string") {
      value += item.value;
      continue;
    }
    const evaluated = evaluateExpression(item.expression, variables, 0, nextRandomState);
    if (!evaluated.ok) return evaluated;
    if (item.type === "spc") {
      if (typeof evaluated.value !== "number") {
        return { ok: false, error: "暫定: SPCには数値を指定してください。" };
      }
      // 暫定（実装判断、p.2-217に記載なし）：小数・範囲外は実行時エラーにする。
      if (!Number.isInteger(evaluated.value)) {
        return {
          ok: false,
          error: "SPCの小数引数の扱いは未確認のため実行できません。"
        };
      }
      if (evaluated.value < -32768 || evaluated.value > 32768) {
        return {
          ok: false,
          error: "SPCの範囲外引数の扱いは未確認のため実行できません。"
        };
      }
      // screenWidth は現在の水平表示文字数。WIDTH未対応のため現行は80固定、段階7で見直す。
      const spaces = evaluated.value < 0
        ? 0
        : evaluated.value >= screenWidth
          ? evaluated.value % screenWidth
          : evaluated.value;
      value += " ".repeat(spaces);
    } else {
      value += typeof evaluated.value === "string"
        ? evaluated.value
        : formatPrintNumber(evaluated.value);
    }
    nextRandomState = evaluated.randomState;
  }
  return { ok: true, value, randomState: nextRandomState };
}

function createScreenBuffer(width = DEFAULT_SCREEN_WIDTH, height = DEFAULT_SCREEN_HEIGHT) {
  return Array.from({ length: height }, () => Array(width).fill(" "));
}

function getScreenRows(screenBuffer) {
  return screenBuffer.map(row => row.join(""));
}

function nextScreenRow(screenBuffer, cursorX, cursorY, width, height) {
  cursorX = 0;
  cursorY += 1;
  if (cursorY >= height) {
    screenBuffer.shift();
    screenBuffer.push(Array(width).fill(" "));
    cursorY = height - 1;
  }
  return { cursorX, cursorY };
}

function writeScreenText(state, text, newline) {
  const screenWidth = state.screenWidth ?? DEFAULT_SCREEN_WIDTH;
  const screenHeight = state.screenHeight ?? DEFAULT_SCREEN_HEIGHT;
  const screenBuffer = (state.screenBuffer ?? createScreenBuffer(screenWidth, screenHeight))
    .map(row => [...row]);
  let cursorX = state.cursorX ?? 0;
  let cursorY = state.cursorY ?? 0;
  let wrappedAtEnd = false;

  for (const character of text) {
    screenBuffer[cursorY][cursorX] = character;
    if (cursorX === screenWidth - 1) {
      ({ cursorX, cursorY } = nextScreenRow(
        screenBuffer,
        cursorX,
        cursorY,
        screenWidth,
        screenHeight
      ));
      wrappedAtEnd = true;
    } else {
      cursorX += 1;
      wrappedAtEnd = false;
    }
  }

  if (newline && !wrappedAtEnd) {
    ({ cursorX, cursorY } = nextScreenRow(
      screenBuffer,
      cursorX,
      cursorY,
      screenWidth,
      screenHeight
    ));
  }

  return { screenBuffer, cursorX, cursorY, screenWidth, screenHeight };
}

function clearScreen(state) {
  const screenWidth = state.screenWidth ?? DEFAULT_SCREEN_WIDTH;
  const screenHeight = state.screenHeight ?? DEFAULT_SCREEN_HEIGHT;
  return {
    screenBuffer: createScreenBuffer(screenWidth, screenHeight),
    cursorX: 0,
    cursorY: 0,
    screenWidth,
    screenHeight
  };
}

function getInputPrompt(instruction) {
  if (instruction.prompt === null) return "? ";
  return instruction.promptSeparator === ";" ? `${instruction.prompt}? ` : instruction.prompt;
}

export function writeInputEcho(state, text) {
  const nextState = { ...state, ...writeScreenText(state, text, true) };
  return {
    state: nextState,
    screen: getScreenRows(nextState.screenBuffer)
  };
}

function parseLocateStatement(argument) {
  const parts = [];
  let start = 0;
  let depth = 0;
  for (let index = 0; index < argument.length; index += 1) {
    if (argument[index] === "(") depth += 1;
    else if (argument[index] === ")") depth -= 1;
    else if (argument[index] === "," && depth === 0) {
      parts.push(argument.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(argument.slice(start).trim());
  if (parts.length > 2) {
    return {
      status: RowStatus.uninterpreted,
      reason: "LOCATEのカーソルスイッチは現在未対応です。",
      instruction: null
    };
  }

  const xText = parts[0] ?? "";
  const yText = parts.length > 1 ? parts[1] : "";
  const x = xText ? parseExpression(xText) : {
    status: "understood",
    expression: { type: "number", value: 0 }
  };
  const y = yText ? parseExpression(yText) : null;
  if (x.status !== "understood" || (y && y.status !== "understood")) {
    const status = x.status === "error" || y?.status === "error"
      ? RowStatus.error
      : RowStatus.uninterpreted;
    return {
      status,
      reason: "LOCATEの座標式が未対応または不正です。",
      instruction: null
    };
  }
  return {
    status: RowStatus.understood,
    instruction: {
      type: "locate",
      xExpression: x.expression,
      yExpression: y?.expression ?? null
    }
  };
}

function evaluateLocate(instruction, state) {
  const variables = state.variables ?? {};
  const x = evaluateExpression(
    instruction.xExpression,
    variables,
    0,
    state.randomState
  );
  if (!x.ok) return x;
  const y = instruction.yExpression
    ? evaluateExpression(
      instruction.yExpression,
      variables,
      0,
      x.randomState
    )
    : { ok: true, value: state.cursorY ?? 0, randomState: x.randomState };
  if (!y.ok) return y;
  if (typeof x.value !== "number" || typeof y.value !== "number") {
    return { ok: false, error: "暫定: LOCATEには数値座標を指定してください。" };
  }
  if (!Number.isInteger(x.value) || !Number.isInteger(y.value)) {
    return { ok: false, error: "LOCATEの座標は整数で指定してください。" };
  }
  const screenWidth = state.screenWidth ?? DEFAULT_SCREEN_WIDTH;
  const screenHeight = state.screenHeight ?? DEFAULT_SCREEN_HEIGHT;
  if (x.value < 0 || x.value >= screenWidth) {
    return {
      ok: false,
      error: `LOCATEのX座標${x.value}は0～${screenWidth - 1}の範囲外です。`
    };
  }
  if (y.value < 0 || y.value >= screenHeight) {
    return {
      ok: false,
      error: `LOCATEのY座標${y.value}は0～${screenHeight - 1}の範囲外です。`
    };
  }
  return {
    ok: true,
    x: x.value,
    y: y.value,
    randomState: y.randomState
  };
}

function parseAssignment(text) {
  const assignment = /^([A-Za-z][A-Za-z0-9]*\$?)\s*=(.*)$/s.exec(text.trim());
  if (!assignment) return null;
  const variable = assignment[1].toUpperCase();
  const expressionText = assignment[2].trim();
  const parsed = parseExpression(expressionText);
  if (parsed.status === "uninterpreted") {
    return {
      status: RowStatus.uninterpreted,
      reason: "式に未対応の関数が含まれています。",
      instruction: null
    };
  }
  if (parsed.status === "error") {
    return {
      status: RowStatus.error,
      reason: "代入式の書式が不正です。",
      instruction: null
    };
  }
  return {
    status: RowStatus.understood,
    instruction: { type: "assign", variable, expression: parsed.expression }
  };
}

function getAssignmentTypeError(variable, value) {
  const expectedType = variable.endsWith("$") ? "string" : "number";
  return typeof value === expectedType
    ? null
    : `暫定: 変数${variable}には${expectedType === "string" ? "文字列" : "数値"}を代入してください。`;
}

function parseForStatement(argument) {
  const match = /^([A-Za-z][A-Za-z0-9]*\$?)\s*=\s*(.+?)\s+TO\s+([\s\S]+)$/i.exec(argument);
  if (!match) {
    return { status: RowStatus.error, reason: "FORの書式が不正です。", instruction: null };
  }
  if (/\s+STEP\s+/i.test(match[3])) {
    return {
      status: RowStatus.uninterpreted,
      reason: "FORのSTEP指定は段階2-Aでは未対応です。",
      instruction: null
    };
  }
  const start = parseExpression(match[2]);
  const end = parseExpression(match[3]);
  if (start.status === "error" || end.status === "error") {
    return { status: RowStatus.error, reason: "FORの式の書式が不正です。", instruction: null };
  }
  if (start.status === "uninterpreted" || end.status === "uninterpreted") {
    return {
      status: RowStatus.uninterpreted,
      reason: "FORの式に未対応の関数が含まれています。",
      instruction: null
    };
  }
  return {
    status: RowStatus.understood,
    instruction: {
      type: "for",
      variable: match[1].toUpperCase(),
      startExpression: start.expression,
      endExpression: end.expression
    }
  };
}

function parseNextStatement(argument) {
  if (!argument) {
    return {
      status: RowStatus.understood,
      instruction: { type: "next", variable: null }
    };
  }
  if (argument.includes(",")) {
    return {
      status: RowStatus.uninterpreted,
      reason: "NEXTの複数変数指定は段階2-Cで扱います。",
      instruction: null
    };
  }
  if (!/^[A-Za-z][A-Za-z0-9]*\$?$/i.test(argument)) {
    return { status: RowStatus.error, reason: "NEXTの書式が不正です。", instruction: null };
  }
  return {
    status: RowStatus.understood,
    instruction: { type: "next", variable: argument.toUpperCase() }
  };
}

export function parseInputNumber(text) {
  if (!/^[-]?(?:\d+(?:\.\d+)?)$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return Number.isFinite(value) ? value : null;
}

function parseInputStatement(text) {
  const promptMatch = /^INPUT\s+"([^"]*)"\s*([;,])\s*([A-Za-z][A-Za-z0-9]*)\s*$/i.exec(text.trim());
  if (promptMatch) {
    return {
      status: RowStatus.understood,
      instruction: {
        type: "input",
        variable: promptMatch[3].toUpperCase(),
        prompt: promptMatch[1],
        promptSeparator: promptMatch[2]
      }
    };
  }
  const simpleMatch = /^INPUT\s+([A-Za-z][A-Za-z0-9]*)\s*$/i.exec(text.trim());
  if (simpleMatch) {
    return {
      status: RowStatus.understood,
      instruction: { type: "input", variable: simpleMatch[1].toUpperCase(), prompt: null }
    };
  }
  if (/^INPUT\b/i.test(text.trim())) {
    return {
      status: RowStatus.uninterpreted,
      reason: "INPUTは単一の数値変数または「プロンプト」形式のみ対応しています。",
      instruction: null
    };
  }
  return null;
}

function hasUnquotedIfSeparator(text) {
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '"') {
      if (inString && text[index + 1] === '"') {
        index += 1;
        continue;
      }
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (text[index] === ":") return true;
    if (text.slice(index, index + 4).toUpperCase() === "ELSE" &&
        !/[A-Za-z0-9_$]/.test(text[index - 1] ?? "") &&
        !/[A-Za-z0-9_$]/.test(text[index + 4] ?? "")) return true;
  }
  return false;
}

function parseIfStatement(text, thenTail = []) {
  const thenMatch = /^IF\s+(.+?)\s+THEN\s+([\s\S]+)$/i.exec(text.trim());
  const gotoMatch = thenMatch
    ? null
    : /^IF\s+(.+?)\s+GOTO\s+(\d+)\s*$/i.exec(text.trim());
  if (!thenMatch && !gotoMatch) {
    if (/^IF\b/i.test(text.trim())) {
      return {
        status: RowStatus.uninterpreted,
        reason: "IF命令の形式は未対応です。",
        instruction: null
      };
    }
    return null;
  }

  const expressionText = (thenMatch?.[1] ?? gotoMatch[1]).trim();
  const thenText = thenMatch?.[2].trim();
  const parsedExpression = parseExpression(expressionText);
  if (parsedExpression.status === "uninterpreted") {
    return {
      status: RowStatus.uninterpreted,
      reason: "IF式に未対応の関数が含まれています。",
      instruction: null
    };
  }
  if (parsedExpression.status === "error") {
    if (expressionText.includes("$") || expressionText.includes(":") || expressionText.includes("ELSE")) {
      return {
        status: RowStatus.uninterpreted,
        reason: "このIF式の構文は現在未対応です。",
        instruction: null
      };
    }
    return {
      status: RowStatus.error,
      reason: "IF式の書式が不正です。",
      instruction: null
    };
  }
  const expression = parsedExpression.expression;

  const targetLineText = gotoMatch?.[2] ?? (
    /^\d+$/.test(thenText) ? thenText : null
  );
  if (targetLineText !== null) {
    if (thenTail.length > 0) {
      return {
        status: RowStatus.uninterpreted,
        reason: "IFの行番号指定の後ろにある複数文は未対応です。",
        instruction: null
      };
    }
    const targetLine = Number(targetLineText);
    if (!Number.isSafeInteger(targetLine)) {
      return {
        status: RowStatus.error,
        reason: "IFのジャンプ先行番号が安全な整数の範囲外です。",
        instruction: null
      };
    }
    return {
      status: RowStatus.understood,
      instruction: { type: "if", expression, targetLine }
    };
  }

  if (thenTail.some(hasUnquotedIfSeparator)) {
    return {
      status: RowStatus.uninterpreted,
      reason: "IFのELSE構文は現在未対応です。",
      instruction: null
    };
  }

  if (hasUnquotedIfSeparator(thenText)) {
    return {
      status: RowStatus.uninterpreted,
      reason: "IFのTHEN後の複数文またはELSE構文は未対応です。",
      instruction: null
    };
  }

  const thenStatement = parseStatement(thenText);
  if (thenTail.length > 0) {
    const remainingThenTail = thenStatement.instruction?.type === "rem"
      ? []
      : thenTail;
    const thenStatements = [
      thenStatement,
      ...remainingThenTail.map(statement => parseStatement(statement))
    ].map((statement, index) => ({
      sourceText: index === 0 ? thenText : thenTail[index - 1],
      status: statement.status,
      reason: statement.reason ?? null,
      instruction: statement.instruction ?? null,
      jumpTargetSourceLine: null
    }));
    return {
      status: RowStatus.understood,
      instruction: {
        type: "if-sequence",
        expression,
        thenStatements
      }
    };
  }
  if (thenStatement.status === RowStatus.error) return thenStatement;
  if (thenStatement.status === RowStatus.uninterpreted) {
    return {
      ...thenStatement,
      reason: `IFのTHEN後の文は未対応です。${thenStatement.reason ?? ""}`.trim()
    };
  }
  if (!["print", "print-using", "assign", "cls", "locate", "end"].includes(thenStatement.instruction?.type)) {
    return {
      status: RowStatus.uninterpreted,
      reason: "IFのTHEN後は単一のPRINT・代入・CLS・ENDのみ対応しています。",
      instruction: null
    };
  }

  return {
    status: RowStatus.understood,
    instruction: {
      type: "if",
      expression,
      thenInstruction: thenStatement.instruction
    }
  };
}

function splitPrintItems(text) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let inString = false;
  let hasTopLevelComma = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (inString && text[index + 1] === '"') {
        index += 1;
        continue;
      }
      inString = !inString;
    } else if (!inString && character === "(") {
      depth += 1;
    } else if (!inString && character === ")") {
      depth -= 1;
    } else if (!inString && depth === 0 && character === ";") {
      parts.push(text.slice(start, index));
      start = index + 1;
    } else if (!inString && depth === 0 && character === ",") {
      hasTopLevelComma = true;
    }
  }
  parts.push(text.slice(start));
  const suppressNewline = parts.length > 1 && parts.at(-1).trim() === "";
  return { parts, hasTopLevelComma, suppressNewline };
}

function parsePrintItem(text) {
  const item = text.trim();
  if (!item) {
    return { status: RowStatus.error, reason: "PRINTに空の項目があります。", instruction: null };
  }
  if (/^"(?:[^"]|"")*"$/.test(item)) {
    return {
      status: RowStatus.understood,
      item: { type: "string", value: item.slice(1, -1).replaceAll('""', '"') }
    };
  }
  if (item.startsWith('"')) {
    return {
      status: RowStatus.error,
      reason: "PRINTの文字列リテラルが閉じていません。",
      instruction: null
    };
  }
  const spcMatch = /^SPC\s*\(([\s\S]*)\)$/i.exec(item);
  if (spcMatch) {
    const parsed = parseExpression(spcMatch[1]);
    if (parsed.status === "error") {
      return {
        status: RowStatus.error,
        reason: "SPCの式の書式が不正です。",
        instruction: null
      };
    }
    if (parsed.status === "uninterpreted") {
      return {
        status: RowStatus.uninterpreted,
        reason: "SPCの式に未対応の関数が含まれています。",
        instruction: null
      };
    }
    return {
      status: RowStatus.understood,
      item: { type: "spc", expression: parsed.expression }
    };
  }
  const parsed = parseExpression(item);
  if (parsed.status === "error") {
    return { status: RowStatus.error, reason: "PRINTの式の書式が不正です。", instruction: null };
  }
  if (parsed.status === "uninterpreted") {
    return {
      status: RowStatus.uninterpreted,
      reason: "PRINTの式に未対応の関数が含まれています。",
      instruction: null
    };
  }
  return {
    status: RowStatus.understood,
    item: { type: "expression", expression: parsed.expression }
  };
}

function parsePrintUsingFormat(format) {
  const characters = Array.from(format);
  const tokens = [];
  let literal = "";
  let fieldCount = 0;
  const flushLiteral = () => {
    if (!literal) return;
    tokens.push({ type: "literal", value: literal });
    literal = "";
  };
  const unsupported = reason => ({
    status: RowStatus.uninterpreted,
    reason: `PRINT USINGの書式は未対応です。${reason}`,
    instruction: null
  });

  for (let index = 0; index < characters.length;) {
    const character = characters[index];
    if ((character === "*" && characters[index + 1] === "*") ||
        (character === "$" && characters[index + 1] === "$")) {
      return unsupported(`「${character}${character}」の書式は未対応です。`);
    }
    if (character === "^" || character === "@") {
      return unsupported(`「${character}」の書式は未対応です。`);
    }
    if (character === "," &&
        characters[index - 1] === "#" &&
        characters[index + 1] === "#") {
      return unsupported("数値のカンマ桁区切りは未対応です。");
    }
    if (character === "\\") {
      const closingIndex = characters.indexOf("\\", index + 1);
      if (closingIndex === -1 ||
          characters.slice(index + 1, closingIndex).some(item => item !== " ")) {
        return unsupported("文字列幅指定は空白だけを挟む「\\...\\」形式にしてください。");
      }
      flushLiteral();
      const width = closingIndex - index + 1;
      tokens.push({ type: "string-width", width });
      fieldCount += 1;
      index = closingIndex + 1;
      continue;
    }
    if (character === "!" || character === "&") {
      flushLiteral();
      tokens.push({ type: character === "!" ? "string-first" : "string-all" });
      fieldCount += 1;
      index += 1;
      continue;
    }

    const leadingSign = index === 0 && character === "+" &&
      characters[index + 1] === "#";
    const numberStart = leadingSign ? index + 1 : index;
    if (characters[numberStart] === "#") {
      flushLiteral();
      let end = numberStart;
      while (characters[end] === "#") end += 1;
      const integerWidth = end - numberStart;
      let hasDecimalPoint = false;
      let decimalWidth = 0;
      if (characters[end] === ".") {
        hasDecimalPoint = true;
        end += 1;
        while (characters[end] === "#") {
          decimalWidth += 1;
          end += 1;
        }
      }
      let trailingSign = null;
      if (end === characters.length - 1 &&
          (characters[end] === "+" || characters[end] === "-")) {
        trailingSign = characters[end];
        end += 1;
      }
      tokens.push({
        type: "number",
        integerWidth,
        hasDecimalPoint,
        decimalWidth,
        leadingSign,
        trailingSign
      });
      fieldCount += 1;
      index = end;
      continue;
    }

    literal += character;
    index += 1;
  }
  flushLiteral();
  if (fieldCount === 0) return unsupported("書式制御文字がありません。");
  return { status: RowStatus.understood, tokens, fieldCount };
}

function splitPrintUsingItems(text) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (inString && text[index + 1] === '"') {
        index += 1;
        continue;
      }
      inString = !inString;
    } else if (!inString && character === "(") {
      depth += 1;
    } else if (!inString && character === ")") {
      depth -= 1;
    } else if (!inString && depth === 0 && (character === ";" || character === ",")) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  const suppressNewline = parts.length > 1 && parts.at(-1).trim() === "";
  const expressions = suppressNewline ? parts.slice(0, -1) : parts;
  if (expressions.length === 0 || expressions.some(part => !part.trim())) {
    return {
      status: RowStatus.error,
      reason: "PRINT USINGに空の式項目があります。",
      instruction: null
    };
  }
  const items = [];
  for (const part of expressions) {
    const parsed = parsePrintItem(part);
    if (parsed.status !== RowStatus.understood) return parsed;
    items.push(parsed.item);
  }
  return { status: RowStatus.understood, items, suppressNewline };
}

function parsePrintUsingStatement(argument) {
  const match = /^USING\s+("(?:[^"]|"")*")\s*([;,])([\s\S]*)$/i.exec(argument);
  if (!match) {
    return {
      status: RowStatus.error,
      reason: "PRINT USINGの書式文字列または区切り記号が不正です。",
      instruction: null
    };
  }
  const format = match[1].slice(1, -1).replaceAll('""', '"');
  const parsedFormat = parsePrintUsingFormat(format);
  if (parsedFormat.status !== RowStatus.understood) return parsedFormat;
  const parsedItems = splitPrintUsingItems(match[3]);
  if (parsedItems.status !== RowStatus.understood) return parsedItems;
  const fields = parsedFormat.tokens.filter(token => token.type !== "literal");
  for (let index = 0; index < parsedItems.items.length; index += 1) {
    const item = parsedItems.items[index];
    const field = fields[index % fields.length];
    const isStringField = field.type !== "number";
    if (item.type === "string" && !isStringField) {
      return {
        status: RowStatus.error,
        reason: "PRINT USINGの書式と式の型が一致しません。",
        instruction: null
      };
    }
  }
  return {
    status: RowStatus.understood,
    instruction: {
      type: "print-using",
      tokens: parsedFormat.tokens,
      fieldCount: parsedFormat.fieldCount,
      items: parsedItems.items,
      newline: !parsedItems.suppressNewline
    }
  };
}

function formatPrintUsingNumber(value, field) {
  const decimalText = Math.abs(value).toFixed(field.decimalWidth);
  const [integerText, fractionText = ""] = decimalText.split(".");
  const signInField = value < 0 && !field.leadingSign && !field.trailingSign;
  const integerPart = `${signInField ? "-" : ""}${integerText}`;
  const overflows = integerPart.length > field.integerWidth;
  const prefixSign = field.leadingSign ? (value < 0 ? "-" : "+") : "";
  const suffixSign = field.trailingSign
    ? (value < 0 ? "-" : field.trailingSign === "+" ? "+" : " ")
    : "";
  if (overflows) {
    return `%${prefixSign}${integerPart}${field.hasDecimalPoint
      ? `.${fractionText}`
      : ""}${suffixSign}`;
  }
  const integerField = `${" ".repeat(field.integerWidth - integerPart.length)}${integerPart}`;
  return `${prefixSign}${integerField}${field.hasDecimalPoint
    ? `.${fractionText}`
    : ""}${suffixSign}`;
}

function formatPrintUsingString(value, field) {
  const characters = Array.from(value);
  if (field.type === "string-first") return characters[0] ?? "";
  if (field.type === "string-all") return value;
  const contents = characters.slice(0, field.width);
  return `${contents.join("")}${" ".repeat(field.width - contents.length)}`;
}

function evaluatePrintUsing(instruction, variables, randomState) {
  const values = [];
  let nextRandomState = randomState;
  for (const item of instruction.items) {
    if (item.type === "string") {
      values.push({ type: "string", value: item.value });
      continue;
    }
    const evaluated = evaluateExpression(item.expression, variables, 0, nextRandomState);
    if (!evaluated.ok) return evaluated;
    values.push({
      type: typeof evaluated.value === "string" ? "string" : "number",
      value: evaluated.value
    });
    nextRandomState = evaluated.randomState;
  }

  let output = "";
  let valueIndex = 0;
  while (valueIndex < values.length) {
    const firstValueIndex = valueIndex;
    for (const token of instruction.tokens) {
      if (token.type === "literal") {
        output += token.value;
      } else if (valueIndex < values.length) {
        const value = values[valueIndex];
        const expectsString = token.type !== "number";
        if (expectsString !== (value.type === "string")) {
          return {
            ok: false,
            error: "暫定: PRINT USINGの書式と式の型が一致しません。"
          };
        }
        output += token.type === "number"
          ? formatPrintUsingNumber(value.value, token)
          : formatPrintUsingString(value.value, token);
        valueIndex += 1;
      } else if (token.type === "number") {
        output += " ".repeat(
          token.integerWidth +
          (token.hasDecimalPoint ? token.decimalWidth + 1 : 0) +
          (token.leadingSign || token.trailingSign ? 1 : 0)
        );
      } else if (token.type === "string-first") {
        output += " ";
      } else if (token.type === "string-width") {
        output += " ".repeat(token.width);
      }
    }
    if (valueIndex === firstValueIndex) break;
  }
  return { ok: true, value: output, randomState: nextRandomState };
}

function evaluatePrintInstruction(instruction, variables, randomState, screenWidth) {
  return instruction.type === "print-using"
    ? evaluatePrintUsing(instruction, variables, randomState)
    : evaluatePrintItems(instruction.items, variables, randomState, screenWidth);
}

function parseStatement(text) {
  const letMatch = /^LET(?:\s+(.*))?$/i.exec(text.trim());
  if (letMatch) {
    if (!letMatch[1]) {
      return { status: RowStatus.error, reason: "LETの代入先または式がありません。" };
    }
    const assignment = parseAssignment(letMatch[1]);
    if (assignment) return assignment;
    return { status: RowStatus.error, reason: "LETの代入式の書式が不正です。" };
  }
  const randomizeMatch = /^RANDOMIZE(?:\s+(.*))?$/i.exec(text.trim());
  if (randomizeMatch) {
    const argumentText = randomizeMatch[1]?.trim() ?? "";
    if (!argumentText) {
      return {
        status: RowStatus.understood,
        instruction: { type: "randomize", expression: null }
      };
    }
    if (argumentText.includes(",")) {
      return {
        status: RowStatus.uninterpreted,
        reason: "RANDOMIZEの引数形式は未解釈です。",
        instruction: null
      };
    }
    let balance = 0;
    let hasMismatch = false;
    for (const character of argumentText) {
      if (character === "(") balance += 1;
      if (character === ")") {
        balance -= 1;
        if (balance < 0) hasMismatch = true;
      }
    }
    if (balance !== 0 || hasMismatch) {
      return {
        status: RowStatus.error,
        reason: "RANDOMIZEの括弧の書式が不正です。",
        instruction: null
      };
    }
    const parsed = parseExpression(argumentText);
    if (parsed.status === "understood") {
      return {
        status: RowStatus.understood,
        instruction: { type: "randomize", expression: parsed.expression }
      };
    }
    return {
      status: RowStatus.uninterpreted,
      reason: "RANDOMIZEの引数形式は未解釈です。",
      instruction: null
    };
  }
  const bareAssignment = parseAssignment(text);
  if (bareAssignment) return bareAssignment;
  const inputStatement = parseInputStatement(text);
  if (inputStatement) return inputStatement;
  const ifStatement = parseIfStatement(text);
  if (ifStatement) return ifStatement;

  const commandMatch = /^([A-Za-z]+)/.exec(text.trimStart());
  if (!commandMatch) {
    return {
      status: RowStatus.error,
      reason: "命令の書式を読み取れません。"
    };
  }

  const commandText = commandMatch[1];
  const command = commandText.toUpperCase();
  const argument = text.trimStart().slice(commandText.length).trim();

  if (command === "FOR") return parseForStatement(argument);
  if (command === "NEXT") return parseNextStatement(argument);

  if (command === "REM") {
    return {
      status: RowStatus.understood,
      instruction: { type: "rem" }
    };
  }

  if (command === "CLS") {
    if (argument) {
      return {
        status: RowStatus.uninterpreted,
        reason: "CLSは引数なし形式のみ対応しています。",
        instruction: null
      };
    }
    return {
      status: RowStatus.understood,
      instruction: { type: "cls" }
    };
  }

  if (command === "LOCATE") {
    return parseLocateStatement(argument);
  }

  if (command === "END") {
    if (argument) {
      return { status: RowStatus.error, reason: "ENDに余分な内容があります。" };
    }
    return {
      status: RowStatus.understood,
      instruction: { type: "end" }
    };
  }

  if (command === "PRINT") {
    if (!argument) {
      return {
        status: RowStatus.understood,
        instruction: { type: "print", items: [], newline: true }
      };
    }
    if (/^USING\b/i.test(argument)) return parsePrintUsingStatement(argument);
    const itemParts = splitPrintItems(argument);
    if (itemParts.hasTopLevelComma) {
      return {
        status: RowStatus.uninterpreted,
        reason: "PRINTのカンマ区切り形式は未対応です。",
        instruction: null
      };
    }
    const items = [];
    const parts = itemParts.suppressNewline
      ? itemParts.parts.slice(0, -1)
      : itemParts.parts;
    for (const part of parts) {
      const item = parsePrintItem(part);
      if (item.status !== RowStatus.understood) return item;
      items.push(item.item);
    }
    return {
      status: RowStatus.understood,
      instruction: { type: "print", items, newline: !itemParts.suppressNewline }
    };
  }

  if (command === "GOTO") {
    if (!/^\d+$/.test(argument)) {
      return { status: RowStatus.error, reason: "GOTOの行番号が不正です。" };
    }
    const targetLine = Number(argument);
    if (!Number.isSafeInteger(targetLine)) {
      return { status: RowStatus.error, reason: "GOTOの行番号が安全な整数の範囲外です。" };
    }
    return {
      status: RowStatus.understood,
      instruction: { type: "goto", targetLine }
    };
  }

  if (command === "GOSUB") {
    if (!/^\d+$/.test(argument)) {
      return { status: RowStatus.error, reason: "GOSUBの行番号が不正です。" };
    }
    const targetLine = Number(argument);
    if (!Number.isSafeInteger(targetLine)) {
      return { status: RowStatus.error, reason: "GOSUBの行番号が安全な整数の範囲外です。" };
    }
    return {
      status: RowStatus.understood,
      instruction: { type: "gosub", targetLine }
    };
  }

  if (command === "RETURN") {
    if (argument) {
      return {
        status: RowStatus.uninterpreted,
        reason: "RETURNは引数なし形式のみ対応しています。",
        instruction: null
      };
    }
    return {
      status: RowStatus.understood,
      instruction: { type: "return" }
    };
  }

  return {
    status: RowStatus.uninterpreted,
    reason: `命令「${commandText}」は現在未対応です。`
  };
}

function splitStatements(text) {
  const statements = [];
  let start = 0;
  let depth = 0;
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (inString && text[index + 1] === '"') {
        index += 1;
        continue;
      }
      inString = !inString;
    } else if (!inString && character === "'") {
      const statement = text.slice(start, index);
      if (statement.trim()) statements.push(statement);
      statements.push("REM");
      return statements;
    } else if (!inString && character === "(") {
      depth += 1;
    } else if (!inString && character === ")") {
      depth -= 1;
    } else if (!inString && depth === 0 && character === ":") {
      statements.push(text.slice(start, index));
      start = index + 1;
    }
  }
  statements.push(text.slice(start));
  return statements;
}

function parseLineStatements(text) {
  const parts = splitStatements(text);
  const statements = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index].trim();
    if (/^IF\b/i.test(part) && /\bTHEN\b/i.test(part)) {
      const parsed = parseIfStatement(part, parts.slice(index + 1));
      statements.push({
        sourceText: part,
        status: parsed.status,
        reason: parsed.reason ?? null,
        instruction: parsed.instruction ?? null,
        jumpTargetSourceLine: null
      });
      if (parts.length > index + 1) break;
    } else {
      const parsed = parseStatement(part);
      statements.push({
        sourceText: part,
        status: parsed.status,
        reason: parsed.reason ?? null,
        instruction: parsed.instruction ?? null,
        jumpTargetSourceLine: null
      });
      if (parsed.instruction?.type === "rem") break;
    }
  }
  return statements;
}

function visitStatements(statements, visitor) {
  for (const statement of statements) {
    visitor(statement);
    if (statement.instruction?.type === "if-sequence") {
      visitStatements(statement.instruction.thenStatements, visitor);
    }
  }
}

function getRowStatus(statements) {
  const statuses = [];
  visitStatements(statements, statement => statuses.push(statement.status));
  if (statuses.includes(RowStatus.error)) return RowStatus.error;
  if (statuses.includes(RowStatus.referenceWaiting)) return RowStatus.referenceWaiting;
  if (statuses.includes(RowStatus.uninterpreted)) return RowStatus.uninterpreted;
  return RowStatus.understood;
}

function parseRow(sourceText, sourceLine, pageNumber, pageLine) {
  if (!sourceText.trim()) return null;

  const match = /^\s*(\d+)([\s\S]*)$/.exec(sourceText);
  if (!match) {
    return {
      sourceLine,
      pageNumber,
      pageLine,
      sourceText,
      lineNumber: null,
      status: RowStatus.error,
      reasons: ["行番号が不正です。"],
      duplicate: false,
      instruction: null
    };
  }

  const lineNumber = Number(match[1]);
  if (!Number.isSafeInteger(lineNumber)) {
    return {
      sourceLine,
      pageNumber,
      pageLine,
      sourceText,
      lineNumber: null,
      status: RowStatus.error,
      reasons: ["行番号が安全な整数の範囲外です。"],
      duplicate: false,
      instruction: null
    };
  }

  const statement = match[2].trimStart();
  if (!statement.trim()) {
    return {
      sourceLine,
      pageNumber,
      pageLine,
      sourceText,
      lineNumber,
      status: RowStatus.error,
      reasons: ["行番号の後に命令がありません。"],
      duplicate: false,
      instruction: null
    };
  }

  const statements = parseLineStatements(statement);
  const reasons = [];
  visitStatements(statements, item => {
    if (item.reason && !reasons.includes(item.reason)) reasons.push(item.reason);
  });
  const status = getRowStatus(statements);
  return {
    sourceLine,
    pageNumber,
    pageLine,
    sourceText,
    lineNumber,
    status,
    reasons,
    duplicate: false,
    statements,
    instruction: statements.length === 1
      ? statements[0].instruction
      : { type: "sequence", statements },
    jumpTargetSourceLine: null
  };
}

function getSourceLines(raw) {
  if (raw.length === 0) return [];
  const lines = raw.split(/\r\n|\n|\r/);
  if (/(\r\n|\n|\r)$/.test(raw)) lines.pop();
  return lines;
}

function analyzePagesInternal(pages, { complete = false } = {}) {
  let sourceLine = 0;
  const rows = [];
  for (const page of pages) {
    const lines = getSourceLines(page.raw);
    lines.forEach((text, index) => {
      const row = parseRow(text, sourceLine + index + 1, page.pageNumber, index + 1);
      if (row) rows.push(row);
    });
    sourceLine += lines.length;
  }

  const rowsByNumber = new Map();

  for (const row of rows) {
    if (row.lineNumber === null) continue;
    const group = rowsByNumber.get(row.lineNumber) ?? [];
    group.push(row);
    rowsByNumber.set(row.lineNumber, group);
  }

  for (const [lineNumber, group] of rowsByNumber) {
    if (group.length < 2) continue;
    const sourcePositions = group.map(row => `入力行${row.sourceLine}`).join("、");
    const pagePositions = group
      .map(row => `ページ${row.pageNumber}の入力行${row.pageLine}`)
      .join("、");
    for (const row of group) {
      row.duplicate = true;
      row.status = RowStatus.error;
      row.reasons.push(`行番号${lineNumber}が重複しています（${sourcePositions}；${pagePositions}）。`);
    }
  }

  for (const row of rows) {
    if (!row.statements || row.duplicate) continue;
    visitStatements(row.statements, statement => {
      const instruction = statement.instruction;
      if (statement.status !== RowStatus.understood ||
          !(instruction?.type === "goto" ||
            instruction?.type === "gosub" ||
            (instruction?.type === "if" && instruction.targetLine !== undefined))) return;
      const targetLine = instruction.targetLine;
      const targets = rowsByNumber.get(targetLine) ?? [];
      if (targets.length > 1) {
        statement.status = RowStatus.error;
        statement.reason = `ジャンプ先の行番号${targetLine}が重複しているため、参照先を特定できません。`;
      } else if (targets.length === 0) {
        if (complete) {
          statement.status = RowStatus.error;
          statement.reason = `ジャンプ先の行番号${targetLine}がありません。`;
        } else {
          statement.status = RowStatus.referenceWaiting;
          statement.reason = `ジャンプ先の行番号${targetLine}を待っています。`;
        }
      } else {
        statement.jumpTargetSourceLine = targets[0].sourceLine;
        if (row.statements.length === 1) {
          row.jumpTargetSourceLine = targets[0].sourceLine;
        }
      }
    });
    row.status = getRowStatus(row.statements);
    row.reasons = [];
    visitStatements(row.statements, statement => {
      if (statement.reason && !row.reasons.includes(statement.reason)) {
        row.reasons.push(statement.reason);
      }
    });
  }

  const timeline = rows
    .filter(row => row.lineNumber !== null)
    .toSorted((left, right) => left.lineNumber - right.lineNumber || left.sourceLine - right.sourceLine)
    .map(row => ({ ...row }));
  const executable = timeline
    .filter(row => row.status === RowStatus.understood)
    .map(row => ({
      sourceLine: row.sourceLine,
      lineNumber: row.lineNumber,
      instruction: row.instruction,
      jumpTargetSourceLine: row.jumpTargetSourceLine
    }));

  const counts = {
    errors: rows.filter(row => row.status === RowStatus.error).length,
    uninterpreted: rows.filter(row => row.status === RowStatus.uninterpreted).length,
    referenceWaiting: rows.filter(row => row.status === RowStatus.referenceWaiting).length
  };

  const pageCounts = pages.map(page => {
    const pageRows = rows.filter(row => row.pageNumber === page.pageNumber);
    return {
      pageNumber: page.pageNumber,
      errors: pageRows.filter(row => row.status === RowStatus.error).length,
      uninterpreted: pageRows.filter(row => row.status === RowStatus.uninterpreted).length,
      referenceWaiting: pageRows.filter(row => row.status === RowStatus.referenceWaiting).length
    };
  });

  return {
    rawPages: pages.map(page => page.raw),
    complete,
    rows,
    counts,
    pageCounts,
    timeline,
    executable,
    patchCandidates: []
  };
}

export function analyzePages(pages, options = {}) {
  return analyzePagesInternal(
    pages.map((raw, index) => ({ pageNumber: index + 1, raw })),
    options
  );
}

export function analyzeProgram(raw, options = {}) {
  const analysis = analyzePagesInternal([{ pageNumber: 1, raw }], options);
  return { raw, ...analysis };
}

function findMatchingNextPosition(timeline, position, statementIndex) {
  let nestedDepth = 0;
  for (let rowIndex = position; rowIndex < timeline.length; rowIndex += 1) {
    const statements = timeline[rowIndex].statements ?? [];
    const firstIndex = rowIndex === position ? statementIndex : 0;
    for (let index = firstIndex; index < statements.length; index += 1) {
      const instruction = statements[index].instruction;
      if (instruction?.type === "for") {
        nestedDepth += 1;
      } else if (instruction?.type === "next") {
        if (nestedDepth === 0) return { position: rowIndex, statementIndex: index };
        nestedDepth -= 1;
      }
    }
  }
  return null;
}

function positionAfterStatement(timeline, position, statementIndex) {
  const statements = timeline[position].statements ?? [];
  return statementIndex + 1 >= statements.length
    ? { position: position + 1, statementIndex: 0 }
    : { position, statementIndex: statementIndex + 1 };
}

export function createExecutionState(options = {}) {
  const randomSeed = normalizeRandomSeed(
    options.randomSeed === undefined ? DEFAULT_RANDOM_SEED : options.randomSeed
  );
  return {
    position: 0,
    statementIndex: 0,
    pendingStatements: [],
    forStack: [],
    callStack: [],
    cursorX: 0,
    cursorY: 0,
    screenWidth: DEFAULT_SCREEN_WIDTH,
    screenHeight: DEFAULT_SCREEN_HEIGHT,
    screenBuffer: createScreenBuffer(),
    steps: 0,
    done: false,
    variables: {},
    randomSeed,
    randomState: createRandomGenerator(randomSeed)
  };
}

export function advanceExecution(analysis, state) {
  if (state.done ||
      (state.position >= analysis.timeline.length && !(state.pendingStatements?.length))) {
    return { state: { ...state, done: true }, event: null };
  }

  let position = state.position;
  let statementIndex = state.statementIndex ?? 0;
  let pendingStatements = [...(state.pendingStatements ?? [])];
  let forStack = [...(state.forStack ?? [])];
  let callStack = [...(state.callStack ?? [])];
  let sourceRow = null;
  let statement = null;
  while (pendingStatements.length || position < analysis.timeline.length) {
    if (pendingStatements.length) {
      statement = pendingStatements.shift();
      sourceRow = analysis.timeline.find(
        candidate => candidate.sourceLine === statement.sourceLine
      );
      if (sourceRow) break;
      continue;
    }

    sourceRow = analysis.timeline[position];
    if (sourceRow.duplicate) {
      position += 1;
      statementIndex = 0;
      statement = {
        status: RowStatus.error,
        reason: sourceRow.reasons.join(" "),
        instruction: null
      };
      break;
    }

    const rowStatements = sourceRow.statements ?? [{
      status: sourceRow.status,
      reason: sourceRow.reasons.join(" "),
      instruction: sourceRow.instruction,
      jumpTargetSourceLine: sourceRow.jumpTargetSourceLine
    }];
    if (statementIndex >= rowStatements.length) {
      position += 1;
      statementIndex = 0;
      continue;
    }
    statement = rowStatements[statementIndex];
    statementIndex += 1;
    if (statementIndex >= rowStatements.length) {
      position += 1;
      statementIndex = 0;
    }
    break;
  }
  if (!sourceRow || !statement) {
    return {
      state: { ...state, position, statementIndex, pendingStatements, callStack, done: true },
      event: null
    };
  }

  const row = {
    ...sourceRow,
    status: sourceRow.duplicate ? RowStatus.error : statement.status,
    reasons: statement.reason ? [statement.reason] : [],
    instruction: statement.instruction,
    jumpTargetSourceLine: statement.jumpTargetSourceLine ?? null
  };
  const steps = state.steps + 1;
  let event;
  let done = false;

  if (row.status !== RowStatus.understood) {
    const label = row.duplicate
      ? "重複のため実行対象外"
      : `${row.status}：${row.reasons.join(" ")}`;
    event = { type: "skipped", row, label, step: steps };
  } else if (row.instruction.type === "print" ||
      row.instruction.type === "print-using") {
    const printed = evaluatePrintInstruction(
      row.instruction,
      state.variables,
      state.randomState,
      state.screenWidth ?? DEFAULT_SCREEN_WIDTH
    );
    if (!printed.ok) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: printed.error,
        step: steps
      };
    } else {
      state = {
        ...state,
        ...writeScreenText(state, printed.value, row.instruction.newline),
        randomState: printed.randomState
      };
      event = {
        type: "print",
        row,
        value: printed.value,
        newline: row.instruction.newline,
        screen: getScreenRows(state.screenBuffer),
        step: steps
      };
    }
  } else if (row.instruction.type === "rem") {
    event = { type: "rem", row, step: steps };
  } else if (row.instruction.type === "cls") {
    state = { ...state, ...clearScreen(state) };
    event = {
      type: "cls",
      row,
      screen: getScreenRows(state.screenBuffer),
      step: steps
    };
  } else if (row.instruction.type === "locate") {
    const located = evaluateLocate(row.instruction, state);
    if (!located.ok) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: located.error,
        step: steps
      };
    } else {
      state = {
        ...state,
        cursorX: located.x,
        cursorY: located.y,
        randomState: located.randomState
      };
      event = {
        type: "locate",
        row,
        x: located.x,
        y: located.y,
        step: steps
      };
    }
  } else if (row.instruction.type === "randomize") {
    let randomSeed;
    let seedSource;
    if (row.instruction.expression === null) {
      randomSeed = acquireRandomSeed();
      seedSource = "new";
    } else {
      const variables = { ...(state.variables ?? {}) };
      const evaluated = evaluateExpression(
        row.instruction.expression,
        variables,
        0,
        state.randomState
      );
      if (!evaluated.ok) {
        done = true;
        event = {
          type: "runtime-error",
          row,
          reason: evaluated.error,
          step: steps
        };
        position = state.position + 1;
      } else if (typeof evaluated.value !== "number") {
        done = true;
        event = {
          type: "runtime-error",
          row,
          reason: "暫定: RANDOMIZEには数値を指定してください。",
          step: steps
        };
      } else {
        randomSeed = normalizeRandomSeed(evaluated.value);
        seedSource = "specified";
      }
    }
    if (!done) {
      state = {
        ...state,
        randomSeed,
        randomState: createRandomGenerator(randomSeed)
      };
      event = {
        type: "randomize",
        row,
        seed: randomSeed,
        seedSource,
        step: steps
      };
    }
  } else if (row.instruction.type === "end") {
    event = { type: "end", row, step: steps };
    done = true;
  } else if (row.instruction.type === "assign") {
    const variables = { ...(state.variables ?? {}) };
    const evaluated = evaluateExpression(
      row.instruction.expression,
      variables,
      0,
      state.randomState
    );
    if (!evaluated.ok) {
      done = true;
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: evaluated.error,
        step: steps
      };
    } else {
      const typeError = getAssignmentTypeError(row.instruction.variable, evaluated.value);
      if (typeError) {
        done = true;
        event = { type: "runtime-error", row, reason: typeError, step: steps };
      } else {
        variables[row.instruction.variable] = evaluated.value;
        state = { ...state, variables, randomState: evaluated.randomState };
        event = {
          type: "assign",
          row,
          variable: row.instruction.variable,
          value: evaluated.value,
          step: steps
        };
      }
    }
  } else if (row.instruction.type === "for") {
    const instruction = row.instruction;
    if (forStack.length >= 2) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: "暫定: 2重を超えるFORの入れ子は未対応です。",
        step: steps
      };
    } else if (instruction.variable.endsWith("$")) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: "暫定: p.2-81では文字変数を使用できず、ここでは実行時エラーにします。",
        step: steps
      };
    } else {
      const variables = { ...(state.variables ?? {}) };
      const initial = evaluateExpression(
        instruction.startExpression,
        variables,
        0,
        state.randomState
      );
      const terminal = initial.ok
        ? evaluateExpression(
          instruction.endExpression,
          variables,
          0,
          initial.randomState
        )
        : initial;
      if (!initial.ok || !terminal.ok) {
        done = true;
        event = {
          type: "runtime-error",
          row,
          reason: initial.ok ? terminal.error : initial.error,
          step: steps
        };
      } else if (typeof initial.value !== "number" || typeof terminal.value !== "number") {
        done = true;
        event = {
          type: "runtime-error",
          row,
          reason: "暫定: FORには数値の初期値と終値を指定してください。",
          step: steps
        };
      } else {
        variables[instruction.variable] = initial.value;
        state = {
          ...state,
          variables,
          randomState: terminal.randomState
        };
        if (initial.value > terminal.value) {
          const nextPosition = findMatchingNextPosition(
            analysis.timeline,
            position,
            statementIndex
          );
          const nextInstruction = nextPosition
            ? analysis.timeline[nextPosition.position].statements[nextPosition.statementIndex].instruction
            : null;
          if (!nextPosition) {
            done = true;
            event = {
              type: "runtime-error",
              row,
              reason: "暫定: FORに対応するNEXTが見つからず、安全のため停止します。",
              step: steps
            };
          } else if (
            nextInstruction.variable &&
            nextInstruction.variable !== instruction.variable
          ) {
            done = true;
            event = {
              type: "runtime-error",
              row,
              reason: `暫定: NEXT ${nextInstruction.variable} とFOR変数 ${instruction.variable} が一致しません。`,
              step: steps
            };
          } else {
            const afterNext = positionAfterStatement(
              analysis.timeline,
              nextPosition.position,
              nextPosition.statementIndex
            );
            position = afterNext.position;
            statementIndex = afterNext.statementIndex;
            event = {
              type: "assign",
              row,
              variable: instruction.variable,
              value: initial.value,
              step: steps
            };
          }
        } else {
          forStack.push({
            variable: instruction.variable,
            endValue: terminal.value,
            bodyPosition: position,
            bodyStatementIndex: statementIndex
          });
          event = {
            type: "assign",
            row,
            variable: instruction.variable,
            value: initial.value,
            step: steps
          };
        }
      }
    }
  } else if (row.instruction.type === "next") {
    const instruction = row.instruction;
    const loop = forStack.at(-1);
    if (!loop) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: "暫定: NEXTに対応する実行中のFORがなく、安全のため停止します。",
        step: steps
      };
    } else if (instruction.variable && instruction.variable !== loop.variable) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: `暫定: NEXT ${instruction.variable} と実行中のFOR変数 ${loop.variable} が一致しません。`,
        step: steps
      };
    } else {
      const variables = { ...(state.variables ?? {}) };
      const value = variables[loop.variable] + 1;
      variables[loop.variable] = value;
      state = { ...state, variables };
      if (value <= loop.endValue) {
        position = loop.bodyPosition;
        statementIndex = loop.bodyStatementIndex;
      } else {
        forStack.pop();
      }
      event = {
        type: "assign",
        row,
        variable: loop.variable,
        value,
        step: steps
      };
    }
  } else if (row.instruction.type === "input") {
    const prompt = getInputPrompt(row.instruction);
    state = {
      ...state,
      ...writeScreenText(state, prompt, false)
    };
    event = {
      type: "input-wait",
      row,
      variable: row.instruction.variable,
      prompt: row.instruction.prompt,
      promptSeparator: row.instruction.promptSeparator ?? null,
      screen: getScreenRows(state.screenBuffer),
      step: steps
    };
  } else if (row.instruction.type === "if-sequence") {
    const variables = { ...(state.variables ?? {}) };
    const evaluated = evaluateExpression(
      row.instruction.expression,
      variables,
      0,
      state.randomState
    );
    if (!evaluated.ok) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: evaluated.error,
        step: steps
      };
    } else if (typeof evaluated.value !== "number") {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: "暫定: IFの条件式は数値結果でなければなりません。",
        step: steps
      };
    } else {
      state = { ...state, randomState: evaluated.randomState };
      const result = evaluated.value !== 0;
      event = { type: "if", row, result, step: steps };
      if (result) {
        pendingStatements = [
          ...row.instruction.thenStatements.map(item => ({
            ...item,
            sourceLine: sourceRow.sourceLine
          })),
          ...pendingStatements
        ];
      }
    }
  } else if (row.instruction.type === "if") {
    const variables = { ...(state.variables ?? {}) };
    const evaluated = evaluateExpression(
      row.instruction.expression,
      variables,
      0,
      state.randomState
    );
    if (!evaluated.ok) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: evaluated.error,
        step: steps
      };
    } else if (typeof evaluated.value !== "number") {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: "暫定: IFの条件式は数値結果でなければなりません。",
        step: steps
      };
    } else {
      state = { ...state, randomState: evaluated.randomState };
      const result = evaluated.value !== 0;
      event = {
        type: "if",
        row,
        result,
        targetLine: row.instruction.targetLine,
        nextLine: result ? row.instruction.targetLine : null,
        step: steps
      };
      if (result && (
        row.instruction.thenInstruction?.type === "print" ||
        row.instruction.thenInstruction?.type === "print-using"
      )) {
        const printed = evaluatePrintInstruction(
          row.instruction.thenInstruction,
          variables,
          state.randomState,
          state.screenWidth ?? DEFAULT_SCREEN_WIDTH
        );
        if (!printed.ok) {
          done = true;
          event = {
            type: "runtime-error",
            row,
            reason: printed.error,
            conditional: true,
            step: steps
          };
        } else {
          state = {
            ...state,
            ...writeScreenText(
              state,
              printed.value,
              row.instruction.thenInstruction.newline
            ),
            randomState: printed.randomState
          };
          event = {
            type: "print",
            row,
            value: printed.value,
            newline: row.instruction.thenInstruction.newline,
            screen: getScreenRows(state.screenBuffer),
            conditional: true,
            step: steps
          };
        }
      } else if (result && row.instruction.thenInstruction?.type === "cls") {
        state = { ...state, ...clearScreen(state) };
        event = {
          type: "cls",
          row,
          screen: getScreenRows(state.screenBuffer),
          conditional: true,
          step: steps
        };
      } else if (result && row.instruction.thenInstruction?.type === "end") {
        event = {
          type: "end",
          row,
          conditional: true,
          step: steps
        };
        done = true;
      } else if (result && row.instruction.thenInstruction?.type === "assign") {
        const assignment = row.instruction.thenInstruction;
        const assigned = evaluateExpression(
          assignment.expression,
          variables,
          0,
          state.randomState
        );
        if (!assigned.ok) {
          done = true;
          event = {
            type: "runtime-error",
            row,
            reason: assigned.error,
            conditional: true,
            step: steps
          };
        } else {
          const typeError = getAssignmentTypeError(assignment.variable, assigned.value);
          if (typeError) {
            done = true;
            event = {
              type: "runtime-error",
              row,
              reason: typeError,
              conditional: true,
              step: steps
            };
          } else {
            variables[assignment.variable] = assigned.value;
            state = { ...state, variables, randomState: assigned.randomState };
            event = {
              type: "assign",
              row,
              variable: assignment.variable,
              value: assigned.value,
              conditional: true,
              step: steps
            };
          }
        }
      } else if (result && row.instruction.thenInstruction?.type === "locate") {
        const located = evaluateLocate(row.instruction.thenInstruction, state);
        if (!located.ok) {
          done = true;
          event = {
            type: "runtime-error",
            row,
            reason: located.error,
            conditional: true,
            step: steps
          };
        } else {
          state = {
            ...state,
            cursorX: located.x,
            cursorY: located.y,
            randomState: located.randomState
          };
          event = {
            type: "locate",
            row,
            x: located.x,
            y: located.y,
            conditional: true,
            step: steps
          };
        }
      } else if (result && row.instruction.targetLine !== undefined) {
        const targetPosition = analysis.timeline.findIndex(
          target => target.sourceLine === row.jumpTargetSourceLine
        );
        if (targetPosition !== -1) {
          position = targetPosition;
          statementIndex = 0;
          pendingStatements = [];
        }
      } else if (result) {
        throw new Error("IFのTHEN命令が未対応です。");
      }
    }
  } else if (row.instruction.type === "goto") {
    event = {
      type: "goto",
      row,
      targetLine: row.instruction.targetLine,
      step: steps
    };
    const targetPosition = analysis.timeline.findIndex(
      target => target.sourceLine === row.jumpTargetSourceLine
    );
    if (targetPosition !== -1) {
      position = targetPosition;
      statementIndex = 0;
      pendingStatements = [];
    }
  } else if (row.instruction.type === "gosub") {
    const targetPosition = analysis.timeline.findIndex(
      target => target.sourceLine === row.jumpTargetSourceLine
    );
    if (targetPosition === -1) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: `GOSUB先の行番号${row.instruction.targetLine}がありません。`,
        step: steps
      };
    } else {
      callStack.push({ position, statementIndex, pendingStatements });
      event = {
        type: "gosub",
        row,
        targetLine: row.instruction.targetLine,
        step: steps
      };
      position = targetPosition;
      statementIndex = 0;
      pendingStatements = [];
    }
  } else if (row.instruction.type === "return") {
    const returnPoint = callStack.pop();
    if (!returnPoint) {
      done = true;
      event = {
        type: "runtime-error",
        row,
        reason: "RETURNに対応するGOSUBがありません。",
        step: steps
      };
    } else {
      position = returnPoint.position;
      statementIndex = returnPoint.statementIndex;
      pendingStatements = returnPoint.pendingStatements;
      event = { type: "return", row, step: steps };
    }
  } else {
    throw new Error(`未対応の実行命令です: ${row.instruction.type}`);
  }

  return {
    state: {
      ...state,
      position,
      statementIndex,
      pendingStatements,
      forStack,
      callStack,
      steps,
      done,
      variables: state.variables ?? {}
    },
    event
  };
}

/**
 * @typedef {Object} AiPort
 * @property {(request: { raw: string, rows: object[] }) => Promise<object[]>} proposePatches
 */
