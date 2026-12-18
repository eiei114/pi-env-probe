import type { ProbeResult } from "./probe.ts";

const KNOWN_RISKS = new Set([
  "bash_not_in_path",
  "pwsh_not_in_path",
  "node_not_available",
  "bun_not_available",
  "python_not_available",
  "non_ascii_paths_in_cwd",
  "non_ascii_scan_unavailable",
  "encoding_not_utf8",
]);

const SHELL_RISKS = ["bash_not_in_path", "pwsh_not_in_path"] as const;
const RUNTIME_RISKS = ["node_not_available", "bun_not_available", "python_not_available"] as const;
const PATH_RISKS = ["non_ascii_paths_in_cwd", "non_ascii_scan_unavailable"] as const;
const ENCODING_RISKS = ["encoding_not_utf8"] as const;
const UNKNOWN_PLACEHOLDER = "[unknown_risk]";
const MAX_VALUE = 128;
const MAX_OUTPUT = 4096;
const PATH_LIKE_RE = /(^[A-Za-z]:[\\/]|[\\/])/;
// Allow only safe numeric version values: optional "Python " or "v" prefix + dot-separated digits.
const SAFE_VERSION_RE = /^(?:Python\s+)?v?\d+(?:\.\d+)*$/;

function sanitizeValue(value: string): string {
  // Normalize C0/C1 control chars (including newlines/tabs, DEL, NEL, etc.) and cap length.
  const normalized = value.replace(/[\u0000-\u001F\u007F\u0080-\u009F]/g, " ");
  if (normalized.length <= MAX_VALUE) return normalized;
  return normalized.slice(0, MAX_VALUE);
}

function displayVersion(value: string | null): string {
  if (value === null) return "not available";
  // Do not disclose paths, filenames, or raw subprocess output; only show safe version-like values.
  if (PATH_LIKE_RE.test(value)) return "[redacted]";
  const sanitized = sanitizeValue(value);
  if (!SAFE_VERSION_RE.test(sanitized)) return "[redacted]";
  return sanitized;
}

function shellState(result: ProbeResult): string {
  const name = result.shell === null ? "not detected" : result.shell;
  const available = result.shell_available ? "available" : "not available";
  return `Shell: ${name} (${available})`;
}

/**
 * Name PowerShell 7 in the header rather than as a finding: `pwsh` is
 * platform-optional, so probe() reports `pwsh_not_in_path` on Windows only.
 */
function powerShellState(pwshInPath: boolean, platform: NodeJS.Platform): string {
  if (pwshInPath) return "PowerShell 7: available";
  return platform === "win32"
    ? "PowerShell 7: not installed"
    : "PowerShell 7: not installed (optional on this platform)";
}

function runtimeLines(result: ProbeResult): string[] {
  return [
    `Node.js: ${displayVersion(result.node_version)}`,
    `Bun: ${displayVersion(result.bun_version)}`,
    `Python: ${displayVersion(result.python_version)}`,
  ];
}

function knownRiskLine(code: string): string {
  switch (code) {
    case "bash_not_in_path":
      return "Finding: bash_not_in_path - bash was not found in PATH. If you need bash for your workflow, check that it is installed and on PATH.";
    case "pwsh_not_in_path":
      return "Finding: pwsh_not_in_path - pwsh was not found in PATH. If you need PowerShell 7 for your workflow, check that it is installed and on PATH.";
    case "node_not_available":
      return "Finding: node_not_available - Node.js was not detected. If you need Node.js for your workflow, check that it is installed and on PATH.";
    case "bun_not_available":
      return "Finding: bun_not_available - Bun was not detected. If you need Bun for your workflow, check that it is installed and on PATH.";
    case "python_not_available":
      return "Finding: python_not_available - Python was not detected. If you need Python for your workflow, check that it is installed and on PATH.";
    case "non_ascii_paths_in_cwd":
      return "Finding: non_ascii_paths_in_cwd - One or more direct children of the current working directory have non-ASCII names. This check covers non-ASCII names directly under the current working directory only.";
    case "non_ascii_scan_unavailable":
      return "Finding: non_ascii_scan_unavailable - The current working directory could not be read, so the non-ASCII name check did not run. Check that the directory exists and is readable, then run the probe again.";
    case "encoding_not_utf8":
      return "Finding: encoding_not_utf8 - The locale reported by LC_CTYPE or LANG does not name a UTF-8 encoding. Local tooling may mis-handle non-UTF-8 text.";
    default:
      return "";
  }
}

