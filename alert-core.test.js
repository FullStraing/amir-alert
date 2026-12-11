import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REGIONS,
  validateDraft,
  classifyLevel,
  buildAlert,
  alertState,
  markFound,
  isVisible,
  matchesRegions,
  formatMessage,
  timeLeftMs,
} from "./alert-core.js";

const NOW = new Date("2026-11-15T12:00:00Z").getTime();
const hoursAgo = (h) => new Date(NOW - h * 3600_000).toISOString();

const validDraft = () => ({
  firstName: "Тестовый",
  age: 12,
  region: "chui",
  situation: "lost_nature",
  lastSeenPlace: "Ущелье Ала-Арча, стоянка у альплагеря",
  lastSeenAt: hoursAgo(2),
  description: "Рост 150 см, красная куртка, синий рюкзак",
  caseNumber: "112-0001",
  confirmedBy: "mchs",
});

test("REGIONS covers all oblasts plus Bishkek and Osh city", () => {
  assert.equal(REGIONS.length, 9);
  assert.ok(REGIONS.some((r) => r.id === "bishkek"));
});

test("valid draft passes validation", () => {
  const result = validateDraft(validDraft(), NOW);
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
});

test("empty age is rejected, not read as a newborn", () => {
  for (const age of ["", "  ", null, undefined, true]) {
    const result = validateDraft({ ...validDraft(), age }, NOW);
    assert.equal(result.ok, false, `age=${String(age)}`);
    assert.ok(result.errors.some((e) => e.field === "age"));
  }
  // A numeric string from a form field still works, as does age 0.
  assert.equal(validateDraft({ ...validDraft(), age: "12" }, NOW).ok, true);
  assert.equal(validateDraft({ ...validDraft(), age: 0 }, NOW).ok, true);
});

test("adults are rejected", () => {
  const result = validateDraft({ ...validDraft(), age: 18 }, NOW);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.field === "age"));
});

test("an official case number is required", () => {
  const result = validateDraft({ ...validDraft(), caseNumber: "  " }, NOW);
  assert.ok(result.errors.some((e) => e.field === "caseNumber"));
});

test("confirmation must come from a known source", () => {
  const result = validateDraft({ ...validDraft(), confirmedBy: "neighbor" }, NOW);
  assert.ok(result.errors.some((e) => e.field === "confirmedBy"));
});

test("last-seen time in the future is rejected", () => {
  const future = new Date(NOW + 3600_000).toISOString();
  const result = validateDraft({ ...validDraft(), lastSeenAt: future }, NOW);
  assert.ok(result.errors.some((e) => e.field === "lastSeenAt"));
});

test("unknown region and situation are rejected", () => {
  const result = validateDraft({ ...validDraft(), region: "mars", situation: "x" }, NOW);
  const fields = result.errors.map((e) => e.field);
  assert.ok(fields.includes("region"));
  assert.ok(fields.includes("situation"));
});

test("validation does not mutate the draft", () => {
  const draft = Object.freeze(validDraft());
  assert.doesNotThrow(() => validateDraft(draft, NOW));
});

test("danger situation within 24h is critical", () => {
  assert.equal(classifyLevel(validDraft(), NOW), "critical");
});

test("danger situation older than 24h becomes a notice", () => {
  assert.equal(classifyLevel({ ...validDraft(), lastSeenAt: hoursAgo(30) }, NOW), "notice");
});

test("non-danger situation is a notice", () => {
  assert.equal(classifyLevel({ ...validDraft(), situation: "left_home" }, NOW), "notice");
});

test("buildAlert returns errors for invalid drafts", () => {
  const result = buildAlert({ ...validDraft(), age: 30 }, NOW);
  assert.equal(result.ok, false);
});

test("buildAlert sets level, status and a 12h expiry for critical alerts", () => {
  const { ok, alert } = buildAlert(validDraft(), NOW);
  assert.equal(ok, true);
  assert.equal(alert.level, "critical");
  assert.equal(alert.status, "active");
  assert.equal(new Date(alert.expiresAt).getTime() - NOW, 12 * 3600_000);
  assert.equal(alert.demo, true);
});

test("notice alerts last 72h", () => {
  const { alert } = buildAlert({ ...validDraft(), situation: "left_home" }, NOW);
  assert.equal(new Date(alert.expiresAt).getTime() - NOW, 72 * 3600_000);
});

test("buildAlert trims text fields", () => {
  const { alert } = buildAlert({ ...validDraft(), firstName: "  Тестовый  " }, NOW);
  assert.equal(alert.firstName, "Тестовый");
});

test("alertState reports active, expired and found", () => {
  const { alert } = buildAlert(validDraft(), NOW);
  assert.equal(alertState(alert, NOW), "active");
  assert.equal(alertState(alert, NOW + 13 * 3600_000), "expired");
  assert.equal(alertState(markFound(alert, NOW), NOW), "found");
});

test("markFound redacts details and keeps the original untouched", () => {
  const { alert } = buildAlert(validDraft(), NOW);
  const found = markFound(alert, NOW);
  assert.equal(found.status, "found");
  assert.equal(found.description, null);
  assert.equal(found.lastSeenPlace, null);
  assert.equal(alert.description, validDraft().description);
  assert.equal(new Date(found.purgeAt).getTime() - NOW, 24 * 3600_000);
});

test("found alerts stay visible for 24h, expired ones are hidden", () => {
  const { alert } = buildAlert(validDraft(), NOW);
  const found = markFound(alert, NOW);
  assert.equal(isVisible(found, NOW + 23 * 3600_000), true);
  assert.equal(isVisible(found, NOW + 25 * 3600_000), false);
  assert.equal(isVisible(alert, NOW + 13 * 3600_000), false);
});

test("matchesRegions treats an empty list as all regions", () => {
  const { alert } = buildAlert(validDraft(), NOW);
  assert.equal(matchesRegions(alert, []), true);
  assert.equal(matchesRegions(alert, ["chui"]), true);
  assert.equal(matchesRegions(alert, ["osh_city"]), false);
});

test("formatMessage includes level, name, place and the case number", () => {
  const { alert } = buildAlert(validDraft(), NOW);
  const text = formatMessage(alert);
  assert.match(text, /AMIR Alert/);
  assert.match(text, /Тестовый, 12/);
  assert.match(text, /Ала-Арча/);
  assert.match(text, /112-0001/);
  assert.match(text, /ДЕМО/);
});

test("timeLeftMs never goes below zero", () => {
  const { alert } = buildAlert(validDraft(), NOW);
  assert.equal(timeLeftMs(alert, NOW), 12 * 3600_000);
  assert.equal(timeLeftMs(alert, NOW + 20 * 3600_000), 0);
});
