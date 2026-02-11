import { describe, expect, it } from "vitest";
import { formatClue, rankDecompositions, scoreDecomposition } from "./score.ts";

describe("scoreDecomposition", () => {
  it("penalizes more words: 2 words scores lower than 3 words", () => {
    const twoWords = scoreDecomposition(["ab", "cd"], "xxxx");
    const threeWords = scoreDecomposition(["ab", "cd", "ef"], "xxxxxx");
    expect(twoWords).toBeLessThan(threeWords);
  });

  it("includes char length factor as totalChars * 0.1", () => {
    // ["abc"] -> wordPenalty=2, charLen=3*0.1=0.3, no similarity -> 2.3
    const score = scoreDecomposition(["abc"], "xyz");
    expect(score).toBeCloseTo(2.3, 5);
  });

  it("adds similarity penalty when joined decomp equals original", () => {
    // ["ice", "cream"] for "ice cream" -> joined "icecream" === "icecream"
    const score = scoreDecomposition(["ice", "cream"], "ice cream");
    // wordPenalty=4, charLen=8*0.1=0.8, similarity=100 -> 104.8
    expect(score).toBeCloseTo(104.8, 5);
  });

  it("does not add similarity penalty when decomp differs from original", () => {
    // ["i", "scream"] for "ice cream" -> joined "iscream" !== "icecream"
    const score = scoreDecomposition(["i", "scream"], "ice cream");
    // wordPenalty=4, charLen=7*0.1=0.7, no similarity -> 4.7
    expect(score).toBeCloseTo(4.7, 5);
  });

  it("computes known value for ['white', 'knee'] / 'Whitney'", () => {
    // wordPenalty=4, charLen=9*0.1=0.9, joined "whiteknee" !== "whitney" -> 4.9
    const score = scoreDecomposition(["white", "knee"], "Whitney");
    expect(score).toBeCloseTo(4.9, 5);
  });

  it("computes known value for ['ice', 'cream'] / 'ice cream'", () => {
    const score = scoreDecomposition(["ice", "cream"], "ice cream");
    expect(score).toBeCloseTo(104.8, 5);
  });

  it("computes known value for ['i', 'scream'] / 'ice cream'", () => {
    const score = scoreDecomposition(["i", "scream"], "ice cream");
    expect(score).toBeCloseTo(4.7, 5);
  });
});

describe("formatClue", () => {
  it("capitalizes first letter of each word", () => {
    expect(formatClue(["white", "knee"])).toBe("White Knee");
  });

  it("handles already capitalized words", () => {
    expect(formatClue(["White", "Knee"])).toBe("White Knee");
  });

  it("only capitalizes first letter, preserves rest", () => {
    expect(formatClue(["wHiTe", "kNeE"])).toBe("WHiTe KNeE");
  });

  it("handles single word", () => {
    expect(formatClue(["hello"])).toBe("Hello");
  });
});

describe("rankDecompositions", () => {
  it("returns results sorted by score (best/lowest first)", () => {
    const decomps: readonly (readonly string[])[] = [
      ["ice", "cream"], // similarity penalty -> high score
      ["i", "scream"], // no similarity -> low score
      ["white", "knee", "house", "ton"], // more words -> medium score
    ];
    const ranked = rankDecompositions(decomps, "ice cream");
    expect(ranked[0].words).toEqual(["i", "scream"]);
    // similarity-penalized one should be last
    expect(ranked[ranked.length - 1].words).toEqual(["ice", "cream"]);
  });

  it("includes correct clue strings", () => {
    const ranked = rankDecompositions([["white", "knee"]], "Whitney");
    expect(ranked[0].clue).toBe("White Knee");
  });

  it("returns empty array for empty input", () => {
    expect(rankDecompositions([], "anything")).toEqual([]);
  });

  it("pushes identical decomposition (similarity penalty) to end", () => {
    const decomps: readonly (readonly string[])[] = [
      ["ice", "cream"],
      ["i", "scream"],
    ];
    const ranked = rankDecompositions(decomps, "ice cream");
    expect(ranked[0].words).toEqual(["i", "scream"]);
    expect(ranked[1].words).toEqual(["ice", "cream"]);
  });
});
