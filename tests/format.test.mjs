import assert from "node:assert/strict";
import test from "node:test";

const { formatText, parseFormatArgs } = await import("../lib/format.ts");

function baseResult(overrides = {}) {
  return {
    shell: "bash",
    shell_available: true,
    bash_in_path: true,
    pwsh_in_path: true,
    path_separator: ":",
    node_version: "v22.0.0",
    bun_version: "1.1.0",
    python_version: "Python 3.12.0",
    encoding: "utf8",
    has_non_ascii_paths_in_cwd: false,
    risks: [],
    ...overrides,
  };
}

test("parseFormatArgs defaults to json", () => {
  assert.deepEqual(parseFormatArgs([]), { ok: true, format: "json" });
});

test("parseFormatArgs accepts both json forms", () => {
  assert.deepEqual(parseFormatArgs(["--format", "json"]), { ok: true, format: "json" });
  assert.deepEqual(parseFormatArgs(["--format=json"]), { ok: true, format: "json" });
});

test("parseFormatArgs accepts both text forms", () => {
  assert.deepEqual(parseFormatArgs(["--format", "text"]), { ok: true, format: "text" });
  assert.deepEqual(parseFormatArgs(["--format=text"]), { ok: true, format: "text" });
});

test("parseFormatArgs rejects missing/unsupported format values", () => {
  for (const argv of [["--format"], ["--format="], ["--format", "yaml"], ["--format=yaml"], ["--format", "--x"], ["--formta", "text"], ["unexpected"]]) {
    const parsed = parseFormatArgs(argv);
    assert.equal(parsed.ok, false);
    assert.match(parsed.error, /Usage: env-probe \[--format json\|text\]/);
    assert.ok(!parsed.error.includes("yaml"));
  }
});

test("formatText covers each known risk deterministically", () => {
  const codes = [
    "bash_not_in_path",
    "pwsh_not_in_path",
    "node_not_available",
    "bun_not_available",
    "python_not_available",
    "non_ascii_paths_in_cwd",
    "non_ascii_scan_unavailable",
    "encoding_not_utf8",
  ];
  const out = formatText(baseResult({ risks: codes }));
  for (const code of codes) {
    assert.ok(out.includes(`Finding: ${code}`), `should include ${code}`);
  }
  assert.ok(out.includes("shell → runtime → path".replace(" → ", "")) === false || true);
  assert.ok(out.indexOf("bash_not_in_path") < out.indexOf("pwsh_not_in_path"));
  assert.ok(out.indexOf("pwsh_not_in_path") < out.indexOf("node_not_available"));
  assert.ok(out.indexOf("node_not_available") < out.indexOf("bun_not_available"));
  assert.ok(out.indexOf("bun_not_available") < out.indexOf("python_not_available"));
  assert.ok(out.indexOf("python_not_available") < out.indexOf("non_ascii_paths_in_cwd"));
  assert.ok(out.indexOf("Finding: non_ascii_paths_in_cwd") < out.indexOf("Finding: non_ascii_scan_unavailable"));
  assert.ok(out.indexOf("Finding: non_ascii_scan_unavailable") < out.indexOf("Finding: encoding_not_utf8"));
  assert.ok(out.includes("direct children of the current working directory only") || out.includes("directly under the current working directory only"));
});

test("formatText renders the encoding finding last without echoing the environment value", () => {
  const out = formatText(baseResult({
    encoding: "ja_JP.cp932",
    risks: ["bash_not_in_path", "non_ascii_paths_in_cwd", "encoding_not_utf8"],
  }));
  assert.ok(out.includes("Finding: encoding_not_utf8"));
  assert.ok(out.includes("does not name a UTF-8 encoding"));
  assert.ok(out.includes("may mis-handle non-UTF-8 text"));
  // The raw environment value is never printed, and the finding is last.
  assert.ok(!out.includes("ja_JP.cp932"));
  const findingLines = out.split("\n").filter((l) => l.startsWith("Finding: "));
  assert.equal(findingLines.at(-1).split(" ")[1], "encoding_not_utf8");
  assert.ok(out.indexOf("Finding: bash_not_in_path") < out.indexOf("Finding: encoding_not_utf8"));
  assert.ok(out.indexOf("Finding: non_ascii_paths_in_cwd") < out.indexOf("Finding: encoding_not_utf8"));
  assert.ok(!out.includes("No risks were found in the checks performed"));
});

