import React, { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  aiCoachService,
  cancelCoachSearch,
  type CoachExtras,
  type CoachMessage,
  type OpenSourceModelId,
  DEFAULT_GROQ_MODEL,
  DEFAULT_CLAUDE_MODEL,
} from "../services/aiCoachService";
import { coachBoards, coachContextLocked, coachThreadKey, coachThreadTitle, describeCoachContext, describeReviewMove, type CoachContext } from "../services/coachContext";
import { claudeModelOptions } from "../services/claudeMessages";
import { coachGreeting } from "../services/coachPrompts";
import { CoachMarkdown } from "./CoachMarkdown";
import { COACH_DRAWER_ID, COACH_PANEL_POSITION, COACH_TOGGLE_ID, isModalDialogOpen, shouldCloseCoachOnKey } from "./coachLayout";
import { COACH_LOCKED_MESSAGE } from "../engine/engineHelpLock";
import {
  Bot,
  Lock,
  X,
  Send,
  Settings,
  Cpu,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";

interface AiCoachDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  /** Board on the active tab, read fresh each time (never cached), or null when the tab has none. */
  getBoard: () => CoachContext | null;
  /** Per-question extras (review move info, weaknesses). */
  getExtras: () => CoachExtras;
  /** Awaited before a question is sent (e.g. so the player profile is ready); should resolve within a few seconds. */
  prepare?: () => Promise<void>;
  /** A live game is in progress: the coach could name engine moves, so it stays closed (same rule as engine help). */
  locked?: boolean;
  /**
   * 'drawer' (default): fixed overlay/dock. 'tab': the same body is portalled into `slot` (the Review panel's Coach tab).
   * This component stays mounted in both, so the thread, drafts and settings survive a window resize between placements.
   */
  placement?: "drawer" | "tab";
  slot?: HTMLElement | null;
  /** Game Review navigation: shows a |< < > >| move bar under the context line. */
  reviewNav?: { ply: number; total: number; onFirst: () => void; onPrev: () => void; onNext: () => void; onLast: () => void };
}

let messageCounter = 0;
function makeMessage(sender: CoachMessage["sender"], rest: Pick<CoachMessage, "text" | "kind" | "positionNote" | "threadKey" | "threadTitle">): CoachMessage {
  messageCounter += 1;
  return {
    id: `${sender}-${messageCounter}`,
    sender,
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    ...rest,
  };
}

