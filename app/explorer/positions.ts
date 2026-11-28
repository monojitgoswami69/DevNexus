

// Stable fallback for nodes without a computed position — a fresh `{x:0,y:0}`
// object per render would defeat memoization.
export const ORIGIN_POS = { x: 0, y: 0 };
