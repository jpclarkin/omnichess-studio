#!/usr/bin/env node
/**
 * Link checker for the Plan resources in src/data/resources.ts. Not part of CI (it needs the network and
 * sites change on their own schedule): run it by hand every few months, then update the data and
 * RESOURCES_CHECKED_ON.
 *
 * Usage: npm run check:resources
 *
 * For each resource URL it reports one of:
 *   OK       the link resolved (YouTube: oEmbed returned a title and channel that match the stored ones)
 *   CHANGED  YouTube title or channel no longer matches what is stored (or Wikipedia page title differs)
 *   DEAD     404/410, oEmbed refused, DNS or network failure, or other HTTP error
 *   BLOCKED  lichess.org / chess.com answered 403 (Cloudflare blocks automated fetches), so not checked
 *   UNREACHABLE  the connection itself failed (refused, timed out, no DNS): this machine could not reach the site,
 *            which says nothing about the link, so it is not checked
 * Exit code is 1 when anything is DEAD; CHANGED, BLOCKED and UNREACHABLE are reported but do not fail the run.
 * Books are Open Library catalogue records, checked through its JSON API (title compared with the stored one);
 * Open Library requests run one at a time to stay polite.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const BLOCKABLE = /(^|\.)(lichess\.org|chess\.com)$/;

/** Loads the (type-only-import) TS data module by transpiling it to a temp .mjs file. */
async function loadResources() {
  const src = fs.readFileSync(path.join(root, "src/data/resources.ts"), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omnichess-res-"));
  const file = path.join(dir, "resources.mjs");
  fs.writeFileSync(file, js);
  try {
    return (await import(pathToFileURL(file).href)).RESOURCES;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function fetchTimeout(url, opts = {}) {
  return fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20000), ...opts, headers: { "User-Agent": UA, "Accept-Language": "en", ...opts.headers } });
}

async function checkYouTube(r) {
  const res = await fetchTimeout(`https://www.youtube.com/oembed?url=${encodeURIComponent(r.url)}&format=json`);
  if (!res.ok) return { status: "DEAD", detail: `oEmbed HTTP ${res.status}` };
  const d = await res.json();
  // Stored titles are exact; the stored source is "Channel (YouTube)" or "Person, Channel (YouTube)".
  const titleOk = norm(d.title) === norm(r.title) || norm(d.title).includes(norm(r.title));
  const author = norm(d.author_name);
  const words = author.split(" ").filter((w) => w.length > 3 && w !== "with");
  const sourceOk = norm(r.source).includes(author) || (words.length > 0 && words.every((w) => norm(r.source).includes(w)));
  if (titleOk && sourceOk) return { status: "OK", detail: "" };
  return { status: "CHANGED", detail: `now "${d.title}" by ${d.author_name}` };
}

/** Open Library works are checked through its JSON API (the HTML page can show a human check). */
async function checkOpenLibrary(r) {
  const m = /\/works\/(OL\d+W)/.exec(r.url);
  if (!m) return checkPage(r);
  const res = await fetchTimeout(`https://openlibrary.org/works/${m[1]}.json`);
  if (!res.ok) return { status: "DEAD", detail: `API HTTP ${res.status}` };
  const d = await res.json();
  const t = String(d.title ?? "");
  const a = norm(t), b = norm(r.title);
  if (a === b || a.includes(b) || b.includes(a)) return { status: "OK", detail: "" };
  return { status: "CHANGED", detail: `catalogue title now "${t}"` };
}

async function checkPage(r) {
  const host = new URL(r.url).hostname;
  let res = await fetchTimeout(r.url, { method: "HEAD" });
  if (res.status === 405 || res.status === 403 || res.status === 400 || res.status === 501) res = await fetchTimeout(r.url, { method: "GET" });
  if (res.status === 403 && BLOCKABLE.test(host)) return { status: "BLOCKED", detail: "403 (not checked)" };
  if (res.status === 403 && /openlibrary\.org$/.test(host)) return { status: "BLOCKED", detail: "403 (not checked)" };
  if (!res.ok) return { status: "DEAD", detail: `HTTP ${res.status}` };
  if (/wikipedia\.org$/.test(host)) {
    const html = await (await fetchTimeout(r.url)).text();
    const t = /<title>([^<]*)<\/title>/.exec(html)?.[1]?.replace(/ - Wikipedia$/, "") ?? "";
    if (t && norm(t) !== norm(r.title)) return { status: "CHANGED", detail: `page title now "${t}"` };
  }
  return { status: "OK", detail: "" };
}

async function checkOnce(r) {
  try {
    const host = new URL(r.url).hostname;
    if (/(^|\.)youtube\.com$/.test(host)) return await checkYouTube(r);
    if (host === "openlibrary.org") return await checkOpenLibrary(r);
    return await checkPage(r);
  } catch (e) {
    const code = e?.cause?.code ?? e?.code ?? e?.name ?? String(e);
    // A failed connection is about this machine's network, not the link: don't call the link dead.
    if (/^(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|TimeoutError|AbortError)$/.test(String(code))) {
      return { status: "UNREACHABLE", detail: `${code} (could not connect from this machine)` };
    }
    return { status: "DEAD", detail: code };
  }
}

/** Retries flaky results (timeouts, rate limits, error pages) up to 3 times before reporting them. */
async function check(r) {
  let out = await checkOnce(r);
  for (let i = 1; i <= 2 && (out.status === "DEAD" || out.status === "UNREACHABLE" || /Wikimedia Error/.test(out.detail)); i++) {
    await new Promise((res) => setTimeout(res, 2000 * i));
    out = await checkOnce(r);
  }
  return out;
}

const resources = (await loadResources()).filter((r) => r.url);
const results = [];
const isOL = (r) => new URL(r.url).hostname === "openlibrary.org";
const run = async (queue, delay) => {
  while (queue.length) {
    const r = queue.shift();
    results.push({ r, ...(await check(r)) });
    if (delay) await new Promise((res) => setTimeout(res, delay));
  }
};
const web = resources.filter((r) => !isOL(r));
const books = resources.filter(isOL);
await Promise.all([...Array.from({ length: 4 }, () => run(web, 0)), run(books, 1000)]);
results.sort((a, b) => resources.indexOf(a.r) - resources.indexOf(b.r));

const pad = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n));
console.log(`${pad("STATUS", 8)} ${pad("ID", 42)} DETAIL`);
for (const x of results) console.log(`${pad(x.status, 8)} ${pad(x.r.id, 42)} ${x.detail}`);
const count = (s) => results.filter((x) => x.status === s).length;
console.log(`\n${results.length} links: ${count("OK")} OK, ${count("CHANGED")} CHANGED TITLE, ${count("BLOCKED")} BLOCKED and ${count("UNREACHABLE")} UNREACHABLE (not checked), ${count("DEAD")} DEAD`);
process.exit(count("DEAD") ? 1 : 0);
