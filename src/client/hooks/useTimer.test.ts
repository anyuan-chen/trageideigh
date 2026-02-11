import { describe, expect, it } from 'vitest';
import {
  createTimerState,
  startTimer,
  stopTimer,
  tickTimer,
  lapTimer,
  resetTimer,
  getLapDuration,
  formatTime,
} from './useTimer';

describe('createTimerState', () => {
  it('returns initial state with running=false, elapsedMs=0, laps=[]', () => {
    const state = createTimerState();
    expect(state).toEqual({ running: false, elapsedMs: 0, laps: [] });
  });
});

describe('startTimer', () => {
  it('sets running to true', () => {
    const state = createTimerState();
    const started = startTimer(state);
    expect(started.running).toBe(true);
  });

  it('preserves elapsedMs and laps', () => {
    const state = { running: false, elapsedMs: 5000, laps: [1000, 3000] };
    const started = startTimer(state);
    expect(started.elapsedMs).toBe(5000);
    expect(started.laps).toEqual([1000, 3000]);
  });
});

describe('stopTimer', () => {
  it('sets running to false', () => {
    const state = { running: true, elapsedMs: 1000, laps: [] };
    const stopped = stopTimer(state);
    expect(stopped.running).toBe(false);
  });

  it('preserves elapsedMs and laps', () => {
    const state = { running: true, elapsedMs: 5000, laps: [2000] };
    const stopped = stopTimer(state);
    expect(stopped.elapsedMs).toBe(5000);
    expect(stopped.laps).toEqual([2000]);
  });
});

describe('tickTimer', () => {
  it('adds deltaMs to elapsedMs when running', () => {
    const state = { running: true, elapsedMs: 1000, laps: [] };
    const ticked = tickTimer(state, 500);
    expect(ticked.elapsedMs).toBe(1500);
  });

  it('does not change elapsedMs when not running', () => {
    const state = { running: false, elapsedMs: 1000, laps: [] };
    const ticked = tickTimer(state, 500);
    expect(ticked.elapsedMs).toBe(1000);
  });

  it('returns the same reference when not running', () => {
    const state = { running: false, elapsedMs: 1000, laps: [] };
    const ticked = tickTimer(state, 500);
    expect(ticked).toBe(state);
  });

  it('does not mutate original state', () => {
    const state = { running: true, elapsedMs: 1000, laps: [] };
    const ticked = tickTimer(state, 500);
    expect(state.elapsedMs).toBe(1000);
    expect(ticked.elapsedMs).toBe(1500);
  });
});

describe('lapTimer', () => {
  it('adds current elapsedMs to laps array', () => {
    const state = { running: true, elapsedMs: 3000, laps: [] };
    const lapped = lapTimer(state);
    expect(lapped.laps).toEqual([3000]);
  });

  it('accumulates laps correctly with multiple calls', () => {
    let state = { running: true, elapsedMs: 1000, laps: [] as number[] };
    state = lapTimer(state);
    expect(state.laps).toEqual([1000]);

    state = { ...state, elapsedMs: 2500 };
    state = lapTimer(state);
    expect(state.laps).toEqual([1000, 2500]);

    state = { ...state, elapsedMs: 4000 };
    state = lapTimer(state);
    expect(state.laps).toEqual([1000, 2500, 4000]);
  });

  it('does not mutate original state', () => {
    const state = { running: true, elapsedMs: 3000, laps: [1000] };
    const lapped = lapTimer(state);
    expect(state.laps).toEqual([1000]);
    expect(lapped.laps).toEqual([1000, 3000]);
  });
});

describe('resetTimer', () => {
  it('returns fresh initial state', () => {
    const result = resetTimer();
    expect(result).toEqual({ running: false, elapsedMs: 0, laps: [] });
  });
});

describe('getLapDuration', () => {
  it('returns laps[0] for lap 0', () => {
    const state = { running: false, elapsedMs: 5000, laps: [1000, 2500, 4000] };
    expect(getLapDuration(state, 0)).toBe(1000);
  });

  it('returns difference between consecutive laps', () => {
    const state = { running: false, elapsedMs: 5000, laps: [1000, 2500, 4000] };
    expect(getLapDuration(state, 1)).toBe(1500);
    expect(getLapDuration(state, 2)).toBe(1500);
  });

  it('returns 0 for out of bounds index', () => {
    const state = { running: false, elapsedMs: 5000, laps: [1000, 2500] };
    expect(getLapDuration(state, 5)).toBe(0);
  });

  it('returns 0 for negative index', () => {
    const state = { running: false, elapsedMs: 5000, laps: [1000, 2500] };
    expect(getLapDuration(state, -1)).toBe(0);
  });
});

describe('formatTime', () => {
  it('formats 0 as "00:00.00"', () => {
    expect(formatTime(0)).toBe('00:00.00');
  });

  it('formats 1500ms as "00:01.50"', () => {
    expect(formatTime(1500)).toBe('00:01.50');
  });

  it('formats 65000ms as "01:05.00"', () => {
    expect(formatTime(65000)).toBe('01:05.00');
  });

  it('formats 3723100ms as "62:03.10"', () => {
    expect(formatTime(3723100)).toBe('62:03.10');
  });

  it('formats very small value 10ms as "00:00.01"', () => {
    expect(formatTime(10)).toBe('00:00.01');
  });

  it('formats 3600000ms (1 hour) as "60:00.00"', () => {
    expect(formatTime(3600000)).toBe('60:00.00');
  });
});
