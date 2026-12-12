import React, { useLayoutEffect, useRef } from "react";
import { COACH_DRAWER_ID, COACH_HEADER_VAR, COACH_TOGGLE_ID } from "./coachLayout";
import { scrollChildIntoContainerX } from "../services/scrollIntoContainer";
import type { GameMode, BoardTheme } from "../types/chess";
import { Cpu, Users, BarChart2, Target, Crosshair, BookOpen, GraduationCap, Volume2, VolumeX, Palette, Bot } from "lucide-react";

interface NavbarProps {
  currentMode: GameMode;
  onSelectMode: (mode: GameMode) => void;
  theme: BoardTheme;
  onChangeTheme: (theme: BoardTheme) => void;
  isMuted: boolean;
  onToggleMute: () => void;
  /** Header coach button: toggles the docked coach panel. */
  onOpenCoach?: () => void;
  isCoachOpen?: boolean;
  /** e.g. "Stockfish 19 Lite WASM", or null while loading / unavailable. */
  engineLabel: string | null;
  engineError?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentMode,
  onSelectMode,
  theme,
  onChangeTheme,
  isMuted,
  onToggleMute,
  onOpenCoach,
  isCoachOpen = false,
  engineLabel,
  engineError,
}) => {
  const navRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  // Publish the measured header height so the coach panel can dock right below it (wraps to 2 rows on narrow screens).
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(COACH_HEADER_VAR, `${header.offsetHeight}px`);
    publish();
    if (typeof ResizeObserver === "undefined") return () => root.style.removeProperty(COACH_HEADER_VAR);
    const ro = new ResizeObserver(publish);
    ro.observe(header);
    return () => {
      ro.disconnect();
      root.style.removeProperty(COACH_HEADER_VAR);
    };
  }, []);
  const firstReveal = useRef(true);
  // Keep the active tab fully visible in the one-row scrolling strip whenever it changes (taps, code-driven
  // navigation, first load). Scrolls only the strip, never the page.
  useLayoutEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active) return;
    scrollChildIntoContainerX(nav, active, 24, firstReveal.current);
    firstReveal.current = false;
  }, [currentMode]);

  const modes: { id: GameMode; label: string; icon: React.ReactNode }[] = [
    { id: "vs-computer", label: "Play vs Engine", icon: <Cpu className="w-4 h-4" /> },
    { id: "pass-play", label: "Pass & Play", icon: <Users className="w-4 h-4" /> },
    { id: "analysis", label: "Game Review", icon: <BarChart2 className="w-4 h-4" /> },
    { id: "training", label: "My Improvement", icon: <GraduationCap className="w-4 h-4" /> },
    { id: "puzzles", label: "Tactics Trainer", icon: <Target className="w-4 h-4" /> },
    { id: "engine-match", label: "Engine Trainer", icon: <Crosshair className="w-4 h-4" /> },
    { id: "openings", label: "Opening Explorer", icon: <BookOpen className="w-4 h-4" /> },
  ];

  const themes: { id: BoardTheme; label: string }[] = [
    { id: "emerald", label: "Emerald Classic" },
    { id: "wood", label: "Heritage Wood" },
    { id: "slate", label: "Tournament Slate" },
    { id: "cyberpunk", label: "High Contrast" },
  ];

  return (
    <header ref={headerRef} className="w-full bg-[#11131a] border-b border-[#232733] sticky top-0 z-40 px-4 py-1.5 sm:py-2.5">
      {/* The controls group below is absolutely pinned to the header's top-right corner (= the viewport corner, since the
          header is full width and never padded by the coach). The header is full width with equal px-4 padding: brand at
          the left padding, controls at the right padding, and at 2xl the tabs are centered on the viewport. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {/* Brand */}
        <div className="flex items-center gap-3 min-h-9">
          <div className="hidden sm:flex w-8 h-8 rounded-lg bg-[#1a1d27] border border-[#2f3547] items-center justify-center text-emerald-400 font-bold text-lg select-none">
            ♞
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-white tracking-widest uppercase">OMNICHESS</span>
              <span
                className={`hidden sm:inline text-[10px] font-mono px-1.5 py-0.2 rounded font-semibold border ${
                  engineError ? "text-amber-300 border-amber-600/60 bg-amber-950/60" : "text-emerald-300 border-emerald-600/60 bg-emerald-950/60"
                }`}
                title={engineError ? "Stockfish could not start in this browser" : "Engine used for analysis and bots"}
              >
                {engineError ? "Engine unavailable" : engineLabel ?? "Loading engine…"}
              </span>
            </div>
            <p className="hidden 2xl:block text-[11px] text-slate-400">
              Play, review and improve from your own games
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav
          ref={navRef}
          aria-label="Main"
          className="[mask-image:linear-gradient(to_right,transparent,#000_12px,#000_calc(100%-12px),transparent)] 2xl:[mask-image:none] order-last w-full 2xl:absolute 2xl:left-1/2 2xl:-translate-x-1/2 2xl:order-none 2xl:w-auto flex flex-nowrap overflow-x-auto 2xl:overflow-visible 2xl:flex-wrap items-center justify-start sm:justify-center gap-1 bg-[#161821] p-1 rounded-lg border border-[#262a36]"
        >
          {modes.map((m) => {
            const isActive = currentMode === m.id;
            return (
              <button
                key={m.id}
                onClick={() => onSelectMode(m.id)}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? "bg-[#222736] text-white border border-[#373e52] shadow-sm"
                    : "text-slate-400 hover:text-slate-200 hover:bg-[#1c1f2b]"
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Utilities & Action Buttons */}
        <div className="absolute right-4 top-1.5 sm:top-2.5 flex items-center gap-2">
          {/* AI Coach Button */}
          {onOpenCoach && (
            <button
              id={COACH_TOGGLE_ID}
              type="button"
              onClick={onOpenCoach}
              aria-controls={COACH_DRAWER_ID}
              title={isCoachOpen ? "Close AI Coach" : "Open AI Coach"}
              aria-label={isCoachOpen ? "Close AI Coach" : "Open AI Coach"}
              aria-expanded={isCoachOpen}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 ${
                isCoachOpen
                  ? "bg-emerald-700 text-white border-emerald-300 shadow-inner"
                  : "bg-emerald-950/70 hover:bg-emerald-900/80 text-emerald-300 hover:text-white border-emerald-500/50"
              }`}
            >
              <Bot className={`w-3.5 h-3.5 ${isCoachOpen ? "text-white" : "text-emerald-400"}`} />
              <span className="hidden sm:inline">AI Coach</span>
            </button>
          )}

          {/* Board Theme */}
          <div className="flex items-center gap-1.5 bg-[#161821] px-2.5 py-1.5 rounded-lg border border-[#262a36]">
            <Palette className="hidden sm:block w-3.5 h-3.5 text-slate-400" />
            <select
              aria-label="Board theme"
              value={theme}
              onChange={(e) => onChangeTheme(e.target.value as BoardTheme)}
              className="bg-transparent text-xs text-slate-300 font-medium focus:outline-none cursor-pointer"
            >
              {themes.map((t) => (
                <option key={t.id} value={t.id} className="bg-[#161821] text-slate-200">
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          {/* Sound Toggle */}
          <button
            onClick={onToggleMute}
            title={isMuted ? "Enable Audio" : "Mute Audio"}
            className="p-1.5 bg-[#161821] hover:bg-[#222736] text-slate-300 hover:text-white rounded-lg border border-[#262a36] transition cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-slate-400" />}
          </button>
        </div>
      </div>
    </header>
  );
};
