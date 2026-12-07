import React, { useEffect, useMemo, useRef, useState } from "react";
import { BookMarked, Compass, Route, Upload } from "lucide-react";
import { formatLine } from "../services/openingTree";
import {
  parseRepertoire,
  type ParsedRepertoire,
  type RepertoireColor,
  type RepertoireComparison,
  type RepertoireMiss,
} from "../services/repertoire";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const colorName = (c: RepertoireColor) => (c === "w" ? "White" : "Black");

interface ImportProps {
  color: RepertoireColor;
  /** The PGN currently saved for this color. */
  saved: string;
  parsed: ParsedRepertoire | null;
  /** Returns an error message, or null on success. */
  onSave: (pgn: string) => string | null;
  /** Cloud sync is on (signed in): the repertoire is also copied to the user's own Supabase project. */
  synced?: boolean;
  /** Non-blocking cloud problem; the repertoire is still saved in this browser. */
  syncNote?: string | null;
}

/** Paste or upload a PGN of your repertoire for one color. */
export const RepertoireImport: React.FC<ImportProps> = ({ color, saved, parsed, onSave, synced = false, syncNote = null }) => {
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(!saved);
  // Preview what the draft would import, so problems show before saving.
  const preview = useMemo(() => (draft.trim() ? parseRepertoire(draft, color) : null), [draft, color]);
  const dirty = draft !== saved;
  // A cloud sync can replace the saved text; follow it unless the user has unsaved edits.
  const prevSaved = useRef(saved);
  useEffect(() => {
    if (prevSaved.current !== saved) {
      setDraft((d) => (d === prevSaved.current ? saved : d));
      prevSaved.current = saved;
    }
  }, [saved]);

  const save = (text: string) => setError(onSave(text));

  return (
    <div className="bg-[#11131a] rounded-lg border border-[#232733]">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-2 p-3 text-left cursor-pointer"
      >
        <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
          <BookMarked className="w-3.5 h-3.5 text-violet-400" />
          My {colorName(color)} repertoire
        </span>
        <span className="text-[10px] font-mono text-slate-500">
          {parsed ? `${parsed.lines} ${parsed.lines === 1 ? "line" : "lines"} · ${parsed.positions} positions` : "not imported"}
        </span>
      </button>

      {open && (
        <div className="px-3 pb-3 flex flex-col gap-2">
          <p className="text-[10px] text-slate-500 leading-relaxed">
            Paste a PGN of your own repertoire as {colorName(color)}: a Lichess study export, or lines you wrote yourself. Variations
            and multiple chapters are fine. {synced ? "Saved in this browser and synced to your Supabase project." : "Saved in this browser."} It is compared with your games below.
          </p>
          <textarea
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            rows={6}
            spellCheck={false}
            placeholder={'[Event "Ruy Lopez"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 (3... Nf6 4. O-O) 4. Ba4 *'}
            className="w-full bg-[#0d0f17] text-slate-200 text-[11px] font-mono p-2 rounded-lg border border-[#2e3444] focus:outline-none focus:border-violet-500 resize-y"
          />
          {/* Fixed-height status area: messages come and go inside it, so the Save button never moves. */}
          <div aria-live="polite" className="flex flex-col gap-1">
            <p className="h-4 text-[10px] leading-4 text-slate-400 truncate">
              {preview
                ? `Reads as ${preview.lines} ${preview.lines === 1 ? "line" : "lines"}, ${preview.positions} positions${
                    preview.errors.length > 0 ? ` · ${preview.errors.length} problem${preview.errors.length === 1 ? "" : "s"}` : ""
                  }.`
                : ""}
            </p>
            <div className="h-20 overflow-y-auto">
              {preview && preview.errors.length > 0 && (
                <ul className="text-[10px] text-amber-300 list-disc pl-4">
                  {preview.errors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              )}
              {preview && preview.positions === 0 && (
                <p className="text-[10px] text-amber-300">No moves found. Check that this is PGN with at least one move.</p>
              )}
            </div>
          </div>
          <div role="alert" className="h-8 overflow-y-auto">
            {error ? (
              <p className="text-[11px] text-rose-400">{error}</p>
            ) : (
              synced && syncNote && <p className="text-[11px] text-amber-300">Cloud sync: {syncNote} Your repertoire is still saved in this browser.</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => save(draft.trim())}
              disabled={!dirty}
              className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-30 text-white transition cursor-pointer"
            >
              Save
            </button>
            <label className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#222736] hover:bg-[#2c3245] text-slate-200 border border-[#333a4d] flex items-center gap-1.5 transition cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Load .pgn file
              <input
                type="file"
                accept=".pgn,.txt,text/plain"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  void file.text().then((t) => {
                    setDraft(t);
                    setError(null);
                  });
                }}
              />
            </label>
            {saved && (
              <button
                onClick={() => {
                  setDraft("");
                  save("");
                }}
                className="text-[11px] text-slate-400 hover:text-rose-300 underline transition cursor-pointer ml-auto"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

function MissRow({ m, onLoadLine, tone }: { m: RepertoireMiss; onLoadLine: (sans: string[]) => void; tone: "me" | "them" }) {
  return (
    <div
      onClick={() => onLoadLine(m.lineSan)}
      className="p-2 rounded bg-[#171a24] hover:bg-[#202534] border border-[#242938] cursor-pointer transition"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-slate-300 truncate">
          {formatLine(m.lineSan) || "Start"}{" "}
          <strong className={tone === "me" ? "text-amber-300" : "text-sky-300"}>{m.san}</strong>
        </span>
        <span className="text-[10px] font-mono text-slate-400 shrink-0">
          {m.games}× · {pct(m.score)}
        </span>
      </div>
      <div className="text-[10px] text-slate-500 mt-0.5">
        {tone === "me" ? "Your repertoire plays" : "Your repertoire expects"}{" "}
        <strong className="font-mono text-violet-300">{m.expected.join(", ")}</strong>
      </div>
    </div>
  );
}

interface ReportProps {
  parsed: ParsedRepertoire | null;
  comparison: RepertoireComparison | null;
  color: RepertoireColor;
  /** Repertoire moves at the board's current position. */
  hereMoves: string[];
  onPlayMove: (san: string) => void;
  onLoadLine: (sans: string[]) => void;
}

/** Repertoire vs. your games: where you or your opponents left the prep. */
export const RepertoireReport: React.FC<ReportProps> = ({ parsed, comparison, color, hereMoves, onPlayMove, onLoadLine }) => {
  if (!parsed || parsed.positions === 0) return null;
  const deviations = comparison?.deviations.slice(0, 6) ?? [];
  const outOfPrep = comparison?.outOfPrep.slice(0, 6) ?? [];

  return (
    <div className="flex flex-col gap-3">
      {hereMoves.length > 0 && (
        <div className="bg-violet-950/30 border border-violet-500/30 rounded-lg p-2.5 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-300 flex items-center gap-1.5">
            <Route className="w-3.5 h-3.5 text-violet-400" />
            Your repertoire here:
          </span>
          <div className="flex gap-1 flex-wrap justify-end">
            {hereMoves.map((san) => (
              <button
                key={san}
                onClick={() => onPlayMove(san)}
                className="font-mono text-xs font-bold text-violet-200 bg-violet-950/70 hover:bg-violet-900 border border-violet-500/40 px-2 py-0.5 rounded transition cursor-pointer"
              >
                {san}
              </button>
            ))}
          </div>
        </div>
      )}

      {deviations.length > 0 && (
        <div className="bg-[#11131a] p-3 rounded-lg border border-[#232733]">
          <h4 className="text-xs font-semibold text-amber-300 uppercase tracking-wider mb-1 flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" />
            You left your repertoire
          </h4>
          <p className="text-[10px] text-slate-500 mb-2">
            Positions your repertoire covers where, as {colorName(color)}, you played a different move. Most frequent first.
          </p>
          <div className="flex flex-col gap-1">
            {deviations.map((m) => (
              <MissRow key={`${m.key}|${m.san}`} m={m} onLoadLine={onLoadLine} tone="me" />
            ))}
          </div>
        </div>
      )}

      {outOfPrep.length > 0 && (
        <div className="bg-[#11131a] p-3 rounded-lg border border-[#232733]">
          <h4 className="text-xs font-semibold text-sky-300 uppercase tracking-wider mb-1 flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" />
            Opponents left your prep
          </h4>
          <p className="text-[10px] text-slate-500 mb-2">Replies you met that your repertoire doesn't cover yet. Good candidates to add.</p>
          <div className="flex flex-col gap-1">
            {outOfPrep.map((m) => (
              <MissRow key={`${m.key}|${m.san}`} m={m} onLoadLine={onLoadLine} tone="them" />
            ))}
          </div>
        </div>
      )}

      {comparison && deviations.length === 0 && outOfPrep.length === 0 && (
        <p className="text-[11px] text-slate-500">None of your saved games left this repertoire where it has an answer.</p>
      )}
    </div>
  );
};
