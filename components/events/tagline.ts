export const pillars = {
  running: "Move.",
  training: "Build.",
  books: "Connect.",
} as const;

export const tagline = Object.values(pillars).join(" ");
