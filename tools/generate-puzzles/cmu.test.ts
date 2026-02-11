import { describe, expect, it } from "vitest";
import {
  buildReverseIndex,
  getPhonemes,
  loadCmuData,
  parseCmuDict,
  stripStress,
} from "./cmu.ts";

describe("stripStress", () => {
  it("removes stress marker from vowels", () => {
    expect(stripStress("AH0")).toBe("AH");
    expect(stripStress("IY1")).toBe("IY");
    expect(stripStress("OW2")).toBe("OW");
  });

  it("leaves consonants unchanged", () => {
    expect(stripStress("T")).toBe("T");
    expect(stripStress("SH")).toBe("SH");
    expect(stripStress("NG")).toBe("NG");
  });
});

describe("parseCmuDict", () => {
  it("returns a non-empty array of entries", () => {
    const entries = parseCmuDict();
    expect(entries.length).toBeGreaterThan(100_000);
  });

  it("entries have the correct shape", () => {
    const entries = parseCmuDict();
    const hello = entries.find((e) => e.word === "hello");
    expect(hello).toBeDefined();
    expect(hello!.phonemes).toEqual(["HH", "AH0", "L", "OW1"]);
  });

  it("skips words with non-alpha characters", () => {
    const entries = parseCmuDict();
    const bout = entries.find((e) => e.word === "'bout");
    expect(bout).toBeUndefined();

    const cause = entries.find((e) => e.word === "'cause");
    expect(cause).toBeUndefined();
  });
});

describe("buildReverseIndex", () => {
  it("maps phoneme keys to word arrays", () => {
    const entries = [
      { word: "cat", phonemes: ["K", "AE1", "T"] },
      { word: "bat", phonemes: ["B", "AE1", "T"] },
    ];
    const index = buildReverseIndex(entries);
    expect(index.get("K AE T")).toEqual(["cat"]);
    expect(index.get("B AE T")).toEqual(["bat"]);
  });

  it("groups words with identical stress-stripped phonemes", () => {
    const entries = [
      { word: "read", phonemes: ["R", "IY1", "D"] },
      { word: "reed", phonemes: ["R", "IY1", "D"] },
    ];
    const index = buildReverseIndex(entries);
    const words = index.get("R IY D");
    expect(words).toBeDefined();
    expect(words).toContain("read");
    expect(words).toContain("reed");
    expect(words).toHaveLength(2);
  });
});

describe("getPhonemes", () => {
  const dict: Record<string, string> = {
    hello: "HH AH0 L OW1",
    ice: "AY1 S",
    cream: "K R IY1 M",
  };

  it("returns phonemes for a single word", () => {
    expect(getPhonemes("hello", dict)).toEqual(["HH", "AH", "L", "OW"]);
  });

  it("concatenates phonemes for multi-word phrases", () => {
    expect(getPhonemes("ice cream", dict)).toEqual([
      "AY",
      "S",
      "K",
      "R",
      "IY",
      "M",
    ]);
  });

  it("returns null for missing words", () => {
    expect(getPhonemes("xylophone", dict)).toBeNull();
  });

  it("is case insensitive", () => {
    expect(getPhonemes("HELLO", dict)).toEqual(["HH", "AH", "L", "OW"]);
    expect(getPhonemes("Ice Cream", dict)).toEqual([
      "AY",
      "S",
      "K",
      "R",
      "IY",
      "M",
    ]);
  });
});

describe("loadCmuData", () => {
  it("returns non-empty data structures", () => {
    const { entries, reverseIndex, rawDict } = loadCmuData();
    expect(entries.length).toBeGreaterThan(0);
    expect(reverseIndex.size).toBeGreaterThan(0);
    expect(Object.keys(rawDict).length).toBeGreaterThan(0);
  });

  it("rawDict contains known entries", () => {
    const { rawDict } = loadCmuData();
    expect(rawDict["hello"]).toBe("HH AH0 L OW1");
  });
});
