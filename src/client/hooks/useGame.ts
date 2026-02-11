import { useCallback, useEffect, useRef, useState } from 'react';
import { useTimer } from './useTimer';
import { checkAnswer } from '../../shared/validation';
import type {
  GamePhase,
  PuzzleClue,
  RoundResult,
  PlayerResults,
  Difficulty,
  GameInitResponse,
  GameCompleteResponse,
  SubredditTheme,
} from '../../shared/types';

const PENALTY_PER_WRONG_ROUND = 30_000;

const DEFAULT_THEME: SubredditTheme = {
  subredditName: 'unknown',
  displayName: 'unknown',
  primaryColor: '#d93900',
  accentBg: '#fff4f0',
};

interface GameState {
  phase: GamePhase;
  puzzles: [PuzzleClue, PuzzleClue, PuzzleClue] | null;
  answers: [string, string, string] | null;
  hints: [string, string, string] | null;
  postUrls: [string | undefined, string | undefined, string | undefined] | null;
  rounds: RoundResult[];
  feedback: { correct: boolean; answer: string } | null;
  wrongFlash: boolean;
  hintVisible: boolean;
  percentile: number;
  alreadyPlayed: boolean;
  previousResults: PlayerResults | null;
  error: string | null;
  theme: SubredditTheme;
}

const PHASE_FOR_ROUND: Record<number, GamePhase> = {
  1: 'round1',
  2: 'round2',
  3: 'round3',
};

function roundFromPhase(phase: GamePhase): Difficulty {
  if (phase === 'round2') return 2;
  if (phase === 'round3') return 3;
  return 1;
}

