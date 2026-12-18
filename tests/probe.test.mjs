import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const { probe, shellRiskFindings } = await import("../lib/probe.ts");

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

test("probe returns required fields", () => {
  const result = probe();
  assert.ok("shell" in result);
  assert.ok("shell_available" in result);
  assert.ok("bash_in_path" in result);
  assert.ok("pwsh_in_path" in result);
  assert.ok("has_non_ascii_paths_in_cwd" in result);
  assert.ok("path_separator" in result);
  assert.ok("node_version" in result);
  assert.ok("bun_version" in result);
  assert.ok("python_version" in result);
  assert.ok("encoding" in result);
  assert.ok("risks" in result);
});

test("probe never throws", () => {
  assert.doesNotThrow(() => probe());
});

test("path_separator matches platform", () => {
  const result = probe();
  const expected = process.platform === "win32" ? ";" : ":";
  assert.equal(result.path_separator, expected);
});

test("shell_available is boolean", () => {
  assert.equal(typeof probe().shell_available, "boolean");
});

test("bash_in_path and pwsh_in_path are booleans", () => {
  const result = probe();
  assert.equal(typeof result.bash_in_path, "boolean");
  assert.equal(typeof result.pwsh_in_path, "boolean");
});

test("has_non_ascii_paths_in_cwd is a boolean", () => {
  const result = probe();
  assert.equal(typeof result.has_non_ascii_paths_in_cwd, "boolean");
});

test("runtime version fields are string or null", () => {
  const result = probe();
  for (const field of ["node_version", "bun_version", "python_version"]) {
    const value = result[field];
    assert.ok(value === null || typeof value === "string");
  }
});

test("encoding is a non-empty string from process.env", () => {
  const result = probe();
  assert.equal(typeof result.encoding, "string");
  assert.ok(result.encoding.length > 0);
  const expected =
    process.env.LC_CTYPE || process.env.LANG || "utf8";
  assert.equal(result.encoding, expected);
});

test("risks is an array of strings", () => {
  const result = probe();
  assert.ok(Array.isArray(result.risks));
  for (const risk of result.risks) {
    assert.equal(typeof risk, "string");
  }
});

test("risks includes shell_not_in_path flags when shells are missing", () => {
  const result = probe();
  if (!result.bash_in_path) {
    assert.ok(result.risks.includes("bash_not_in_path"),
      "risks should include bash_not_in_path when bash_in_path is false");
  }
  if (process.platform === "win32" && !result.pwsh_in_path) {
    assert.ok(result.risks.includes("pwsh_not_in_path"),
      "risks should include pwsh_not_in_path when pwsh_in_path is false on Windows");
  }
  if (process.platform !== "win32") {
    assert.ok(!result.risks.includes("pwsh_not_in_path"),
      "pwsh is platform-optional, so its absence is not a finding off Windows");
  }
});

test("shellRiskFindings reports both codes on win32 when both shells are absent", () => {
  assert.deepEqual(shellRiskFindings("win32", false, false), [
    "bash_not_in_path",
    "pwsh_not_in_path",
  ]);
});

test("shellRiskFindings reports only the bash code on win32 when PowerShell is present", () => {
  assert.deepEqual(shellRiskFindings("win32", false, true), ["bash_not_in_path"]);
  assert.deepEqual(shellRiskFindings("win32", true, false), ["pwsh_not_in_path"]);
  assert.deepEqual(shellRiskFindings("win32", true, true), []);
});

for (const platform of ["darwin", "linux"]) {
  test(`shellRiskFindings keeps the bash code and drops the pwsh code on ${platform}`, () => {
    assert.deepEqual(shellRiskFindings(platform, false, false), ["bash_not_in_path"]);
    assert.deepEqual(shellRiskFindings(platform, true, false), []);
  });

  test(`shellRiskFindings reports neither code on ${platform} with PowerShell 7 present`, () => {
    assert.deepEqual(shellRiskFindings(platform, true, true), []);
    assert.deepEqual(shellRiskFindings(platform, false, true), ["bash_not_in_path"]);
  });
}

test("probe reports the shell codes shellRiskFindings returns for this platform", () => {
  const result = probe();
  const expected = shellRiskFindings(process.platform, result.bash_in_path, result.pwsh_in_path);
  assert.deepEqual(result.risks.filter((r) => r.endsWith("_not_in_path")), expected);
});

test("risks includes availability flags for missing runtimes", () => {
  const result = probe();
  if (result.node_version === null) {
    assert.ok(result.risks.includes("node_not_available"));
  }
  if (result.bun_version === null) {
    assert.ok(result.risks.includes("bun_not_available"));
  }
  if (result.python_version === null) {
    assert.ok(result.risks.includes("python_not_available"));
  }
});

test("risks includes non_ascii_paths_in_cwd when non-ASCII paths found", () => {
  const result = probe();
  if (result.has_non_ascii_paths_in_cwd) {
    assert.ok(result.risks.includes("non_ascii_paths_in_cwd"),
      "risks should include non_ascii_paths_in_cwd when has_non_ascii_paths_in_cwd is true");
  }
});

