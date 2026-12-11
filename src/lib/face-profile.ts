export const categoryLabels = {
  round: "گرد",
  oval: "بیضی",
  square: "مربعی",
  rectangle: "مستطیلی",
  polygon: "چندضلعی",
} as const;

export type FrameCategory = keyof typeof categoryLabels;

export const faceLabels = {
  round: "گرد",
  oval: "بیضی",
  square: "مربعی",
  heart: "قلبی",
  rectangle: "مستطیلی",
} as const;

export type FaceShape = keyof typeof faceLabels;
export interface FaceRatios { length: number; forehead: number; jaw: number }
export interface FaceAdvice { shape: FaceShape; categories: FrameCategory[] }

const profiles: Record<FaceShape, FaceRatios> = {
  round: { length: 1.24, forehead: 0.79, jaw: 0.76 },
  oval: { length: 1.46, forehead: 0.80, jaw: 0.70 },
  square: { length: 1.27, forehead: 0.91, jaw: 0.87 },
  heart: { length: 1.43, forehead: 0.94, jaw: 0.61 },
  rectangle: { length: 1.59, forehead: 0.89, jaw: 0.85 },
};

const suggested: Record<FaceShape, FrameCategory[]> = {
  round: ["rectangle", "square"],
  oval: ["square", "polygon"],
  square: ["round", "oval"],
  heart: ["oval", "round"],
  rectangle: ["round", "square"],
};

export function inferFaceAdvice(ratios: FaceRatios): FaceAdvice {
  let shape: FaceShape = "oval";
  let smallest = Infinity;
  for (const candidate of Object.keys(profiles) as FaceShape[]) {
    const profile = profiles[candidate];
    const distance = (ratios.length - profile.length) ** 2
      + (ratios.forehead - profile.forehead) ** 2
      + 2 * (ratios.jaw - profile.jaw) ** 2;
    if (distance < smallest) {
      smallest = distance;
      shape = candidate;
    }
  }
  return { shape, categories: suggested[shape] };
}

export function parseRatios(input: unknown): FaceRatios | undefined {
  if (!input || typeof input !== "object") return undefined;
  const { length, forehead, jaw } = input as Partial<FaceRatios>;
  if (typeof length !== "number" || typeof forehead !== "number" || typeof jaw !== "number") return undefined;
  if (![length, forehead, jaw].every(Number.isFinite) || length < 0.75 || length > 2.4
    || forehead < 0.4 || forehead > 1.25 || jaw < 0.35 || jaw > 1.15) return undefined;
  return { length, forehead, jaw };
}
