import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

// Exercise POSIX fallback regardless of the host OS or installed shells.
Object.defineProperty(process, "platform", { value: "linux" });
delete process.env.SHELL;

// Scenario 1: only fish --version succeeds, so fallback detection must reach fish.
// Scenario 2: every --version probe fails but `which fish` succeeds, so
// shell_available must be true even though shell stays null.
let fishVersionSucceeds = true;
const commands = [];
childProcess.execSync = (command) => {
  commands.push(command);
  if (command === "fish --version" && fishVersionSucceeds) {
    return "fish, version 3.7.1\n";
  }
  if (command === "which fish" && !fishVersionSucceeds) {
    return "/usr/bin/fish\n";
  }
  throw new Error(`Command unavailable in probe fixture: ${command}`);
};

// Update the named export used by probe.ts only in this fixture process.
syncBuiltinESMExports();

const { probe } = await import("../../lib/probe.ts");
const fallbackResult = probe();
const fallbackCommands = commands.slice();
commands.length = 0;
fishVersionSucceeds = false;
const availabilityResult = probe();
process.stdout.write(JSON.stringify({ fallbackResult, fallbackCommands, availabilityResult }));