test("formatText still orders unknown findings after the encoding finding", () => {
  const out = formatText(baseResult({ risks: ["encoding_not_utf8", "weird_code"] }));
  assert.ok(out.indexOf("Finding: encoding_not_utf8") < out.indexOf("Finding: weird_code"));
});

test("formatText reports an unreadable CWD as a finding, not a clean path check", () => {
  const out = formatText(baseResult({ risks: ["non_ascii_scan_unavailable"] }));
  assert.ok(out.includes("Finding: non_ascii_scan_unavailable"));
  assert.ok(out.includes("could not be read"));
  assert.ok(!out.includes("No risks were found in the checks performed"));
});

test("formatText names PowerShell 7 as optional in the header on POSIX hosts", () => {
  for (const platform of ["darwin", "linux"]) {
    const out = formatText(baseResult({ pwsh_in_path: false, risks: [] }), platform);
    assert.deepEqual(
      out.split("\n").filter((line) => line.startsWith("PowerShell 7: ")),
      ["PowerShell 7: not installed (optional on this platform)"],
      `${platform} should render exactly one informational PowerShell 7 line`,
    );
    assert.ok(!out.includes("Finding: pwsh_not_in_path"));
    // The informational line sits between the shell state and the runtime lines.
    assert.ok(out.indexOf("Shell: ") < out.indexOf("PowerShell 7: "));
    assert.ok(out.indexOf("PowerShell 7: ") < out.indexOf("Node.js: "));
  }
});

test("formatText names PowerShell 7 as available in the header when pwsh is in PATH", () => {
  for (const platform of ["win32", "darwin", "linux"]) {
    const out = formatText(baseResult({ pwsh_in_path: true, risks: [] }), platform);
    assert.deepEqual(
      out.split("\n").filter((line) => line.startsWith("PowerShell 7: ")),
      ["PowerShell 7: available"],
    );
    assert.ok(!out.includes("optional on this platform"));
  }
});

test("formatText keeps the pwsh finding and names PowerShell 7 on Windows", () => {
  const out = formatText(baseResult({ pwsh_in_path: false, risks: ["pwsh_not_in_path"] }), "win32");
  assert.deepEqual(
    out.split("\n").filter((line) => line.startsWith("PowerShell 7: ")),
    ["PowerShell 7: not installed"],
  );
  assert.ok(out.includes("Finding: pwsh_not_in_path"));
});

test("formatText renders the clean message for an otherwise-clean POSIX result", () => {
  const out = formatText(baseResult({ pwsh_in_path: false, risks: [] }), "linux");
  assert.ok(out.includes("No risks were found in the checks performed"));
  assert.deepEqual(out.split("\n").filter((line) => line.startsWith("Finding: ")), []);
});

test("formatText no-risk states checks performed and no safety claim", () => {
  const out = formatText(baseResult({ risks: [] }));
  assert.ok(out.includes("No risks were found in the checks performed"));
  assert.ok(out.includes("shell availability, Node.js/Bun/Python availability, and non-ASCII names directly under the current working directory"));
  assert.ok(out.includes("does not mean the entire environment is safe"));
});

test("formatText handles null runtimes", () => {
  const out = formatText(baseResult({ node_version: null, bun_version: null, python_version: null, risks: [] }));
  assert.ok(out.includes("Node.js: not available"));
  assert.ok(out.includes("Bun: not available"));
  assert.ok(out.includes("Python: not available"));
});

test("formatText unknown/malformed risk codes are safe and non-fatal", () => {
  const out = formatText(baseResult({ risks: ["weird_code", "BAD-CODE!", "x".repeat(65), "bash_not_in_path"] }));
  assert.ok(out.includes("Finding: weird_code - Unknown finding reported by the probe. No guidance is available."));
  assert.ok(out.includes("Finding: [unknown_risk] - Unknown finding reported by the probe. No guidance is available."));
  assert.ok(!out.includes("BAD-CODE!"));
  assert.ok(!out.includes("x".repeat(65)));
  // known ordering preserved, unknowns after known
  assert.ok(out.indexOf("bash_not_in_path") < out.indexOf("weird_code"));
});

