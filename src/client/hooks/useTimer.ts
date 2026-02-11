import { useCallback, useEffect, useRef, useState } from 'react';
import type { TimerState } from '../../shared/types';

// --- Pure functions (testable without React) ---

export const createTimerState = (): TimerState => ({
  running: false,
  elapsedMs: 0,
  laps: [],
});

export const startTimer = (state: TimerState): TimerState => ({
  ...state,
  running: true,
});

export const stopTimer = (state: TimerState): TimerState => ({
  ...state,
  running: false,
});

export const tickTimer = (state: TimerState, deltaMs: number): TimerState => {
  if (!state.running) return state;
  return { ...state, elapsedMs: state.elapsedMs + deltaMs };
};

export const lapTimer = (state: TimerState): TimerState => ({
  ...state,
  laps: [...state.laps, state.elapsedMs],
});

export const resetTimer = (): TimerState => createTimerState();

export const getLapDuration = (state: TimerState, lapIndex: number): number => {
  if (lapIndex < 0 || lapIndex >= state.laps.length) return 0;
  if (lapIndex === 0) return state.laps[0];
  return state.laps[lapIndex] - state.laps[lapIndex - 1];
};

export const formatTime = (ms: number): string => {
  const totalCentiseconds = Math.floor(ms / 10);
  const centiseconds = totalCentiseconds % 100;
  const totalSeconds = Math.floor(totalCentiseconds / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);

  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const cc = String(centiseconds).padStart(2, '0');
  return `${mm}:${ss}.${cc}`;
};

// --- React hook ---

export const useTimer = () => {
  const [state, setState] = useState<TimerState>(createTimerState);
  const rafId = useRef<number>(0);
  const lastTimestamp = useRef<number>(0);

  useEffect(() => {
    if (!state.running) return;

    const tick = (timestamp: number) => {
      if (lastTimestamp.current === 0) {
        lastTimestamp.current = timestamp;
      }
      const delta = timestamp - lastTimestamp.current;
      lastTimestamp.current = timestamp;
      setState((prev) => tickTimer(prev, delta));
      rafId.current = requestAnimationFrame(tick);
    };

    lastTimestamp.current = 0;
    rafId.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId.current);
    };
  }, [state.running]);

  const start = useCallback(() => setState((prev) => startTimer(prev)), []);
  const stop = useCallback(() => setState((prev) => stopTimer(prev)), []);
  const lap = useCallback(() => setState((prev) => lapTimer(prev)), []);
  const reset = useCallback(() => setState(createTimerState()), []);

  return { state, start, stop, lap, reset, formatTime } as const;
};
