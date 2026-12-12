#!/usr/bin/env node
/**
 * Checks every position in src/data/endgames.ts with the bundled Stockfish (same Worker-shim approach as validate-puzzles.mjs):
 *  - the FEN is legal and the user is on move (unless the entry sets engineMovesFirst)
 *  - eval for the user's colour matches the goal: win = mate or >= +3.00, draw = |eval| <= 0.30
 *  - the first keyMove is legal and is the engine's top move or within 0.15 pawns of it
 * Usage: node scripts/validate-endgames.mjs [depth]   (default 22)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Chess } from "chess.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const depth = Number(process.argv[2] && /^\d+$/.test(process.argv[2]) ? process.argv[2] : 22);
const { ENDGAMES } = await import(pathToFileURL(path.join(root, "src/data/endgames.ts")).href);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "omnichess-sf-"));
fs.copyFileSync(path.join(root, "public/stockfish/stockfish.js"), path.join(tmp, "stockfish.cjs"));
fs.copyFileSync(path.join(root, "public/stockfish/stockfish.wasm"), path.join(tmp, "stockfish.wasm"));

const sf = spawn("node", [path.join(tmp, "stockfish.cjs")], { cwd: tmp });
let buf = "", waiters = [];
sf.stdout.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    waiters.forEach((w) => w(line));
  }
});
const run = (cmd, until) =>
  new Promise((res) => {
    const lines = [];
    const w = (l) => { lines.push(l); if (until(l)) { waiters = waiters.filter((x) => x !== w); res(lines); } };
    waiters.push(w);
    sf.stdin.write(cmd + "\n");
  });

const toCp = (kind, v) => (kind === "mate" ? (v > 0 ? 10000 - v : -10000 - v) : v);

/** Final-depth score per MultiPV line, side-to-move perspective. */
async function search(fen, multipv, searchmoves) {
  sf.stdin.write(`setoption name MultiPV value ${multipv}\n`);
  const lines = await run(`position fen ${fen}\ngo depth ${depth}${searchmoves ? " searchmoves " + searchmoves : ""}`, (l) => l.startsWith("bestmove"));
  const byPv = {};
  for (const l of lines) {
    const m = l.match(/ depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+).* pv (\S+)/);
    if (m && +m[1] === depth) byPv[m[2]] = { cp: toCp(m[3], +m[4]), mate: m[3] === "mate" ? +m[4] : null, move: m[5] };
  }
  return byPv;
}

await run("uci", (l) => l === "uciok");
await run("isready", (l) => l === "readyok");

const fmt = (cp, mate) => (mate != null ? `#${mate}` : (cp >= 0 ? "+" : "") + (cp / 100).toFixed(2));
const rows = [];
let failures = 0;
const ids = new Set();

for (const e of ENDGAMES) {
  const issues = [];
  if (ids.has(e.id)) issues.push("duplicate id");
  ids.add(e.id);
  let g = null;
  try { g = new Chess(e.fen); } catch (err) { issues.push("illegal FEN: " + err.message); }
  let evalTxt = "-", bestSan = "-";
  if (g) {
    const user = e.userColor === "white" ? "w" : "b";
    const userMoves = g.turn() === user;
    if (!userMoves && !e.engineMovesFirst) issues.push(`side to move is ${g.turn()} but userColor is ${e.userColor} (set engineMovesFirst)`);
    const pv = await search(e.fen, 2, null);
    const top = pv["1"];
    if (!top) issues.push("no engine result");
    else {
      const sign = userMoves ? 1 : -1;
      const cp = sign * top.cp;
      const mate = top.mate != null ? sign * top.mate : null;
      evalTxt = fmt(cp, mate);
      const b = new Chess(e.fen);
      const mv = b.move({ from: top.move.slice(0, 2), to: top.move.slice(2, 4), promotion: top.move[4] });
      bestSan = mv.san;
      if (e.goal !== e.expectedResult) issues.push("goal and expectedResult differ");
      if (e.goal === "win" && !(cp >= 300)) issues.push(`win goal but eval ${evalTxt}`);
      if (e.goal === "draw" && Math.abs(cp) > 30) issues.push(`draw goal but eval ${evalTxt}`);
      if (userMoves) {
        let km = null;
        try { km = new Chess(e.fen).move(e.keyMoves[0]); } catch { /* illegal */ }
        if (!km) issues.push(`first key move ${e.keyMoves[0]} is illegal`);
        else {
          const uci = km.from + km.to + (km.promotion ?? "");
          let kcp = pv["1"].move === uci ? top.cp : pv["2"]?.move === uci ? pv["2"].cp : null;
          if (kcp == null) kcp = (await search(e.fen, 1, uci))["1"]?.cp ?? -99999;
          if (top.cp - kcp > 15) issues.push(`key move ${e.keyMoves[0]} is ${(top.cp - kcp) / 100} pawns worse than ${bestSan}`);
        }
      }
    }
  }
  if (issues.length) failures++;
  rows.push({ id: e.id, goal: e.goal, eval: evalTxt, best: bestSan, key: e.keyMoves[0], result: issues.length ? "FAIL" : "ok", issues });
}
sf.stdin.write("quit\n");
fs.rmSync(tmp, { recursive: true, force: true });

const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad("position", 18)}${pad("goal", 6)}${pad("eval", 8)}${pad("best", 8)}${pad("key", 8)}result`);
for (const r of rows) console.log(`${pad(r.id, 18)}${pad(r.goal, 6)}${pad(r.eval, 8)}${pad(r.best, 8)}${pad(r.key, 8)}${r.result}${r.issues.length ? "  " + r.issues.join("; ") : ""}`);
console.log(failures ? `\n${failures} endgame(s) failed` : `\nAll ${rows.length} endgames verified at depth ${depth}`);
process.exit(failures ? 1 : 0);
