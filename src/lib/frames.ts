import catalog from "./frame-catalog.json" with { type: "json" };
import type { FrameCategory } from "./face-profile.ts";

export interface Frame {
  id: string;
  name: string;
  image: string;
  sideImage?: string;
  faceShapes: string[];
  category?: FrameCategory;
  kind?: string;
}

export const frames: Frame[] = catalog.map(({ id, name, category, kind, sideUrl }) => ({
  id,
  name,
  image: `/frames/${id}.png`,
  sideImage: sideUrl ? `/frames/${id}-side.png` : undefined,
  faceShapes: [],
  category: category as FrameCategory,
  kind,
}));

export const sampleFrame: Frame = {
  id: "sample",
  name: "فریم نمونه",
  image: "/frames/sample.png",
  faceShapes: [],
};
