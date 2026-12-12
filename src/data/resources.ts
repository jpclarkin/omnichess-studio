/**
 * Reading, video and practice resources for each Plan focus area.
 *
 * Every entry was checked by hand-run requests on RESOURCES_CHECKED_ON (see `verified`):
 *  - "fetched": the URL resolved and the page / video / catalogue record matched the title and topic
 *    (Wikipedia pages; YouTube items through the oEmbed endpoint; books through the Open Library API).
 *  - "search": the site blocks automated fetches (Lichess, Chess.com), so the exact URL and title came
 *    back from a web search result but the page itself was not opened.
 * Nothing here is an affiliate or tracking link. Links go stale; re-check before trusting them.
 */
import type { StaticFocusId as FocusId } from "../services/patternFocus";
import { staticFocusOf } from "../services/patternFocus";
import type { MistakeType } from "../services/insights";

export const RESOURCES_CHECKED_ON = "2026-12-11";

export type ResourceKind = "article" | "video" | "interactive" | "book";
export type ResourceLevel = "beginner" | "intermediate";

export interface Resource {
  id: string;
  focus: FocusId[];
  title: string;
  /** Site, channel or author. */
  source: string;
  kind: ResourceKind;
  url?: string;
  level: ResourceLevel;
  free: boolean;
  /** One line on why it helps. */
  note: string;
  verified: "fetched" | "search";
  checkedOn: string;
}

type Raw = Omit<Resource, "checkedOn">;

