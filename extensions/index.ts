/**
 * pi-env-probe Pi extension
 *
 * Registers the `/env-probe` slash command so Pi users can run
 * environment diagnostics from the chat.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { formatJson, formatText, parseFormatArgs } from "../lib/format.ts";
import { probe } from "../lib/probe.ts";

/**
 * Register the `/env-probe` slash command with the Pi extension API.
 */
export default function (pi: ExtensionAPI) {
  pi.on("session_shutdown", async () => {});

  pi.registerCommand("env-probe", {
    description: "Run environment diagnostics (shell, PATH, encoding, non-ASCII path risks)",
    handler: async (args, ctx) => {
      const parsed = parseFormatArgs(args.split(/\s+/).filter((arg) => arg !== ""));
      if (!parsed.ok) {
        if (ctx.hasUI) {
          ctx.ui.notify(parsed.error.trimEnd(), "error");
        } else {
          // Headless runs (pi -p, RPC) have no notification channel, so report
          // the rejection on stderr the way bin/env-probe.js does.
          process.stderr.write(parsed.error);
        }
        return;
      }
      const result = probe();
      const formatted = parsed.format === "text" ? formatText(result) : formatJson(result);
      if (ctx.hasUI) {
        const message =
          parsed.format === "text" ? "env-probe text summary collected" : "env-probe results collected";
        ctx.ui.notify(message, "info");
      }
      // console.log adds the newline the shared formatters already end with.
      console.log(formatted.trimEnd());
    },
  });
}
