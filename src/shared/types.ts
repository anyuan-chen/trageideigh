/**
 * Shared types for the Trageideigh game.
 * Used by both client and server.
 */

/** Difficulty level: 1 = easy, 2 = medium, 3 = hard */
export type Difficulty = 1 | 2 | 3;

/** A puzzle as seen by the client (no answer until solved) */
export type PuzzleClue = {
  round: Difficulty;
  clue: string;
  category?: string;
  postUrl?: string;
};

/** A puzzle with its answer (server-side only) */
export type PuzzleWithAnswer = PuzzleClue & {
  answer: string;
  id: string;
  hint?: string;
};

/** Today's set of 3 puzzles stored in Redis */
export type DailyPuzzles = {
  date: string;
  puzzles: [PuzzleWithAnswer, PuzzleWithAnswer, PuzzleWithAnswer];
};

/** Result of a single round */
export type RoundResult = {
  round: Difficulty;
  clue: string;
  answer: string;
  playerAnswer: string;
  correct: boolean;
  timeMs: number;
  postUrl?: string;
};

/** Full results for a player's daily session */
export type PlayerResults = {
  date: string;
  userId: string;
  rounds: RoundResult[];
  totalTimeMs: number;
  penaltyMs: number;
  completedAt: number;
};

/** Answer check result returned to client */
export type CheckResult = {
  correct: boolean;
  answer?: string;
};

/** Game state machine states */
export type GamePhase =
  | 'loading'
  | 'round1'
  | 'round2'
  | 'round3'
  | 'complete';

/** Timer state */
export type TimerState = {
  running: boolean;
  elapsedMs: number;
  laps: number[];
};

/** Subreddit-specific theme colors */
export type SubredditTheme = {
  subredditName: string;
  displayName: string;
  primaryColor: string;
  accentBg: string;
};

/** API response types */
export type GameInitResponse = {
  type: 'game_init';
  puzzles: [PuzzleClue, PuzzleClue, PuzzleClue];
  answers: [string, string, string];
  hints: [string, string, string];
  alreadyPlayed: boolean;
  previousResults?: PlayerResults;
  percentile?: number;
  theme: SubredditTheme;
};

export type GameCheckResponse = {
  type: 'game_check';
  correct: boolean;
  answer?: string;
};

export type GameCompleteResponse = {
  type: 'game_complete';
  totalTimeMs: number;
  percentile: number;
  results: PlayerResults;
};

export type GameResultsResponse = {
  type: 'game_results';
  results: PlayerResults;
  percentile: number;
};
