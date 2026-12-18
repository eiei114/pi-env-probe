import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const changelog = (await readFile(new URL("../CHANGELOG.md", import.meta.url), "utf8")).replace(/\r\n/g, "\n");

const headings = changelog
  .split("\n")
  .filter((line) => line.startsWith("## "))
  .map((line) => line.slice(3).trim());

// Accepts "[1.2.3] - 2026-01-02" and the legacy "1.2.3 - 2026-01-02" form.
const RELEASE = /^\[?(\d+\.\d+\.\d+)\]?\s+-\s+(\d{4}-\d{2}-\d{2})$/;
const released = headings.map((h) => RELEASE.exec(h)).filter(Boolean);

test("CHANGELOG has a dated heading for the current package version", () => {
  const match = released.find((m) => m[1] === pkg.version);
  assert.ok(match, `CHANGELOG.md needs a "## [${pkg.version}] - YYYY-MM-DD" heading`);
});

test("CHANGELOG has no duplicated release heading", () => {
  const seen = new Set();
  for (const [, version] of released) {
    assert.ok(!seen.has(version), `duplicate CHANGELOG heading for ${version}`);
    seen.add(version);
  }
});

test("CHANGELOG keeps exactly one Unreleased heading", () => {
  const unreleased = headings.filter((h) => /^\[?Unreleased\]?$/i.test(h));
  assert.equal(unreleased.length, 1);
});
