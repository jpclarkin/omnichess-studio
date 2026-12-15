import React, { useEffect, useMemo, useState } from "react";
import { cloudSync } from "../services/cloudSync";
import { AlertTriangle, User, Users } from "lucide-react";
import { MIN_REPEATED_LEAK, buildOpeningTree, formatLine, formatMove, movesAt, moveScore, repeatedLeaks, type MoveStat } from "../services/openingTree";
import {
  bookStatus,
  compareToRepertoire,
  loadRepertoire,
  parseRepertoire,
  repertoireMovesAt,
  saveRepertoire,
  subscribeRepertoire,
  type BookStatus,
} from "../services/repertoire";
import { EXPECTED_LOW_SAMPLE, gapPoints, gapTone, isLowSample, moveExpected } from "../services/openingExpected";
import { RepertoireImport, RepertoireReport } from "./RepertoirePanel";
import { RepertoireSuggestions } from "./improve/RepertoireSuggestions";
import { computeRepertoireSuggestions, dismissSuggestion, loadDismissed, type RepertoireSuggestion } from "../services/repertoireSuggestions";
import { RecordLineSection } from "./improve/LineRecorder";
import { TheoryBuilderSection, type BuilderRequest } from "./improve/TheoryBuilder";
import type { BoardTheme } from "../types/chess";
import { useGames } from "./improve/hooks";

