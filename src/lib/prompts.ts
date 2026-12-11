import type { FaceShape } from "./face-profile.ts";

const poses = {
  front: "Straight-on frontal view (0° yaw), centered, with both eyes visible. If image 1 is already frontal, preserve its original pose and framing.",
  three_quarter: "Three-quarter view (45° yaw), with the nose pointing toward the right edge of the output. Keep both eyes visible where natural and show the nearer temple arm.",
  profile: "True side profile (90° yaw), with the nose pointing toward the right edge of the output. Show the nearer temple arm and its natural position over the ear. Let the far eye and far lens be occluded naturally.",
} as const;

export type TryOnView = keyof typeof poses | "sheet";

const basePrompt = `Create a photorealistic virtual eyeglass try-on using exactly two images in this order: the first image is the person to edit, and the second image is the frame to place on that person.

Image 1 is the only identity reference. Keep this exact person: the contours and proportions of the face, eye shape and spacing, nose, lips, jaw, skin tone and texture, visible marks, hairstyle, facial hair, expression, and clothing. Preserve the subject's age and natural asymmetry. Do not beautify, retouch, smooth skin, or borrow features from any product reference. Reveal parts of the face only as required by the requested viewing angle.

Image 2 is the authoritative reference for the exact glasses and colorway. Match the silhouette and proportions of both rims, lens shape and tint, bridge shape, rim thickness, material and finish, frame color, hinges, and temple arms. Keep every color in the same part of the frame. Do not redesign, recolor, mirror, or combine variants. Ignore packaging, props, and people in product photos. If any reference shows more than one pair, use only the foreground pair in image 2.

Place the glasses on the bridge of the nose with arms following the temples toward the ears. Keep the same frame size relative to the person's face in every view. Let perspective, foreshortening, and occlusion account for changes in the projected appearance. Use soft contact shadows and subtle reflections while keeping the underlying colors and lens tint faithful.

Keep the lighting direction, exposure, white balance, background, camera height, portrait scale, and crop as consistent as possible across views. Keep the head roughly level and the expression unchanged. The only intentional differences across views are the requested head angle and the parts that become visible at that angle. No text, graphics, or added accessories.`;

export function getTryOnPrompt(view: TryOnView, faceShape?: FaceShape): string {
  const placement = faceShape
    ? `The approximate face outline is ${faceShape}. Use this only to guide placement near the nose and temples. Preserve the person's actual face and the unchanged frame design. Do not infer physical sizing.`
    : "";
  const output = view === "sheet"
    ? `Output: one image with three equal panels from left to right. 1. ${poses.front} 2. ${poses.three_quarter} 3. ${poses.profile} Use exactly the same person, frame, portrait scale, and lighting in all three panels.`
    : `Output: one photograph of this view only. ${poses[view]} Match the same identity and frame references used for the other views. Do not produce a collage or additional views.`;
  return [basePrompt, placement, output].filter(Boolean).join("\n\n");
}