export const AiCoachDrawer: React.FC<AiCoachDrawerProps> = ({
  isOpen,
  onClose,
  getBoard,
  getExtras,
  prepare,
  locked: gameLocked = false,
  placement = "drawer",
  slot = null,
  reviewNav,
}) => {
  const [messages, setMessages] = useState<CoachMessage[]>(() => [
    {
      id: "welcome-1",
      sender: "coach",
      text: "",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [inputQuery, setInputQuery] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  // Settings always start collapsed when the coach (re)opens: reset during render, not in an effect.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) setShowSettings(false);
  }

  // Settings State
  const [settings, setSettings] = useState(() => aiCoachService.getSettings());
  // The engine picked in the dropdown but not yet applied; badges keep showing settings.selectedModel.
  const [draftModel, setDraftModel] = useState<OpenSourceModelId>(settings.selectedModel);
  const [apiKeyInput, setApiKeyInput] = useState(settings.apiKey || "");
  const [ollamaEndpoint, setOllamaEndpoint] = useState(settings.ollamaEndpoint || "http://localhost:11434");
  const [ollamaModel, setOllamaModel] = useState(settings.ollamaModel || "llama3.3");
  const [groqModel, setGroqModel] = useState(settings.groqModel || DEFAULT_GROQ_MODEL);
  const [claudeKeyInput, setClaudeKeyInput] = useState(settings.claudeApiKey || "");
  const [claudeModel, setClaudeModel] = useState(settings.claudeModel || DEFAULT_CLAUDE_MODEL);
  const [groqModels, setGroqModels] = useState<string[]>([]);
  const [groqModelsError, setGroqModelsError] = useState<string | null>(null);

  const loadGroqModels = async () => {
    setGroqModelsError(null);
    try {
      const list = await aiCoachService.listGroqModels(apiKeyInput.trim());
      setGroqModels(list);
      if (list.length && !list.includes(groqModel)) setGroqModel(list[0]);
    } catch (e) {
      setGroqModelsError((e as Error).message);
    }
  };

  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  // Non-modal panel: move focus in on open, give it back to the opener on close.
  useEffect(() => {
    if (!isOpen) return;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();
    return () => {
      const opener = openerRef.current;
      openerRef.current = null;
      // Give focus back to the header AI Coach button only if it was lost with the panel (Esc, close button).
      // When the user moved it on purpose, e.g. by toggling from the header button, leave it where they put it.
      const active = document.activeElement;
      const focusLost = !active || active === document.body;
      if (!focusLost) return;
      const toggle = document.getElementById(COACH_TOGGLE_ID);
      if (toggle) toggle.focus();
      else if (opener && opener.isConnected) opener.focus();
    };
  }, [isOpen]);

  // In the tab placement the slot element arrives after the first render: focus the message box once it is there.
  useEffect(() => {
    if (isOpen && slot) inputRef.current?.focus();
  }, [isOpen, slot]);

  useEffect(() => {
    if (isOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isOpen]);

  // Re-render when a tab publishes or clears its board (Show answer flips `answered`), so the suggested prompts follow it while the coach stays open.
  useSyncExternalStore(coachBoards.subscribe, coachBoards.version);

  // The lock follows the coach's context: only boards that show the live game are locked.
  const locked = gameLocked && coachContextLocked(isOpen ? getBoard() : null);

  useEffect(() => {
    if (!isOpen || locked) cancelCoachSearch();
  }, [isOpen, locked]);

  if (!isOpen) return null;

  const board = getBoard();
  const extras = getExtras();

  const handleSendMessage = async (queryToSend?: string) => {
    const text = (queryToSend || inputQuery).trim();
    if (!text || isThinking || locked) return;

    const asked = getBoard();
    const threadKey = coachThreadKey(asked);
    const threadTitle = coachThreadTitle(asked);
    const userMsg = makeMessage("user", { text, threadKey, threadTitle });

    setMessages((prev) => [...prev, userMsg]);
    if (!queryToSend) setInputQuery("");
    setIsThinking(true);

    try {
      // Only this context's earlier turns are history; other tabs' answers are not about this board.
      const history = messages.filter((m) => !m.threadKey || m.threadKey === threadKey);
      // Everything the coach knows about the student (profile, rating, Plan priorities, progress) goes with every
      // question, board or not; the board-specific parts of the extras are already empty when there is no board.
      if (prepare) await prepare().catch(() => undefined);
      const response = await aiCoachService.askCoach(text, history, asked, getExtras());
      // The board may have changed while the engine was thinking; the answer is for the position it was asked about.
      const now = getBoard();
      const changed = (now?.fen ?? null) !== (asked?.fen ?? null);
      const coachMsg = makeMessage("coach", {
        text: response.text,
        kind: response.kind,
        threadKey,
        threadTitle,
        positionNote: describeCoachContext(asked) + (changed ? " (the board has changed since)" : ""),
      });
      setMessages((prev) => [...prev, coachMsg]);
    } catch {
      const errorMsg = makeMessage("coach", {
        text: "I encountered an issue connecting to the inference engine. Please check your settings or switch to the built-in coach.",
      });
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsThinking(false);
    }
  };

  const handleSaveSettings = () => {
    aiCoachService.saveSettings({
      apiKey: apiKeyInput.trim(),
      groqModel: groqModel.trim() || DEFAULT_GROQ_MODEL,
      ollamaEndpoint: ollamaEndpoint.trim(),
      ollamaModel: ollamaModel.trim(),
      claudeApiKey: claudeKeyInput.trim(),
      claudeModel: claudeModel.trim() || DEFAULT_CLAUDE_MODEL,
      selectedModel: draftModel,
    });
    setSettings(aiCoachService.getSettings());
    setShowSettings(false);
  };

  const handleModelChange = (modelId: OpenSourceModelId) => {
    setDraftModel(modelId);
  };

  const suggestedPrompts = aiCoachService.getSuggestedPrompts({ board, hasGameSummary: !!extras.gameSummary, playedMove: extras.playedMove, engineMove: extras.engineMove, engineMatch: extras.engineMatch });

  const modelLabels: Record<OpenSourceModelId, string> = {
    "builtin-gm": "Built-in coach (offline, rule-based)",
    groq: `Groq • ${settings.groqModel || DEFAULT_GROQ_MODEL}`,
    "ollama-local": `Ollama • ${settings.ollamaModel || "llama3.3"}`,
    claude: `Claude • ${settings.claudeModel || DEFAULT_CLAUDE_MODEL}`,
  };

  const greetingText = coachGreeting(aiCoachService.hasLanguageModel() ? modelLabels[settings.selectedModel].replace(" • ", " (") + ")" : null);

  const inTab = placement === "tab";
  const closeKeys = (e: React.KeyboardEvent) => {
    if (shouldCloseCoachOnKey({ key: e.key, defaultPrevented: e.defaultPrevented, isComposing: e.nativeEvent.isComposing, dialogOpen: isModalDialogOpen() })) onClose();
  };

  const body = (
      <div className="flex flex-col h-full min-h-0">
        {/* Header */}
        <div className="p-3 sm:p-4 border-b border-[#252a37] bg-[#10121a] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 shrink-0 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white shadow-md">
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="text-sm font-bold text-white tracking-wide shrink-0">
                  AI Coach
                </h3>
                {aiCoachService.hasLanguageModel() ? (
                  <span className="text-[10px] font-mono text-emerald-300 max-w-full truncate border border-emerald-500/50 px-1.5 py-0.5 rounded bg-emerald-950/60 font-semibold">
                    {modelLabels[settings.selectedModel]}
                  </span>
                ) : (
                  <span className="text-[10px] font-mono text-amber-300 max-w-full truncate border border-amber-500/50 px-1.5 py-0.5 rounded bg-amber-950/40 font-semibold">
                    Template mode: no language model
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                Technical back-and-forth guidance & position clarifications
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                if (!showSettings) setDraftModel(settings.selectedModel);
                setShowSettings(!showSettings);
              }}
              className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-[#1f2432] transition cursor-pointer"
              title="Coach model settings"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              aria-label={inTab ? "Back to Engine tab" : "Close AI Coach"}
              title={inTab ? "Back to Engine (Esc)" : "Close (Esc)"}
              className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-[#1f2432] transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Settings Subpanel */}
        {showSettings && (
          <div className="bg-[#181b26] border-b border-[#2a3040] p-4 text-xs flex flex-col gap-3 animate-in slide-in-from-top-4 duration-150 shrink-0">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-white flex items-center gap-2">
                <Cpu className="w-4 h-4 text-emerald-400" />
                Coach model
              </h4>
              <button
                onClick={() => setShowSettings(false)}
                className="text-slate-400 hover:text-white"
              >
                Done
              </button>
            </div>

            <div>
              <label className="text-slate-300 font-semibold block mb-1">Select Inference Engine</label>
              <select
                value={draftModel}
                onChange={(e) => handleModelChange(e.target.value as OpenSourceModelId)}
                className="w-full bg-[#10121a] text-slate-200 border border-[#2d3446] rounded-lg p-2 font-mono text-xs focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                <option value="builtin-gm">Built-in coach (offline, rule-based templates)</option>
                <option value="groq">Groq-hosted open model (needs a free API key)</option>
                <option value="ollama-local">Local Ollama (runs on your computer)</option>
                <option value="claude">Claude (needs an Anthropic API key)</option>
              </select>
            </div>

            {draftModel === "ollama-local" ? (
              <div className="flex flex-col gap-2">
                <div>
                  <label className="text-slate-300 block mb-0.5">Ollama Endpoint URL</label>
                  <input
                    type="text"
                    value={ollamaEndpoint}
                    onChange={(e) => setOllamaEndpoint(e.target.value)}
                    placeholder="http://localhost:11434"
                    className="w-full bg-[#10121a] text-slate-200 border border-[#2d3446] rounded-lg p-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-0.5">Ollama Model Name</label>
                  <input
                    type="text"
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    placeholder="llama3.3 or deepseek-r1:7b"
                    className="w-full bg-[#10121a] text-slate-200 border border-[#2d3446] rounded-lg p-1.5 font-mono text-xs"
                  />
                </div>
              </div>
            ) : draftModel === "groq" ? (
              <div className="flex flex-col gap-2">
                <div>
                  <label className="text-slate-300 block mb-0.5">Groq API key</label>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="gsk_..."
                    className="w-full bg-[#10121a] text-slate-200 border border-[#2d3446] rounded-lg p-1.5 font-mono text-xs"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Get one at console.groq.com. It's saved unencrypted in this browser only. If a request fails, the
                    reply says so and the built-in coach answers instead.
                  </p>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-0.5">
                    <label className="text-slate-300">Model</label>
                    <button type="button" onClick={() => void loadGroqModels()} className="text-[10px] text-sky-300 cursor-pointer">
                      Load available models
                    </button>
                  </div>
                  {groqModels.length ? (
                    <select value={groqModel} onChange={(e) => setGroqModel(e.target.value)} className="w-full bg-[#10121a] text-slate-200 border border-[#2d3446] rounded-lg p-1.5 font-mono text-xs">
                      {groqModels.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={groqModel}
                      onChange={(e) => setGroqModel(e.target.value)}
                      className="w-full bg-[#10121a] text-slate-200 border border-[#2d3446] rounded-lg p-1.5 font-mono text-xs"
                    />
                  )}
                  {groqModelsError && <p className="text-[10px] text-amber-300 mt-1">Couldn't load models: {groqModelsError}</p>}
                </div>
              </div>
            ) : draftModel === "claude" ? (
              <div className="flex flex-col gap-2">
                <div>
                  <label className="text-slate-300 block mb-0.5" htmlFor="claude-api-key">Anthropic API key</label>
                  <input
                    id="claude-api-key"
                    type="password"
                    autoComplete="off"
                    value={claudeKeyInput}
                    onChange={(e) => setClaudeKeyInput(e.target.value)}
                    placeholder="sk-ant-..."
                    className="w-full bg-[#10121a] text-slate-200 border border-[#2d3446] rounded-lg p-1.5 font-mono text-xs"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Create one at console.anthropic.com. It is separate from a Claude subscription and billed per use, so set a
                    spend limit on it. It's saved unencrypted in this browser only and sent only to Anthropic. Your questions and
                    the board position go to Anthropic too. If a request fails, the reply says so and the built-in coach answers instead.
                  </p>
                </div>
                <div>
                  <label className="text-slate-300 block mb-0.5" htmlFor="claude-model">Model</label>
                  <select
                    id="claude-model"
                    value={claudeModel}
                    onChange={(e) => setClaudeModel(e.target.value)}
                    className="w-full bg-[#10121a] text-slate-200 border border-[#2d3446] rounded-lg p-1.5 font-mono text-xs cursor-pointer"
                  >
                    {claudeModelOptions(claudeModel).map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Haiku is the default: it answers quickly at a fraction of the cost. Prices are per million tokens, input / output.
                  </p>
                </div>
              </div>
            ) : null}

            <div className="flex justify-end pt-1">
              <button
                onClick={handleSaveSettings}
                className="px-3 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded font-semibold text-xs transition"
              >
                Apply Settings
              </button>
            </div>
          </div>
        )}

        {/* Context Awareness Bar */}
        <div className="bg-[#10121a] px-3 sm:px-4 py-1.5 sm:py-2 border-b border-[#212634] text-xs flex items-center justify-between gap-2 text-slate-300 shrink-0 min-w-0">
          <div className="flex items-center gap-2 truncate min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
            <span className="font-medium text-slate-300 truncate">
              {(board && describeReviewMove(extras, gameLocked)) || describeCoachContext(board)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] font-mono text-slate-400 bg-[#1a1d27] px-2 py-0.5 rounded border border-[#2c3243]">
              {aiCoachService.hasLanguageModel() ? modelLabels[settings.selectedModel].split(" ")[0] : "Template"}
            </span>
          </div>
        </div>

        {reviewNav && (
          <div className="bg-[#10121a] px-3 sm:px-4 py-1 border-b border-[#212634] flex items-center justify-between gap-2 shrink-0" role="group" aria-label="Move through the game">
            <div className="flex items-center gap-1">
              {([
                { label: "First move", icon: <ChevronsLeft className="w-4 h-4" />, onClick: reviewNav.onFirst, disabled: reviewNav.ply <= 1 },
                { label: "Previous move", icon: <ChevronLeft className="w-4 h-4" />, onClick: reviewNav.onPrev, disabled: reviewNav.ply <= 1 },
                { label: "Next move", icon: <ChevronRight className="w-4 h-4" />, onClick: reviewNav.onNext, disabled: reviewNav.ply >= reviewNav.total },
                { label: "Last move", icon: <ChevronsRight className="w-4 h-4" />, onClick: reviewNav.onLast, disabled: reviewNav.ply >= reviewNav.total },
              ]).map((b) => (
                <button
                  key={b.label}
                  type="button"
                  onClick={b.onClick}
                  disabled={b.disabled}
                  aria-label={b.label}
                  title={b.label}
                  className="p-1.5 rounded-lg hover:bg-[#202534] disabled:opacity-30 text-slate-300 hover:text-white transition cursor-pointer"
                >
                  {b.icon}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-mono text-slate-400">Ply {reviewNav.ply} / {reviewNav.total}</span>
          </div>
        )}

        {locked ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 p-6 text-center" role="status">
            <Lock className="w-6 h-6 text-amber-300" />
            <p className="text-sm font-semibold text-slate-200">The coach is locked during your game</p>
            <p className="text-xs text-slate-400 leading-relaxed max-w-xs">{COACH_LOCKED_MESSAGE}</p>
          </div>
        ) : (
          <>
        {/* Message Thread */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3.5">
          {messages.map((msg, i) => (
            <React.Fragment key={msg.id}>
            {msg.threadKey && msg.threadKey !== messages[i - 1]?.threadKey && (
              <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wide text-slate-500" role="separator" aria-label={msg.threadTitle}>
                <span className="h-px flex-1 bg-[#2d3446]" />
                <span className="truncate max-w-[70%]">{msg.threadTitle}</span>
                <span className="h-px flex-1 bg-[#2d3446]" />
              </div>
            )}
            <div
              className={`flex flex-col ${msg.sender === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-xs leading-relaxed [overflow-wrap:anywhere] min-w-0 ${
                  msg.sender === "user"
                    ? "bg-emerald-800 text-white rounded-br-none shadow"
                    : "bg-[#1d212d] text-slate-200 border border-[#2d3446] rounded-bl-none shadow-md"
                }`}
              >
                {msg.sender === "coach" ? <CoachMarkdown text={msg.id === "welcome-1" ? greetingText : msg.text} /> : <div className="font-sans whitespace-pre-wrap">{msg.text}</div>}
              </div>
              <span className="text-[10px] text-slate-500 mt-1 font-mono px-1">
                {msg.timestamp}
                {msg.positionNote ? ` · ${msg.positionNote}` : ""}
                {msg.kind === "template" ? " · template" : ""}
              </span>
            </div>
            </React.Fragment>
          ))}

          {isThinking && (
            <div className="flex items-start gap-2">
              <div className="bg-[#1d212d] border border-[#2d3446] rounded-2xl rounded-bl-none px-4 py-3 text-xs text-slate-400 flex items-center gap-2">
                <div className="flex gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:0.2s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:0.4s]" />
                </div>
                <span>Thinking…</span>
              </div>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Quick Clarification Chips */}
        <div className="p-2 sm:p-2.5 bg-[#10121a] border-t border-[#202533] flex items-center gap-1.5 overflow-x-auto overscroll-x-contain shrink-0">
          <span className="text-[10px] text-slate-400 uppercase font-mono font-semibold shrink-0">
            Ask Coach:
          </span>
          {suggestedPrompts.map((p, idx) => (
            <button
              key={idx}
              onClick={() => handleSendMessage(p)}
              disabled={isThinking}
              className="text-[11px] bg-[#1a1e2a] hover:bg-[#252b3b] text-emerald-300 hover:text-white px-2.5 py-1 rounded-full border border-emerald-500/30 hover:border-emerald-500 whitespace-nowrap transition cursor-pointer shrink-0 disabled:opacity-50"
            >
              {p}
            </button>
          ))}
        </div>

        {/* Input Bar */}
        <div className="p-3 bg-[#10121a] border-t border-[#242936] flex items-center gap-2 shrink-0">
          <input
            ref={inputRef}
            type="text"
            value={inputQuery}
            onChange={(e) => setInputQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage();
              }
            }}
            placeholder="Ask your coach about this move, tactical motifs, or training..."
            disabled={isThinking}
            className="flex-1 bg-[#181c26] text-slate-200 text-xs px-3.5 py-2.5 rounded-xl border border-[#2d3446] focus:outline-none focus:border-emerald-500"
          />

          <button
            onClick={() => handleSendMessage()}
            disabled={!inputQuery.trim() || isThinking}
            className="p-2.5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white rounded-xl transition shadow cursor-pointer shrink-0"
            title="Send inquiry"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
          </>
        )}
      </div>
  );

  if (inTab) {
    return slot ? createPortal(<div className="h-full" onKeyDown={closeKeys}>{body}</div>, slot) : null;
  }

  return (
    <aside
      role="complementary"
      aria-label="AI Coach"
      id={COACH_DRAWER_ID}
      onKeyDown={closeKeys}
      className={`${COACH_PANEL_POSITION} bg-[#141620] border-[#2e3444] shadow-2xl flex flex-col`}
    >
      {body}
    </aside>
  );
};