interface MyGamesOpeningsProps {
  /** Current board position. */
  fen: string;
  color: "w" | "b";
  onColorChange: (c: "w" | "b") => void;
  onPlayMove: (san: string) => void;
  /** Jump to the position reached by playing these SAN moves from the start. */
  onLoadLine: (sans: string[]) => void;
  theme?: BoardTheme;
  /** Opens the Accounts panel (Lichess token). */
  onOpenAccounts?: () => void;
  /** Open My improvement > Repertoire. */
  onPractiseRepertoire?: () => void;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function ResultBar({ m }: { m: MoveStat }) {
  const w = (m.wins / m.games) * 100;
  const d = (m.draws / m.games) * 100;
  const l = (m.losses / m.games) * 100;
  return (
    <div
      className="w-16 shrink-0 h-1.5 rounded-full overflow-hidden flex bg-[#1e222d]"
      title={`${m.wins} won, ${m.draws} drawn, ${m.losses} lost`}
    >
      <div className="bg-emerald-500 h-full" style={{ width: `${w}%` }} />
      <div className="bg-slate-500 h-full" style={{ width: `${d}%` }} />
      <div className="bg-rose-500 h-full" style={{ width: `${l}%` }} />
    </div>
  );
}

function BookBadge({ status, by, expected }: { status: BookStatus; by: MoveStat["by"]; expected: string[] }) {
  if (status === "unknown") return null;
  if (status === "book") {
    return (
      <span className="text-[10px] font-mono text-violet-300 bg-violet-950/60 border border-violet-500/30 px-1.5 rounded" title="In your repertoire">
        {by === "me" ? "book" : "prepared"}
      </span>
    );
  }
  return (
    <span
      className="text-[10px] font-mono text-amber-300 bg-amber-950/50 border border-amber-500/30 px-1.5 rounded"
      title={`Your repertoire ${by === "me" ? "plays" : "expects"}: ${expected.join(", ")}`}
    >
      {by === "me" ? "off book" : "unprepared"}
    </span>
  );
}

function ExpectedBadge({ m }: { m: MoveStat }) {
  const e = moveExpected(m);
  if (!e) return null;
  const low = isLowSample(e.games);
  const tone = low ? "neutral" : gapTone(gapPoints(e.actual, e.expected));
  const color = tone === "good" ? "text-emerald-400" : tone === "bad" ? "text-rose-400" : "text-slate-400";
  return (
    <span
      className={`text-[10px] font-mono whitespace-nowrap ${color} ${low ? "opacity-60 italic" : ""}`}
      title={`Expected score from the engine eval after move 12 (average win probability over ${e.games} analyzed ${e.games === 1 ? "game" : "games"} that reached it) vs your actual score in this line (the percentage on the right, ${pct(e.actual)}).${low ? ` Low sample (fewer than ${EXPECTED_LOW_SAMPLE} games).` : ""}`}
    >
      exp {pct(e.expected)}
    </span>
  );
}

function MoveRow({ m, onPlay, status, expected }: { m: MoveStat; onPlay: (san: string) => void; status: BookStatus; expected: string[] }) {
  const best = [...m.bestAlternatives.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return (
    <div
      onClick={() => onPlay(m.san)}
      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 p-2 rounded-lg bg-[#141722] hover:bg-[#1d2232] border border-[#242938] cursor-pointer transition group"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-mono font-bold text-white text-xs group-hover:text-emerald-400 transition">{m.san}</span>
        <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap">
          {m.games} {m.games === 1 ? "game" : "games"}
        </span>
        <BookBadge status={status} by={m.by} expected={expected} />
        {m.mistakes > 0 && (
          <span
            className="flex items-center gap-1 text-[10px] text-amber-300 font-mono bg-amber-950/50 border border-amber-500/30 px-1.5 rounded"
            title={best ? `Flagged as a mistake ${m.mistakes}×; the engine preferred ${best}` : `Flagged as a mistake ${m.mistakes}×`}
          >
            <AlertTriangle className="w-3 h-3" />
            {m.mistakes}×{best ? ` → ${best}` : ""}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <ResultBar m={m} />
        <ExpectedBadge m={m} />
        <span className="font-mono text-[11px] text-slate-300 w-9 text-right">{pct(moveScore(m))}</span>
      </div>
    </div>
  );
}

export const MyGamesOpenings: React.FC<MyGamesOpeningsProps> = ({ fen, color, onColorChange, onPlayMove, onLoadLine, theme, onOpenAccounts, onPractiseRepertoire }) => {
  // Built here (not in the Explorer) so the work only happens while this tab is open.
  const { games, loading } = useGames();
  const tree = useMemo(() => buildOpeningTree(games), [games]);
  const { shown: leaks, single: singleSlips } = useMemo(() => repeatedLeaks(tree.leaks, color), [tree, color]);
  const { node, moves } = movesAt(tree, color, fen);
  const mine = moves.filter((m) => m.by === "me");
  const theirs = moves.filter((m) => m.by === "opponent");
  const colorGames = tree.gamesByColor[color];

  const [stored, setStored] = useState(loadRepertoire);
  const parsed = useMemo(() => (stored[color].trim() ? parseRepertoire(stored[color], color) : null), [stored, color]);
  const comparison = useMemo(() => (parsed ? compareToRepertoire(tree, parsed.index, color) : null), [tree, parsed, color]);
  const index = parsed?.index ?? null;
  const hereMoves = repertoireMovesAt(index, color, fen);
  const status = (san: string) => bookStatus(index, color, fen, san);
  // A cloud sync can replace the stored text (another device edited it); re-read when that happens.
  useEffect(() => subscribeRepertoire(() => setStored(loadRepertoire())), []);

  const [dismissed, setDismissed] = useState(loadDismissed);
  const [builderRequest, setBuilderRequest] = useState<BuilderRequest | null>(null);
  // "Now" only matters in day-sized steps, so it is read when the inputs change, not on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const suggestions = useMemo(() => (loading ? [] : computeRepertoireSuggestions({ games, stored, now: Date.now(), dismissed })), [games, stored, dismissed, loading]);
  const buildSuggestion = (s: RepertoireSuggestion) => {
    if (s.colour !== color) onColorChange?.(s.colour);
    setBuilderRequest((r) => ({ nonce: (r?.nonce ?? 0) + 1, colour: s.colour, family: s.family }));
  };
  const [cloud, setCloud] = useState(() => cloudSync.getState());
  useEffect(() => cloudSync.subscribe(setCloud), []);
  const handleSaveRepertoire = (pgn: string) => {
    const err = saveRepertoire(color, pgn);
    if (!err) {
      setStored((prev) => ({ ...prev, [color]: pgn }));
      void cloudSync.syncRepertoire(); // no-op unless signed in; never blocks or throws
    }
    return err;
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex gap-1">
          {(["w", "b"] as const).map((c) => (
            <button
              key={c}
              onClick={() => onColorChange(c)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition cursor-pointer ${
                color === c ? "bg-[#202534] text-white border-[#2f3648]" : "text-slate-400 border-transparent hover:text-white"
              }`}
            >
              As {c === "w" ? "White" : "Black"}
            </button>
          ))}
        </div>
        <span className="text-[10px] text-slate-500 font-mono">
          {colorGames} {colorGames === 1 ? "game" : "games"} · {tree.analyzedByColor[color]}/{colorGames} analyzed
        </span>
      </div>

      <RepertoireImport key={color} color={color} saved={stored[color]} parsed={parsed} onSave={handleSaveRepertoire} synced={!!cloud.user} syncNote={cloud.repertoireError} />
      <RecordLineSection
        colour={color}
        onColourChange={onColorChange}
        saved={stored[color]}
        onSave={(c, text) => (c === color ? handleSaveRepertoire(text) : "Switch to that colour first.")}
        theme={theme}
      />
      <RepertoireSuggestions items={suggestions} onBuild={buildSuggestion} onDismiss={(s) => setDismissed(dismissSuggestion(s.id))} />
      <TheoryBuilderSection
        request={builderRequest}
        colour={color}
        onColourChange={onColorChange}
        games={games}
        saved={stored[color]}
        onSave={(c, text) => (c === color ? handleSaveRepertoire(text) : "Switch to that colour first.")}
        onOpenAccounts={onOpenAccounts}
        onPractise={onPractiseRepertoire}
      />

      {loading && <p className="text-[11px] text-slate-500">Reading your saved games…</p>}
      {!loading && tree.gamesUsed === 0 && (
        <p className="text-xs text-slate-400 bg-[#11131a] p-3 rounded-lg border border-[#232733] leading-relaxed">
          No saved games yet. Sync your Chess.com or Lichess account in the Improve tab, then your own opening tree shows up here.
        </p>
      )}

      <RepertoireReport
        parsed={parsed}
        comparison={comparison}
        color={color}
        hereMoves={hereMoves}
        onPlayMove={onPlayMove}
        onLoadLine={onLoadLine}
      />

      {leaks.length === 0 && singleSlips > 0 && (
        <p className="text-[11px] text-slate-500">
          No opening mistake repeated yet. {singleSlips === 1 ? "One single slip isn't" : `${singleSlips} single slips aren't`} listed: this section shows only mistakes you have made at least {MIN_REPEATED_LEAK} times in the same position.
        </p>
      )}
      {leaks.length > 0 && (
        <div className="bg-[#11131a] p-3 rounded-lg border border-[#232733]">
          <h4 className="text-xs font-semibold text-amber-300 uppercase tracking-wider mb-1 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            Where you slip in the opening
          </h4>
          <p className="text-[10px] text-slate-500 mb-2">
            Your own moves the engine graded as mistakes within the first 12 moves, only ones you have repeated (at least {MIN_REPEATED_LEAK} times in the same position), most repeated first. Click one to set up the position.
          </p>
          <div className="flex flex-col gap-1">
            {leaks.map((l) => (
              <div
                key={`${l.key}|${l.san}`}
                onClick={() => onLoadLine(l.lineSan)}
                className="p-2 rounded bg-[#171a24] hover:bg-[#202534] border border-[#242938] cursor-pointer transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-[11px] text-slate-300 min-w-0 break-words">
                    {formatLine(l.lineSan)} <strong className="text-amber-300 font-bold whitespace-nowrap">{formatMove(l.lineSan, l.san)}?</strong>
                  </span>
                  <span className="text-[10px] font-mono text-amber-300 shrink-0">
                    {l.mistakes}× in {l.games}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  {l.bestSan ? <>Engine prefers <strong className="font-mono text-emerald-400">{l.bestSan}</strong> · </> : null}
                  avg −{Math.round(l.avgWinDrop * 100)}% win chance · you scored {pct(l.score)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {tree.analyzedGamesUsed === 0 && tree.gamesUsed > 0 && (
        <p className="text-[11px] text-slate-500">Your games aren't analyzed yet, so mistakes can't be shown. Run analysis from the Improve tab.</p>
      )}

      {tree.gamesUsed > 0 && (
        <>
          {!node && (
            <p className="text-xs text-slate-400 bg-[#11131a] p-3 rounded-lg border border-[#232733]">
              None of your games as {color === "w" ? "White" : "Black"} reached this position (or it is past move 12).
            </p>
          )}
          {mine.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-emerald-400" /> What you play here
              </h4>
              {mine.map((m) => <MoveRow key={m.san} m={m} onPlay={onPlayMove} status={status(m.san)} expected={hereMoves} />)}
            </div>
          )}
          {theirs.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-sky-400" /> What opponents play against you
              </h4>
              {theirs.map((m) => <MoveRow key={m.san} m={m} onPlay={onPlayMove} status={status(m.san)} expected={hereMoves} />)}
            </div>
          )}
          {node && (
            <p className="text-[10px] text-slate-500">
              Bars show your results (green win, grey draw, red loss); the percentage is your score in games that continued with that move.
            </p>
          )}
        </>
      )}
    </div>
  );
};
