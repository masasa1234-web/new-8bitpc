import test from "node:test";
import assert from "node:assert/strict";
import { analyzeProgram } from "../src/basic.js";

test("stopping during INPUT wait clears the pending request for a rerun", async t => {
  const previousSelf = globalThis.self;
  const listeners = new Map();
  const messages = [];
  globalThis.self = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    postMessage(message) {
      messages.push(message);
    }
  };
  t.after(() => {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });

  const workerUrl = new URL("../app/execution-worker.js", import.meta.url);
  await import(`${workerUrl.href}?test=${Date.now()}`);
  const send = data => listeners.get("message")({ data });
  const waitFor = async (fromIndex, predicate) => {
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      const index = messages.findIndex(
        (message, messageIndex) => messageIndex >= fromIndex && predicate(message)
      );
      if (index >= 0) return { index, message: messages[index] };
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    throw new Error("Timed out waiting for the worker message");
  };
  const analysis = analyzeProgram("10 INPUT A\n20 END");

  send({ type: "run", analysis });
  const firstWait = await waitFor(0, message => message.type === "input-wait");
  const firstWaitEvent = messages
    .filter(message => message.type === "events")
    .flatMap(message => message.events)
    .find(event => event.type === "input-wait");
  assert.equal(firstWaitEvent.deferredForStop, undefined);
  send({ type: "stop" });
  const stopped = await waitFor(firstWait.index + 1, message => message.type === "stopped");
  assert.equal(stopped.message.reason, "manual");

  const rerunStart = messages.length;
  send({ type: "run", analysis });
  const rerunWait = await waitFor(rerunStart, message => message.type === "input-wait");
  assert.equal(
    messages.slice(rerunStart, rerunWait.index + 1)
      .filter(message => message.type === "input-wait").length,
    1
  );
  assert.equal(
    messages.slice(rerunStart).some(message =>
      message.type === "input-complete" || message.type === "input-invalid"
    ),
    false
  );
  send({ type: "stop" });
});

test("INPUT arrival is counted once before a stop prompt, then resumes into input wait", async t => {
  const previousSelf = globalThis.self;
  const listeners = new Map();
  const messages = [];
  globalThis.self = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    postMessage(message) {
      messages.push(message);
    }
  };
  t.after(() => {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });

  const workerUrl = new URL("../app/execution-worker.js", import.meta.url);
  await import(`${workerUrl.href}?input-stop-test=${Date.now()}`);
  const send = data => listeners.get("message")({ data });
  const waitFor = async (fromIndex, predicate) => {
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      const index = messages.findIndex(
        (message, messageIndex) => messageIndex >= fromIndex && predicate(message)
      );
      if (index >= 0) return { index, message: messages[index] };
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    throw new Error("Timed out waiting for the worker message");
  };
  const raw = [
    "10 FOO", "20 FOO", "30 FOO", "40 FOO", "50 FOO",
    "60 FOO", "70 FOO", "80 FOO", "90 FOO",
    "100 INPUT A", "110 END"
  ].join("\n");
  const analysis = analyzeProgram(raw);

  send({ type: "run", analysis });
  const stop = await waitFor(0, message => message.type === "stop-candidate");
  assert.equal(stop.message.steps, 10);
  assert.equal(stop.message.reason.type, "skippedMajority");
  const initialEvents = messages
    .filter(message => message.type === "events")
    .flatMap(message => message.events);
  const deferredInput = initialEvents.find(
    event => event.type === "input-wait" && event.step === 10
  );
  assert.ok(deferredInput);
  assert.equal(deferredInput.deferredForStop, true);

  const continueIndex = messages.length;
  send({ type: "resolve-stop", decision: "continue" });
  const inputWait = await waitFor(
    continueIndex,
    message => message.type === "input-wait"
  );
  assert.equal(inputWait.message.steps, 10);
  assert.equal(inputWait.message.variable, "A");

  const inputIndex = messages.length;
  send({ type: "resolve-input", text: "7" });
  const finished = await waitFor(inputIndex, message => message.type === "finished");
  assert.equal(finished.message.steps, 11);
  const resumedEvents = messages
    .slice(inputIndex)
    .filter(message => message.type === "events")
    .flatMap(message => message.events);
  assert.deepEqual(
    resumedEvents.map(event => [event.type, event.step]),
    [["input-complete", 10], ["end", 11]]
  );
  assert.equal(
    messages.slice(inputIndex).some(message => message.type === "stop-candidate"),
    false
  );
});

