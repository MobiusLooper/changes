import type { ChordIdentity, ChordQualityDefinition, GlobalControls, PhraseRole, TensionClass } from "./types";
import { Rng } from "./rng";
import { clamp01, pitchClass, signedPcDistance } from "./music";

export interface PhraseContext {
  homePc: number;
  localCenterPc: number;
  role: PhraseRole;
  index: number;
  count: number;
  returnMode: "return" | "evasion";
}

export const TENSION_CLASS_ORDER: TensionClass[] = [
  "stable",
  "added-color",
  "suspended/modal",
  "Lydian",
  "altered dominant",
  "symmetrical",
  "cluster/ambiguous"
];

const DIATONIC_INTERVALS = new Set([0, 2, 4, 5, 7, 9, 11]);

export const QUALITY_LIBRARY: ChordQualityDefinition[] = [
  {
    quality: "maj7",
    intervals: [0, 4, 7, 11],
    requiredIntervals: [0, 4, 11],
    extensions: ["maj7"],
    alterations: [],
    colors: ["home", "plain"],
    tensionClass: "stable",
    voicingFamilies: ["compact", "shell/guide-tone", "two-hand jazz"],
    densityBias: 0.24,
    instability: 0.12,
    handModel: "compact"
  },
  {
    quality: "m7",
    intervals: [0, 3, 7, 10],
    requiredIntervals: [0, 3, 10],
    extensions: ["7"],
    alterations: [],
    colors: ["minor", "plain"],
    tensionClass: "stable",
    voicingFamilies: ["compact", "shell/guide-tone", "two-hand jazz"],
    densityBias: 0.26,
    instability: 0.16,
    handModel: "compact"
  },
  {
    quality: "7",
    intervals: [0, 4, 7, 10],
    requiredIntervals: [0, 4, 10],
    extensions: ["7"],
    alterations: [],
    colors: ["dominant", "plain"],
    tensionClass: "stable",
    voicingFamilies: ["shell/guide-tone", "two-hand jazz", "open tenths"],
    densityBias: 0.28,
    instability: 0.2,
    handModel: "shell/guide-tone"
  },
  {
    quality: "6/9",
    intervals: [0, 4, 7, 9, 14],
    requiredIntervals: [0, 4, 9, 14],
    extensions: ["6", "9"],
    alterations: [],
    colors: ["warm", "added-color"],
    tensionClass: "added-color",
    voicingFamilies: ["compact", "two-hand jazz", "open tenths"],
    densityBias: 0.45,
    instability: 0.36,
    handModel: "two-hand jazz"
  },
  {
    quality: "add9",
    intervals: [0, 4, 7, 14],
    requiredIntervals: [0, 4, 14],
    extensions: ["9"],
    alterations: [],
    colors: ["warm", "added-color"],
    tensionClass: "added-color",
    voicingFamilies: ["compact", "shell/guide-tone", "two-hand jazz"],
    densityBias: 0.38,
    instability: 0.3,
    handModel: "two-hand jazz"
  },
  {
    quality: "m9",
    intervals: [0, 3, 7, 10, 14],
    requiredIntervals: [0, 3, 10, 14],
    extensions: ["9"],
    alterations: [],
    colors: ["minor", "backdoor", "added-color"],
    tensionClass: "added-color",
    voicingFamilies: ["shell/guide-tone", "two-hand jazz", "open tenths"],
    densityBias: 0.52,
    instability: 0.4,
    handModel: "two-hand jazz"
  },
  {
    quality: "13sus",
    intervals: [0, 5, 7, 10, 14, 21],
    requiredIntervals: [0, 5, 10, 14, 21],
    extensions: ["9", "13"],
    alterations: [],
    colors: ["quartal", "dominant-sus", "modal"],
    tensionClass: "suspended/modal",
    voicingFamilies: ["two-hand jazz", "quartal", "upper-structure"],
    densityBias: 0.75,
    instability: 0.58,
    handModel: "quartal"
  },
  {
    quality: "m11",
    intervals: [0, 3, 7, 10, 14, 17],
    requiredIntervals: [0, 3, 10, 14, 17],
    extensions: ["9", "11"],
    alterations: [],
    colors: ["modal", "quartal"],
    tensionClass: "suspended/modal",
    voicingFamilies: ["two-hand jazz", "quartal", "open tenths"],
    densityBias: 0.7,
    instability: 0.52,
    handModel: "quartal"
  },
  {
    quality: "add2sus",
    intervals: [0, 2, 5, 7, 14],
    requiredIntervals: [0, 2, 5],
    extensions: ["2"],
    alterations: [],
    colors: ["suspended", "pedal", "modal"],
    tensionClass: "suspended/modal",
    voicingFamilies: ["compact", "quartal", "two-hand jazz"],
    densityBias: 0.44,
    instability: 0.35,
    handModel: "quartal"
  },
  {
    quality: "maj9#11",
    intervals: [0, 4, 7, 11, 14, 18],
    requiredIntervals: [0, 4, 11, 14, 18],
    extensions: ["9", "maj7"],
    alterations: ["#11"],
    colors: ["lydian", "upper-structure"],
    tensionClass: "Lydian",
    voicingFamilies: ["two-hand jazz", "upper-structure", "open tenths"],
    densityBias: 0.8,
    instability: 0.7,
    handModel: "upper-structure"
  },
  {
    quality: "7#11",
    intervals: [0, 4, 7, 10, 14, 18],
    requiredIntervals: [0, 4, 10, 18],
    extensions: ["9"],
    alterations: ["#11"],
    colors: ["tritone", "lydian-dominant", "upper-structure"],
    tensionClass: "Lydian",
    voicingFamilies: ["shell/guide-tone", "upper-structure", "open tenths"],
    densityBias: 0.72,
    instability: 0.68,
    handModel: "upper-structure"
  },
  {
    quality: "maj7#5",
    intervals: [0, 4, 8, 11, 14],
    requiredIntervals: [0, 4, 8, 11],
    extensions: ["9", "maj7"],
    alterations: ["#5"],
    colors: ["augmented", "chromatic-mediant"],
    tensionClass: "Lydian",
    voicingFamilies: ["two-hand jazz", "upper-structure"],
    densityBias: 0.65,
    instability: 0.85,
    handModel: "upper-structure"
  },
  {
    quality: "7b9#11",
    intervals: [0, 4, 7, 10, 13, 18],
    requiredIntervals: [0, 4, 10, 13, 18],
    extensions: ["b9"],
    alterations: ["#11"],
    colors: ["upper-structure", "tritone", "altered"],
    tensionClass: "altered dominant",
    voicingFamilies: ["shell/guide-tone", "upper-structure", "bass-plus-cluster"],
    densityBias: 0.72,
    instability: 0.82,
    handModel: "upper-structure"
  },
  {
    quality: "7alt",
    intervals: [0, 4, 10, 13, 15, 20],
    requiredIntervals: [0, 4, 10, 13, 15],
    extensions: ["b9", "#9"],
    alterations: ["b13"],
    colors: ["altered", "side-slip", "cluster"],
    tensionClass: "altered dominant",
    voicingFamilies: ["upper-structure", "bass-plus-cluster"],
    densityBias: 0.78,
    instability: 0.9,
    handModel: "bass-plus-cluster"
  },
  {
    quality: "9#5",
    intervals: [0, 4, 8, 10, 14],
    requiredIntervals: [0, 4, 8, 10, 14],
    extensions: ["9"],
    alterations: ["#5"],
    colors: ["dominant", "whole-tone", "altered"],
    tensionClass: "altered dominant",
    voicingFamilies: ["two-hand jazz", "upper-structure"],
    densityBias: 0.62,
    instability: 0.76,
    handModel: "upper-structure"
  },
  {
    quality: "dim7",
    intervals: [0, 3, 6, 9, 15],
    requiredIntervals: [0, 3, 6, 9],
    extensions: [],
    alterations: [],
    colors: ["diminished-passing", "symmetrical"],
    tensionClass: "symmetrical",
    voicingFamilies: ["compact", "bass-plus-cluster", "two-hand jazz"],
    densityBias: 0.55,
    instability: 0.72,
    handModel: "compact"
  },
  {
    quality: "m7b5(9)",
    intervals: [0, 3, 6, 10, 14],
    requiredIntervals: [0, 3, 6, 10, 14],
    extensions: ["9"],
    alterations: ["b5"],
    colors: ["modal-interchange", "diminished-passing", "symmetrical"],
    tensionClass: "symmetrical",
    voicingFamilies: ["shell/guide-tone", "two-hand jazz", "bass-plus-cluster"],
    densityBias: 0.58,
    instability: 0.6,
    handModel: "shell/guide-tone"
  },
  {
    quality: "quartal",
    intervals: [0, 5, 10, 15, 22],
    requiredIntervals: [0, 5, 10, 15],
    extensions: ["11"],
    alterations: [],
    colors: ["quartal", "pedal", "ambiguous"],
    tensionClass: "cluster/ambiguous",
    voicingFamilies: ["quartal", "bass-plus-cluster", "two-hand jazz"],
    densityBias: 0.68,
    instability: 0.63,
    handModel: "quartal"
  },
  {
    quality: "mMaj9",
    intervals: [0, 3, 7, 11, 14],
    requiredIntervals: [0, 3, 11, 14],
    extensions: ["9", "maj7"],
    alterations: [],
    colors: ["minor-major", "modal-interchange", "ambiguous"],
    tensionClass: "cluster/ambiguous",
    voicingFamilies: ["two-hand jazz", "upper-structure", "bass-plus-cluster"],
    densityBias: 0.62,
    instability: 0.78,
    handModel: "upper-structure"
  }
];

