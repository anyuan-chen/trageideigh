import './index.css';

import { StrictMode, useState, useEffect, useRef, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useGame } from './hooks/useGame';
import { formatTime } from './hooks/useTimer';
import type { RoundResult, SubredditTheme } from '../shared/types';

const easeOut = [0.25, 0.46, 0.45, 0.94] as const; // ease-out-quad

function Logo({ primaryColor, size = 'lg' }: { primaryColor: string; size?: 'sm' | 'lg' }) {
  const textClass = size === 'lg' ? 'text-4xl' : 'text-2xl';
  return (
    <div className={`${textClass} font-bold text-gray-900`} style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", letterSpacing: '-1.5px' }}>
      trage<span style={{ color: primaryColor }}>d</span>eigh
    </div>
  );
}

function RoundIndicator({ current, total, primaryColor }: { current: number; total: number; primaryColor: string }) {
  return (
    <div className="flex gap-2 items-center justify-center">
      {Array.from({ length: total }, (_, i) => (
        <div
          key={i}
          className={`w-2.5 h-2.5 rounded-full ${i >= current ? 'bg-gray-300' : ''}`}
          style={i < current ? { backgroundColor: primaryColor } : undefined}
        />
      ))}
    </div>
  );
}

const PENALTY_PER_WRONG = 30_000;

