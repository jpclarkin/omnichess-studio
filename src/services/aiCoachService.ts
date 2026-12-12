import { buildClaudeTurns, claudeErrorMessage, DEFAULT_CLAUDE_MODEL } from "./claudeMessages";
import { Chess } from "chess.js";
import type { DisplayGrade } from "../engine/gradeDisplay";
import { EngineCancelled, stockfishService } from "../engine/stockfishService";
import type { Score } from "../engine/grading";
import type { CoachContext } from "./coachContext";
import { whyMovePrompt } from "./coachPrompts";
import { isGameReviewRequest } from "./coachGameSummary";
import { buildCoachSkill } from "./coachSkill";
import { describeEngineMatchRound, type EngineMatchRound } from "./engineMatchCoach";
import { describeEvalGuessRound, type EvalGuessRound } from "./evalGuessCoach";

export const GAME_REVIEW_PROMPT = "Review this game with me";

/** The only suggestions offered for a puzzle or drill the student has not solved or revealed yet. */
export const HINT_PROMPTS = ["Give me a hint without the answer", "What kind of mistake is this?", "What should I check before moving here?"] as const;
/** A puzzle is not the player's own mistake, so its hint prompt asks about the theme instead. */
export const PUZZLE_HINT_PROMPTS = ["Give me a hint without the answer", "What theme should I look for?", "What should I check before moving here?"] as const;

/** What Stockfish said about the coached position (or why we have nothing). */
export type EngineFacts =
  | { status: "ok"; fen: string; depth: number; lines: { san: string; evalText: string; pvSan: string[] }[] }
  | { status: "unavailable" }
  | { status: "cancelled" }
  | { status: "game-over"; text: string }
  | { status: "no-board" };

/** Everything the coach is given for one question. The board comes from the active tab only. */
/** "6... h6" / "6. e4" when the number is known, else the bare SAN. */
function numberedSan(moveNumber: number | undefined, color: "w" | "b" | undefined, san: string): string {
  return moveNumber && color ? `${moveNumber}${color === "b" ? "..." : "."} ${san}` : san;
}

export interface CoachPromptContext {
  board: CoachContext | null;
  engine: EngineFacts;
  /** Only set in Game Review, for the viewed ply. */
  currentPly?: number;
  moveNumber?: number;
  /** The viewed move's SAN alone (no grade or engine data); the only review detail while engine help is locked. */
  reviewSan?: string;
  playedMove?: {
    san: string;
    /** Grade as the Review shows it (includes the display-only "excellent"). */
    grade: DisplayGrade;
    /** Eval AFTER the played move (centipawns, White's view). */
    eval: number;
    explanation?: string;
    /** Mover's colour, used to number the engine's preferred move like the played one. */
    color?: "w" | "b";
  };
  engineMove?: {
    san: string;
    /** Eval the engine's best line keeps, i.e. its top line in the position BEFORE the played move. */
    eval: number;
  };
  /** Engine match tab only, and only after the guess is in: the round to compare the guess with the engine's choice. */
  engineMatch?: EngineMatchRound;
  /** Engine Trainer's Guess the evaluation, only after the answer is in. */
  evalGuess?: EvalGuessRound;
  /** Which colour the student plays, when known ("w" or "b"). Safe to send while engine help is locked. */
  studentColor?: "w" | "b";
  /** Whole-game summary from summarizeGameForCoach. Only set in Game Review when engine help is not locked. */
  gameSummary?: string;
  /** Student's rating in the current game's time control when known, else their latest. */
  playerRating?: number;
  /** Compact player profile text from formatPlayerProfile (past games only). */
  playerProfile?: string;
  /** The student's own note on the viewed position (coachNoteLine). Never set for a live game while help is locked. */
  moveNote?: string;
  weaknesses?: string[];
  strengths?: string[];
  competenciesSummary?: string;
}

/** The part of the prompt context the caller supplies; the service adds `engine` itself. */
export type CoachExtras = Omit<CoachPromptContext, "board" | "engine">;

