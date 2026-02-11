# Trageideigh - Implementation Plan

## Context

Building a daily word puzzle game for Reddit (Devvit). Players are shown a phonetically misspelled phrase (e.g., "White Knee House Ton") and must type the original phrase ("Whitney Houston"). 3 rounds per day with increasing fuzziness, timed, with percentile leaderboard.

## Architecture Overview

```
tools/                     # Offline puzzle generation (TypeScript port of Python prototype)
src/server/                # Devvit backend: daily cron, game API, leaderboard
src/client/                # React UI: splash, game (3 rounds + timer), results
src/shared/                # Shared types for puzzles, API contracts
```

---

## Part 1: Offline Puzzle Generator (`tools/generate-puzzles/`)

Port the user's Python prototype to TypeScript. Outputs a `puzzles.json` bank.

### Core Algorithm (from Python reference)
1. Parse CMU dict -> build reverse lookup: `phoneme tuple -> word[]`
2. Strip stress markers for matching
3. Given a source phrase, look up phonemes, concatenate
4. Recursive DP search: find all ways to split phoneme sequence into real dictionary words
5. Score results (fewer words, common words, visually different from original)
6. Filter trivial decompositions (identical to input)

### Files to Create
- `tools/generate-puzzles/cmu.ts` -- CMU dict parsing, reverse index builder
- `tools/generate-puzzles/decompose.ts` -- Core decomposition algorithm (exact + fuzzy)
- `tools/generate-puzzles/score.ts` -- Scoring/ranking of candidates
- `tools/generate-puzzles/types.ts` -- Puzzle types
- `tools/generate-puzzles/pipeline.ts` -- Main pipeline: phrase → clue candidates
- `tools/generate-puzzles/llm.ts` -- LLM-powered clue generation (Gemini)

### Difficulty Levels (3 tiers = 3 daily rounds)
- **Round 1 (Easy)**: Exact phoneme match, only word boundaries change. e.g., "Ice Cream" -> "I Scream"
- **Round 2 (Medium)**: Allow voicing swaps (T<->D, S<->Z, P<->B) and close vowel shifts (IH<->IY). Per-phoneme cost <= 0.2
- **Round 3 (Hard)**: Broader substitutions + optional phoneme insertion/deletion. Per-phoneme cost <= 0.4. e.g., "Whitney Houston" -> "White Knee House Ton"

### Phoneme Distance System
- Feature-based: vowel height/backness/rounding, consonant manner/place/voicing
- Special low-cost overrides: voiced/unvoiced pairs (T<->D = 0.1), close vowels (IH<->IY = 0.15)
- Cross-class (vowel<->consonant) = infinity
- Stress markers always ignored (free)

### Dependencies to Add
- `cmu-pronouncing-dictionary` (npm) -- CMU dict as JSON
- `word-freq` or similar -- word frequency data for scoring commonality

### Output Format
```ts
type GeneratedPuzzle = {
  id: string
  answer: string           // "Whitney Houston" (original phrase)
  clue: string             // "White Knee House Ton" (shown to player)
  difficulty: 1 | 2 | 3
  score: number            // quality score 0-100
  category?: string        // optional topic tag for subreddit matching
}
```

### npm script
```json
"generate-puzzles": "tsx tools/generate-puzzles/index.ts"
```

---

## Part 2: Server -- Daily Game Engine

### 2a. Scheduled Job: Daily Puzzle Selection

**`devvit.json` addition:**
```json
"scheduler": {
  "tasks": {
    "generate-daily-puzzles": {
      "endpoint": "/internal/scheduler/generate-daily-puzzles",
      "cron": "0 0 * * *"
    }
  }
}
```

**`src/server/routes/scheduler.ts`** -- Daily cron handler:
1. Fetch top 25 posts from subreddit (last 24h) via `fetch('https://www.reddit.com/r/{subreddit}/top.json?t=day&limit=25')`
2. Extract keywords/phrases from post titles (simple NLP: remove stopwords, extract noun phrases)
3. Match keywords against puzzle bank categories/answers
4. Select 3 puzzles: 1 easy, 1 medium, 1 hard -- preferring subreddit-relevant matches, falling back to random
5. Check `used_words` sorted set to avoid repeats
6. Store in Redis: `puzzles:{YYYY-MM-DD}` -> JSON
7. Add used answers to `used_words` sorted set
8. Create a new custom post for today's challenge via `reddit.submitCustomPost()`

