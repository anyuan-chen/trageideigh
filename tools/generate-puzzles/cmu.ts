import { dictionary } from "cmu-pronouncing-dictionary";
import type { PhonemeSequence, ReversePhonemeIndex } from "./types.ts";

/** Remove stress markers (digits 0, 1, 2) from a phoneme string. */
export function stripStress(phoneme: string): string {
  return phoneme.replace(/\d/g, "");
}

/** Parse the CMU dictionary, skipping words with non-alpha characters. */
export function parseCmuDict(): { word: string; phonemes: string[] }[] {
  const entries: { word: string; phonemes: string[] }[] = [];
  for (const [word, phonemeStr] of Object.entries(dictionary)) {
    if (!/^[a-z]+$/i.test(word)) continue;
    entries.push({ word, phonemes: phonemeStr.split(" ") });
  }
  return entries;
}

/** Build a reverse index from stress-stripped phoneme keys to word lists. */
export function buildReverseIndex(
  entries: { word: string; phonemes: string[] }[],
): ReversePhonemeIndex {
  const index: ReversePhonemeIndex = new Map();
  for (const { word, phonemes } of entries) {
    const key = phonemes.map(stripStress).join(" ");
    const list = index.get(key);
    if (list) {
      list.push(word);
    } else {
      index.set(key, [word]);
    }
  }
  return index;
}

/** Look up a phrase in the CMU dictionary and return its stress-stripped phonemes. */
export function getPhonemes(
  text: string,
  dict: Record<string, string>,
): PhonemeSequence | null {
  const words = text.split(/\s+/).map((w) => w.toLowerCase());
  const result: string[] = [];
  for (const w of words) {
    const entry = dict[w];
    if (entry === undefined) return null;
    for (const p of entry.split(" ")) {
      result.push(stripStress(p));
    }
  }
  return result;
}

/** Load and process the full CMU dictionary. */
export function loadCmuData(): {
  entries: { word: string; phonemes: string[] }[];
  reverseIndex: ReversePhonemeIndex;
  rawDict: Record<string, string>;
} {
  const entries = parseCmuDict();
  const reverseIndex = buildReverseIndex(entries);
  return { entries, reverseIndex, rawDict: dictionary };
}
