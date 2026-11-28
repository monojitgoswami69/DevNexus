

// --- STRICT MONOTONIC 6-LAYER INVISIBLE GRID TOPOLOGY (ZERO EDGE CROSSINGS) ---
// Grid Spacing: X_STEP = 220px, Y_STEP = 140px
export const _demoPositions: Record<string, { x: number; y: number }> = {
  // LAYER 0 (y: 60): PRIMARY GATEWAY ROOT ENTRYPOINT
  'srv-1': { x: 1100, y: 60 },

  // LAYER 1 (y: 200): API ENDPOINTS
  'api-2': { x: 440, y: 200 },
  'api-3': { x: 880, y: 200 },
  'api-1': { x: 1320, y: 200 },
  'api-4': { x: 1760, y: 200 },

  // LAYER 2 (y: 340): SERVICES & CONTROLLER CLASSES
  'srv-2': { x: 220, y: 340 },
  'cls-1': { x: 440, y: 340 },
  'cls-2': { x: 1100, y: 340 },
  'srv-3': { x: 1320, y: 340 },
  'cls-3': { x: 1540, y: 340 },
  'srv-5': { x: 1760, y: 340 },
  'srv-4': { x: 1980, y: 340 },
  'cls-4': { x: 2200, y: 340 },

  // LAYER 3 (y: 480): PRIMARY EXECUTABLE HANDLER FUNCTIONS
  'fn-1': { x: 440, y: 480 },
  'fn-6': { x: 880, y: 480 },
  'fn-2': { x: 1320, y: 480 },
  'fn-8': { x: 1760, y: 480 },
  'fn-9': { x: 1980, y: 480 },

  // LAYER 4 (y: 620): SECONDARY WORKERS & SUB-ROUTINES
  'fn-5': { x: 220, y: 620 },
  'fn-7': { x: 660, y: 620 },
  'fn-10': { x: 880, y: 620 },
  'fn-4': { x: 1100, y: 620 },
  'fn-3': { x: 1540, y: 620 },

  // LAYER 5 (y: 760): PERSISTENCE LAYER (DB TABLES & EXTERNAL PACKAGES)
  'pkg-1': { x: 220, y: 760 },
  'db-1': { x: 440, y: 760 },
  'db-3': { x: 660, y: 760 },
  'pkg-5': { x: 880, y: 760 },
  'db-4': { x: 1100, y: 760 },
  'db-2': { x: 1320, y: 760 },
  'pkg-2': { x: 1540, y: 760 },
  'db-5': { x: 1760, y: 760 },
  'pkg-3': { x: 1980, y: 760 },
  'db-6': { x: 2200, y: 760 },
  'pkg-4': { x: 2420, y: 760 },

  // EXPANSION LAYERS (additional profile, search, webhook, and event flows)
  'api-5': { x: 2420, y: 200 },
  'api-6': { x: 2640, y: 200 },
  'api-7': { x: 2860, y: 200 },
  'api-8': { x: 3080, y: 200 },
  'srv-6': { x: 2640, y: 340 },
  'srv-7': { x: 2860, y: 340 },
  'srv-8': { x: 3080, y: 340 },
  'cls-5': { x: 3300, y: 340 },
  'cls-6': { x: 3520, y: 340 },
  'cls-7': { x: 3740, y: 340 },
  'fn-11': { x: 2420, y: 480 },
  'fn-12': { x: 2640, y: 480 },
  'fn-13': { x: 2860, y: 480 },
  'fn-14': { x: 3080, y: 480 },
  'fn-15': { x: 3300, y: 480 },
  'fn-16': { x: 2420, y: 620 },
  'fn-17': { x: 2640, y: 620 },
  'fn-18': { x: 2860, y: 620 },
  'db-7': { x: 2640, y: 760 },
  'db-8': { x: 2860, y: 760 },
  'db-9': { x: 3080, y: 760 },
  'db-10': { x: 3300, y: 760 },
  'db-11': { x: 3520, y: 760 },
  'pkg-6': { x: 3740, y: 760 },
  'pkg-7': { x: 3960, y: 760 },
  'pkg-8': { x: 4180, y: 760 },
  'pkg-9': { x: 4400, y: 760 },
};

const _demoV2Positions: Record<string, { x: number; y: number }> = {
  'mod-demo-utils': { x: 4700, y: 180 },
  'mod-demo-routes': { x: 4940, y: 180 },
  'cmp-demo-card': { x: 4700, y: 420 },
  'cmp-demo-button': { x: 4940, y: 420 },
  'typ-demo-config': { x: 4700, y: 780 },
  'job-demo-cron': { x: 4700, y: 300 },
  'inf-demo-compose': { x: 4700, y: 900 },
  'wrk-demo-api': { x: 4940, y: 900 },
  'doc-demo-readme': { x: 4700, y: 1020 },
  'dec-demo-note': { x: 4940, y: 1020 },
  'ass-demo-logo': { x: 5180, y: 1020 },
  'auth-demo-alex': { x: 4700, y: 1140 },
  'sub-demo-core': { x: 4940, y: 1140 },
};
for (const [id, pos] of Object.entries(_demoV2Positions)) _demoPositions[id] = pos;
