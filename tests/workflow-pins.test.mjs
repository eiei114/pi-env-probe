import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const workflowDirectory = new URL("../.github/workflows/", import.meta.url);

const IMMUTABLE_SHA = /^[0-9a-f]{40}$/;
const PINNED_REF = /@([0-9a-f]{40})\s*#\s*v\d+\.\d+\.\d+\s*$/;

const workflowNames = (await readdir(workflowDirectory))
  .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
  .sort();

const workflows = new Map(
  await Promise.all(
    workflowNames.map(async (name) => [name, await readFile(new URL(name, workflowDirectory), "utf8")]),
  ),
);

const ciWorkflow = workflows.get("ci.yml");
assert.ok(ciWorkflow, "ci.yml must exist because it holds the canonical action pins");

// Step-level `uses:` lines; a workflow may indent them under `- name:`.
function usesReferences(workflowText) {
  return workflowText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("uses:"))
    .map((line) => line.slice("uses:".length).trim());
}

function externalActions(workflowText) {
  return usesReferences(workflowText)
    .map((line) => ({ line, reference: line.split(/\s+/)[0] }))
    .filter(({ reference }) => !reference.startsWith("./") && !reference.startsWith("docker://"));
}

function canonicalPin(action) {
  const pins = [
    ...new Set([
      ...ciWorkflow.matchAll(new RegExp(`uses:\\s*${action.replaceAll("/", "\\/")}@([^\\s#]+)`, "g")),
    ].map((match) => match[1])),
  ];
  assert.equal(pins.length, 1, `ci.yml must pin ${action} to exactly one ref, found: ${pins.join(", ") || "none"}`);
  assert.match(pins[0], IMMUTABLE_SHA, `ci.yml must pin ${action} to a 40-character immutable SHA`);
  return pins[0];
}

test("workflow directory is scanned", () => {
  assert.ok(workflowNames.length > 0, "no workflow files were found under .github/workflows");
});

for (const [name, workflow] of workflows) {
  test(`${name} pins every action to an immutable SHA with a version comment`, () => {
    assert.doesNotMatch(
      workflow,
      /uses:\s*\S+@v\d/,
      `${name} must not use a floating @v* action ref`,
    );

    for (const { line, reference } of externalActions(workflow)) {
      const pin = reference.split("@")[1];
      assert.ok(pin, `${name} must pin ${reference} to an immutable SHA, found no @ref`);
      assert.match(pin, IMMUTABLE_SHA, `${name} must pin ${reference} to a 40-character immutable SHA`);
      assert.match(
        line,
        PINNED_REF,
        `${name} must record the pinned version of ${reference} in a trailing "# vX.Y.Z" comment`,
      );
    }
  });

  test(`${name} reuses the ci.yml pins for shared actions`, () => {
    for (const action of ["actions/checkout", "actions/setup-node"]) {
      const expected = canonicalPin(action);
      const used = [
        ...new Set([...workflow.matchAll(new RegExp(`uses:\\s*${action}@([^\\s#]+)`, "g"))].map((match) => match[1])),
      ];
      for (const pin of used) {
        assert.equal(pin, expected, `${name} must pin ${action} to the same commit as ci.yml`);
      }
    }
  });
}
