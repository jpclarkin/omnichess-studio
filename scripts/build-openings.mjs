#!/usr/bin/env node
// Generates src/data/ecoPositions.generated.ts: a position (EPD) -> [ECO, name] table
// built from the lichess-org/chess-openings TSVs (a.tsv .. e.tsv, CC0).
//
// Usage:
//   node scripts/build-openings.mjs <dir-with-a.tsv-to-e.tsv> <source-commit-sha> [commit-date]
//
// To refresh: download a.tsv..e.tsv from the repo's master branch into an empty
// directory, then run this with that directory and the commit sha you fetched.
import { Chess } from "chess.js";
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const [dir, sha, date = ""] = process.argv.slice(2);
if (!dir || !sha) {
  console.error("usage: node scripts/build-openings.mjs <tsv-dir> <commit-sha> [commit-date]");
  process.exit(1);
}

const epdOf = (fen) => fen.split(" ").slice(0, 4).join(" ");

const table = new Map(); // epd -> [eco, name, plies]
let rows = 0;
let conflicts = 0;
for (const file of ["a", "b", "c", "d", "e"]) {
  const lines = readFileSync(join(dir, `${file}.tsv`), "utf8").split("\n").slice(1);
  for (const line of lines) {
    if (!line.trim()) continue;
    const [eco, name, pgn] = line.split("\t");
    const chess = new Chess();
    // Strip move numbers ("1." / "1...") and replay.
    for (const tok of pgn.split(/\s+/)) {
      if (!tok || /^\d+\.+$/.test(tok)) continue;
      chess.move(tok);
    }
    rows++;
    const epd = epdOf(chess.fen());
    const plies = chess.history().length;
    const prev = table.get(epd);
    if (prev) {
      conflicts++;
      // Same position reached by two table lines: keep the one with the longer line.
      if (plies <= prev[2]) continue;
    }
    table.set(epd, [eco, name, plies]);
  }
}

const body = [...table.entries()]
  .map(([epd, [eco, name]]) => `${JSON.stringify(epd)}:${JSON.stringify([eco, name])}`)
  .join(",\n");

const out = `// GENERATED FILE - DO NOT EDIT BY HAND.
// Source: https://github.com/lichess-org/chess-openings (a.tsv..e.tsv, CC0)
// Commit: ${sha}${date ? ` (${date})` : ""}
// Regenerate: download a.tsv..e.tsv into an empty directory, then run
//   node scripts/build-openings.mjs <dir> <commit-sha> [commit-date]
// Keys are EPDs (the first four FEN fields: placement, side to move, castling,
// en passant) so transpositions share one entry. ${table.size} positions from ${rows} table lines.

export const ECO_BY_EPD: Readonly<Record<string, readonly [eco: string, name: string]>> = {
${body}
};
`;

const target = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "ecoPositions.generated.ts");
writeFileSync(target, out);
console.log(`wrote ${target}: ${table.size} positions from ${rows} lines (${conflicts} shared positions)`);
