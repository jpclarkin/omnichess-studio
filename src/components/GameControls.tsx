import React, { useState } from "react";
import { RotateCw, Flag, Handshake, Undo2, Volume2, VolumeX, BarChart2, PlusCircle, Cpu, User } from "lucide-react";
import type { BotProfile } from "../types/chess";
import { cardSides, clockText, isLowTime } from "../services/clock";
import { LeaveGameDialog } from "./LeaveGameDialog";
import { resignConfirmCopy, resigningSide } from "./resignConfirm";

interface GameControlsProps {
  whiteTime: number;
  blackTime: number;
  turn: "w" | "b";
  isClockActive: boolean;
  bot?: BotProfile | null;
  playerColor?: "w" | "b";
  isMuted: boolean;
  onToggleMute: () => void;
  onFlipBoard: () => void;
  onResign: () => void;
  onDraw: () => void;
  onTakeback: () => void;
  onNewGame: () => void;
  onAnalyzeGame: () => void;
  canTakeback: boolean;
  isGameOver: boolean;
  /** Pass & Play: the side to move resigns, and the dialog names it. */
  passPlay?: boolean;
  /** Untimed game: no clock numbers, no low-time styling. */
  untimed?: boolean;
}

export const GameControls: React.FC<GameControlsProps> = ({
  whiteTime,
  blackTime,
  turn,
  isClockActive,
  bot,
  playerColor = "w",
  isMuted,
  onToggleMute,
  onFlipBoard,
  onResign,
  onDraw,
  onTakeback,
  onNewGame,
  onAnalyzeGame,
  canTakeback,
  isGameOver,
  passPlay = false,
  untimed = false,
}) => {
  const [confirmingResign, setConfirmingResign] = useState(false);
  const resignCopy = resignConfirmCopy(resigningSide(passPlay ? "pass-play" : "vs-computer", turn, playerColor), passPlay);

  const formatTime = (t: number) => clockText(t, untimed);

  // Cards are bound to a color: top = opponent, bottom = player.
  const sides = cardSides(playerColor);
  const clockOf = (c: "w" | "b") => (c === "w" ? whiteTime : blackTime);
  const topTime = clockOf(sides.top);
  const bottomTime = clockOf(sides.bottom);
  const isTopActive = turn === sides.top && isClockActive && !isGameOver;
  const isBottomActive = turn === sides.bottom && isClockActive && !isGameOver;

  return (
    <div className="flex flex-col gap-3 w-full bg-[#161821] p-4 rounded-xl border border-[#2d3342] shadow-xl">
      {/* Black / Opponent Card (narrow screens show this strip above the board instead) */}
      <div className="hidden lg:flex items-center justify-between bg-[#11131a] p-3 rounded-lg border border-[#232733]">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#222736] border border-[#333a4d] flex items-center justify-center">
            {bot ? <Cpu className="w-4 h-4 text-sky-400" /> : <User className="w-4 h-4 text-slate-400" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-white text-xs">{bot ? bot.name : "Player 2"}</span>
              {bot && (
                <span className="text-[10px] font-mono font-medium bg-[#222736] text-sky-300 px-1.5 py-0.2 rounded border border-[#333a4d]">
                  {bot.strengthLabel}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              {bot ? bot.level : sides.top === "w" ? "White Pieces" : "Black Pieces"}
            </p>
          </div>
        </div>

        {/* Opponent clock */}
        <div
          className={`px-3 py-1.5 rounded-lg font-mono font-bold text-base border transition-all ${
            isTopActive
              ? isLowTime(topTime, untimed)
                ? "bg-red-950/80 text-red-300 border-red-500 animate-pulse ring-1 ring-red-500/50"
                : "bg-emerald-950/80 text-emerald-300 border-emerald-500/80 shadow"
              : "bg-[#1c202c] text-slate-400 border-[#2a3040]"
          }`}
        >
          {formatTime(topTime)}
        </div>
      </div>

      {/* Action Buttons Bar */}
      <div className="grid grid-cols-5 gap-1.5 bg-[#11131a] p-1.5 rounded-lg border border-[#232733]">
        <button
          onClick={onFlipBoard}
          title="Flip Board Orientation"
          className="flex flex-col items-center justify-center p-2 rounded hover:bg-[#222736] text-slate-300 hover:text-white transition cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5 mb-0.5" />
          <span className="text-[10px] font-medium">Flip</span>
        </button>
        <button
          onClick={onTakeback}
          disabled={!canTakeback || isGameOver}
          title="Undo Last Move"
          className="flex flex-col items-center justify-center p-2 rounded hover:bg-[#222736] text-slate-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
        >
          <Undo2 className="w-3.5 h-3.5 mb-0.5" />
          <span className="text-[10px] font-medium">Undo</span>
        </button>
        <button
          onClick={onDraw}
          disabled={isGameOver}
          title="Offer or Claim Draw"
          className="flex flex-col items-center justify-center p-2 rounded hover:bg-[#222736] text-slate-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
        >
          <Handshake className="w-3.5 h-3.5 mb-0.5" />
          <span className="text-[10px] font-medium">Draw</span>
        </button>
        <button
          onClick={() => setConfirmingResign(true)}
          disabled={isGameOver}
          title="Resign Current Game"
          className="flex flex-col items-center justify-center p-2 rounded hover:bg-red-950/40 text-red-400 hover:text-red-300 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-red-400 transition cursor-pointer"
        >
          <Flag className="w-3.5 h-3.5 mb-0.5" />
          <span className="text-[10px] font-medium">Resign</span>
        </button>
        <button
          onClick={onToggleMute}
          title={isMuted ? "Unmute Sound" : "Mute Sound"}
          className="flex flex-col items-center justify-center p-2 rounded hover:bg-[#222736] text-slate-300 hover:text-white transition cursor-pointer"
        >
          {isMuted ? <VolumeX className="w-3.5 h-3.5 mb-0.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 mb-0.5" />}
          <span className="text-[10px] font-medium">{isMuted ? "Muted" : "Sound"}</span>
        </button>
      </div>

      {/* White / User Card (narrow screens show this strip below the board instead) */}
      <div className="hidden lg:flex items-center justify-between bg-[#11131a] p-3 rounded-lg border border-[#232733]">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#222736] border border-[#333a4d] flex items-center justify-center">
            <User className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <div className="font-semibold text-white text-xs">Player</div>
            <div className="text-[11px] text-slate-400">
              Playing as {playerColor === "w" ? "White" : "Black"}
            </div>
          </div>
        </div>

        {/* Player clock */}
        <div
          className={`px-3 py-1.5 rounded-lg font-mono font-bold text-base border transition-all ${
            isBottomActive
              ? isLowTime(bottomTime, untimed)
                ? "bg-red-950/80 text-red-300 border-red-500 animate-pulse ring-1 ring-red-500/50"
                : "bg-emerald-950/80 text-emerald-300 border-emerald-500/80 shadow"
              : "bg-[#1c202c] text-slate-400 border-[#2a3040]"
          }`}
        >
          {formatTime(bottomTime)}
        </div>
      </div>

      {/* Primary Action Buttons */}
      <div className="flex gap-2">
        <button
          onClick={onNewGame}
          className="flex-1 py-2 px-3 bg-[#222736] hover:bg-[#2c3245] text-slate-200 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 border border-[#333a4d] transition shadow cursor-pointer"
        >
          <PlusCircle className="w-3.5 h-3.5 text-slate-400" />
          New Game
        </button>
        <button
          onClick={onAnalyzeGame}
          className="flex-1 py-2 px-3 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2 shadow border border-emerald-500/50 transition cursor-pointer"
        >
          <BarChart2 className="w-3.5 h-3.5" />
          Game Review
        </button>
      </div>
      {confirmingResign && !isGameOver && (
        <LeaveGameDialog
          title={resignCopy.title}
          message={resignCopy.message}
          stayLabel="Keep playing"
          leaveLabel="Resign"
          onStay={() => setConfirmingResign(false)}
          onLeave={() => {
            setConfirmingResign(false);
            onResign();
          }}
        />
      )}
    </div>
  );
};

interface BoardClockProps {
  position: "top" | "bottom";
  whiteTime: number;
  blackTime: number;
  turn: "w" | "b";
  isClockActive: boolean;
  bot?: BotProfile | null;
  playerColor?: "w" | "b";
  isGameOver: boolean;
  /** Review: override the side labels (real usernames, "Stockfish"). */
  labels?: { w: { name: string; sub: string }; b: { name: string; sub: string } } | null;
  /** Review of a stored game: no clock to show. */
  hideClock?: boolean;
  untimed?: boolean;
}

/** Compact name + clock strip shown directly above (opponent) / below (player) the board on narrow
 *  screens; from `lg` up the cards in GameControls are used instead. */
export const BoardClock: React.FC<BoardClockProps> = ({
  position,
  whiteTime,
  blackTime,
  turn,
  isClockActive,
  bot,
  playerColor = "w",
  isGameOver,
  labels,
  hideClock,
  untimed = false,
}) => {
  const sides = cardSides(playerColor);
  const color = position === "top" ? sides.top : sides.bottom;
  const time = color === "w" ? whiteTime : blackTime;
  const active = turn === color && isClockActive && !isGameOver;
  const name = labels ? labels[color].name : position === "top" ? (bot ? bot.name : "Player 2") : "Player";
  const sub = labels ? labels[color].sub : position === "top" && bot ? bot.level : color === "w" ? "White" : "Black";
  const text = clockText(time, untimed);
  return (
    <div className={`${hideClock && labels ? "" : "lg:hidden"} w-full max-w-[var(--board-size)] flex items-center justify-between bg-[#11131a] px-3 py-1 rounded-lg border border-[#232733] my-1`}>
      <div className="flex items-center gap-2 min-w-0 text-xs">
        {position === "top" && bot ? (
          <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        ) : (
          <User className={`w-3.5 h-3.5 shrink-0 ${position === "top" ? "text-slate-400" : "text-emerald-400"}`} />
        )}
        <span className="font-semibold text-white truncate">{name}</span>
        <span className="text-[11px] text-slate-400 truncate">{sub}</span>
      </div>
      {!hideClock && (
      <div
        className={`px-2.5 py-0.5 rounded-lg font-mono font-bold text-sm border transition-all ${
          active
            ? isLowTime(time, untimed)
              ? "bg-red-950/80 text-red-300 border-red-500 animate-pulse ring-1 ring-red-500/50"
              : "bg-emerald-950/80 text-emerald-300 border-emerald-500/80 shadow"
            : "bg-[#1c202c] text-slate-400 border-[#2a3040]"
        }`}
      >
        {text}
      </div>
      )}
    </div>
  );
};