export function phraseRoleForIndex(index: number, count: number, returnMode: "return" | "evasion"): PhraseRole {
  if (index <= 0) {
    return "start";
  }
  if (index >= count - 1) {
    return returnMode;
  }
  const ratio = index / Math.max(1, count - 1);
  if (ratio < 0.34) {
    return "departure";
  }
  if (ratio < 0.62) {
    return "intensification";
  }
  return "pivot";
}

export function qualityByName(quality: string): ChordQualityDefinition {
  return QUALITY_LIBRARY.find((candidate) => candidate.quality === quality) ?? QUALITY_LIBRARY[0];
}

export function identityFromQuality(
  rootPc: number,
  quality: ChordQualityDefinition,
  functionTag: string,
  phrase?: PhraseContext
): ChordIdentity {
  const phraseTags = phrase
    ? [`home-pc:${pitchClass(phrase.homePc)}`, `local-center-pc:${pitchClass(phrase.localCenterPc)}`, `phrase:${phrase.role}`]
    : [];
  return {
    rootPc: pitchClass(rootPc),
    quality: quality.quality,
    extensions: quality.extensions,
    alterations: quality.alterations,
    functionTag,
    colorTags: [...quality.colors, `tension:${quality.tensionClass}`, ...phraseTags]
  };
}