function unknownRiskId(code: string): string {
  return /^[a-z0-9_]{1,64}$/.test(code) ? code : UNKNOWN_PLACEHOLDER;
}

function orderedFindings(risks: string[]): string[] {
  const present = new Set(risks);
  const lines: string[] = [];
  for (const code of SHELL_RISKS) {
    if (present.has(code)) lines.push(knownRiskLine(code));
  }
  for (const code of RUNTIME_RISKS) {
    if (present.has(code)) lines.push(knownRiskLine(code));
  }
  for (const code of PATH_RISKS) {
    if (present.has(code)) lines.push(knownRiskLine(code));
  }
  for (const code of ENCODING_RISKS) {
    if (present.has(code)) lines.push(knownRiskLine(code));
  }
  for (const code of risks) {
    if (!KNOWN_RISKS.has(code)) {
      lines.push(`Finding: ${unknownRiskId(code)} - Unknown finding reported by the probe. No guidance is available.`);
    }
  }
  return lines;
}

export function formatText(result: ProbeResult, platform: NodeJS.Platform = process.platform): string {
  const header = [
    shellState(result),
    powerShellState(result.pwsh_in_path, platform),
    ...runtimeLines(result),
  ];

  const knownPresent = result.risks.some((r) => KNOWN_RISKS.has(r));
  const unknownPresent = result.risks.some((r) => !KNOWN_RISKS.has(r));
  const findings =
    !knownPresent && !unknownPresent
      ? [
          "No risks were found in the checks performed (shell availability, Node.js/Bun/Python availability, and non-ASCII names directly under the current working directory). This does not mean the entire environment is safe.",
        ]
      : orderedFindings(result.risks);

  const output = [...header, ...findings].join("\n") + "\n";
  if (output.length <= MAX_OUTPUT) return output;

  // Cut at a whole-line boundary and cap the body before appending the notice,
  // so the notice itself always fits under MAX_OUTPUT.
  const notice = (shown: number) =>
    `[Output truncated: showing the first ${shown} of ${findings.length} findings.]\n`;
  let body = header.join("\n") + "\n";
  let shown = 0;
  for (const line of findings) {
    const next = body + line + "\n";
    if (next.length + notice(shown + 1).length > MAX_OUTPUT) break;
    body = next;
    shown++;
  }
  return body + notice(shown);
}

export function formatJson(result: ProbeResult): string {
  return JSON.stringify(result, null, 2) + "\n";
}

export type ParsedFormat =
  | { ok: true; format: "json" | "text" }
  | { ok: false; error: string };

export function parseFormatArgs(argv: string[]): ParsedFormat {
  let format: "json" | "text" | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--format") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("-")) {
        return { ok: false, error: "Usage: env-probe [--format json|text]\n" };
      }
      if (value !== "json" && value !== "text") {
        return { ok: false, error: "Usage: env-probe [--format json|text]\n" };
      }
      format = value;
      i++;
      continue;
    }
    if (arg.startsWith("--format=")) {
      const value = arg.slice("--format=".length);
      if (value === "") {
        return { ok: false, error: "Usage: env-probe [--format json|text]\n" };
      }
      if (value !== "json" && value !== "text") {
        return { ok: false, error: "Usage: env-probe [--format json|text]\n" };
      }
      format = value;
      continue;
    }
    return { ok: false, error: "Usage: env-probe [--format json|text]\n" };
  }
  return { ok: true, format: format ?? "json" };
}
