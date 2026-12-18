import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const { probe } = await import("../lib/probe.ts");
const cliPath = fileURLToPath(new URL("../bin/env-probe.js", import.meta.url));

const timeoutHarnessPath = fileURLToPath(
  new URL("./helpers/probe-timeout-harness.mjs", import.meta.url),
);
const isolationHarnessPath = fileURLToPath(
  new URL("./helpers/probe-isolation-harness.mjs", import.meta.url),
);
const blankVersionHarnessPath = fileURLToPath(
  new URL("./helpers/probe-blank-version-harness.mjs", import.meta.url),
);
const fishFallbackHarnessPath = fileURLToPath(
  new URL("./helpers/probe-fish-fallback-harness.mjs", import.meta.url),
);
const neverThrowsHarnessPath = fileURLToPath(
  new URL("./helpers/probe-never-throws-harness.mjs", import.meta.url),
);

/**
 * Run probe() in a child process with PATH cleared and minimal env vars.
 */
function runProbeInSanitizedEnv() {
  const env = {
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    PATH: "",
  };
  const script = `import { probe } from "./lib/probe.ts"; console.log(JSON.stringify(probe()));`;
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", script],
    { cwd: repoRoot, env, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

/**
 * Create a temporary directory, chdir into it for `fn`, then restore CWD.
 */
function withTempCwd(fn) {
  const dir = mkdtempSync(join(tmpdir(), "pi-env-probe-"));
  const original = process.cwd();
  process.chdir(dir);
  try {
    return fn(dir);
  } finally {
    process.chdir(original);
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Temporarily override process.env keys, run `fn`, then restore prior values.
 */
function withEnv(overrides, fn) {
  const saved = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    const value = overrides[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  }
}

test("empty environment degrades shell and runtime fields", () => {
  const result = runProbeInSanitizedEnv();
  assert.equal(result.shell, null);
  assert.equal(result.shell_available, false);
  assert.equal(result.bash_in_path, false);
  assert.equal(result.pwsh_in_path, false);
  assert.equal(result.node_version, null);
  assert.equal(result.bun_version, null);
  assert.equal(result.python_version, null);
  assert.equal(result.encoding, "utf8");
  // No locale variable is set, so the documented fallback is not a finding.
  assert.ok(!result.risks.includes("encoding_not_utf8"));
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(result)));
});

for (const [shell, expected] of [
  ["/usr/bin/pwsh", "pwsh"],
  [String.raw`C:\Program Files\PowerShell\7\PWSH.EXE`, "pwsh"],
  [String.raw`C:\Windows\System32\cmd.exe`, "cmd"],
  ["/bin/bash", "bash"],
  ["/bin/zsh", "zsh"],
  ["/usr/bin/fish", "fish"],
  ["/opt/bash-tools/bin/fish", "fish"],
  ["/usr/bin/zsh-wrapper", null],
]) {
  test(`SHELL=${shell} reports ${expected}`, () => {
    withEnv({ SHELL: shell }, () => {
      assert.equal(probe().shell, expected);
    });
  });
}

test("SHELL pointing to fish reports shell_available true", () => {
  withEnv({ SHELL: "/usr/bin/fish" }, () => {
    const result = probe();
    assert.equal(result.shell, "fish");
    assert.equal(result.shell_available, true);
  });
});

test("fallback detection reaches fish and fish in PATH counts as available", () => {
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", fishFallbackHarnessPath],
    { cwd: repoRoot, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const { fallbackResult, fallbackCommands, availabilityResult } = JSON.parse(result.stdout);
  // fish is probed only after bash/pwsh/zsh --version all failed.
  assert.deepEqual(fallbackCommands.slice(0, 4), [
    "bash --version",
    "pwsh --version",
    "zsh --version",
    "fish --version",
  ]);
  assert.equal(fallbackResult.shell, "fish");
  assert.equal(fallbackResult.shell_available, true);
  // No shell detected, but fish in PATH still makes a shell available.
  assert.equal(availabilityResult.shell, null);
  assert.equal(availabilityResult.shell_available, true);
});

test("subprocess timeout returns null for version fields without crashing", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--experimental-test-module-mocks",
      "--experimental-strip-types",
      timeoutHarnessPath,
    ],
    { cwd: repoRoot, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const versions = JSON.parse(result.stdout);
  assert.equal(versions.node_version, null);
  assert.equal(versions.bun_version, null);
  assert.equal(versions.python_version, null);
});

test("one failed runtime probe does not block other runtime probes", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--experimental-test-module-mocks",
      "--experimental-strip-types",
      isolationHarnessPath,
    ],
    { cwd: repoRoot, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.node_version !== null, "node probe should still succeed");
  assert.equal(parsed.python_version, null, "python probe should fail gracefully");
  assert.ok(parsed.risks.includes("python_not_available"));
});

test("blank runtime output is unavailable and blank POSIX python3 falls back to python", () => {
  const child = spawnSync(
    process.execPath,
    ["--experimental-strip-types", blankVersionHarnessPath],
    { cwd: repoRoot, encoding: "utf8" },
  );
  assert.equal(child.status, 0, child.stderr || child.stdout);
  const { result, pythonCommands } = JSON.parse(child.stdout);
  assert.equal(result.node_version, null);
  assert.ok(result.risks.includes("node_not_available"));
  assert.equal(result.bun_version, "1.3.0");
  assert.ok(!result.risks.includes("bun_not_available"));
  assert.deepEqual(pythonCommands, ["python3 --version", "python --version"]);
  assert.equal(result.python_version, "Python 3.12.0");
  assert.ok(!result.risks.includes("python_not_available"));
});