function ResultRow({ result }: { result: RoundResult }) {
  return (
    <div className="flex items-center gap-3 py-2 border-b border-gray-100 last:border-0">
      <span className={`text-lg ${result.correct ? 'text-green-600' : 'text-red-500'}`}>
        {result.correct ? '\u2713' : '\u2717'}
      </span>
      <div className="flex-1">
        <div className="text-sm text-gray-500">{result.clue}</div>
        {result.postUrl ? (
          <a
            href={result.postUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-gray-900 underline decoration-gray-300 hover:decoration-gray-900 transition-colors"
          >
            {result.answer}
          </a>
        ) : (
          <div className="font-medium text-gray-900">{result.answer}</div>
        )}
        {!result.correct && result.playerAnswer && (
          <div className="text-sm text-red-400">
            You said: {result.playerAnswer}
          </div>
        )}
      </div>
      <div className="text-right font-mono">
        <div className="text-sm text-gray-500">{formatTime(result.timeMs)}</div>
        {!result.correct && (
          <div
            className="text-xs text-red-500 cursor-default"
            title="30s wrong answer penalty"
          >
            +{formatTime(PENALTY_PER_WRONG)}
          </div>
        )}
      </div>
    </div>
  );
}

function LoadingScreen() {
  return (
    <div className="flex flex-col justify-center items-center min-h-screen gap-4">
      <div className="text-xl text-gray-500">Loading puzzles...</div>
    </div>
  );
}

function ErrorScreen({ message }: { message: string }) {
  return (
    <div className="flex flex-col justify-center items-center min-h-screen gap-4">
      <div className="text-xl text-red-500">{message}</div>
    </div>
  );
}

function PlayingScreen({
  clue,
  round,
  elapsedMs,
  onSubmit,
  onGiveUp,
  onAdvance,
  feedback,
  wrongFlash,
  hint,
  theme,
}: {
  clue: string;
  round: number;
  elapsedMs: number;
  onSubmit: (answer: string) => void;
  onGiveUp: () => void;
  onAdvance: () => void;
  feedback: { correct: boolean; answer: string } | null;
  wrongFlash: boolean;
  hint: string | null;
  theme: SubredditTheme;
}) {
  const reduced = useReducedMotion();
  const [input, setInput] = useState('');
  const [showSkip, setShowSkip] = useState(false);
  const mountTimeRef = useRef(Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const onAdvanceRef = useRef(onAdvance);
  onAdvanceRef.current = onAdvance;

  // Show skip button after 15 seconds on this question
  useEffect(() => {
    if (feedback) return;
    const remaining = 15_000 - (Date.now() - mountTimeRef.current);
    if (remaining <= 0) {
      setShowSkip(true);
      return;
    }
    const id = setTimeout(() => setShowSkip(true), remaining);
    return () => clearTimeout(id);
  }, [feedback]);

  // Auto-advance on correct answer after a brief flash
  useEffect(() => {
    if (!feedback?.correct) return;
    const id = setTimeout(() => onAdvanceRef.current(), 800);
    return () => clearTimeout(id);
  }, [feedback]);

  // Refocus input after wrong flash clears
  useEffect(() => {
    if (!wrongFlash && !feedback) {
      inputRef.current?.focus();
    }
  }, [wrongFlash, feedback]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || feedback) return;
    onSubmit(input.trim());
    setInput('');
  };

  return (
    <div className="flex flex-col justify-center items-center min-h-screen gap-6 px-6">
      <Logo primaryColor={theme.primaryColor} />
      <div className="flex flex-col items-center gap-2">
        <RoundIndicator current={round} total={3} primaryColor={theme.primaryColor} />
        <span className="text-sm text-gray-500">Round {round} of 3</span>
      </div>

      <div className="font-mono text-3xl text-gray-900 tabular-nums">
        {formatTime(elapsedMs)}
      </div>

      <motion.div
        className="rounded-2xl px-8 py-6 w-full max-w-sm"
        style={{ backgroundColor: theme.accentBg }}
        initial={reduced ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: easeOut }}
      >
        <p className="text-sm text-gray-500 text-center mb-2">
          Sounds like something from r/{theme.displayName}...
        </p>
        <p className="text-2xl font-bold text-center text-gray-900">{clue}</p>
        <AnimatePresence>
          {hint && !feedback && (
            <motion.p
              className="text-sm text-center italic text-gray-400 overflow-hidden"
              initial={reduced ? { opacity: 1 } : { opacity: 0, height: 0, marginTop: 0 }}
              animate={{ opacity: 1, height: 'auto', marginTop: 8 }}
              exit={{ opacity: 0, height: 0, marginTop: 0 }}
              transition={{ duration: 0.2, ease: easeOut }}
            >
              {hint}
            </motion.p>
          )}
        </AnimatePresence>
      </motion.div>

      {feedback && !feedback.correct ? (
        <motion.div
          className="flex flex-col items-center gap-3 py-4 w-full max-w-sm"
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.15, ease: easeOut }}
        >
          <div className="flex flex-col items-center gap-1 text-red-500">
            <span className="text-4xl">{'\u2717'}</span>
            <span className="text-lg font-semibold">The answer was:</span>
            <span className="text-gray-700 font-medium">{feedback.answer}</span>
          </div>
          <button
            type="button"
            onClick={onAdvance}
            autoFocus
            className="w-full text-white py-3 rounded-xl font-semibold text-lg cursor-pointer transition active:scale-[0.97]"
            style={{ backgroundColor: theme.primaryColor }}
          >
            {round >= 3 ? 'See Results' : 'Next'}
          </button>
        </motion.div>
      ) : (
        <form onSubmit={handleSubmit} className="w-full max-w-sm flex flex-col gap-3">
          <input
            ref={inputRef}
            type="text"
            value={feedback?.correct ? feedback.answer : input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your answer..."
            autoFocus
            disabled={!!feedback?.correct}
            className={`w-full px-4 py-3 text-lg border-2 rounded-xl focus:outline-none text-center transition-colors ${
              feedback?.correct
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-semibold'
                : wrongFlash
                  ? 'border-red-400 bg-red-50'
                  : 'border-gray-200'
            }`}
            onFocus={(e) => { if (!wrongFlash && !feedback) e.currentTarget.style.borderColor = theme.primaryColor; }}
            onBlur={(e) => { if (!wrongFlash && !feedback) e.currentTarget.style.borderColor = ''; }}
          />
          <button
            type="submit"
            disabled={!input.trim() || !!feedback}
            className={`py-3 rounded-xl font-semibold text-lg transition active:scale-[0.97] ${
              feedback?.correct
                ? 'bg-emerald-700 text-white'
                : 'text-white disabled:opacity-40 cursor-pointer'
            }`}
            style={!feedback?.correct ? { backgroundColor: theme.primaryColor } : undefined}
          >
            {feedback?.correct ? '\u2713 Correct!' : 'Submit'}
          </button>
          <button
            type="button"
            onClick={showSkip ? onGiveUp : undefined}
            className={`py-2 text-sm font-medium transition-colors ${
              showSkip && !feedback ? 'text-gray-400 cursor-pointer hover:text-gray-600' : 'invisible'
            }`}
          >
            Give up
          </button>
        </form>
      )}

      {/* Wrong answer toast */}
      <div
        className={`fixed bottom-6 left-1/2 -translate-x-1/2 bg-red-500 text-white px-6 py-3 rounded-xl font-semibold text-sm shadow-lg transition-all duration-300 ${
          wrongFlash
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        Not quite!
      </div>
    </div>
  );
}

function CompleteScreen({
  rounds,
  totalTimeMs,
  penaltyMs,
  percentile,
  theme,
}: {
  rounds: RoundResult[];
  totalTimeMs: number;
  penaltyMs: number;
  percentile: number;
  theme: SubredditTheme;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className="flex flex-col items-center min-h-screen py-8 px-6 gap-6"
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25, ease: easeOut }}
    >
      <Logo primaryColor={theme.primaryColor} />

      <span className="font-mono text-4xl text-gray-900">
        {formatTime(totalTimeMs + penaltyMs)}
      </span>

      <div className="rounded-2xl px-6 py-4 w-full max-w-sm text-center" style={{ backgroundColor: theme.accentBg }}>
        <span className="text-3xl font-bold" style={{ color: theme.primaryColor }}>{percentile}%</span>
        <p className="text-sm text-gray-600 mt-1">
          Faster than {percentile}% of r/{theme.displayName} players
        </p>
      </div>

      <div className="w-full max-w-sm bg-white rounded-2xl border border-gray-200 px-4 py-2">
        {rounds.map((r, i) => (
          <ResultRow key={i} result={r} />
        ))}
        <div className="flex items-center gap-3 py-2 border-t border-gray-200 mt-1">
          <span className="text-lg text-transparent">{'\u2713'}</span>
          <div className="flex-1">
            <div className="font-semibold text-gray-900">Total</div>
          </div>
          <div className="text-right font-mono">
            <div className="font-semibold text-gray-900">{formatTime(totalTimeMs + penaltyMs)}</div>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={async () => {
          await fetch('/api/game/reset', { method: 'POST' });
          window.location.reload();
        }}
        className="fixed bottom-2 right-2 text-white text-[10px] cursor-pointer opacity-50 hover:opacity-100 transition-opacity"
      >
        Play again (debug)
      </button>
    </motion.div>
  );
}

export const App = () => {
  const game = useGame();

  if (game.error) {
    return <ErrorScreen message={game.error} />;
  }

  if (game.phase === 'loading') {
    return <LoadingScreen />;
  }

  if (game.phase === 'complete') {
    const rounds = game.previousResults?.rounds ?? game.rounds;
    const totalTimeMs = game.previousResults?.totalTimeMs ?? 0;
    const penaltyMs = game.previousResults?.penaltyMs ?? 0;
    return (
      <CompleteScreen
        rounds={rounds}
        totalTimeMs={totalTimeMs}
        penaltyMs={penaltyMs}
        percentile={game.percentile}
        theme={game.theme}
      />
    );
  }

  if (game.currentPuzzle) {
    return (
      <PlayingScreen
        key={game.currentRound}
        clue={game.currentPuzzle.clue}
        round={game.currentRound}
        elapsedMs={game.timer.state.elapsedMs}
        onSubmit={game.submitAnswer}
        onGiveUp={game.giveUpRound}
        onAdvance={game.advanceRound}
        feedback={game.feedback}
        wrongFlash={game.wrongFlash}
        hint={game.hint}
        theme={game.theme}
      />
    );
  }

  return <LoadingScreen />;
};

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