const RAW: Raw[] = [
  // ---- Shared interactive / reference pages ----
  {
    id: "lichess-puzzle-themes", focus: ["hung_material", "missed_tactic", "mates", "endgame", "conversion"],
    title: "Lichess puzzle themes (hanging piece, mate, endgame, advantage and more)", source: "Lichess", kind: "interactive",
    url: "https://lichess.org/training/themes", level: "beginner", free: true, verified: "search",
    note: "Pick one theme and drill it: hanging piece, mate patterns, endgames, or converting an advantage.",
  },
  {
    id: "lichess-practice", focus: ["mates", "missed_tactic"],
    title: "Lichess Practice (checkmates and fundamental tactics)", source: "Lichess", kind: "interactive",
    url: "https://lichess.org/practice", level: "beginner", free: true, verified: "search",
    note: "Guided exercises against the engine: basic mates, mate patterns, pins, skewers, forks.",
  },

  // ---- hung_material ----
  {
    id: "yt-cramling-stop-blundering", focus: ["hung_material"],
    title: "The SECRET To Stop Blundering Your Pieces In Chess", source: "Anna Cramling (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=7vt5Lt5VUH4", level: "beginner", free: true, verified: "fetched",
    note: "A well-known streamer and WIM on how to stop giving pieces away.",
  },
  {
    id: "yt-tricksofchess-blundering-1-move", focus: ["hung_material"],
    title: "How to Stop Blundering Pieces in 1 Move", source: "FM Viktor Neustroev, Tricks of Chess (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=KleMRYti7rM", level: "beginner", free: true, verified: "fetched",
    note: "A short lesson from a FIDE Master on avoiding one-move piece blunders.",
  },
  {
    id: "chesscom-stop-blundering-5-things", focus: ["hung_material"],
    title: "Stop Blundering! The 5 Things You're Getting Wrong in Every Game", source: "IM Chessbrain, Chess.com blog", kind: "article",
    url: "https://www.chess.com/blog/IM-Chessbrain/stop-blundering-the-5-things-youre-getting-wrong-in-every-game", level: "intermediate", free: true, verified: "search",
    note: "Why strong-looking players still blunder, and what to change in your thinking.",
  },
  {
    id: "wiki-piece-values", focus: ["hung_material"],
    title: "Chess piece relative value", source: "Wikipedia", kind: "article",
    url: "https://en.wikipedia.org/wiki/Chess_piece_relative_value", level: "beginner", free: true, verified: "fetched",
    note: "Know what a piece is worth so you can judge trades and what is safe to leave attacked.",
  },

  // ---- missed_tactic ----
  {
    id: "yt-stlcc-tactical-challenge-15", focus: ["missed_tactic"],
    title: "Tactical Challenge #15 with Jonathan Schrantz", source: "Saint Louis Chess Club (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=PQ3Fx_Zm-48", level: "intermediate", free: true, verified: "fetched",
    note: "A tactics exercise session from the Saint Louis Chess Club: try to find the win before the reveal.",
  },
  {
    id: "yt-kingsford-tactic-howtos", focus: ["missed_tactic"],
    title: "Chess Tactic HowTo's - Forks, Skewers, Pins, Discovered attacks, and Destroy the Guard", source: "Rich Kingsford (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=Js_FGRDQ1ok", level: "beginner", free: true, verified: "fetched",
    note: "Names and shows the core motifs you need to recognise.",
  },
  {
    id: "wiki-chess-tactic", focus: ["missed_tactic"],
    title: "Chess tactic", source: "Wikipedia", kind: "article",
    url: "https://en.wikipedia.org/wiki/Chess_tactic", level: "beginner", free: true, verified: "fetched",
    note: "A reference list of tactical motifs with diagrams.",
  },
  {
    id: "book-polgar-tactics-champions", focus: ["missed_tactic"],
    title: "Chess Tactics for Champions", source: "Susan Polgar (book)", kind: "book",
    url: "https://openlibrary.org/works/OL2778064W", level: "intermediate", free: false, verified: "fetched",
    note: "Graded tactical exercises by motif; the link is a library catalogue record.",
  },

  // ---- mates ----
  {
    id: "yt-chessnetwork-basic-mates", focus: ["mates"],
    title: "Basic Checkmate Patterns 1 of 3 - Beginner to Chess Master #24", source: "ChessNetwork (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=xdC7bZo2STg", level: "beginner", free: true, verified: "fetched",
    note: "First of three lessons on the mating patterns that turn up in real games.",
  },
  {
    id: "yt-zenchess-how-to-checkmate", focus: ["mates"],
    title: "How to CHECKMATE in Chess!", source: "Zen Chess (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=j6cepBjWwhM", level: "beginner", free: true, verified: "fetched",
    note: "A beginner-friendly introduction to delivering checkmate.",
  },
  {
    id: "wiki-checkmate-pattern", focus: ["mates"],
    title: "Checkmate pattern", source: "Wikipedia", kind: "article",
    url: "https://en.wikipedia.org/wiki/Checkmate_pattern", level: "intermediate", free: true, verified: "fetched",
    note: "Catalogue of named mates (back-rank, smothered, Anastasia and others) with diagrams.",
  },
  {
    id: "wiki-back-rank", focus: ["mates"],
    title: "Back-rank checkmate", source: "Wikipedia", kind: "article",
    url: "https://en.wikipedia.org/wiki/Back-rank_checkmate", level: "beginner", free: true, verified: "fetched",
    note: "The most common mate at club level, and how to give luft to avoid it.",
  },

  // ---- opening ----
  {
    id: "yt-zenchess-opening-principles", focus: ["opening"],
    title: "Chess opening principles for beginners - Wing it in any opening", source: "Zenchess (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=rxj0wxPJo9s", level: "beginner", free: true, verified: "fetched",
    note: "Develop, fight for the centre, castle: how to apply it when you are out of book.",
  },
  {
    id: "yt-critical-25-opening-principles", focus: ["opening"],
    title: "25 Opening Principles Every Chess Player Should Know!", source: "Critical Chess (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=Mlhye6n7ug4", level: "intermediate", free: true, verified: "fetched",
    note: "A longer checklist for choosing sensible moves in unfamiliar openings.",
  },
  {
    id: "lichess-blog-opening-explorer", focus: ["opening"],
    title: "Opening Explorer", source: "Lichess blog", kind: "article",
    url: "https://lichess.org/@/lichess/blog/opening-explorer/Vs0xMTAA", level: "intermediate", free: true, verified: "search",
    note: "How to use master and club game databases to see what is played in your lines.",
  },
  {
    id: "wiki-chess-opening", focus: ["opening"],
    title: "Chess opening", source: "Wikipedia", kind: "article",
    url: "https://en.wikipedia.org/wiki/Chess_opening", level: "beginner", free: true, verified: "fetched",
    note: "Overview of opening principles and how openings are classified.",
  },
  {
    id: "book-chernev-logical-chess", focus: ["opening", "positional"],
    title: "Logical Chess: Move by Move", source: "Irving Chernev (book)", kind: "book",
    url: "https://openlibrary.org/works/OL16043919W", level: "beginner", free: false, verified: "fetched",
    note: "Annotated complete games with the reasoning for each move; link is a library catalogue record.",
  },

  // ---- endgame ----
  {
    id: "yt-stlcc-finegold-endgame-studies", focus: ["endgame"],
    title: "Chess for Beginners with GM Ben Finegold (Endgame Studies) - 2014.02.09", source: "Saint Louis Chess Club (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=QVPueKsJgPU", level: "beginner", free: true, verified: "fetched",
    note: "Beginner endgame lecture from a grandmaster teacher.",
  },
  {
    id: "yt-stlcc-king-pawn-endgames", focus: ["endgame"],
    title: "King and Pawn Endgames - GM Ben Finegold", source: "Saint Louis Chess Club (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=UnrMMktlpJo", level: "intermediate", free: true, verified: "fetched",
    note: "A grandmaster lecture on king and pawn endings, the base of endgame knowledge.",
  },
  {
    id: "yt-stlcc-rook-endgames", focus: ["endgame"],
    title: "Rook Endgames You Should Know | Beginner Breakdown", source: "Saint Louis Chess Club (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=1VHJ8EU2eeE", level: "intermediate", free: true, verified: "fetched",
    note: "A beginner-level look at the rook endings worth knowing.",
  },
  {
    id: "wiki-lucena", focus: ["endgame"],
    title: "Lucena position", source: "Wikipedia", kind: "article",
    url: "https://en.wikipedia.org/wiki/Lucena_position", level: "intermediate", free: true, verified: "fetched",
    note: "The key winning method in rook endings, with the bridge-building technique.",
  },
  {
    id: "wiki-opposition", focus: ["endgame"],
    title: "Opposition (chess)", source: "Wikipedia", kind: "article",
    url: "https://en.wikipedia.org/wiki/Opposition_(chess)", level: "beginner", free: true, verified: "fetched",
    note: "The king-and-pawn concept that decides many simple endings.",
  },
  {
    id: "book-silman-endgame", focus: ["endgame"],
    title: "Silman's Complete Endgame Course", source: "Jeremy Silman (book)", kind: "book",
    url: "https://openlibrary.org/works/OL1806211W", level: "intermediate", free: false, verified: "fetched",
    note: "Organised by rating level so you study only what you need; link is a library catalogue record.",
  },
  {
    id: "book-100-endgames", focus: ["endgame"],
    title: "100 Endgames You Must Know", source: "Jesus de la Villa (book)", kind: "book",
    url: "https://openlibrary.org/works/OL17467169W", level: "intermediate", free: false, verified: "fetched",
    note: "A compact checklist of the endings worth memorising; link is a library catalogue record.",
  },

  // ---- positional ----
  {
    id: "yt-stlcc-seirawan-pawn-structure", focus: ["positional"],
    title: "Chess Lecture with GM Yasser Seirawan | Pawn Structure - 2012.12.18", source: "Saint Louis Chess Club (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=yG7zRx-ZpKg", level: "intermediate", free: true, verified: "fetched",
    note: "How pawn structure shapes the plan for both sides.",
  },
  {
    id: "yt-stlcc-minority-attack", focus: ["positional"],
    title: "Minority Attack! | Pawn Structure - GM Yasser Seirawan - 2013.07.24", source: "Saint Louis Chess Club (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=WljySK5GZ0o", level: "intermediate", free: true, verified: "fetched",
    note: "A classic plan that shows what 'playing for a structure' means.",
  },
  {
    id: "yt-stlcc-iqp", focus: ["positional"],
    title: "Isolated Queen Pawn Positions - GM Ben Finegold - 2014.01.29", source: "Saint Louis Chess Club (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=nOs2fG_Hc_A", level: "intermediate", free: true, verified: "fetched",
    note: "Plans and pitfalls for the most common imbalance in queen-pawn games.",
  },
  {
    id: "wiki-pawn-structure", focus: ["positional"],
    title: "Pawn structure", source: "Wikipedia", kind: "article",
    url: "https://en.wikipedia.org/wiki/Pawn_structure", level: "beginner", free: true, verified: "fetched",
    note: "Isolated, doubled, backward and passed pawns defined, with their typical strengths and weaknesses.",
  },
  {
    id: "book-silman-reassess", focus: ["positional"],
    title: "How to Reassess Your Chess", source: "Jeremy Silman (book)", kind: "book",
    url: "https://openlibrary.org/works/OL1806212W", level: "intermediate", free: false, verified: "fetched",
    note: "Teaches you to read imbalances and choose a plan; link is a library catalogue record.",
  },
  {
    id: "book-naroditsky-positional", focus: ["positional"],
    title: "Mastering Positional Chess", source: "Daniel Naroditsky (book)", kind: "book",
    url: "https://openlibrary.org/works/OL27107059W", level: "intermediate", free: false, verified: "fetched",
    note: "Practical lessons from a strong teacher and player; link is a library catalogue record.",
  },

  // ---- time_trouble ----
  {
    id: "yt-gothamchess-time-management", focus: ["time_trouble"],
    title: "Time Management In Chess", source: "GothamChess (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=d_K8Xe3obMM", level: "beginner", free: true, verified: "fetched",
    note: "An International Master on managing your time in a game.",
  },
  {
    id: "yt-heisman-time-management", focus: ["time_trouble"],
    title: "Chess Time Management - A very underrated skill!", source: "NM Dan Heisman, Chess Thinking (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=_Beq9psiwSg", level: "intermediate", free: true, verified: "fetched",
    note: "A long-time coach on time management as a trainable skill.",
  },
  {
    id: "yt-hangingpawns-manage-time", focus: ["time_trouble"],
    title: "How to Manage Time During a Chess Game", source: "Hanging Pawns (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=FtIg8Ts1LL0", level: "intermediate", free: true, verified: "fetched",
    note: "A lesson on managing your clock during a game.",
  },
  {
    id: "lichess-blog-20-time-trouble-tips", focus: ["time_trouble"],
    title: "#1: In Search of Lost Time: 20 Time Trouble Tips", source: "datajunkie, Lichess community blog", kind: "article",
    url: "https://lichess.org/@/datajunkie/blog/1-in-search-of-lost-time-20-time-trouble-tips/Xex0dBlc", level: "intermediate", free: true, verified: "search",
    note: "Community-written (not official Lichess advice); tips on avoiding and handling time trouble.",
  },
  {
    id: "wiki-time-trouble", focus: ["time_trouble"],
    title: "Time trouble", source: "Wikipedia", kind: "article",
    url: "https://en.wikipedia.org/wiki/Time_trouble", level: "beginner", free: true, verified: "fetched",
    note: "Short background on time trouble (zeitnot) in chess.",
  },

  // ---- conversion ----
  {
    id: "yt-naroditsky-converting-winning", focus: ["conversion"],
    title: "Converting Winning Positions | Sicilian Defense | The Sensei Speedrun | GM Naroditsky", source: "Daniel Naroditsky (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=oUhyUlyh1Fs", level: "intermediate", free: true, verified: "fetched",
    note: "A grandmaster plays and explains how to convert a winning position.",
  },
  {
    id: "yt-kestony-won-game", focus: ["conversion"],
    title: "How To Win a Won Chess Game - Vital Advantage Conversion Strategies and Techniques", source: "Coach Kestony (YouTube)", kind: "video",
    url: "https://www.youtube.com/watch?v=BVYZh6LZTd8", level: "beginner", free: true, verified: "fetched",
    note: "A coach lesson on strategies and techniques for converting an advantage.",
  },
  {
    id: "book-dvoretsky-technique", focus: ["conversion"],
    title: "Technique for the Tournament Player", source: "Mark Dvoretsky (book)", kind: "book",
    url: "https://openlibrary.org/works/OL19369078W", level: "intermediate", free: false, verified: "fetched",
    note: "Classic on converting an advantage; harder going, so best after the videos. Link is a library catalogue record.",
  },
  {
    id: "book-capablanca-fundamentals", focus: ["conversion", "endgame"],
    title: "Chess Fundamentals", source: "José Raúl Capablanca (book)", kind: "book",
    url: "https://openlibrary.org/works/OL4467962W", level: "beginner", free: false, verified: "fetched",
    note: "A classic, clearly written primer covering opening, middlegame and endgame; link is a library catalogue record.",
  },
];

