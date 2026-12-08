export const iconPaths = {
  upload: ["M12 15V4", "M8 8l4-4 4 4", "M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"],
  table: ["M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M3 10h18", "M9 10v11"],
  spreadsheet: ["M4 4h16v16H4z", "M4 10h16", "M4 15h16", "M10 4v16"],
  cloud: ["M6.5 19h11a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.6 9.4 4 4 0 0 0 6.5 19z"],
  file: ["M6 3h8l4 4v14H6z", "M14 3v4h4", "M9 13h6", "M9 17h4"],
  sparkles: ["M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z", "M19 3v3", "M17.5 4.5h3"],
  collapse: ["M4 4h16v16H4z", "M9 4v16", "M15 9l-3 3 3 3"],
  moon: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"],
  sun: ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M12 2v2", "M12 20v2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M2 12h2", "M20 12h2", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"],
  shield: ["M12 3l7.5 3v5.5c0 4.8-3.4 8-7.5 9.5-4.1-1.5-7.5-4.7-7.5-9.5V6z", "M9 12l2 2 4-4"],
  database: ["M12 5c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z", "M4 8v8c0 1.7 3.6 3 8 3s8-1.3 8-3V8", "M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  chevron: ["M9 6l6 6-6 6"],
  arrowRight: ["M5 12h14", "m13 6 6 6-6 6"],
  search: ["M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0z", "m15 15 5 5"],
  check: ["m5 12 4 4L19 6"],
  close: ["M6 6l12 12", "M18 6L6 18"],
} as const satisfies Record<string, readonly string[]>;

export type IconGlyphName = keyof typeof iconPaths;
