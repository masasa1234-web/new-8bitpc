import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
const appJs = readFileSync(new URL("../app/app.js", import.meta.url), "utf8");
const styles = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
const japaneseReadme = readFileSync(new URL("../README.ja.md", import.meta.url), "utf8");
const englishReadme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

test("the approved brand and concept copy appears in its own section", () => {
  const header = /<header class="page-header"[^>]*>([\s\S]*?)<\/header>/.exec(html);
  const conceptSection = /<section class="concept-panel"[^>]*>([\s\S]*?)<\/section>/.exec(html);
  assert.ok(header, "page header exists");
  assert.ok(conceptSection, "concept panel exists");

  for (const phrase of [
    "伝統を、新訳する。",
    "New8bitPC",
    "原典を読み解き、現代の技術で遊び直す。"
  ]) {
    assert.ok(header[1].includes(phrase), `header copy is present: ${phrase}`);
  }

  for (const phrase of [
    "コンセプトの核",
    "伝統を捨てて新しくするのではない。",
    "原典を、分かったふりをせずに読み解く。",
    "現代の技術で、もう一度動かしてみる。",
    "そして、当時にはなかった遊び方を見つける。"
  ]) {
    assert.ok(conceptSection[1].includes(phrase), `concept copy is present: ${phrase}`);
  }

  assert.equal((html.match(/MVP 1-E/g) ?? []).length, 1);
  assert.equal((html.match(/当時にはなかった遊び方/g) ?? []).length, 1);
  assert.doesNotMatch(html.replace(conceptSection[0], ""), /当時にはなかった遊び方/);

  const footer = /<footer>([^<]*)<\/footer>/.exec(html);
  assert.ok(footer, "supported-scope summary exists");
  for (const phrase of [
    "文字列PRINT",
    "PRINT USING（基本書式）",
    "数値代入・式（INT／ABS／RND／RANDOMIZE）",
    "数値INPUT",
    "LOCATE（80桁×25行）",
    "制御命令（GOTO／GOSUB／RETURN／REM／END）",
    "IFのTHEN後は、行番号・単一PRINT・単一代入・単一LOCATE・単一CLS・単一END",
    "細かな書式・制限はREADMEを参照"
  ]) {
    assert.ok(footer[1].includes(phrase), `supported-scope summary includes: ${phrase}`);
  }

  assert.match(html, /id="overall-status">解析状態：通常<\/span>/);
  assert.match(html, /id="analysis-state-help">未解釈・誤りの行は実行時にスキップされます。これらは直ちに実行エラーや実行停止を意味しませんが、停止ポリシーによる確認の対象になる場合があります。<\/p>/);
  assert.match(html, /停止条件に達したため、続行するか終了するか確認しています。実行エラーではありません。/);
  assert.match(html, /id="execution-log-empty" class="empty-state">実行ログはこの実行中の記録です。現在、表示する項目はありません。<\/p>/);
});

test("execution-log empty-state copy follows log and stop-policy display behavior", () => {
  assert.match(appJs, /executionLogEmpty\.hidden = true;/);
  assert.equal((appJs.match(/executionLogEmpty\.hidden = false;/g) ?? []).length, 2);
  assert.match(appJs, /PRINT出力もINPUT待機もありません/);
  assert.match(appJs, /PRINT出力もINPUT待機もない/);
});

test("monitor rendering displays the virtual screen buffer without wrapping columns", () => {
  assert.match(appJs, /monitorScreen\.textContent = event\.screen\.join\("\\n"\);/);
  assert.match(appJs, /event\.type === "locate" \? `LOCATE \$\{event\.x\},\$\{event\.y\}`/);
  assert.match(styles, /max-height: min\(600px, 60vh\);/);
  assert.match(styles, /white-space: pre;\s+overflow-wrap: normal;/);
  assert.doesNotMatch(appJs, /monitorScreen\.scrollTop = monitorScreen\.scrollHeight;/);
});

test("diagnostic colors use centralized tokens and keep source whitespace", () => {
  for (const token of [
    "--diagnostic-error-bg: #A32D2D",
    "--diagnostic-error-fg: #fff",
    "--diagnostic-warning-bg: #EF9F27",
    "--diagnostic-warning-fg: #412402"
  ]) {
    assert.ok(styles.includes(token), `diagnostic palette defines ${token}`);
  }
  assert.match(styles, /\.row-source \{ white-space: pre-wrap; \}/);
  assert.match(styles, /\.row-source, \.log-source \{[^}]*overflow-wrap: anywhere;/);
  for (const selector of [
    ".diagnostic-highlight--error",
    ".diagnostic-highlight--warning"
  ]) {
    const rule = new RegExp(`${selector.replaceAll("-", "\\-")}\\s*\\{([^}]*)\\}`).exec(styles);
    assert.ok(rule, `${selector} styles exist`);
    assert.match(rule[1], /background-color:/);
    assert.match(rule[1], /color:/);
    assert.doesNotMatch(rule[1], /font-weight|font-size|letter-spacing|padding|border/);
  }
});

test("IF THEN CLS and stop-policy scope stay aligned in both READMEs", () => {
  assert.match(japaneseReadme, /`IF 式 THEN CLS`/);
  assert.match(japaneseReadme, /`THEN CLS 0`/);
  assert.match(englishReadme, /`IF expression THEN CLS`/);
  assert.match(englishReadme, /`THEN CLS 0`/);
});

test("IF THEN END scope and conditional END log are documented", () => {
  assert.match(
    html,
    /<footer>[^<]*IFのTHEN後は、行番号・単一PRINT・単一代入・単一LOCATE・単一CLS・単一END[^<]*<\/footer>/
  );
  assert.match(japaneseReadme, /`IF 式 THEN END`/);
  assert.match(japaneseReadme, /`PRINT USING "書式";式/);
  assert.match(japaneseReadme, /`THEN END`に余分な内容がある場合.*誤り/);
  assert.match(englishReadme, /`IF expression THEN END`/);
  assert.match(englishReadme, /`PRINT USING "format";`/);
  assert.match(englishReadme, /`THEN END EXTRA`/);
  assert.match(appJs, /event\.conditional \? "IF評価 → 真 → "/);
});
