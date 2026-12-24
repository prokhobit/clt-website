import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const g = require("../global/clt-form-guard.js");

// Text from real bot submissions (Oct 2026; email and phone made up), and what people type.
const botContact = ["kqPfyrIljFowpVgZesv", "a.bc.de.fg.hi89@example.com", "5554202322", "iYNKaZLBXJFQBvhZVKPnF"];
const botSchool = ["vCaPbroAiRQxsdSf", "Cafva Zkuafmwa", "XHeNDtAsiJhxKZCjVsUbgB", "a.bc.de.fg.hi89@example.com",
  "6175550199", "Favsgsmpfj", "Aejtkok", "RLOMDrPCkhFhsZyDzJbYh", "ZnNYSWbhKklombgoO"];
const person = ["Maria McDonald-O'Brien", "maria@school.org", "(617) 555-0123",
  "Hi! Do you have wheelchair seating for the Jan 10 show?"];

test("looksRandom flags the bot's strings and not real names, towns or messages", () => {
  for (const v of ["kqPfyrIljFowpVgZesv", "iYNKaZLBXJFQBvhZVKPnF", "ZnNYSWbhKklombgoO", "OtssTObZfrXtWXICOHpk"]) {
    assert.equal(g.looksRandom(v), true, v);
  }
  for (const v of ["Massachusetts", "PLEASECALLME", "Brookline Day School",
    "Favsgsmpfj", "Waltham", "JoAnn", "", "MacKenzie"]) {
    assert.equal(g.looksRandom(v), false, v);
  }
});

test("verdict: traps the bot's payloads, lets a person through", () => {
  assert.equal(g.verdict({ honeypot: false, elapsedMs: 60000, requiredTextFields: 3, values: botContact }), "random-text");
  assert.equal(g.verdict({ honeypot: false, elapsedMs: 60000, requiredTextFields: 7, values: botSchool }), "random-text");
  assert.equal(g.verdict({ honeypot: false, elapsedMs: 60000, requiredTextFields: 3, values: person }), "");
  // One odd-looking field alone (a run-together name) is not enough.
  assert.equal(g.verdict({ honeypot: false, elapsedMs: 60000, requiredTextFields: 3,
    values: ["McDonaldMcKenzie", "m@x.org", "", "See you there"] }), "");
  assert.equal(g.verdict({ honeypot: true, elapsedMs: 60000, requiredTextFields: 3, values: person }), "honeypot");
  assert.equal(g.verdict({ honeypot: false, elapsedMs: 3000, requiredTextFields: 3, values: person }), "too-fast");
  assert.equal(g.verdict({ honeypot: false, elapsedMs: 5000, requiredTextFields: 3, values: person }), "");
});

test("minFillMs: 1.5 s per required text field, never under 2 s", () => {
  assert.equal(g.minFillMs(0), 2000);
  assert.equal(g.minFillMs(1), 2000); // newsletter
  assert.equal(g.minFillMs(3), 4500); // contact
  assert.equal(g.minFillMs(7), 10500); // school booking
});

test("stateOk: 2-letter codes and full names, any case; empty is left to required", () => {
  for (const v of ["MA", "ma", " Ma ", "Massachusetts", "new  york", "D.C.", "DC", "Puerto Rico", ""]) {
    assert.equal(g.stateOk(v), true, v);
  }
  for (const v of ["Aejtkok", "Unkpwcs", "Mass", "XX", "constructor"]) {
    assert.equal(g.stateOk(v), false, v);
  }
});

test("phoneOk: 10 US digits in any usual format; empty is left to required", () => {
  for (const v of ["(617) 555-0123", "617-555-0123", "617.555.0123", "6175550123", "+1 617 555 0123", "1-617-555-0123", ""]) {
    assert.equal(g.phoneOk(v), true, v);
  }
  for (const v of ["555-0123", "0175550123", "617 555 0123 ext 4", "61755501234", "call me"]) {
    assert.equal(g.phoneOk(v), false, v);
  }
});