export const useGame = () => {
  const [state, setState] = useState<GameState>({
    phase: 'loading',
    puzzles: null,
    answers: null,
    hints: null,
    postUrls: null,
    rounds: [],
    feedback: null,
    wrongFlash: false,
    hintVisible: false,
    percentile: 0,
    alreadyPlayed: false,
    previousResults: null,
    error: null,
    theme: DEFAULT_THEME,
  });

  const timer = useTimer();
  const elapsedRef = useRef(0);
  const roundsRef = useRef<RoundResult[]>([]);
  const submitTimesRef = useRef<number[]>([]);
  const submittingRef = useRef(false);
  const wrongFlashTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const hintTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const lastWrongRef = useRef('');

  // Keep elapsed ref in sync
  useEffect(() => {
    elapsedRef.current = timer.state.elapsedMs;
  }, [timer.state.elapsedMs]);

  // Hint timer: show hint after 7s on each round
  useEffect(() => {
    if (state.phase === 'loading' || state.phase === 'complete' || state.feedback) {
      return;
    }
    setState((prev) => ({ ...prev, hintVisible: false }));
    hintTimerRef.current = setTimeout(() => {
      setState((prev) => ({ ...prev, hintVisible: true }));
    }, 7_000);
    return () => clearTimeout(hintTimerRef.current);
  }, [state.phase, state.feedback]);

  // Initialize game
  useEffect(() => {
    const init = async () => {
      try {
        const res = await fetch('/api/game/init');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: GameInitResponse = await res.json();

        const postUrls = data.puzzles.map((p) => p.postUrl) as [string | undefined, string | undefined, string | undefined];

        if (data.alreadyPlayed && data.previousResults) {
          setState((prev) => ({
            ...prev,
            phase: 'complete',
            puzzles: data.puzzles,
            answers: data.answers,
            hints: data.hints,
            postUrls,
            alreadyPlayed: true,
            previousResults: data.previousResults ?? null,
            percentile: data.percentile ?? 0,
            theme: data.theme,
          }));
        } else {
          setState((prev) => ({
            ...prev,
            phase: 'round1',
            puzzles: data.puzzles,
            answers: data.answers,
            hints: data.hints,
            postUrls,
            theme: data.theme,
          }));
          timer.start();
        }
      } catch (err) {
        console.error('Failed to init game', err);
        setState((prev) => ({ ...prev, error: 'Failed to load puzzles' }));
      }
    };
    void init();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submitAnswer = useCallback(
    (answer: string) => {
      if (submittingRef.current || state.feedback || !state.answers) return;

      const round = roundFromPhase(state.phase);
      const correctAnswer = state.answers[round - 1];
      const { correct } = checkAnswer(answer, correctAnswer);

      if (correct) {
        submittingRef.current = true;

        // Record round time
        const elapsed = elapsedRef.current;
        const prevTime =
          submitTimesRef.current.length > 0
            ? submitTimesRef.current[submitTimesRef.current.length - 1]
            : 0;
        const roundTimeMs = elapsed - prevTime;
        submitTimesRef.current.push(elapsed);

        const roundResult: RoundResult = {
          round,
          clue: state.puzzles![round - 1].clue,
          answer: correctAnswer,
          playerAnswer: answer,
          correct: true,
          timeMs: roundTimeMs,
          postUrl: state.postUrls?.[round - 1],
        };

        roundsRef.current = [...roundsRef.current, roundResult];
        lastWrongRef.current = '';

        setState((prev) => ({
          ...prev,
          feedback: { correct: true, answer: correctAnswer },
          rounds: roundsRef.current,
          wrongFlash: false,
        }));
      } else {
        // Wrong — flash briefly, let them try again
        lastWrongRef.current = answer;
        clearTimeout(wrongFlashTimerRef.current);
        setState((prev) => ({ ...prev, wrongFlash: true }));
        wrongFlashTimerRef.current = setTimeout(() => {
          setState((prev) => ({ ...prev, wrongFlash: false }));
        }, 1000);
      }
    },
    [state.phase, state.feedback, state.puzzles, state.answers, state.postUrls]
  );

  const giveUpRound = useCallback(() => {
    if (submittingRef.current || state.feedback || !state.answers) return;
    submittingRef.current = true;

    const round = roundFromPhase(state.phase);
    const elapsed = elapsedRef.current;
    const correctAnswer = state.answers[round - 1];

    const prevTime =
      submitTimesRef.current.length > 0
        ? submitTimesRef.current[submitTimesRef.current.length - 1]
        : 0;
    const roundTimeMs = elapsed - prevTime;
    submitTimesRef.current.push(elapsed);

    const roundResult: RoundResult = {
      round,
      clue: state.puzzles![round - 1].clue,
      answer: correctAnswer,
      playerAnswer: lastWrongRef.current || '',
      correct: false,
      timeMs: roundTimeMs,
      postUrl: state.postUrls?.[round - 1],
    };

    roundsRef.current = [...roundsRef.current, roundResult];
    lastWrongRef.current = '';

    setState((prev) => ({
      ...prev,
      feedback: { correct: false, answer: correctAnswer },
      rounds: roundsRef.current,
      wrongFlash: false,
    }));
  }, [state.phase, state.feedback, state.puzzles, state.answers, state.postUrls]);

  const advanceRound = useCallback(async () => {
    if (!state.feedback) return;
    const round = roundFromPhase(state.phase);

    if (round >= 3) {
      timer.stop();
      const totalTimeMs = elapsedRef.current;
      const allRounds = roundsRef.current;
      const wrongCount = allRounds.filter((r) => !r.correct).length;
      const penaltyMs = wrongCount * PENALTY_PER_WRONG_ROUND;

      try {
        const completeRes = await fetch('/api/game/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rounds: allRounds, totalTimeMs, penaltyMs }),
        });
        const completeData: GameCompleteResponse = await completeRes.json();

        setState((prev) => ({
          ...prev,
          phase: 'complete',
          feedback: null,
          percentile: completeData.percentile,
          previousResults: completeData.results,
        }));
      } catch {
        setState((prev) => ({
          ...prev,
          phase: 'complete',
          feedback: null,
        }));
      }
    } else {
      setState((prev) => ({
        ...prev,
        phase: PHASE_FOR_ROUND[round + 1],
        feedback: null,
      }));
    }
    submittingRef.current = false;
  }, [state.feedback, state.phase, timer]);

  const currentRound = roundFromPhase(state.phase);
  const currentPuzzle = state.puzzles ? state.puzzles[currentRound - 1] : null;

  // Hint: server-generated descriptive hint
  const hint = state.hintVisible && state.hints
    ? state.hints[currentRound - 1]
    : null;

  return {
    phase: state.phase,
    puzzles: state.puzzles,
    rounds: state.rounds,
    feedback: state.feedback,
    wrongFlash: state.wrongFlash,
    hint,
    percentile: state.percentile,
    alreadyPlayed: state.alreadyPlayed,
    previousResults: state.previousResults,
    error: state.error,
    theme: state.theme,
    timer,
    currentRound,
    currentPuzzle,
    submitAnswer,
    giveUpRound,
    advanceRound,
  } as const;
};
