import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const registerExtension = (await import("../extensions/index.ts")).default;
const { probe } = await import("../lib/probe.ts");
const { formatJson, formatText } = await import("../lib/format.ts");

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const commandHarnessPath = fileURLToPath(new URL("./helpers/extension-command-harness.mjs", import.meta.url));
const probeCountRegisterUrl = pathToFileURL(
  fileURLToPath(new URL("./helpers/probe-count-register.mjs", import.meta.url)),
).href;
const USAGE = "Usage: env-probe [--format json|text]";

function createMockAPI() {
  /** @type {Map<string, Array<(event: unknown, ctx: unknown) => unknown>>} */
  const handlers = new Map();
  /** @type {Array<{ name: string, handler: Function }>} */
  const commands = [];

  const api = {
    on(event, handler) {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
    },
    registerCommand(name, spec) {
      commands.push({ name, ...spec });
    },
  };

  async function emit(eventName, event, ctx) {
    for (const handler of handlers.get(eventName) ?? []) {
      await handler(event, ctx);
    }
  }

  return { api, handlers, emit, commands };
}

function createMockUI() {
  /** @type {Array<{ message: string, type?: string }>} */
  const notifications = [];

  const ui = {
    notify(message, type) {
      notifications.push({ message, type });
    },
  };

  return { ui, notifications };
}

function createMockContext({ ui, hasUI = true }) {
  return { ui, hasUI };
}

/**
 * Run the registered `/env-probe` handler and capture console.log, stderr plus notifications.
 */
async function runCommand(args, { hasUI = true } = {}) {
  const { api, commands } = createMockAPI();
  registerExtension(api);
  const command = commands.find((c) => c.name === "env-probe");
  assert.ok(command);

  const { ui, notifications } = createMockUI();
  const logs = [];
  const stderr = [];
  const originalLog = console.log;
  const originalStderrWrite = process.stderr.write;
  console.log = (...values) => logs.push(values.join(" "));
  process.stderr.write = (...values) => {
    stderr.push(values.map((value) => String(value)).join(""));
    return true;
  };

  try {
    await command.handler(args, createMockContext({ ui, hasUI }));
  } finally {
    console.log = originalLog;
    process.stderr.write = originalStderrWrite;
  }

  return { logs, notifications, stderr };
}

test("env-probe command skips UI notify when hasUI is false", async () => {
  const { api, commands } = createMockAPI();
  registerExtension(api);

  const { ui, notifications } = createMockUI();
  const ctx = createMockContext({ ui, hasUI: false });

  const command = commands.find((c) => c.name === "env-probe");
  assert.ok(command);

  const logs = [];
  const originalLog = console.log;
  console.log = (...args) => logs.push(args.join(" "));

  try {
    await command.handler("", ctx);
  } finally {
    console.log = originalLog;
  }

  assert.equal(notifications.length, 0);
  assert.match(logs[0] ?? "", /"shell"/);
});

test("env-probe command notifies when hasUI is true", async () => {
  const { api, commands } = createMockAPI();
  registerExtension(api);

  const { ui, notifications } = createMockUI();
  const ctx = createMockContext({ ui, hasUI: true });

  const command = commands.find((c) => c.name === "env-probe");
  assert.ok(command);

  const originalLog = console.log;
  console.log = () => {};

  try {
    await command.handler("", ctx);
  } finally {
    console.log = originalLog;
  }

  assert.deepEqual(notifications, [
    { message: "env-probe results collected", type: "info" },
  ]);
});

test("env-probe command prints formatJson output for the default and json argument forms", async () => {
  const expected = formatJson(probe());

  for (const args of ["", "--format json", "--format=json"]) {
    const { logs, notifications } = await runCommand(args);

    assert.equal(logs.length, 1, `args ${JSON.stringify(args)} must print one document`);
    assert.equal(`${logs[0]}\n`, expected, `args ${JSON.stringify(args)} must print formatJson output`);
    assert.deepEqual(notifications, [
      { message: "env-probe results collected", type: "info" },
    ]);
  }
});

