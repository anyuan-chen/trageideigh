/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './game';
import type { GameInitResponse, GameCompleteResponse } from '../shared/types';

// Suppress CSS import errors in jsdom
vi.mock('./index.css', () => ({}));

const MOCK_THEME = {
  subredditName: 'test_tdh',
  displayName: 'test',
  primaryColor: '#d93900',
  accentBg: '#fff4f0',
};

function makeInitResponse(overrides?: Partial<GameInitResponse>): GameInitResponse {
  return {
    type: 'game_init',
    puzzles: [
      { round: 1, clue: 'Lack Toes In Toller Ant' },
      { round: 2, clue: 'Purr Ants' },
      { round: 3, clue: 'Sill A Bull' },
    ],
    answers: ['Lactose Intolerant', 'Parents', 'Syllable'],
    alreadyPlayed: false,
    theme: MOCK_THEME,
    ...overrides,
  };
}

function makeCompleteResponse(overrides?: Partial<GameCompleteResponse>): GameCompleteResponse {
  return {
    type: 'game_complete',
    totalTimeMs: 15000,
    percentile: 75,
    results: {
      date: '2026-02-10',
      userId: 'test-user',
      rounds: [],
      totalTimeMs: 15000,
      penaltyMs: 0,
      completedAt: Date.now(),
    },
    ...overrides,
  };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });

  fetchMock = vi.fn();
  global.fetch = fetchMock;

  // Mock requestAnimationFrame for the timer
  let rafId = 0;
  vi.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
    rafId++;
    setTimeout(() => cb(performance.now()), 16);
    return rafId;
  });
  vi.spyOn(global, 'cancelAnimationFrame').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mockFetchInit(initData: GameInitResponse) {
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => initData,
  });
}

function mockFetchComplete(completeData?: GameCompleteResponse) {
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => completeData ?? makeCompleteResponse(),
  });
}

/** Wait for the game to load and show the first clue */
async function waitForGameReady() {
  await waitFor(() => {
    expect(screen.getByText('Lack Toes In Toller Ant')).toBeTruthy();
  });
}

/** Submit an answer by typing into the input and clicking Submit */
async function submitAnswer(user: ReturnType<typeof userEvent.setup>, answer: string) {
  const input = screen.getByPlaceholderText('Type your answer...');
  await user.clear(input);
  await user.type(input, answer);
  await user.click(screen.getByText('Submit'));
}

/** Wait for correct feedback, then auto-advance */
async function waitForCorrectAndAdvance() {
  await waitFor(() => {
    expect(screen.getByText('Correct!')).toBeTruthy();
  });
  await act(async () => {
    vi.advanceTimersByTime(500);
  });
}