test("INPUT prompt and submitted value are included in monitor screen snapshots", async t => {
  const previousSelf = globalThis.self;
  const listeners = new Map();
  const messages = [];
  globalThis.self = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    postMessage(message) {
      messages.push(message);
    }
  };
  t.after(() => {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });

  const workerUrl = new URL("../app/execution-worker.js", import.meta.url);
  await import(`${workerUrl.href}?input-echo-test=${Date.now()}`);
  const send = data => listeners.get("message")({ data });
  const waitFor = async predicate => {
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      const message = messages.find(predicate);
      if (message) return message;
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    throw new Error("Timed out waiting for the worker message");
  };

  send({ type: "run", analysis: analyzeProgram('10 INPUT "VALUE";A\n20 END') });
  await waitFor(message => message.type === "input-wait");
  const inputWait = messages
    .filter(message => message.type === "events")
    .flatMap(message => message.events)
    .find(event => event.type === "input-wait");
  assert.ok(inputWait.screen[0].startsWith("VALUE? "));

  send({ type: "resolve-input", text: "42" });
  await waitFor(message => message.type === "finished");
  const inputComplete = messages
    .filter(message => message.type === "events")
    .flatMap(message => message.events)
    .find(event => event.type === "input-complete");
  assert.ok(inputComplete.screen[0].startsWith("VALUE? 42"));
});

test("number-guessing program uses LOCATE and completes without a stop prompt", async t => {
  const previousSelf = globalThis.self;
  const listeners = new Map();
  const messages = [];
  globalThis.self = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    postMessage(message) {
      messages.push(message);
    }
  };
  t.after(() => {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });

  const workerUrl = new URL("../app/execution-worker.js", import.meta.url);
  await import(`${workerUrl.href}?number-guessing-test=${Date.now()}`);
  const send = data => listeners.get("message")({ data });
  const waitFor = async (fromIndex, predicate) => {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const index = messages.findIndex(
        (message, messageIndex) => messageIndex >= fromIndex && predicate(message)
      );
      if (index >= 0) return messages[index];
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    throw new Error("Timed out waiting for the worker message");
  };
  const analysis = analyzeProgram([
    "10 CLS 3",
    "20 WIDTH 80,25",
    "30 RANDOMIZE VAL(MID$(TIME$,4,2)+RIGHT$(TIME$,2))",
    "40 C=INT(RND*100+1)",
    "50 N=0",
    "60 LOCATE 20,5",
    '70 PRINT "1 カラ 100 マデ"',
    "80 LOCATE 10,8",
    '90 INPUT "アナタ ノ スウジヲ イレテ クダサイ =",A',
    "100 N=N+1",
    '110 IF A<C THEN LOCATE 10,10:PRINT "モット オオクシロ!!":GOSUB 190',
    '120 IF A>C THEN LOCATE 10,10:PRINT "モット スクナクシロ ":GOSUB 200',
    "130 IF A=C GOTO 150",
    "140 GOTO 80",
    "150 CLS",
    "160 LOCATE 20,5",
    '170 PRINT "アタリ!!";N;"カイ"',
    "180 END",
    '190 LOCATE 20,5:PRINT USING "## カラ 100 マデ";A:RETURN',
    '200 LOCATE 20,5:PRINT USING " 1 カラ ### マデ";A:RETURN'
  ].join("\n"));

  send({ type: "run", analysis });
  let next = await waitFor(0, message =>
    ["input-wait", "stop-candidate", "finished", "stopped"].includes(message.type)
  );
  const inputs = [50, 25, 12, 6, 3, 4, 5];
  for (let index = 0; index < inputs.length; index += 1) {
    assert.equal(next.type, "input-wait");
    const start = messages.length;
    send({ type: "resolve-input", text: String(inputs[index]) });
    next = await waitFor(start, message =>
      ["input-wait", "stop-candidate", "finished", "stopped"].includes(message.type)
    );
  }
  assert.equal(next.type, "finished");

  const events = messages
    .filter(message => message.type === "events")
    .flatMap(message => message.events);
  assert.equal(messages.some(message => message.type === "stop-candidate"), false);
  assert.deepEqual(
    events.filter(event => event.type === "input-complete").map(event => event.value),
    inputs
  );
  assert.equal(
    events.find(event => event.type === "assign" && event.variable === "C").value,
    5
  );
  assert.ok(events.some(event =>
    event.type === "locate" && event.row.lineNumber === 60 && event.x === 20 && event.y === 5
  ));
  assert.ok(events.some(event =>
    event.type === "locate" && event.row.lineNumber === 80 && event.x === 10 && event.y === 8
  ));
  assert.ok(events.some(event =>
    event.type === "locate" && event.row.lineNumber === 110 && event.x === 10 && event.y === 10
  ));
  assert.ok(events.some(event =>
    event.type === "print" &&
    event.row.lineNumber === 110 &&
    event.value === "モット オオクシロ!!"
  ));
  assert.ok(events.some(event =>
    event.type === "locate" && event.row.lineNumber === 120 && event.x === 10 && event.y === 10
  ));
  assert.ok(events.some(event =>
    event.type === "print" &&
    event.row.lineNumber === 120 &&
    event.value === "モット スクナクシロ "
  ));
  const usingPrintIndexes = events
    .map((event, index) => event.type === "print" && /PRINT USING/.test(event.row.sourceText)
      ? index
      : -1)
    .filter(index => index >= 0);
  assert.equal(usingPrintIndexes.length, 6);
  for (const index of usingPrintIndexes) {
    assert.equal(events[index + 1].type, "return");
  }
  const lowerHint = events.find(event =>
    event.type === "print" &&
    event.row.lineNumber === 190 &&
    event.value === " 3 カラ 100 マデ"
  );
  const higherHint = events.find(event =>
    event.type === "print" &&
    event.row.lineNumber === 200 &&
    event.value === " 1 カラ  50 マデ"
  );
  assert.ok(lowerHint);
  assert.ok(higherHint);
  for (const hint of [lowerHint, higherHint]) {
    assert.equal(
      hint.screen[5].slice(20, 20 + hint.value.length),
      hint.value
    );
  }
  assert.ok(events.some(event =>
    event.type === "skipped" && event.row.sourceText === "10 CLS 3"
  ));
  const finalPrint = events.find(event =>
    event.type === "print" && event.row.lineNumber === 170
  );
  assert.equal(finalPrint.value, "アタリ!! 7 カイ");
  assert.equal(finalPrint.screen[5].slice(20, 20 + finalPrint.value.length), finalPrint.value);
});