export interface CoachReply {
  text: string;
  /** "model" only when a real language model answered; otherwise fixed templates. */
  kind: "model" | "template";
  /** Position the answer was computed for (FEN), if any. */
  fen: string | null;
}

export function formatScore(s: Score): string {
  if (s.mate !== null) {
    if (s.mate === 0) return "checkmate";
    return `mate in ${Math.abs(s.mate)} for ${s.mate > 0 ? "White" : "Black"}`;
  }
  const pawns = s.cp / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}

/** "1. e4 e5 2. Nf3" from a SAN list. */
export function formatMoveList(sans: string[]): string {
  return sans.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(" ");
}

/**
 * Real Stockfish search of `board.fen` (MultiPV 3) through the shared singleton at high priority.
 * Never a fallback engine: if the engine is unavailable the reply says so. A result for any
 * other FEN than the one asked about is discarded.
 */
export async function gatherEngineFacts(board: CoachContext | null): Promise<EngineFacts> {
  if (!board) return { status: "no-board" };
  try {
    const g = new Chess(board.fen);
    if (g.isGameOver()) {
      const text = g.isCheckmate()
        ? `Checkmate: ${g.turn() === "w" ? "Black" : "White"} has won.`
        : "The game is over (draw), so there is no move to recommend.";
      return { status: "game-over", text };
    }
  } catch {
    return { status: "unavailable" };
  }
  try {
    const res = await stockfishService.analyze(board.fen, { depth: 14, multipv: 3 }, { priority: "high", key: "ai-coach" });
    if (res.fen !== board.fen) return { status: "cancelled" };
    if (res.source !== "stockfish" || !res.lines.length) return { status: "unavailable" };
    const lines = res.lines
      .filter((l) => l.pvSan[0])
      .map((l) => ({ san: l.pvSan[0], evalText: formatScore(l.score), pvSan: l.pvSan.slice(0, 6) }));
    if (!lines.length) return { status: "unavailable" };
    return { status: "ok", fen: board.fen, depth: res.depth, lines };
  } catch (e) {
    if (e instanceof EngineCancelled) return { status: "cancelled" };
    return { status: "unavailable" };
  }
}

/** Stop an in-flight coach search (drawer closed). */
export function cancelCoachSearch() {
  stockfishService.cancelKey("ai-coach");
}

/** Markdown describing the board and engine facts; used in the model prompt and in template replies. */
export function describeBoardFacts(ctx: CoachPromptContext): string {
  const b = ctx.board;
  if (!b) return "No board is available on this tab.";
  const side = b.fen.split(" ")[1] === "b" ? "Black" : "White";
  const lines: string[] = [];
  lines.push(`**Position** (${side} to move): \`${b.fen}\``);
  lines.push(
    b.movesSan.length
      ? `**Moves**: ${formatMoveList(b.movesSan)}`
      : "**Moves**: none from the standard start (starting or custom position)."
  );
  if (b.openingName) lines.push(`**Opening**: ${b.openingName}`);
  const e = ctx.engine;
  if (e.status === "ok") {
    const [best, ...rest] = e.lines;
    lines.push(`**Stockfish (depth ${e.depth})**: best move **${best.san}** (eval ${best.evalText}, White's view). Line: ${best.pvSan.join(" ")}`);
    if (rest.length) lines.push(`**Other candidates**: ${rest.map((l) => `${l.san} (${l.evalText})`).join(", ")}`);
  } else if (e.status === "unavailable") {
    lines.push("**Stockfish is not available in this browser right now**, so I can't give an engine-backed recommendation. Try reloading the page.");
  } else if (e.status === "cancelled") {
    lines.push("**The engine search was interrupted** (another request replaced it), so there is no engine recommendation in this answer.");
  } else if (e.status === "game-over") {
    lines.push(e.text);
  }
  return lines.join("\n\n");
}

