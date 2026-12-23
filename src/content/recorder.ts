// Saves finished plays: adds session context, stores the play and updates
// the cooling-off list.

import { updateCoolingList } from "../core/burnout";
import type { FinishedPlay } from "../core/playTracker";
import { placeInSession, toPlayRecord } from "../core/record";
import type { PlayRecord } from "../core/types";
import { appendPlay, getItem, setItem } from "../storage";

export async function recordPlay(finished: FinishedPlay): Promise<PlayRecord> {
  const session = await getItem("session");
  const placement = placeInSession(session, finished, () => crypto.randomUUID());
  const record = toPlayRecord(finished, placement, crypto.randomUUID());

  const plays = await appendPlay(record);
  await setItem("session", placement.next);

  // Check for burnout after every play, so flaggedAt is when it happened.
  const cooling = await getItem("cooling");
  await setItem("cooling", updateCoolingList(cooling, plays, Date.now()));

  return record;
}