export const RESOURCES: Resource[] = RAW.map((r) => ({ ...r, checkedOn: RESOURCES_CHECKED_ON }));

export interface ResourceOpts {
  kind?: ResourceKind;
  level?: ResourceLevel;
  freeOnly?: boolean;
  /** Maximum number of items returned. */
  limit?: number;
}

const KIND_ORDER: Record<ResourceKind, number> = { interactive: 0, video: 1, article: 2, book: 3 };

/** Resources for a focus area: interactive first, then videos, articles, books; beginner before intermediate. */
/** A pattern focus id uses the resources of its nearest static focus area. */
export function resourcesFor(focusIdIn: string, opts: ResourceOpts = {}): Resource[] {
  const focusId = staticFocusOf(focusIdIn);
  let out = RESOURCES.filter((r) => r.focus.includes(focusId));
  if (opts.kind) out = out.filter((r) => r.kind === opts.kind);
  if (opts.level) out = out.filter((r) => r.level === opts.level);
  if (opts.freeOnly) out = out.filter((r) => r.free);
  out = [...out].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.level === b.level ? 0 : a.level === "beginner" ? -1 : 1));
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/** Which Plan focus area a mistake type belongs to. */
export function focusForMistakeType(t: MistakeType): FocusId {
  return t === "missed_mate" || t === "allowed_mate" ? "mates" : t;
}
