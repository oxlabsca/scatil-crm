import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// tailwind-merge resolves conflicts between utilities, and it only knows
// Tailwind's stock scale. Without this, it reads the custom sizes from
// globals.css (`text-caption`, `text-dense`, ...) as text COLOURS and drops
// them whenever a real colour such as `text-fg-2` is also present, silently
// resetting the element to the inherited font size.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["micro", "caption", "dense", "body", "title-sm", "title", "display", "hero"] }],
    },
  },
});

export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));
