#!/usr/bin/env node
/**
 * Bot ladder consistency check: engine-vs-engine matches between the app's bot profiles at the app's
 * real settings (same UCI option mapping as stockfishService, same think-time policy as App.tsx).
 *
 *   npm run bot:ladder -- --games 10 --pairs adjacent --tc 10+0 --seed 1 [--jobs 4] [--hash 16]
 *
 * Needs Node >= 22.6 (imports the TypeScript sources directly). Clocks are simulated: each move
 * subtracts the movetime it was given and adds the increment. Games are capped at 120 plies (draw).
 * Each pairing uses two engine child processes (the one-worker rule applies to the UI only).
 * Results are also written to scripts/.cache/bot-ladder.json.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { BOT_PROFILES } from "../src/data/bots.ts";
import { botThinkMs } from "../src/services/botThinkTime.ts";
import { eloDiff, scoreFraction, ladderVerdict } from "../src/services/ratingMath.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? "true" : all[i + 1]]] : acc), []),
);
const GAMES = Number(args.games ?? 10);
const PAIRS = args.pairs ?? "adjacent";
const TC_STR = args.tc ?? "10+0";
const SEED = Number(args.seed ?? 1);
const JOBS = Number(args.jobs ?? 4);
const HASH = Number(args.hash ?? 16);
const MAX_PLY = 120;
const [minutes, increment] = TC_STR.split("+").map(Number);
if (!(minutes > 0) || !(increment >= 0)) { console.error(`bad --tc "${TC_STR}" (expected e.g. 10+0)`); process.exit(2); }
const category = minutes < 3 ? "bullet" : minutes < 10 ? "blitz" : minutes < 15 ? "rapid" : "classical";
const timeControl = { minutes, increment, category };

// Bots ordered weakest to strongest (the file's order is the ladder).
const bots = BOT_PROFILES;

// ~10 starting positions after 4 plies.
const OPENINGS = [
  "e4 e5 Nf3 Nc6", "e4 c5 Nf3 d6", "d4 d5 c4 e6", "d4 Nf6 c4 e6", "e4 e6 d4 d5",
  "c4 e5 Nc3 Nf6", "Nf3 d5 g3 Nf6", "e4 c6 d4 d5", "d4 Nf6 Bg5 Ne4", "e4 d6 d4 Nf6",
].map((s) => { const c = new Chess(); s.split(" ").forEach((m) => c.move(m)); return c.fen(); });

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const rand = rng(SEED);
const openingOrder = OPENINGS.map((f) => [rand(), f]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omnichess-ladder-"));
const sfDir = path.join(root, "public", "stockfish");
fs.copyFileSync(path.join(sfDir, "stockfish.js"), path.join(dir, "stockfish.cjs"));
fs.copyFileSync(path.join(sfDir, "stockfish.wasm"), path.join(dir, "stockfish.wasm"));

class Engine {
  constructor() {
    this.p = spawn("node", [path.join(dir, "stockfish.cjs")], { cwd: dir });
    this.buf = ""; this.waiters = [];
    this.p.stdout.on("data", (d) => {
      this.buf += d; let i;
      while ((i = this.buf.indexOf("\n")) >= 0) { const l = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1); this.waiters.slice().forEach((w) => w(l)); }
    });
  }
  run(cmd, until, ms = 90000) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error(`engine timeout after "${cmd.split("\n").pop()}"`)), ms);
      const w = (l) => { if (until(l)) { clearTimeout(t); this.waiters = this.waiters.filter((x) => x !== w); res(l); } };
      this.waiters.push(w);
      this.p.stdin.write(cmd + "\n");
    });
  }
  async init() { await this.run("uci", (l) => l === "uciok"); await this.run(`setoption name Hash value ${HASH}\nisready`, (l) => l === "readyok"); }
  /** Same mapping as stockfishService.runNext. */
  async best(fen, bot, movetime) {
    const e = bot.engine;
    const opts = e.elo
      ? ["UCI_LimitStrength true", `UCI_Elo ${Math.round(e.elo)}`, "Skill Level 20"]
      : e.skill != null ? ["UCI_LimitStrength false", `Skill Level ${Math.max(0, Math.min(20, Math.round(e.skill)))}`]
      : ["UCI_LimitStrength false", "Skill Level 20"];
    const lines = ["MultiPV 1", ...opts].map((o) => (o.startsWith("Skill Level") ? `setoption name Skill Level value ${o.slice(12)}` : `setoption name ${o.split(" ")[0]} value ${o.split(" ")[1]}`));
    const l = await this.run(`${lines.join("\n")}\nposition fen ${fen}\ngo movetime ${movetime}`, (x) => x.startsWith("bestmove"), movetime + 15000);
    return l.split(" ")[1];
  }
  quit() { try { this.p.stdin.write("quit\n"); this.p.kill(); } catch { /* already gone */ } }
}

