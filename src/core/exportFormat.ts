// The JSON export. Designed to load straight into pandas:
//
//   import json, pandas as pd
//   data = json.load(open("spotify-burnout-export.json"))
//   df = pd.DataFrame(data["plays"])
//
// One row per play, flat fields only, with the label (skipped) and the
// features (time of day, session position, previous skip, ...) side by side.

import { BURNOUT } from "./burnout";
import { SKIP_THRESHOLD } from "./skip";
import type { CoolingEntry } from "./burnout";
import type { PlayRecord } from "./types";

export const EXPORT_SCHEMA_VERSION = 1;

export interface ExportFile {
  format: "song-burnout-tracker";
  schemaVersion: number;
  exportedAt: string;
  settings: {
    skipThreshold: number;
    burnoutRecentPlays: number;
    burnoutMinEarlierPlays: number;
    burnoutMinRateIncrease: number;
  };
  plays: PlayRecord[];
  coolingOff: CoolingEntry[];
}

export function buildExport(plays: PlayRecord[], coolingOff: CoolingEntry[], now: Date): ExportFile {
  return {
    format: "song-burnout-tracker",
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    settings: {
      skipThreshold: SKIP_THRESHOLD,
      burnoutRecentPlays: BURNOUT.RECENT_PLAYS,
      burnoutMinEarlierPlays: BURNOUT.MIN_EARLIER_PLAYS,
      burnoutMinRateIncrease: BURNOUT.MIN_RATE_INCREASE,
    },
    plays: [...plays].sort((a, b) => a.startedAt - b.startedAt),
    coolingOff,
  };
}

export function exportFileName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `spotify-burnout-export-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