**HTTP permissions needed in `devvit.json`:**
```json
"permissions": {
  "http": {
    "enable": true,
    "domains": ["www.reddit.com"]
  }
}
```

**Note:** If Reddit doesn't approve `www.reddit.com` as an allowlisted domain for the app, we fall back to random puzzle selection from the bank (no subreddit-specific content). We should also try the Devvit `reddit` API object first at dev time -- it may have undocumented listing methods.

### 2b. Game API Endpoints (`src/server/routes/api.ts`)

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/game/init` | GET | Returns today's 3 puzzles (clues only, no answers), user's play state |
| `/api/game/check` | POST | Fuzzy-match player's answer against correct answer for a round. Returns correct/incorrect + the answer if correct |
| `/api/game/complete` | POST | Record final time, calculate and return percentile |
| `/api/game/results` | GET | Get user's results if already played today |

### 2c. Answer Validation (Fuzzy Matching)
- Normalize: lowercase, trim, collapse whitespace
- Strip punctuation
- Exact match first
- Then: Levenshtein distance <= 1 (typo tolerance)
- Then: ignore articles ("a", "the", "an")
- Then: phonetic equivalence check (both inputs through CMU dict)

### 2d. Redis Data Model

| Key Pattern | Type | Description |
|-------------|------|-------------|
| `puzzles:{date}` | String (JSON) | Today's 3 puzzles with answers |
| `used_words` | Sorted Set | Previously used answers, score = timestamp |
| `times:{date}` | Sorted Set | member = userId, score = totalTimeMs |
| `results:{date}:{userId}` | String (JSON) | Per-round times, answers, correctness |
| `puzzle_bank` | String (JSON) | Full puzzle bank loaded from puzzles.json |
| `stats:{date}` | Hash | `total_players`, `avg_time`, etc. |

---

## Part 3: Client -- Game UI

### 3a. Splash Screen (`src/client/splash.tsx`)
- App title "trageideigh" with tagline
- "Play Today's Challenge" button -> expands to game view
- Show if user already played today (with their time/percentile)

### 3b. Game Screen (`src/client/game.tsx`)
- **State machine**: `loading` -> `round1` -> `round2` -> `round3` -> `complete`
- **Timer**: Counts up from 0, displayed prominently (MM:SS.ms). Runs continuously across all 3 rounds
- **Round UI**:
  - Round indicator: "1/3", "2/3", "3/3" with difficulty label
  - Clue displayed large and prominent (e.g., "White Knee House Ton")
  - Text input for answer
  - Submit button (+ Enter key)
  - On correct: flash green, show lap time, auto-advance to next round
  - On incorrect: shake input, keep timer running, let them try again
- **Lap times**: Track per-round time, display small lap indicators

### 3c. Results Screen (part of `src/client/game.tsx`)
- Total time (large)
- Per-round breakdown: clue -> answer, lap time for each
- Percentile: "You're faster than X% of players"
- Share button (copy results to clipboard in a spoiler-free format)

### 3d. Client Hooks
- `src/client/hooks/useGame.ts` -- Game state, timer, API calls
- `src/client/hooks/useTimer.ts` -- Precision timer with lap support

---

## Part 4: Seed & Bootstrap

### On App Install (`src/server/routes/triggers.ts`)
1. Load `puzzles.json` into Redis (`puzzle_bank` key)
2. Generate first day's puzzles immediately
3. Create the first daily post

### Manual Seed Script (`tools/seed-puzzles.ts`)
- For development: load puzzle bank into Redis manually

---

## Implementation Order

1. **Puzzle generator tool** -- Port Python to TypeScript, generate initial puzzle bank
2. **Shared types** -- Puzzle, game state, API contracts in `src/shared/`
3. **Server API** -- Game init, check answer, complete endpoints
4. **Client game UI** -- Timer, round flow, text input, results
5. **Daily scheduler** -- Cron job, subreddit scraping, puzzle selection
6. **Splash screen** -- Entry point with play state
7. **Percentile leaderboard** -- Sorted set queries, percentile math
8. **Polish** -- Share button, animations, mobile responsiveness

---

## Key Files to Modify

- `devvit.json` -- Add scheduler, HTTP permissions, splash config
- `package.json` -- Add dependencies, generate-puzzles script
- `src/server/index.ts` -- Register new route modules
- `src/server/routes/api.ts` -- Replace counter logic with game logic
- `src/client/splash.tsx` -- Replace counter splash with game splash
- `src/client/game.tsx` -- Full game UI rewrite
- `src/shared/api.ts` -- Replace counter types with game types

## Key Files to Create

- `tools/generate-puzzles/*` -- Puzzle generation tooling (6 files)
- `src/server/routes/scheduler.ts` -- Daily cron handler
- `src/client/hooks/useGame.ts` -- Game state hook
- `src/client/hooks/useTimer.ts` -- Timer hook

---

## Open Questions / Risks

1. **Domain allowlisting**: `www.reddit.com` needs Reddit admin approval for HTTP fetch. If denied, subreddit-specific puzzle selection won't work (fallback: random from bank).
2. **Puzzle bank size**: Need to generate enough puzzles to avoid repeats. At 3/day, a 500-phrase bank lasts ~166 days. Should aim for 1000+ source phrases.
3. **Fuzzy decomposition quality**: The Python prototype handles exact matches well. Levels 2-3 (fuzzy) need careful tuning -- too fuzzy = unsolvable, too strict = no results. Will need iterative testing.
4. **CMU dict coverage**: Some proper nouns, slang, or subreddit-specific terms won't be in CMU dict. May need to supplement with custom phoneme entries.
5. **Answer validation edge cases**: "ice cream" vs "icecream" vs "Ice Cream" -- normalization needs to be thorough.

---

## Python Prototype Reference

The following Python script demonstrates the core decomposition algorithm and should be used as the reference implementation when porting to TypeScript:

```python
#!/usr/bin/env python3
"""
Phonetic Decomposition: Break names/words into sequences of real English words
that sound similar. e.g. "Whitney Houston" -> "White Knee House Ton"
"""

import pronouncing
import re
from itertools import product
from collections import defaultdict

# Build a reverse lookup: phoneme sequence -> list of words
def build_phoneme_to_words():
    """Build a mapping from phoneme tuples to words."""
    entries = pronouncing.cmudict.entries()
    phoneme_to_words = defaultdict(list)
    for word, phones in entries:
        # Skip words with digits or punctuation (alternate pronunciations like "HOUSE(2)")
        if not word.isalpha():
            continue
        # phones is already a list; strip stress markers for fuzzy matching
        stripped = tuple(re.sub(r'\d', '', p) for p in phones)
        phoneme_to_words[stripped].append(word)
    return phoneme_to_words

def get_phonemes(text):
    """Get phoneme sequence for a word/phrase."""
    words = text.lower().split()
    all_phonemes = []
    for word in words:
        phones_list = pronouncing.phones_for_word(word)
        if phones_list:
            stripped = tuple(re.sub(r'\d', '', p) for p in phones_list[0].split())
            all_phonemes.extend(stripped)
        else:
            print(f"  Warning: '{word}' not found in dictionary")
            return None
    return tuple(all_phonemes)

def find_decompositions(phonemes, phoneme_to_words, max_words=6, min_word_phonemes=1):
    """
    Find ways to split a phoneme sequence into real words.
    Uses dynamic programming / recursive search.
    """
    n = len(phonemes)
    results = []

    def search(pos, current_words, depth):
        if depth > max_words:
            return
        if pos == n:
            if len(current_words) >= 2:
                results.append(list(current_words))
            return
        for end in range(pos + min_word_phonemes, min(n + 1, pos + 12)):
            subseq = phonemes[pos:end]
            if subseq in phoneme_to_words:
                words = phoneme_to_words[subseq]
                best = sorted(words, key=len)[0]
                current_words.append(best)
                search(end, current_words, depth + 1)
                current_words.pop()
                if len(results) >= 50:
                    return

    search(0, [], 0)
    return results

def score_decomposition(decomp, original_text):
    """Score a decomposition - prefer fewer, more common words."""
    word_count_penalty = len(decomp) * 2
    char_len = sum(len(w) for w in decomp)
    original_lower = original_text.lower().replace(" ", "")
    joined = "".join(decomp)
    similarity_penalty = 0
    if joined == original_lower:
        similarity_penalty = 100
    return word_count_penalty + char_len * 0.1 + similarity_penalty
```