test("env-probe command prints formatText output for the text argument forms", async () => {
  // The command prints formatText verbatim, so a truncation notice can never be dropped.
  const expected = formatText(probe());

  for (const args of ["--format text", "--format=text"]) {
    const { logs, notifications } = await runCommand(args);

    assert.equal(logs.length, 1, `args ${JSON.stringify(args)} must print one summary`);
    assert.equal(`${logs[0]}\n`, expected, `args ${JSON.stringify(args)} must print formatText output`);
    assert.match(logs[0], /^Shell: /m);
    assert.match(logs[0], /^Node\.js: /m);
    assert.throws(() => JSON.parse(logs[0]), /JSON|Unexpected/);
    assert.deepEqual(notifications, [
      { message: "env-probe text summary collected", type: "info" },
    ]);
  }
});

test("env-probe command reports usage as an error and prints no diagnostics for bad arguments", async () => {
  for (const args of ["--format xml", "--format=xml", "--format", "--format=", "--nope", "unexpected"]) {
    const { logs, notifications, stderr } = await runCommand(args);

    assert.deepEqual(logs, [], `args ${JSON.stringify(args)} must print no diagnostic output`);
    assert.deepEqual(stderr, [], `args ${JSON.stringify(args)} must not write to stderr when a UI is present`);
    assert.deepEqual(notifications, [
      { message: USAGE, type: "error" },
    ]);
  }
});

test("env-probe command reports usage on stderr without notifying when hasUI is false", async () => {
  for (const args of ["--format yaml", "--format xml", "--format=xml", "--format", "--format=", "--nope", "unexpected"]) {
    const { logs, notifications, stderr } = await runCommand(args, { hasUI: false });

    assert.deepEqual(logs, [], `args ${JSON.stringify(args)} must print no diagnostic output`);
    assert.deepEqual(notifications, [], `args ${JSON.stringify(args)} must not notify`);
    assert.deepEqual(stderr, [`${USAGE}\n`], `args ${JSON.stringify(args)} must write usage to stderr`);
  }
});

test("env-probe command writes nothing to stderr on a headless success run", async () => {
  const { logs, stderr } = await runCommand("", { hasUI: false });

  assert.deepEqual(stderr, [], "a headless success run must not write to stderr");
  assert.match(logs[0] ?? "", /"shell"/);
});

test("env-probe command probes once per invocation and never for usage errors", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-env-probe-command-count-"));
  const cases = [
    ["default", [], 1],
    ["json", ["--format", "json"], 1],
    ["equals-json", ["--format=json"], 1],
    ["text", ["--format", "text"], 1],
    ["equals-text", ["--format=text"], 1],
    ["unknown-flag", ["--nope"], 0],
    ["bad-format", ["--format", "xml"], 0],
    ["bad-format-value", ["--format", "yaml"], 0],
  ];

  try {
    for (const [name, args, expectedCalls] of cases) {
      const countFile = join(dir, `${name}.txt`);
      // The stderr assertions below read what the command wrote, so keep Node's
      // own runtime warnings out of the child's stderr.
      const res = spawnSync(
        process.execPath,
        ["--no-warnings", "--import", probeCountRegisterUrl, commandHarnessPath, ...args],
        {
          cwd: repoRoot,
          encoding: "utf8",
          env: { ...process.env, PI_ENV_PROBE_COUNT_OUT: countFile },
        },
      );

      assert.equal(res.status, 0, res.stderr || res.stdout);
      assert.equal(
        Number(readFileSync(countFile, "utf8").trim()),
        expectedCalls,
        `expected ${expectedCalls} probe() call(s) for ${name}`,
      );
      if (expectedCalls === 0) {
        assert.equal(res.stdout, "", `${name} must print no diagnostic output`);
        assert.equal(res.stderr, `${USAGE}\n`, `${name} must report usage on stderr when headless`);
      } else if (name.includes("text")) {
        assert.match(res.stdout, /^Shell: /m);
        assert.equal(res.stderr, "", `${name} must write nothing to stderr`);
      } else {
        assert.match(res.stdout, /^\{\n/m);
        assert.equal(res.stderr, "", `${name} must write nothing to stderr`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("session_shutdown handler is registered", async () => {
  const { api, handlers, emit } = createMockAPI();
  registerExtension(api);

  assert.ok(handlers.has("session_shutdown"));
  await assert.doesNotReject(async () => {
    await emit("session_shutdown", { type: "session_shutdown" }, {});
  });
});
