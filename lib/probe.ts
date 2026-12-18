/**
 * pi-env-probe — cross-platform environment diagnostics
 *
 * Returns compact JSON with shell detection, PATH analysis, runtime
 * version probes, encoding detection, and non-ASCII path risk assessment.
 * Shell findings are scoped to the platform they apply on: see
 * shellRiskFindings() for which absence is a finding where.
 *
 * Every subprocess call is wrapped in try/catch. probe() never throws.
 */

import { execSync } from "node:child_process";
import fs from "node:fs";

export type ShellName = "bash" | "pwsh" | "cmd" | "zsh" | "fish" | null;

export interface ProbeResult {
  shell: ShellName;
  shell_available: boolean;
  bash_in_path: boolean;
  pwsh_in_path: boolean;
  path_separator: ";" | ":";
  node_version: string | null;
  bun_version: string | null;
  python_version: string | null;
  encoding: string;
  has_non_ascii_paths_in_cwd: boolean;
  risks: string[];
}

const EXEC_OPTS = { stdio: "pipe", encoding: "utf8", timeout: 5000 } as const;

/**
 * Safe fallback when an unexpected error escapes a sub-probe.
 */
function createEmptyResult(): ProbeResult {
  return {
    shell: null,
    shell_available: false,
    bash_in_path: false,
    pwsh_in_path: false,
    path_separator: process.platform === "win32" ? ";" : ":",
    node_version: null,
    bun_version: null,
    python_version: null,
    encoding: detectEncoding(),
    has_non_ascii_paths_in_cwd: false,
    risks: [],
  };
}

/**
 * Return stdout with leading and trailing whitespace removed, or null on failure or blank output.
 */