test("IF THEN CLS is forwarded as one conditional worker step", async t => {
  const previousSelf = globalThis.self;
  const listeners = new Map();
  const messages = [];
  globalThis.self = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    postMessage(message) {
      messages.push(message);
    }
  };
  t.after(() => {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });

  const workerUrl = new URL("../app/execution-worker.js", import.meta.url);
  await import(`${workerUrl.href}?if-cls-test=${Date.now()}`);
  const send = data => listeners.get("message")({ data });
  const waitFor = async predicate => {
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      const message = messages.find(predicate);
      if (message) return message;
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    throw new Error("Timed out waiting for the worker message");
  };

  send({ type: "run", analysis: analyzeProgram("10 IF 1=1 THEN CLS\n20 END") });
  const finished = await waitFor(message => message.type === "finished");
  const events = messages
    .filter(message => message.type === "events")
    .flatMap(message => message.events);

  assert.equal(finished.steps, 2);
  assert.deepEqual(events.map(event => [event.type, event.step]), [
    ["cls", 1],
    ["end", 2]
  ]);
  assert.equal(events[0].conditional, true);
});

test("IF THEN END is forwarded once and finishes before later rows", async t => {
  const previousSelf = globalThis.self;
  const listeners = new Map();
  const messages = [];
  globalThis.self = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    postMessage(message) {
      messages.push(message);
    }
  };
  t.after(() => {
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });

  const workerUrl = new URL("../app/execution-worker.js", import.meta.url);
  await import(`${workerUrl.href}?if-end-test=${Date.now()}`);
  const send = data => listeners.get("message")({ data });
  const waitFor = async predicate => {
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      const message = messages.find(predicate);
      if (message) return message;
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    throw new Error("Timed out waiting for the worker message");
  };

  send({
    type: "run",
    analysis: analyzeProgram('10 IF 1=1 THEN END\n20 PRINT "AFTER"')
  });
  const finished = await waitFor(message => message.type === "finished");
  const events = messages
    .filter(message => message.type === "events")
    .flatMap(message => message.events);

  assert.equal(finished.steps, 1);
  assert.deepEqual(events.map(event => [event.type, event.step]), [["end", 1]]);
  assert.equal(events[0].conditional, true);
});
