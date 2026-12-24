// The rules behind tools/check-publish.mjs. Pure functions, tested in tests/publish-rules.test.mjs.

const DAY = 86400000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE = new RegExp(
  "\\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)" +
  "\\.? (\\d{1,2})(?!\\d|:)(?:(\\s*(?:[–—-]|and|&|to)\\s*)(\\d{1,2})(?!\\d|:))?(?:, (\\d{4}))?", "g");
const MEANT_TO_BE_OLD = /(effective|updated|published|posted|reviewed|as of|since)\W*$/i;

// Dates in a text that have gone by, or that are called "passed" while still ahead.
// `label` is the text shown right before this one, such as "Deadline passed —".
export function pastDates(text, today, label = "") {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const hits = [];
  for (const m of text.matchAll(DATE)) {
    const first = +m[2], second = +(m[4] || 0);
    const isRange = second > first && second <= 31;
    const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    // "Jan 1 & 4 pm" is a month and two clock times, so it runs to the end of the month.
    const clock = m[4] && !isRange ? "" : (text.slice(m.index + m[0].length).match(/^\s*[ap]\.?m\b/i) || [""])[0];
    const at = (year) => (clock ? new Date(year, month + 1, 0) : new Date(year, month, isRange ? second : first));
    let date;
    if (m[5]) date = at(+m[5]);
    else {
      const y = start.getFullYear();
      date = [y - 1, y, y + 1].map(at).sort((a, b) => Math.abs(a - start) - Math.abs(b - start))[0];
    }
    const before = `${label} ${text.slice(0, m.index)}`.slice(-24);
    const shown = m[4] && !isRange && !m[5] ? m[0].slice(0, m[0].length - m[3].length - m[4].length) : m[0] + clock;
    if (/passed\W*$/i.test(before)) {
      if (date >= start) hits.push({ text: shown, why: "is called passed but is still ahead" });
      continue;
    }
    const daysAgo = (start - date) / DAY;
    if (daysAgo <= 0 || daysAgo > 366 || MEANT_TO_BE_OLD.test(before)) continue;
    hits.push({ text: shown, why: "has gone by" });
  }
  return hits;
}

const PLACEHOLDER = /this (?:text is a )?placeholder\b|lorem ipsum|^(?:example|button|heading|link) text$|^text link$|\[[a-z][^\]]{3,}\]|\[object Object\]|\bInvalid Date\b|^(?:undefined|null|NaN)$/i;

// Text left over from building the page, or printed by a script that went wrong.
export function placeholders(text) {
  const m = text.trim().match(PLACEHOLDER);
  if (!m || /^\[[A-Z][a-z]+\]$/.test(m[0])) return [];
  return [text.trim().slice(Math.max(0, m.index - 10), m.index + 70)];
}

const tidy = (url) => { const u = new URL(url); return u.origin + (u.pathname.replace(/\/$/, "") || "/"); };

// What is wrong with a link, or null. `site` holds the pages already opened: { url: { status, ids } }.
export function checkLink({ href, scripted }, page, site) {
  if (!href || href === "#") return scripted ? null : "goes nowhere";
  if (/^(mailto|tel|sms|javascript):/i.test(href)) return null;
  const url = new URL(href, page.url);
  const here = new URL(page.url);
  if (/\.webflow\.io$/.test(url.hostname) && url.origin !== here.origin) return "points to the staging address";
  if (url.protocol === "http:") return "is not secure (http)";
  if (url.origin !== here.origin) return null;
  const same = tidy(url) === tidy(here);
  const target = same ? { status: 200, ids: page.ids } : site[tidy(url)];
  if (target && target.status >= 400) return `opens a missing page (${target.status})`;
  const id = decodeURIComponent(url.hash.slice(1));
  if (id && id !== "top" && target && !target.ids.includes(id)) return `no section called ${id}`;
  return null;
}

// Many good sites turn automated visits away, so only a clear "not there" counts as broken.
export const linkStatus = (status) => (status === 404 || status === 410 ? "broken" : status >= 200 && status < 400 ? "ok" : "unsure");

// Shows in the search listing data (JSON-LD) that are already over.
export function pastEvents(blocks, today) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const out = [];
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== "object") return;
    if (/Event$/.test(String(x["@type"])) && x.startDate && new Date(x.startDate) < start) out.push(`${x.name}, ${x.startDate.slice(0, 10)}`);
    Object.values(x).forEach(walk);
  };
  for (const b of blocks) {
    try { walk(JSON.parse(b)); } catch { out.push("search listing data can't be read"); }
  }
  return out;
}

// Sets apart what the owner already knows about. A known item may name one page, or leave it out for all.
export function splitKnown(items, list) {
  const fresh = [], known = [];
  for (const i of items) {
    const k = list.find((k) => k.rule === i.rule && (!k.page || k.page === i.page) && i.text.includes(k.contains));
    k ? known.push({ ...i, why: k.why }) : fresh.push(i);
  }
  return { fresh, known };
}