function probeVersion(command: string): string | null {
  try {
    const stdout = execSync(command, EXEC_OPTS);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Probe Python version — python3 first on POSIX, python on Windows.
 */
function probePythonVersion(): string | null {
  if (process.platform === "win32") {
    return probeVersion("python --version");
  }

  const python3 = probeVersion("python3 --version");
  if (python3 !== null) {
    return python3;
  }

  return probeVersion("python --version");
}

/**
 * Detect locale encoding from process environment.
 */
function detectEncoding(): string {
  return process.env.LC_CTYPE || process.env.LANG || "utf8";
}

const UTF8_LOCALE_RE = /utf-8|utf8/i;

/**
 * Report whether an explicitly set locale names a non-UTF-8 encoding.
 * Reads the same variables as detectEncoding(); `C` and `POSIX` name no encoding,
 * so they count as non-UTF-8, while an unset locale is not a finding and keeps the
 * documented "utf8" fallback clean.
 */
function hasNonUtf8Locale(): boolean {
  const locale = process.env.LC_CTYPE || process.env.LANG;
  if (locale === undefined) return false;
  return !UTF8_LOCALE_RE.test(locale);
}

/** Classify a Windows ComSpec value by its executable, not its directories. */
export function detectComSpecShell(comSpec: string): "cmd" | "pwsh" | null {
  const executable = comSpec.split(/[\\/]/).pop()?.toLowerCase().replace(/\.exe$/, "");
  if (executable === "cmd") return "cmd";
  if (executable === "powershell" || executable === "pwsh") return "pwsh";
  return null;
}

/**
 * Detect the current shell name.
 */
function detectShell(): ShellName {
  const shellEnv = process.env.SHELL;
  if (shellEnv) {
    const executable = shellEnv.split(/[\\/]/).pop()?.toLowerCase().replace(/\.exe$/, "");
    if (executable === "bash" || executable === "zsh" ||
        executable === "pwsh" || executable === "cmd" ||
        executable === "fish") {
      return executable;
    }
    return null;
  }

  if (process.platform === "win32") {
    const comSpec = process.env.ComSpec || process.env.COMSPEC;
    if (comSpec) {
      const shell = detectComSpecShell(comSpec);
      if (shell !== null) return shell;
    }
  }

  try {
    execSync("bash --version", EXEC_OPTS);
    return "bash";
  } catch {
    // not available
  }

  try {
    execSync("pwsh --version", EXEC_OPTS);
    return "pwsh";
  } catch {
    // not available
  }

  try {
    execSync("zsh --version", EXEC_OPTS);
    return "zsh";
  } catch {
    // not available
  }

  try {
    execSync("fish --version", EXEC_OPTS);
    return "fish";
  } catch {
    // not available
  }

  return null;
}

const NON_ASCII_RE = /[^\x00-\x7F]/;

/**
 * Scan direct children of CWD for non-ASCII names.
 * Never throws — on read failure, reports scanned: false so the caller
 * can surface the skipped check instead of claiming a clean scan.
 */
function scanCwdForNonAscii(): { scanned: boolean; hasNonAscii: boolean } {
  try {
    const entries = fs.readdirSync(process.cwd());
    return { scanned: true, hasNonAscii: entries.some((entry) => NON_ASCII_RE.test(entry)) };
  } catch {
    return { scanned: false, hasNonAscii: false };
  }
}

/**
 * Check if a binary is available in PATH.
 */
function binaryInPath(binary: string): boolean {
  try {
    const cmd = process.platform === "win32" ? "where" : "which";
    execSync(`${cmd} ${binary}`, EXEC_OPTS);
    return true;
  } catch {
    return false;
  }
}

/**
 * Return the shell risk codes that apply on `platform`.
 *
 * bash backs Pi's own tooling on every platform, so a missing bash is always a
 * finding. `pwsh` ships with Windows but is not part of a stock macOS or Linux
 * install, so `pwsh_not_in_path` is reported on `win32` only; elsewhere the
 * text report names PowerShell 7 as optional instead of reporting a finding.
 */
export function shellRiskFindings(
  platform: NodeJS.Platform,
  bashInPath: boolean,
  pwshInPath: boolean,
): string[] {
  const findings: string[] = [];

  if (!bashInPath) {
    findings.push("bash_not_in_path");
  }
  if (platform === "win32" && !pwshInPath) {
    findings.push("pwsh_not_in_path");
  }

  return findings;
}

/**
 * Run all probes and return the result object.
 */
export function probe(): ProbeResult {
  try {
    const shell = detectShell();
    const bashInPath = binaryInPath("bash");
    const pwshInPath = binaryInPath("pwsh");
    const shellAvailable =
      shell !== null || bashInPath || pwshInPath || binaryInPath("zsh") || binaryInPath("fish");
    const pathSeparator = process.platform === "win32" ? ";" : ":";

    const nodeVersion = probeVersion("node --version");
    const bunVersion = probeVersion("bun --version");
    const pythonVersion = probePythonVersion();
    const cwdScan = scanCwdForNonAscii();

    const risks: string[] = [];

    risks.push(...shellRiskFindings(process.platform, bashInPath, pwshInPath));

    if (nodeVersion === null) {
      risks.push("node_not_available");
    }
    if (bunVersion === null) {
      risks.push("bun_not_available");
    }
    if (pythonVersion === null) {
      risks.push("python_not_available");
    }

    if (cwdScan.hasNonAscii) {
      risks.push("non_ascii_paths_in_cwd");
    }
    if (!cwdScan.scanned) {
      risks.push("non_ascii_scan_unavailable");
    }

    if (hasNonUtf8Locale()) {
      risks.push("encoding_not_utf8");
    }

    return {
      shell,
      shell_available: shellAvailable,
      bash_in_path: bashInPath,
      pwsh_in_path: pwshInPath,
      path_separator: pathSeparator,
      node_version: nodeVersion,
      bun_version: bunVersion,
      python_version: pythonVersion,
      encoding: detectEncoding(),
      has_non_ascii_paths_in_cwd: cwdScan.hasNonAscii,
      risks,
    };
  } catch {
    return createEmptyResult();
  }
}