/** Plays one game; returns "w" | "b" | "d" (winner colour). */
async function playGame(white, black, startFen, engines) {
  const game = new Chess(startFen);
  const clocks = { w: minutes * 60_000, b: minutes * 60_000 };
  const bot = { w: white, b: black };
  for (const e of engines) await e.run("ucinewgame\nisready", (l) => l === "readyok");
  while (!game.isGameOver() && game.history().length < MAX_PLY) {
    if (game.isDraw()) break;
    const side = game.turn();
    const b = bot[side];
    const movetime = botThinkMs({
      baseMs: b.engine.movetime, timeControl, remainingMs: clocks[side], opponentRemainingMs: clocks[side === "w" ? "b" : "w"],
      ply: game.history().length, isEngineFull: b.engine.elo == null && b.engine.skill == null, legalMoveCount: game.moves().length,
    });
    const uci = await engines[side === "w" ? 0 : 1].best(game.fen(), b, movetime);
    clocks[side] -= movetime; // simulated clock; the policy keeps it positive
    if (clocks[side] <= 0) return side === "w" ? "b" : "w";
    clocks[side] += increment * 1000;
    if (!game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })) throw new Error(`illegal move ${uci} in ${game.fen()}`);
  }
  if (game.isCheckmate()) return game.turn() === "w" ? "b" : "w";
  return "d";
}

async function playPairing(upper, lower) {
  const engines = [new Engine(), new Engine()];
  await Promise.all(engines.map((e) => e.init()));
  let w = 0, d = 0, l = 0; // from the upper bot's point of view
  try {
    for (let i = 0; i < GAMES; i++) {
      const fen = openingOrder[Math.floor(i / 2) % openingOrder.length];
      const upperWhite = i % 2 === 0;
      let r;
      for (let attempt = 0; ; attempt++) {
        try { r = upperWhite ? await playGame(upper, lower, fen, engines) : await playGame(lower, upper, fen, engines); break; }
        catch (err) {
          // An engine process stalled (e.g. a busy machine): restart both and replay this game once.
          if (attempt >= 1) throw err;
          console.warn(`  retrying game ${i + 1} of ${upper.strengthLabel} vs ${lower.strengthLabel}: ${err.message}`);
          engines.forEach((e) => e.quit());
          engines[0] = new Engine(); engines[1] = new Engine();
          await Promise.all(engines.map((e) => e.init()));
        }
      }
      if (r === "d") d++; else if ((r === "w") === upperWhite) w++; else l++;
    }
  } finally { engines.forEach((e) => e.quit()); }
  return { upper: upper.id, lower: lower.id, upperLabel: upper.strengthLabel, lowerLabel: lower.strengthLabel, w, d, l };
}

const pairs = [];
if (PAIRS === "all") { for (let i = 1; i < bots.length; i++) for (let j = 0; j < i; j++) pairs.push([bots[i], bots[j]]); }
else for (let i = 1; i < bots.length; i++) pairs.push([bots[i], bots[i - 1]]);

console.log(`Bot ladder: ${pairs.length} pairings x ${GAMES} games, tc ${TC_STR} (${category}), seed ${SEED}, jobs ${JOBS}`);
const started = Date.now();
const results = new Array(pairs.length);
let next = 0;
await Promise.all(Array.from({ length: Math.min(JOBS, pairs.length) }, async () => {
  while (next < pairs.length) {
    const k = next++;
    results[k] = await playPairing(...pairs[k]);
    const r = results[k];
    console.log(`  done ${r.upperLabel} vs ${r.lowerLabel}: +${r.w} =${r.d} -${r.l}`);
  }
}));
fs.rmSync(dir, { recursive: true, force: true });

const rows = results.map((r) => {
  const n = r.w + r.d + r.l, score = scoreFraction(r.w, r.d, r.l);
  return { ...r, games: n, score, elo: eloDiff(score, n) };
});
console.log(`\n${"Upper".padEnd(20)} ${"Lower".padEnd(20)} W-D-L     Score   Elo diff`);
for (const r of rows) {
  console.log(`${r.upperLabel.padEnd(20)} ${r.lowerLabel.padEnd(20)} ${`${r.w}-${r.d}-${r.l}`.padEnd(9)} ${(r.score * 100).toFixed(1).padStart(5)}%  ${(r.elo >= 0 ? "+" : "") + r.elo.toFixed(0)}`);
}
const adj = rows.filter((r) => { const ui = bots.findIndex((b) => b.id === r.upper); return bots[ui - 1]?.id === r.lower; });
const verdict = ladderVerdict(adj.map((r) => ({ upper: r.upperLabel, lower: r.lowerLabel, score: r.score })));
console.log(verdict.monotonic
  ? "\nVerdict: ladder is monotonic (each level beats the one below with >55%)."
  : `\nVerdict: NOT monotonic. Not above 55%: ${verdict.bad.map((p) => `${p.upper} over ${p.lower} (${(p.score * 100).toFixed(0)}%)`).join("; ")}.`);
console.log(`(${GAMES} games per pairing is a small sample; treat close calls as noise. ${Math.round((Date.now() - started) / 1000)}s)`);

const out = path.join(root, "scripts", ".cache", "bot-ladder.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ tc: TC_STR, games: GAMES, pairs: PAIRS, seed: SEED, monotonic: verdict.monotonic, rows }, null, 2));
process.exit(0);