test("risk ordering: shell risks before runtime risks before path risks", () => {
  const originalCwd = process.cwd();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "probe-ordering-test-"));
  fs.writeFileSync(path.join(tmpDir, "テスト.txt"), "");
  process.chdir(tmpDir);
  try {
    const result = probe();
    const riskOrder = result.risks;
    const shellRisks = ["bash_not_in_path", "pwsh_not_in_path"];
    const runtimeRisks = ["node_not_available", "bun_not_available", "python_not_available"];
    const pathRisks = ["non_ascii_paths_in_cwd"];

    let lastShellIdx = -1;
    let firstRuntimeIdx = riskOrder.length;
    let lastRuntimeIdx = -1;
    let firstPathIdx = riskOrder.length;

    for (let i = 0; i < riskOrder.length; i++) {
      const risk = riskOrder[i];
      if (shellRisks.includes(risk)) lastShellIdx = i;
      if (runtimeRisks.includes(risk)) {
        firstRuntimeIdx = Math.min(firstRuntimeIdx, i);
        lastRuntimeIdx = Math.max(lastRuntimeIdx, i);
      }
      if (pathRisks.includes(risk)) firstPathIdx = Math.min(firstPathIdx, i);
    }

    assert.ok(lastShellIdx < firstRuntimeIdx,
      `Shell risks (last at ${lastShellIdx}) should come before runtime risks (first at ${firstRuntimeIdx})`);
    assert.ok(lastRuntimeIdx < firstPathIdx,
      `Runtime risks (last at ${lastRuntimeIdx}) should come before path risks (first at ${firstPathIdx})`);
  } finally {
    process.chdir(originalCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("shell is a known enum value when present", () => {
  const result = probe();
  const validShells = ["bash", "pwsh", "cmd", "zsh", "fish", null];
  assert.ok(validShells.includes(result.shell));
});

test("node_version is populated when node is available", () => {
  const result = probe();
  assert.ok(result.node_version !== null);
  assert.match(result.node_version, /^v\d+/);
});

test("risks includes encoding_not_utf8 for a non-UTF-8 locale", () => {
  const locales = [
    { LC_CTYPE: undefined, LANG: "C" },
    { LC_CTYPE: undefined, LANG: "POSIX" },
    { LC_CTYPE: "en_US.ISO-8859-1", LANG: undefined },
    { LC_CTYPE: "ja_JP.cp932", LANG: "ja_JP.UTF-8" },
  ];
  for (const env of locales) {
    withEnv(env, () => {
      const result = probe();
      assert.ok(result.risks.includes("encoding_not_utf8"),
        `risks should include encoding_not_utf8 for ${JSON.stringify(env)}`);
      // The reported encoding value is unchanged by the new finding.
      assert.equal(result.encoding, env.LC_CTYPE ?? env.LANG);
    });
  }
});

test("risks omits encoding_not_utf8 for a UTF-8 or unset locale", () => {
  const locales = [
    { LC_CTYPE: "en_US.UTF-8", LANG: "C" },
    { LC_CTYPE: undefined, LANG: "ja_JP.utf8" },
    { LC_CTYPE: undefined, LANG: undefined },
  ];
  for (const env of locales) {
    withEnv(env, () => {
      const result = probe();
      assert.ok(!result.risks.includes("encoding_not_utf8"),
        `risks should not include encoding_not_utf8 for ${JSON.stringify(env)}`);
    });
  }
});

test("encoding keeps its documented utf8 fallback with no locale set", () => {
  withEnv({ LC_CTYPE: undefined, LANG: undefined }, () => {
    const result = probe();
    assert.equal(result.encoding, "utf8");
    assert.ok(!result.risks.includes("encoding_not_utf8"));
  });
});

test("risk ordering: encoding risk comes after shell, runtime and path risks", () => {
  const originalCwd = process.cwd();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "probe-encoding-ordering-test-"));
  fs.writeFileSync(path.join(tmpDir, "テスト.txt"), "");
  process.chdir(tmpDir);
  try {
    withEnv({ LC_CTYPE: "en_US.ISO-8859-1", LANG: undefined }, () => {
      const riskOrder = probe().risks;
      const encodingIdx = riskOrder.indexOf("encoding_not_utf8");
      assert.ok(encodingIdx !== -1, "encoding_not_utf8 should be reported");
      const earlierRisks = [
        "bash_not_in_path",
        "pwsh_not_in_path",
        "node_not_available",
        "bun_not_available",
        "python_not_available",
        "non_ascii_paths_in_cwd",
        "non_ascii_scan_unavailable",
      ];
      for (const risk of earlierRisks) {
        const idx = riskOrder.indexOf(risk);
        assert.ok(idx === -1 || idx < encodingIdx,
          `${risk} (at ${idx}) should come before encoding_not_utf8 (at ${encodingIdx})`);
      }
      assert.equal(riskOrder.at(-1), "encoding_not_utf8");
    });
  } finally {
    process.chdir(originalCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
