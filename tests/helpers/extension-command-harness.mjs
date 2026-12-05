/**
 * Runs the registered `/env-probe` command once with the arguments given on argv.
 *
 * Load it through tests/helpers/probe-count-register.mjs to count probe() calls
 * for a single command invocation.
 */

const registerExtension = (await import("../../extensions/index.ts")).default;

const commands = [];
registerExtension({
  on() {},
  registerCommand(name, spec) {
    commands.push({ name, ...spec });
  },
});

const command = commands.find((item) => item.name === "env-probe");
if (!command) throw new Error("env-probe command was not registered");

await command.handler(process.argv.slice(2).join(" "), { hasUI: false, ui: { notify() {} } });