/** Structured whole-game review built only from the game summary text (no language model). */
export function buildTemplateGameReview(summary: string): string {
  const lines = summary.split("\n");
  const find = (prefix: string) => lines.find((l) => l.startsWith(prefix))?.slice(prefix.length).trim();
  const momentStart = lines.findIndex((l) => /^(Key moments|.+'s key errors)/.test(l));
  const moments = lines.filter((l) => l.startsWith("- ") && !l.startsWith("- opponent "));
  const opp = lines.filter((l) => l.startsWith("- opponent "));
  const out: string[] = ["### Game review"];
  out.push(`**Who**: ${find("Student:") ?? "unknown"}`);
  const opening = find("Opening:");
  out.push(`**Opening**: ${opening ?? "not identified."}`);
  const result = find("Result:");
  if (result) out.push(`**Result**: ${result}`);
  const acc = find("Accuracy:");
  if (acc) out.push(`**Accuracy**: ${acc}`);
  const byPhase = find("Accuracy by phase:");
  if (byPhase) out.push(`**Accuracy by phase**: ${byPhase}`);
  for (const l of lines.filter((x) => /moves: /.test(x))) out.push(`**${l.replace(/\.$/, "").replace(": ", "**: ")}`);
  out.push("**Key moments**:");
  out.push(moments.length ? moments.join("\n") : momentStart >= 0 ? lines[momentStart] : "No major mistakes were found.");
  if (opp.length) out.push("**Opponent's biggest errors**:\n" + opp.join("\n"));
  out.push("Ask about any move above (for example \"Why was it a mistake?\") and step to it in the review for a deeper look. For a full written walkthrough, connect a language model in the settings.");
  return out.join("\n\n");
}

export interface CoachMessage {
  id: string;
  sender: "user" | "coach";
  text: string;
  timestamp: string;
  /** Coach messages: which kind of answer this is, and the position it was computed for. */
  kind?: "model" | "template";
  positionNote?: string;
  /** Which coach context (tab + board source) this message belongs to; see coachThreadKey. */
  threadKey?: string;
  threadTitle?: string;
}

export type OpenSourceModelId = "builtin-gm" | "groq" | "ollama-local" | "claude";

export { DEFAULT_CLAUDE_MODEL };
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

export interface CoachSettings {
  selectedModel: OpenSourceModelId;
  /** Groq API key. Stored unencrypted in this browser's localStorage. */
  apiKey?: string;
  /** Groq model id, e.g. "openai/gpt-oss-120b". Use listGroqModels() to see what's available. */
  groqModel?: string;
  ollamaEndpoint?: string;
  ollamaModel?: string;
  /** Anthropic API key for the Claude option. Stored unencrypted in this browser's localStorage. */
  claudeApiKey?: string;
  /** Claude model id; DEFAULT_CLAUDE_MODEL when empty. */
  claudeModel?: string;
}

const SETTINGS_KEY = "omnichess_ai_coach_settings_v1";

const TEMPLATE_NOTICE = "*Template answer: no language model is connected, so this is built from the engine data and fixed text.*";

class AiCoachService {
  private settings: CoachSettings = {
    selectedModel: "builtin-gm",
    ollamaEndpoint: "http://localhost:11434",
    ollamaModel: "llama3.3",
  };

  constructor() {
    this.loadSettings();
  }

  private loadSettings() {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem(SETTINGS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        // Migrate per-model ids from earlier versions to the single Groq option.
        if (["llama-3.3-70b", "deepseek-r1-70b", "qwen-2.5-72b"].includes(parsed.selectedModel)) {
          parsed.selectedModel = "groq";
        }
        this.settings = { ...this.settings, ...parsed };
      }
    } catch (e) {
      console.warn("Could not load coach settings:", e);
    }
  }

  public saveSettings(newSettings: Partial<CoachSettings>) {
    this.settings = { ...this.settings, ...newSettings };
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
      } catch (e) {
        console.warn("Could not save coach settings:", e);
      }
    }
  }

  public getSettings(): CoachSettings {
    return this.settings;
  }

  /** True when a real language model (Groq or Claude with a key, or local Ollama) will answer. */
  public hasLanguageModel(): boolean {
    const s = this.settings;
    return (s.selectedModel === "groq" && !!s.apiKey) || (s.selectedModel === "claude" && !!s.claudeApiKey) || s.selectedModel === "ollama-local";
  }

  public generateSystemPrompt(context: CoachPromptContext): string {
    const parts: string[] = [];

    const hasEngineData = context.engine.status === "ok" || !!context.playedMove || !!context.gameSummary || !!context.engineMatch || !!context.evalGuess;
    parts.push(
      buildCoachSkill({
        mode: context.board?.source ?? "none",
        hasGameSummary: !!context.gameSummary,
        hasProfile: !!context.playerProfile,
        rating: context.playerRating,
        hasEngineData,
        answered: context.board?.answered,
      })
    );

    if (context.competenciesSummary) {
      parts.push(`Student's Diagnosed Skill Profile: ${context.competenciesSummary}`);
    }

    if (context.weaknesses && context.weaknesses.length > 0) {
      parts.push(`Known Student Deficits (the student's current weekly Plan priorities, 1 = most important, with evidence; use them when recommending practice): ${context.weaknesses.map((w, i) => `${i + 1}. ${w}`).join("; ")}`);
    }

    if (context.studentColor) {
      parts.push(
        `The student played ${context.studentColor === "w" ? "White" : "Black"}. Say "you/your" for the student's moves and name the other side's moves as the opponent's.`
      );
    }
    if (context.gameSummary) {
      parts.push(`Game summary (engine-graded):\n${context.gameSummary}`);
    }

    const b = context.board;
    if (b) {
      const side = b.fen.split(" ")[1] === "b" ? "Black" : "White";
      parts.push(
        `The student is looking at this board right now (tab: ${b.source}). FEN: ${b.fen} (${side} to move). Board orientation: ${b.orientation === "w" ? "White" : "Black"} at the bottom.`,
        b.movesSan.length ? `Moves so far (SAN): ${formatMoveList(b.movesSan)}` : "No moves from the standard starting position are known for this board."
      );
      if (b.openingName) parts.push(`Opening for this position: ${b.openingName}.`);
      if (b.preview) parts.push("This board is a PREVIEW of an engine line the student is exploring: a hypothetical continuation, NOT moves from the game. Do not describe it as the game position or say the game reached it.");
      const e = context.engine;
      if (e.status === "ok") {
        parts.push(
          `Stockfish analysis of this exact position (depth ${e.depth}, evals from White's point of view):`,
          ...e.lines.map((l, i) => `${i + 1}. ${l.san} (${l.evalText}) line: ${l.pvSan.join(" ")}`),
          "Only recommend moves that appear in these engine lines or that you can justify from them. Name the move in SAN."
        );
      } else if (e.status === "game-over") {
        parts.push(e.text);
      } else {
        parts.push(
          "Stockfish analysis is NOT available for this position. Do not invent an engine recommendation or evaluation; tell the student plainly that engine analysis is unavailable."
        );
      }
    } else {
      parts.push("There is no board on the student's current tab, so do not discuss a specific position or state evaluations. The student's profile, Plan priorities and progress (above) are still available: use them for questions about training, weaknesses, openings, goals and what to work on.");
    }

    if (context.playedMove && context.engineMove) {
      parts.push(
        `Reviewing Move ${context.moveNumber || ""}: Played Move was ${numberedSan(context.moveNumber, context.playedMove.color, context.playedMove.san)} (${context.playedMove.grade.toUpperCase()}, eval after the move: ${(context.playedMove.eval / 100).toFixed(2)}).`,
        `Stockfish Recommended Continuation: ${numberedSan(context.moveNumber, context.playedMove.color, context.engineMove.san)} (would have kept eval ${(context.engineMove.eval / 100).toFixed(2)}; this is the alternative to the played move's eval, not a change after it). If it uses a different piece than the played move, just say the engine preferred it; do not call the data inconsistent.`,
        context.playedMove.explanation ? `Engine note: ${context.playedMove.explanation}` : ""
      );
    }

    if (context.moveNote) parts.push(context.moveNote);

    if (context.engineMatch && context.board?.source === "engine-match" && context.engineMatch.fen === context.board.fen) parts.push(describeEngineMatchRound(context.engineMatch));
    if (context.evalGuess && context.board?.source === "engine-match" && context.evalGuess.fen === context.board.fen) parts.push(describeEvalGuessRound(context.evalGuess));

    if (context.playerProfile) parts.push(`Player profile (past games only; sample sizes shown):\n${context.playerProfile}`);

    return parts.filter(Boolean).join("\n");
  }

  /**
   * Answer a question about `board` (the active tab's board, or null when the tab has none).
   * Runs a real Stockfish search for that exact position first.
   */
  public async askCoach(
    userMessage: string,
    history: CoachMessage[],
    board: CoachContext | null,
    extras: CoachExtras = {}
  ): Promise<CoachReply> {
    const engine = await gatherEngineFacts(board);
    const context: CoachPromptContext = { ...extras, board, engine };
    const fen = board?.fen ?? null;
    const model = this.settings.selectedModel;
    const template = (prefix = ""): CoachReply => ({
      kind: "template",
      fen,
      text: prefix + TEMPLATE_NOTICE + "\n\n" + this.generateBuiltinResponse(userMessage, context),
    });

    if (model === "ollama-local") {
      try {
        return { kind: "model", fen, text: await this.callOllama(userMessage, history, context) };
      } catch (err) {
        console.warn("Ollama connection failed, falling back to built-in templates:", err);
        return template(`*Ollama at ${this.settings.ollamaEndpoint || "http://localhost:11434"} failed to answer.*\n\n`);
      }
    }

    if (model === "groq") {
      if (!this.settings.apiKey) return template("*No Groq API key is set.*\n\n");
      try {
        return { kind: "model", fen, text: await this.callGroq(userMessage, history, context) };
      } catch (err) {
        console.warn("Groq request failed, falling back to built-in templates:", err);
        return template(`*Groq request failed: ${(err as Error).message}.*\n\n`);
      }
    }

    if (model === "claude") {
      if (!this.settings.claudeApiKey) return template("*No Claude API key is set.*\n\n");
      try {
        return { kind: "model", fen, text: await this.callClaude(userMessage, history, context) };
      } catch (err) {
        console.warn("Claude request failed, falling back to built-in templates:", (err as Error).message);
        return template(`*Claude request failed: ${(err as Error).message}*\n\n`);
      }
    }

    return template();
  }

  /**
   * Ask Claude through the official SDK, called straight from the browser with the user's own API key.
   * The SDK is loaded only when this option is used, so it is not part of the normal app download.
   */
  private async callClaude(userMessage: string, history: CoachMessage[], context: CoachPromptContext): Promise<string> {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey: this.settings.claudeApiKey, dangerouslyAllowBrowser: true });
    try {
      const res = await client.messages.create({
        model: this.settings.claudeModel?.trim() || DEFAULT_CLAUDE_MODEL,
        max_tokens: 4096,
        system: this.generateSystemPrompt(context),
        messages: buildClaudeTurns(history, userMessage),
        output_config: { effort: "low" },
      });
      if (res.stop_reason === "refusal") throw new Error("Claude declined to answer that.");
      const text = res.content
        .filter((b): b is Extract<typeof b, { type: "text" }> => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return text || "No response generated by model.";
    } catch (err) {
      if (err instanceof Anthropic.APIError) throw new Error(claudeErrorMessage(err.status, err.message));
      throw err;
    }
  }

  private async callOllama(
    userMessage: string,
    history: CoachMessage[],
    context: CoachPromptContext
  ): Promise<string> {
    const endpoint = (this.settings.ollamaEndpoint || "http://localhost:11434").replace(/\/$/, "");
    const modelName = this.settings.ollamaModel || "llama3.3";
    const systemPrompt = this.generateSystemPrompt(context);

    const messages = [
      { role: "system", content: systemPrompt },
      ...history.slice(-6).map((m) => ({
        role: m.sender === "user" ? "user" : "assistant",
        content: m.text,
      })),
      { role: "user", content: userMessage },
    ];

    const response = await fetch(`${endpoint}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: modelName,
        messages,
        stream: false,
      }),
    });

    if (!response.ok) {
      throw new Error(`Ollama returned status ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    return data.message?.content || "No response received from local Ollama model.";
  }

  /** Model ids available to this API key (Groq's OpenAI-compatible /models endpoint). */
  public async listGroqModels(apiKey = this.settings.apiKey): Promise<string[]> {
    if (!apiKey) return [];
    const res = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!res.ok) throw new Error(`Groq returned ${res.status}`);
    const json = await res.json();
    return (json.data ?? [])
      .filter((m: { id: string; active?: boolean }) => m.active !== false && !/whisper|tts|orpheus|guard/i.test(m.id))
      .map((m: { id: string }) => m.id)
      .sort();
  }

  private async callGroq(userMessage: string, history: CoachMessage[], context: CoachPromptContext): Promise<string> {
    const systemPrompt = this.generateSystemPrompt(context);
    const apiModel = this.settings.groqModel || DEFAULT_GROQ_MODEL;

    const messages = [
      { role: "system", content: systemPrompt },
      ...history.slice(-6).map((m) => ({
        role: m.sender === "user" ? "user" : "assistant",
        content: m.text,
      })),
      { role: "user", content: userMessage },
    ];

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.settings.apiKey}`,
      },
      body: JSON.stringify({
        model: apiModel,
        messages,
        temperature: 0.3,
        max_tokens: 1500,
      }),
    });

    if (!res.ok) {
      const detail = await res.json().catch(() => null);
      throw new Error(detail?.error?.message ?? `HTTP ${res.status}`);
    }

    const json = await res.json();
    return json.choices?.[0]?.message?.content || "No response generated by model.";
  }

  /**
   * Built-in rule-based coach (offline). Template answers: the position and engine facts come from
   * the context; the rest is fixed text. Every answer starts with the real board facts.
   */
  public generateBuiltinResponse(userMessage: string, context: CoachPromptContext): string {
    const lower = userMessage.toLowerCase();
    const played = context.playedMove;
    const engine = context.engineMove;
    const facts = describeBoardFacts(context);
    const side = context.board?.fen.split(" ")[1] === "b" ? "Black" : "White";

    // 0. Whole-game review from the summary
    if (context.gameSummary && isGameReviewRequest(userMessage)) {
      return buildTemplateGameReview(context.gameSummary);
    }

    // 1. Clarification regarding played blunder or mistake
    if (lower.includes("blunder") || lower.includes("mistake") || lower.includes("why was") || lower.includes("why is")) {
      if (played && engine) {
        const deltaPawns = Math.abs(played.eval - engine.eval) / 100;
        return (
          `### Tactical Review: **${played.san}** vs **${engine.san}**\n\n` +
          `${facts}\n\n` +
          `**${played.san}** is graded as a **${played.grade.toUpperCase()}**, conceding approximately **${deltaPawns.toFixed(1)} pawns** in evaluation.\n\n` +
          (played.explanation ? `**Engine note**: ${played.explanation}\n\n` : "") +
          `Stockfish preferred **${engine.san}** (eval ${(engine.eval / 100).toFixed(2)}).\n\n` +
          `**Coach's Advice**: Before making committal moves, scan for undefended pieces and forcing sequences.`
        );
      }
      return `### Position Facts\n\n${facts}\n\nTo judge why a move is imprecise, calculate the checks, captures, and threats for both sides, then compare with the engine lines above.`;
    }

    // 2. "What should X play" / best move
    if (lower.includes("should") || lower.includes("best move") || lower.includes("play here") || lower.includes("recommend")) {
      return `### What to play here (${side})\n\n${facts}`;
    }

    // 3. Strategic plan / Continuation inquiry
    if (lower.includes("plan") || lower.includes("strategy")) {
      const opName = context.board?.openingName ? `in the **${context.board.openingName}**` : "in this structure";
      return (
        `### General plan for ${side} ${opName}\n\n${facts}\n\n` +
        `These are general principles, not engine-derived:\n\n` +
        `1. **Central control**: support your central pawns and don't give up central squares without compensation.\n` +
        `2. **Piece activity**: develop minor pieces, then connect and activate the rooks.\n` +
        `3. **King safety**: castle before launching attacks.`
      );
    }

    // 4. Opening Repertoire Question
    if (lower.includes("opening") || lower.includes("french") || lower.includes("sicilian") || lower.includes("caro") || lower.includes("gambit")) {
      return (
        `### Opening principles\n\n${facts}\n\n` +
        `- **Central stake**: pressure the centre (e4/d4/e5/d5) rather than developing passively.\n` +
        `- **Don't resolve tension early**: keep pawn tension until the opponent commits.\n` +
        `- **King placement**: complete castling before launching tactical attacks.`
      );
    }

    // 5. Personalized Training & Weaknesses
    if (lower.includes("weakness") || lower.includes("train") || lower.includes("improve") || lower.includes("deficit") || lower.includes("drill")) {
      const weaknessesText =
        context.weaknesses && context.weaknesses.length > 0
          ? context.weaknesses.map((w) => `- ${w}`).join("\n")
          : "- No diagnosed weaknesses yet. Sync or play more games and run reviews to build your profile.";
      return (
        `### Your training focus\n\n` +
        `Based on games analyzed by Stockfish:\n\n${weaknessesText}\n\n` +
        `Use the **Improve** tab drills to practise positions from your own mistakes.`
      );
    }

    // Generic
    return `### Position assessment\n\n${facts}\n\nAsk about a specific candidate move, a plan, or why a move was a mistake for more detail. For deeper explanations, connect a language model in the settings.`;
  }

  public getSuggestedPrompts(context: { board: CoachContext | null; hasGameSummary?: boolean; playedMove?: CoachPromptContext["playedMove"]; engineMove?: CoachPromptContext["engineMove"]; engineMatch?: EngineMatchRound; evalGuess?: EvalGuessRound }): string[] {
    const prompts: string[] = [];
    if (!context.board) return ["Build me a training plan from my games", "What should I focus on this week?", "What are my usual weaknesses and patterns?", "How am I improving?"];

    if (context.hasGameSummary) prompts.push(GAME_REVIEW_PROMPT);

    if (context.playedMove && context.engineMove) {
      prompts.push(whyMovePrompt(context.playedMove.san, context.playedMove.grade));
      prompts.push(`Explain Stockfish's continuation ${context.engineMove.san}`);
    }

    if (context.engineMatch) {
      const r = context.engineMatch;
      if (r.calcLine) prompts.push(r.calcLine.divergencePly === null ? "What is the idea behind this line?" : "Where did my calculation go wrong?");
      else prompts.push(`Why was the engine's ${r.top[0]?.san ?? "move"} ${r.matched ? "as good as" : "better than"} my ${r.played.san}?`);
    }

    if (context.evalGuess) prompts.push("Why is this position evaluated that way?");

    const src = context.board.source;
    if ((src === "drill" || src === "puzzle") && context.board.answered === false) {
      // Unsolved: only hint-style questions, never one whose answer is the solution.
      return [...(src === "puzzle" ? PUZZLE_HINT_PROMPTS : HINT_PROMPTS)];
    }
    const side = context.board.fen.split(" ")[1] === "b" ? "Black" : "White";
    prompts.push(`What should ${side} play here and why?`);
    if (src === "drill" || src === "puzzle") prompts.push("Why was my move wrong?");
    if (context.board.openingName) {
      prompts.push(`What are the key plans in the ${context.board.openingName}?`);
    } else {
      prompts.push("What is the best strategic plan from here?");
    }
    prompts.push("How does this position relate to my diagnosed weaknesses?");

    return prompts.slice(0, 4);
  }
}

export const aiCoachService = new AiCoachService();
