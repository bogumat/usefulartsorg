export type FieldSkin = {
  /** "spread" mode: flat ground and the neutral mesh */
  spreadBg: string;
  spreadWire: string;
  bg: [string, string, string];
  wire: [string, string, string, string];
  wireWidth: number;
  wireAlpha: number;
  /** hot, mid, low cell fills */
  operation: [string, string, string];
  breach: [string, string, string];
  /** r, g, b of the additive bloom, and its peak alpha */
  bloomOperation: [string, number];
  bloomBreach: [string, number];
  rulerWidth: number;
  rulerAlpha: number;
  grille: [number, number];
};

// Shared by the standalone catalogue and the Original React theme.
export const ORIGINAL_FIELD_SKIN: FieldSkin = {
  spreadBg: "#050506",
  spreadWire: "rgba(132, 138, 150, 0.5)",
  bg: ["#08051a", "#04080b", "#051408"],
  wire: ["#2f3ac2", "#1f6192", "#1e8e62", "#2ac448"],
  wireWidth: 1.05,
  wireAlpha: 0.72,
  operation: ["rgba(244, 102, 42, 0.94)", "rgba(186, 58, 30, 0.72)", "rgba(96, 28, 18, 0.44)"],
  breach: ["rgba(242, 50, 44, 0.95)", "rgba(164, 30, 26, 0.76)", "rgba(76, 17, 17, 0.5)"],
  bloomOperation: ["244, 108, 42", 0.22],
  bloomBreach: ["235, 42, 34", 0.24],
  rulerWidth: 1.5,
  rulerAlpha: 0.92,
  grille: [0.2, 0.1],
};