test("probe never throws when subprocess and filesystem probes all fail", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--experimental-test-module-mocks",
      "--experimental-strip-types",
      neverThrowsHarnessPath,
    ],
    { cwd: repoRoot, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.threw, false);
  // The unreadable CWD must be visible as a finding, not as a clean scan.
  assert.ok(parsed.result.risks.includes("non_ascii_scan_unavailable"));
  assert.ok(!parsed.result.risks.includes("non_ascii_paths_in_cwd"));
  assert.equal(parsed.result.has_non_ascii_paths_in_cwd, false);
  // Text mode renders the notice instead of claiming the path check passed.
  assert.ok(parsed.text.includes("Finding: non_ascii_scan_unavailable"));
  assert.ok(!parsed.text.includes("No risks were found in the checks performed"));
});

test("encoding prefers LC_CTYPE over LANG", () => {
  withEnv({ LC_CTYPE: "en_US.UTF-8", LANG: "C" }, () => {
    assert.equal(probe().encoding, "en_US.UTF-8");
  });
});

test("encoding falls back to LANG when LC_CTYPE is unset", () => {
  withEnv({ LC_CTYPE: undefined, LANG: "ja_JP.UTF-8" }, () => {
    assert.equal(probe().encoding, "ja_JP.UTF-8");
  });
});

test("encoding falls back to utf8 when LC_CTYPE and LANG are unset", () => {
  withEnv({ LC_CTYPE: undefined, LANG: undefined }, () => {
    assert.equal(probe().encoding, "utf8");
  });
});

for (const [localeEnv, encoding] of [
  [{ LC_CTYPE: undefined, LANG: "C" }, "C"],
  [{ LC_CTYPE: undefined, LANG: "POSIX" }, "POSIX"],
  [{ LC_CTYPE: "en_US.ISO-8859-1", LANG: undefined }, "en_US.ISO-8859-1"],
  [{ LC_CTYPE: undefined, LANG: "ja_JP.cp932" }, "ja_JP.cp932"],
]) {
  test(`encoding_not_utf8 is reported for ${encoding}`, () => {
    withEnv(localeEnv, () => {
      const result = probe();
      // The encoding field keeps its documented value; only the finding is new.
      assert.equal(result.encoding, encoding);
      assert.ok(result.risks.includes("encoding_not_utf8"));
    });
  });
}

for (const localeEnv of [
  { LC_CTYPE: "en_US.UTF-8", LANG: "C" },
  { LC_CTYPE: undefined, LANG: "ja_JP.utf8" },
  { LC_CTYPE: undefined, LANG: undefined },
]) {
  test(`no encoding finding for ${JSON.stringify(localeEnv)}`, () => {
    withEnv(localeEnv, () => {
      assert.ok(!probe().risks.includes("encoding_not_utf8"));
    });
  });
}

test("encoding finding is reported after path findings", () => {
  withTempCwd((dir) => {
    writeFileSync(join(dir, "テスト.txt"), "hello");
    withEnv({ LC_CTYPE: "C", LANG: undefined }, () => {
      const result = probe();
      assert.ok(result.risks.includes("non_ascii_paths_in_cwd"));
      assert.equal(result.risks.at(-1), "encoding_not_utf8");
    });
  });
});

test("empty environment includes all applicable risk strings", () => {
  const result = runProbeInSanitizedEnv();
  assert.ok(Array.isArray(result.risks));
  assert.ok(result.risks.includes("bash_not_in_path"));
  assert.ok(result.risks.includes("node_not_available"));
  assert.ok(result.risks.includes("bun_not_available"));
  assert.ok(result.risks.includes("python_not_available"));
  // pwsh is platform-optional: only a Windows host reports its absence.
  assert.equal(result.risks.includes("pwsh_not_in_path"), process.platform === "win32");
});

test("non-ASCII path detection in non-ASCII CWD", () => {
  withTempCwd((dir) => {
    writeFileSync(join(dir, "テスト.txt"), "hello");
    const result = probe();
    assert.equal(result.has_non_ascii_paths_in_cwd, true);
    assert.ok(result.risks.includes("non_ascii_paths_in_cwd"));
    assert.ok(!result.risks.includes("non_ascii_scan_unavailable"));
  });
});

test("probe works when CWD is readable but empty", () => {
  withTempCwd(() => {
    const result = probe();
    assert.equal(result.has_non_ascii_paths_in_cwd, false);
    assert.ok(!result.risks.includes("non_ascii_scan_unavailable"));
    assert.ok(Array.isArray(result.risks));
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(result)));
  });
});

test("risks is always an array", () => {
  const scenarios = [
    () => probe(),
    () => runProbeInSanitizedEnv(),
  ];
  for (const run of scenarios) {
    const result = run();
    assert.ok(Array.isArray(result.risks), "risks must be an array");
    for (const risk of result.risks) {
      assert.equal(typeof risk, "string");
    }
  }
});

test("CLI output is always valid JSON", () => {
  const result = spawnSync(process.execPath, [cliPath], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.ok(Array.isArray(parsed.risks));
  assert.ok("encoding" in parsed);
});