export function chooseQuality(
  rng: Rng,
  controls: GlobalControls,
  preferredTag: string,
  role: PhraseRole = "departure"
): ChordQualityDefinition {
  return rng.weighted(QUALITY_LIBRARY, (quality) => {
    const colorFit = scoreTensionClass(quality.tensionClass, controls.color, role);
    const tagBonus = quality.colors.includes(preferredTag) || preferredTag.includes(quality.colors[0]) ? 0.4 : 0;
    return 0.05 + colorFit * 4.2 + tagBonus;
  });
}

export function chooseNextIdentity(
  rng: Rng,
  controls: GlobalControls,
  phrase: PhraseContext,
  previous?: ChordIdentity,
  nextAnchor?: ChordIdentity,
  remainingToAnchor = 0
): ChordIdentity {
  const atDiatonicEndpoint = controls.tonality === 0;
  const rootPcs = atDiatonicEndpoint
    ? diatonicPitchClasses(phrase.homePc)
    : Array.from({ length: 12 }, (_, rootPc) => rootPc);
  const qualityPool = atDiatonicEndpoint
    ? QUALITY_LIBRARY.filter((quality) => quality.tensionClass === "stable" || quality.tensionClass === "added-color")
    : QUALITY_LIBRARY;
  const candidates = rootPcs.flatMap((rootPc) =>
    qualityPool
      .filter((quality) => !atDiatonicEndpoint || isDiatonicQualityForRoot(rootPc, quality, phrase.homePc))
      .map((quality) => ({
        rootPc,
        quality
      }))
  );
  const chosen = rng.weighted(candidates, (candidate) => {
    const rootScore = scoreRoot(candidate.rootPc, controls, phrase, previous, nextAnchor, remainingToAnchor);
    const colorScore = scoreTensionClass(candidate.quality.tensionClass, controls.color, phrase.role);
    const tonalEase = scoreQualityAgainstCenter(candidate.quality, controls.tonality);
    return rootScore * (0.04 + colorScore * 4.8 + tonalEase * 0.45);
  });
  return identityFromQuality(chosen.rootPc, chosen.quality, functionTagFor(chosen.rootPc, phrase), phrase);
}