describe('Game flows', () => {
  it('loads and shows round 1 clue', async () => {
    mockFetchInit(makeInitResponse());
    render(<App />);

    expect(screen.getByText('Loading puzzles...')).toBeTruthy();

    await waitForGameReady();

    expect(screen.getByText('Round 1 of 3')).toBeTruthy();
    expect(screen.getByPlaceholderText('Type your answer...')).toBeTruthy();
  });

  it('correct answer shows checkmark and auto-advances to round 2', async () => {
    mockFetchInit(makeInitResponse());
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<App />);

    await waitForGameReady();

    await submitAnswer(user, 'Lactose Intolerant');

    await waitForCorrectAndAdvance();

    await waitFor(() => {
      expect(screen.getByText('Purr Ants')).toBeTruthy();
    });
    expect(screen.getByText('Round 2 of 3')).toBeTruthy();
  });

  it('wrong answer shows toast and lets player retry', async () => {
    mockFetchInit(makeInitResponse());
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<App />);

    await waitForGameReady();

    await submitAnswer(user, 'Wrong Answer');

    // Toast should become visible (opacity-100)
    await waitFor(() => {
      const toast = screen.getByText('Not quite — try again!');
      expect(toast.className).toContain('opacity-100');
    });

    // Should still be on round 1
    expect(screen.getByText('Round 1 of 3')).toBeTruthy();

    // Toast fades after 1 second (opacity-0)
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    await waitFor(() => {
      const toast = screen.getByText('Not quite — try again!');
      expect(toast.className).toContain('opacity-0');
    });

    // Can now type the correct answer
    await submitAnswer(user, 'Lactose Intolerant');

    await waitFor(() => {
      expect(screen.getByText('Correct!')).toBeTruthy();
    });
  });

  it('give up button appears after 15s and shows answer', async () => {
    mockFetchInit(makeInitResponse());
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<App />);

    await waitForGameReady();

    // No skip button initially
    expect(screen.queryByText('Give up')).toBeNull();

    // Advance past 15 seconds
    await act(async () => {
      vi.advanceTimersByTime(15_100);
    });

    await waitFor(() => {
      expect(screen.getByText('Give up')).toBeTruthy();
    });

    await user.click(screen.getByText('Give up'));

    // Should show the answer
    await waitFor(() => {
      expect(screen.getByText('The answer was:')).toBeTruthy();
      expect(screen.getByText('Lactose Intolerant')).toBeTruthy();
    });

    // Should show Next button (not auto-advance since it was wrong)
    expect(screen.getByText('Next')).toBeTruthy();
  });

  it('completing all 3 rounds shows results', async () => {
    const completeData = makeCompleteResponse({
      totalTimeMs: 20000,
      percentile: 60,
      results: {
        date: '2026-02-10',
        userId: 'test-user',
        rounds: [
          { round: 1, clue: 'Lack Toes In Toller Ant', answer: 'Lactose Intolerant', playerAnswer: 'Lactose Intolerant', correct: true, timeMs: 5000 },
          { round: 2, clue: 'Purr Ants', answer: 'Parents', playerAnswer: '', correct: false, timeMs: 8000 },
          { round: 3, clue: 'Sill A Bull', answer: 'Syllable', playerAnswer: 'Syllable', correct: true, timeMs: 7000 },
        ],
        totalTimeMs: 20000,
        penaltyMs: 30000,
        completedAt: Date.now(),
      },
    });

    mockFetchInit(makeInitResponse());
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<App />);

    // Round 1: correct
    await waitForGameReady();
    await submitAnswer(user, 'Lactose Intolerant');
    await waitForCorrectAndAdvance();

    // Round 2: give up
    await waitFor(() => expect(screen.getByText('Purr Ants')).toBeTruthy());
    await act(async () => { vi.advanceTimersByTime(15_100); });
    await waitFor(() => expect(screen.getByText('Give up')).toBeTruthy());
    await user.click(screen.getByText('Give up'));
    await waitFor(() => expect(screen.getByText('The answer was:')).toBeTruthy());
    await user.click(screen.getByText('Next'));

    // Round 3: correct
    await waitFor(() => expect(screen.getByText('Sill A Bull')).toBeTruthy());
    mockFetchComplete(completeData);
    await submitAnswer(user, 'Syllable');
    await waitForCorrectAndAdvance();

    // Should show Game Complete screen with percentile
    await waitFor(() => {
      expect(screen.getByText('60%')).toBeTruthy();
    });
  });

  it('already played shows complete screen immediately', async () => {
    const previousResults = {
      date: '2026-02-10',
      userId: 'test-user',
      rounds: [
        { round: 1 as const, clue: 'Lack Toes In Toller Ant', answer: 'Lactose Intolerant', playerAnswer: 'Lactose Intolerant', correct: true, timeMs: 5000 },
        { round: 2 as const, clue: 'Purr Ants', answer: 'Parents', playerAnswer: 'Parents', correct: true, timeMs: 6000 },
        { round: 3 as const, clue: 'Sill A Bull', answer: 'Syllable', playerAnswer: 'Syllable', correct: true, timeMs: 4000 },
      ],
      totalTimeMs: 15000,
      penaltyMs: 0,
      completedAt: Date.now(),
    };

    mockFetchInit(makeInitResponse({
      alreadyPlayed: true,
      previousResults,
      percentile: 90,
    }));

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('90%')).toBeTruthy();
    });
  });

  it('give up on last round shows See Results button', async () => {
    mockFetchInit(makeInitResponse());
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<App />);

    // Round 1: correct
    await waitForGameReady();
    await submitAnswer(user, 'Lactose Intolerant');
    await waitForCorrectAndAdvance();

    // Round 2: correct
    await waitFor(() => expect(screen.getByText('Purr Ants')).toBeTruthy());
    await submitAnswer(user, 'Parents');
    await waitForCorrectAndAdvance();

    // Round 3: give up
    await waitFor(() => expect(screen.getByText('Sill A Bull')).toBeTruthy());
    await act(async () => { vi.advanceTimersByTime(15_100); });
    await waitFor(() => expect(screen.getByText('Give up')).toBeTruthy());
    await user.click(screen.getByText('Give up'));

    await waitFor(() => expect(screen.getByText('The answer was:')).toBeTruthy());

    // Should say "See Results" instead of "Next" on the last round
    expect(screen.getByText('See Results')).toBeTruthy();
    expect(screen.queryByText('Next')).toBeNull();
  });
});
