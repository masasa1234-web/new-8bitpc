import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceExecution,
  analyzeProgram,
  createExecutionState,
  writeInputEcho
} from "../src/basic.js";

function runExample(analysis, inputs = [], printLimit = Infinity) {
  let state = createExecutionState();
  let inputIndex = 0;
  const events = [];
  let guard = 0;

  while (!state.done && events.filter(event => event.type === "print").length < printLimit) {
    assert.ok(guard < 200, "example exceeded the execution guard");
    guard += 1;
    const result = advanceExecution(analysis, state);
    state = result.state;
    if (!result.event) break;
    events.push(result.event);

    if (result.event.type === "input-wait") {
      assert.ok(inputIndex < inputs.length, "example requested an unexpected input");
      const text = String(inputs[inputIndex++]);
      const echoRow = state.cursorY;
      const echoed = writeInputEcho(state, text);
      events.push({
        type: "input-complete",
        text,
        screen: echoed.screen,
        echo: echoed.screen[echoRow].trimEnd()
      });
      state = {
        ...echoed.state,
        variables: {
          ...echoed.state.variables,
          [result.event.variable]: Number(text)
        }
      };
    }
  }

  assert.equal(inputIndex, inputs.length);
  return events;
}

test("manual example 2-90 GOSUB and RETURN output matches the entered sample", () => {
  const analysis = analyzeProgram([
    "100 ' GOSUB~RETURN sample",
    '110 INPUT "ﾃｲﾍﾝ :";BA',
    '120 INPUT "ﾀｶｻ   :";H',
    "130 GOSUB 160",
    '140 PRINT "ﾒﾝｾｷ ﾊ";AR',
    "150 END",
    "160 AR=BA*H/2",
    "170 RETURN"
  ].join("\n"), { complete: true });

  const events = runExample(analysis, [78, 8]);
  const output = events.flatMap(event => {
    if (event.type === "input-complete") return [event.echo];
    if (event.type === "print") return [event.value];
    return [];
  });
  assert.equal(JSON.stringify(output), JSON.stringify([
    "ﾃｲﾍﾝ :? 78",
    "ﾀｶｻ   :? 8",
    "ﾒﾝｾｷ ﾊ 312 "
  ]));
});

test("manual example 2-92 GOTO prints the expected first eight lines", () => {
  const analysis = analyzeProgram([
    "100 ' GOTO sample",
    '110 PRINT "How do you do?"',
    "120 GOTO 110"
  ].join("\n"), { complete: true });

  const events = runExample(analysis, [], 8);
  const output = events
    .filter(event => event.type === "print")
    .map(event => event.value);
  assert.deepEqual(output, Array(8).fill("How do you do?"));
});

test.todo("manual example 2-96 requires SQR and ELSE support");
test.todo("manual example 2-99 requires comma INPUT and a 14-character response field");