export function nearestDiatonicPitchClass(targetPc: number, homePc: number): number {
  const choices = diatonicPitchClasses(homePc);
  return choices.sort((a, b) => Math.abs(signedPcDistance(targetPc, a)) - Math.abs(signedPcDistance(targetPc, b)))[0];
}

export function isDiatonicQualityForRoot(rootPc: number, quality: ChordQualityDefinition, homePc: number): boolean {
  return quality.intervals.every((interval) => DIATONIC_INTERVALS.has(pitchClass(rootPc + interval - homePc)));
}

export function isDiatonicToCenter(pc: number, centerPc: number): boolean {
  return DIATONIC_INTERVALS.has(pitchClass(pc - centerPc));
}

function diatonicPitchClasses(centerPc: number): number[] {
  return Array.from(DIATONIC_INTERVALS, (interval) => pitchClass(centerPc + interval));
}

export function looksLikeObviousTwoFiveOne(a: ChordIdentity, b: ChordIdentity, c: ChordIdentity): boolean {
  const rootAtoB = signedPcDistance(a.rootPc, b.rootPc);
  const rootBtoC = signedPcDistance(b.rootPc, c.rootPc);
  return a.quality.startsWith("m") && b.quality.includes("7") && Math.abs(rootAtoB) === 5 && Math.abs(rootBtoC) === 5;
}

function scoreRoot(
  rootPc: number,
  controls: GlobalControls,
  phrase: PhraseContext,
  previous: ChordIdentity | undefined,
  nextAnchor: ChordIdentity | undefined,
  remainingToAnchor: number
): number {
  const homeInterval = pitchClass(rootPc - phrase.homePc);
  const localInterval = pitchClass(rootPc - phrase.localCenterPc);
  const atonality = clamp01(controls.tonality);
  const homeStrength = (1 - atonality) ** 1.65;
  const localStrength = 0.35 + atonality * 0.95;
  const chromaticPermission = atonality ** 1.35;
  const homeFit = homeInterval === 0 ? 1 : 0;
  const localFit = localInterval === 0 ? 1 : 0;
  const homeDiatonicFit = DIATONIC_INTERVALS.has(homeInterval) ? 0.74 : 0.08;
  const localDiatonicFit = DIATONIC_INTERVALS.has(localInterval) ? 0.8 : 0.1;
  const tonalRoleFit = intervalPreference(homeInterval, tonalIntervalsForRole(phrase.role));
  const localRoleFit = intervalPreference(localInterval, tonalIntervalsForRole(phrase.role));
  const chromaticRoleFit = intervalPreference(localInterval, chromaticIntervalsForRole(phrase.role));
  const reinterpretationFit = intervalPreference(homeInterval, [1, 3, 6, 8, 10]);
  const centerGhost = homeInterval === 0 ? 0.45 : DIATONIC_INTERVALS.has(homeInterval) ? 0.22 : 0.08;

  let score =
    0.03 +
    homeStrength * (homeFit * 2.8 + homeDiatonicFit * 1.25 + tonalRoleFit * 1.45) +
    localStrength * (localFit * 1.15 + localDiatonicFit * 1.05 + localRoleFit * 1.1) +
    chromaticPermission * (chromaticRoleFit * 2.1 + reinterpretationFit * 1.25 + centerGhost);

  if (previous) {
    const motion = Math.abs(signedPcDistance(previous.rootPc, rootPc));
    const fifthOrStep = [1, 2, 5, 6].includes(motion) ? 0.45 : 0;
    const chromaticMove = [1, 3, 4, 6].includes(motion) ? 0.55 : 0.15;
    score += homeStrength * fifthOrStep + chromaticPermission * chromaticMove;
  }

  if (nextAnchor && remainingToAnchor > 0 && remainingToAnchor <= 2) {
    const distanceToAnchor = Math.abs(signedPcDistance(rootPc, nextAnchor.rootPc));
    score += (1 - Math.min(1, distanceToAnchor / 6)) * 0.65;
  }

  return Math.max(0.01, score);
}