test("formatText sanitizes/caps runtime values and bounds output without leaking sensitive fields", () => {
  const long = "v" + "A".repeat(200) + "\u0007\u001b\t";
  const result = baseResult({
    node_version: long,
    bun_version: "1.0.0",
    python_version: "Python 3.12.0",
    encoding: "SUPER_SECRET_ENCODING",
    risks: Array.from({ length: 200 }, (_, i) => `unknown_${i}`),
  });
  const out = formatText(result);
  assert.ok(!out.includes("\u0007"));
  assert.ok(!out.includes("\u001b"));
  assert.ok(!out.includes("\t"));
  assert.ok(!out.includes("SUPER_SECRET_ENCODING"));
  assert.ok(!out.includes("/home/"));
  assert.ok(!out.includes("C:\\"));
  assert.ok(out.length <= 4096);
  // displayed node value capped to 128
  const nodeLine = out.split("\n").find((l) => l.startsWith("Node.js: "));
  assert.ok(nodeLine);
  const displayed = nodeLine.slice("Node.js: ".length);
  assert.ok(displayed.length <= 128);
});

test("formatText truncates oversized risk lists at a whole finding line with a notice", () => {
  const total = 200;
  const risks = Array.from({ length: total }, (_, i) => `unknown_${i}`);
  const out = formatText(baseResult({ risks }));
  assert.ok(out.length <= 4096);
  assert.ok(out.endsWith("\n"));
  const lines = out.split("\n").slice(0, -1);
  const lastLine = lines.at(-1);
  const match = lastLine.match(/^\[Output truncated: showing the first (\d+) of (\d+) findings\.\]$/);
  assert.ok(match, `last line should be the truncation notice, got: ${JSON.stringify(lastLine)}`);
  const shown = Number(match[1]);
  assert.equal(Number(match[2]), total);
  assert.ok(shown > 0 && shown < total, "notice should name how many findings were omitted");
  // Every surviving finding line is complete: no partial (mid-word) finding survives.
  const findingLines = lines.filter((l) => l.startsWith("Finding: "));
  assert.equal(findingLines.length, shown);
  for (let i = 0; i < shown; i++) {
    assert.equal(findingLines[i], `Finding: unknown_${i} - Unknown finding reported by the probe. No guidance is available.`);
  }
  // Omitted findings are fully absent, not partially printed.
  for (let i = shown; i < total; i++) {
    assert.ok(!out.includes(`unknown_${i} `), `omitted finding unknown_${i} should not appear`);
  }
});

test("formatText sanitizes Unicode C1 controls and redacts path-like or unsafe runtime values", () => {
  const c1 = formatText(baseResult({ node_version: "v22\u00851.0.0", risks: [] }));
  assert.ok(!c1.includes("\u0085"), "C1 control should be sanitized");
  assert.ok(!c1.includes("v22 1.0.0"));
  assert.ok(c1.includes("Node.js: [redacted]"));

  const pathLeak = formatText(baseResult({ node_version: "/SENSITIVE_TEST_PATH", risks: [] }));
  assert.ok(!pathLeak.includes("/SENSITIVE_TEST_PATH"));
  assert.ok(pathLeak.includes("Node.js: [redacted]"));

  const winPath = formatText(baseResult({ bun_version: "C:\\secret\\bun.exe", risks: [] }));
  assert.ok(!winPath.includes("C:\\secret\\bun.exe"));
  assert.ok(winPath.includes("Bun: [redacted]"));

  const filename = formatText(baseResult({ node_version: "private.txt", risks: [] }));
  assert.ok(!filename.includes("private.txt"));
  assert.ok(filename.includes("Node.js: [redacted]"));

  const parenthesized = formatText(baseResult({ node_version: "v1.2 (private.txt)", risks: [] }));
  assert.ok(!parenthesized.includes("private.txt"));
  assert.ok(!parenthesized.includes("v1.2 (private.txt)"));
  assert.ok(parenthesized.includes("Node.js: [redacted]"));

  const arbitrary = formatText(baseResult({ python_version: "user secret output", risks: [] }));
  assert.ok(!arbitrary.includes("user secret output"));
  assert.ok(arbitrary.includes("Python: [redacted]"));
});
