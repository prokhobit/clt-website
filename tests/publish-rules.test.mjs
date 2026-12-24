import { test } from "node:test";
import assert from "node:assert/strict";
import { pastDates, placeholders, checkLink, linkStatus, pastEvents, splitKnown } from "../tools/lib/publish-rules.mjs";

const today = new Date(2026, 11, 24); // Dec 24, 2026
const found = (text) => pastDates(text, today).map((d) => d.text);

test("a date that has gone by is reported", () => {
  assert.deepEqual(found("On sale now for November 7, 2026 at 4:00 pm"), ["November 7, 2026"]);
});

test("today and later dates are fine", () => {
  assert.deepEqual(found("December 24, 2026 and January 9, 2027"), []);
});

test("without a year, the nearest such date is meant", () => {
  assert.deepEqual(found("Nov 7 · 4 pm"), ["Nov 7"]);
  assert.deepEqual(found("Jan 9 · 1 & 4 pm"), []);
});

test("a range counts as past only after its last day", () => {
  const during = new Date(2027, 0, 10);
  assert.deepEqual(pastDates("January 9 and 10 at 1:00 pm", during), []);
  assert.deepEqual(pastDates("Jan 9–10, 2027", during), []);
  assert.deepEqual(pastDates("Jan 9–10, 2027", new Date(2027, 0, 11)).map((d) => d.text), ["Jan 9–10, 2027"]);
});

test("a time after a dash is not read as the end of a range", () => {
  assert.deepEqual(pastDates("January 9 - 4 pm", new Date(2027, 0, 9)), []);
});

test("a month followed by clock times stands for the whole month", () => {
  const badge = "Nov 4 pm · Jan 1 & 4 pm";
  assert.deepEqual(found(badge), ["Nov 4 pm"]);
  assert.deepEqual(pastDates(badge, new Date(2027, 0, 9)).map((d) => d.text), ["Nov 4 pm"]);
  assert.equal(pastDates("Jan 1 & 4 pm", new Date(2027, 1, 1)).length, 1);
});

test("dates that are meant to be old are left alone", () => {
  assert.deepEqual(found("Effective October 3, 2026"), []);
  assert.deepEqual(found("Last updated May 31, 2026"), []);
  assert.deepEqual(found("Deadline passed — April 30, 2026"), []);
  assert.deepEqual(found("Premiered June 9, 2014"), []); // more than a year ago: history
});

test("'passed' in front of a future date is a mistake", () => {
  const [hit] = pastDates("Deadline passed — April 1, 2027", today);
  assert.equal(hit.text, "April 1, 2027");
  assert.match(hit.why, /still ahead/);
});

test("a label in front of the date is read along with it", () => {
  assert.deepEqual(pastDates("April 30, 2026", today, "Deadline passed —"), []);
  assert.equal(pastDates("April 1, 2027", today, "Deadline passed —").length, 1);
  assert.equal(pastDates("April 30, 2026", today, "Deadline").length, 1);
});

test("the word may and month names without a day are not dates", () => {
  assert.deepEqual(found("You may 5 times. Back in November. May 2026"), []);
});

test("placeholder text is found", () => {
  for (const t of ["This placeholder describes how", "Lorem ipsum dolor", "Example Text", "Button Text", "[legal name]",
    "Invalid Date", "undefined", "[object Object]"]) assert.equal(placeholders(t).length, 1, t);
});

test("ordinary text is not a placeholder", () => {
  assert.deepEqual(placeholders("Ages 4+. For example, text us. Theater [Boston] opens. An undefined future."), []);
});

const page = { url: "https://site.test/events", ids: ["top", "performances"] };
const site = { "https://site.test/": { status: 200, ids: ["archive"] }, "https://site.test/gone": { status: 404, ids: [] } };

test("empty and # links go nowhere", () => {
  assert.match(checkLink({ href: "#", text: "Gallery" }, page, site), /goes nowhere/);
  assert.match(checkLink({ href: "", text: "Gallery" }, page, site), /goes nowhere/);
});

test("a # link that a script handles is fine", () => {
  assert.equal(checkLink({ href: "#", text: "Bio", scripted: true }, page, site), null);
});

test("section links need a section with that name", () => {
  assert.equal(checkLink({ href: "#performances" }, page, site), null);
  assert.match(checkLink({ href: "#reserve" }, page, site), /no section/);
  assert.equal(checkLink({ href: "/#archive" }, page, site), null);
  assert.match(checkLink({ href: "/#gallery" }, page, site), /no section/);
});

test("links to a missing page are reported", () => {
  assert.match(checkLink({ href: "/gone" }, page, site), /404/);
});

test("links to the staging address or without https are reported", () => {
  assert.match(checkLink({ href: "https://commonwealth-lyric-theater.webflow.io/x" }, page, site), /staging/);
  assert.match(checkLink({ href: "http://example.org/" }, page, site), /not secure/);
});

test("mail, phone and good outside links are fine", () => {
  for (const href of ["mailto:a@b.org", "tel:+16175550100", "https://example.org/"]) assert.equal(checkLink({ href }, page, site), null);
});

test("only a clear 'not there' makes an outside link broken", () => {
  assert.equal(linkStatus(200), "ok");
  assert.equal(linkStatus(404), "broken");
  assert.equal(linkStatus(410), "broken");
  for (const s of [0, 401, 403, 429, 500, 999]) assert.equal(linkStatus(s), "unsure");
});

test("search listing data with a past show is reported", () => {
  const ev = (startDate) => ({ "@type": "TheaterEvent", name: "Pinocchio", startDate });
  const json = JSON.stringify({ "@graph": [ev("2026-11-07T16:00:00-05:00"), ev("2027-01-09T13:00:00-05:00")] });
  assert.deepEqual(pastEvents([json], today), ["Pinocchio, 2026-11-07"]);
  assert.match(pastEvents(["{oops"], today)[0], /can't be read/);
});

test("known items are set apart, everything else is new", () => {
  const items = [{ page: "/", rule: "placeholder", text: "This placeholder describes" }, { page: "/events", rule: "date", text: "Nov 7" }];
  const { fresh, known } = splitKnown(items, [{ rule: "placeholder", contains: "This placeholder", why: "waiting for the facts" }]);
  assert.deepEqual(fresh.map((i) => i.rule), ["date"]);
  assert.equal(known[0].why, "waiting for the facts");
});

test("a known item for one page does not hide the same thing elsewhere", () => {
  const items = [{ page: "/a", rule: "date", text: "Nov 7" }, { page: "/b", rule: "date", text: "Nov 7" }];
  const { fresh } = splitKnown(items, [{ page: "/a", rule: "date", contains: "Nov 7", why: "x" }]);
  assert.deepEqual(fresh.map((i) => i.page), ["/b"]);
});