function tonalIntervalsForRole(role: PhraseRole): number[] {
  switch (role) {
    case "start":
      return [0, 7, 4];
    case "departure":
      return [2, 5, 7, 9];
    case "intensification":
      return [5, 7, 9, 11];
    case "pivot":
      return [4, 5, 10, 11];
    case "return":
      return [0, 7, 5];
    case "evasion":
      return [2, 4, 9, 10];
  }
}

function chromaticIntervalsForRole(role: PhraseRole): number[] {
  switch (role) {
    case "start":
      return [0, 7, 10];
    case "departure":
      return [1, 3, 5, 8, 10];
    case "intensification":
      return [1, 3, 6, 8, 10];
    case "pivot":
      return [1, 3, 6, 8, 11];
    case "return":
      return [0, 1, 11, 7];
    case "evasion":
      return [1, 3, 6, 8, 10];
  }
}

function intervalPreference(interval: number, preferred: number[]): number {
  const index = preferred.indexOf(interval);
  if (index !== -1) {
    return 1 - index * 0.1;
  }
  const nearest = preferred.reduce((best, candidate) => Math.min(best, Math.abs(signedPcDistance(candidate, interval))), 6);
  return Math.max(0, 0.45 - nearest * 0.11);
}

function scoreTensionClass(tensionClass: TensionClass, color: number, role: PhraseRole): number {
  const classIndex = TENSION_CLASS_ORDER.indexOf(tensionClass);
  const roleBias =
    role === "start" || role === "return"
      ? -0.14
      : role === "departure"
        ? -0.03
        : role === "intensification"
          ? 0.14
          : role === "evasion"
            ? 0.12
            : 0.07;
  const target = clamp01(color + roleBias) * (TENSION_CLASS_ORDER.length - 1);
  const fit = 1 - Math.min(1, Math.abs(classIndex - target) / (TENSION_CLASS_ORDER.length - 1));
  return fit ** 3.35;
}

function scoreQualityAgainstCenter(quality: ChordQualityDefinition, tonality: number): number {
  const tonalEaseByClass: Record<TensionClass, number> = {
    stable: 1,
    "added-color": 0.88,
    "suspended/modal": 0.74,
    Lydian: 0.62,
    "altered dominant": 0.36,
    symmetrical: 0.3,
    "cluster/ambiguous": 0.22
  };
  const ease = tonalEaseByClass[quality.tensionClass];
  return (1 - tonality) * ease + tonality * (1.1 - ease);
}

function functionTagFor(rootPc: number, phrase: PhraseContext): string {
  const homeInterval = pitchClass(rootPc - phrase.homePc);
  const localInterval = pitchClass(rootPc - phrase.localCenterPc);
  const relation =
    homeInterval === 0
      ? "home"
      : localInterval === 0
        ? "local-center"
        : DIATONIC_INTERVALS.has(homeInterval)
          ? "reference-related"
          : "reference-reinterpreted";
  return `${phrase.role} ${relation}`;
}
