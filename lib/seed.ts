import { parseEntry } from "./parser";
import type { Dataset, Entry, EntryStatus, Shift } from "./types";

const AREA = "PT-2 · Engine assembly · Line B";
const TECHNICIANS = ["J. Park", "M. Seo", "D. Kim", "H. Lee"];

const WINDOW: Record<string, { start: number; end: number }> = {
  A: { start: 6, end: 14 },
  B: { start: 14, end: 22 },
  C: { start: 22, end: 6 },
};

function labelForShiftBack(back: number): string {
  // Rotation runs A → B → C, so walk backwards from the current label.
  const order = ["A", "B", "C"];
  const currentIndex = order.indexOf(currentLabel());
  return order[(currentIndex - back + 300) % 3];
}

export function currentLabel(now = new Date()): string {
  const hour = now.getHours();
  if (hour >= 6 && hour < 14) return "A";
  if (hour >= 14 && hour < 22) return "B";
  return "C";
}

function shiftStart(back: number, now: Date): Date {
  const current = new Date(now);
  current.setMinutes(0, 0, 0);
  current.setHours(WINDOW[currentLabel(now)].start);
  if (current.getTime() > now.getTime()) current.setDate(current.getDate() - 1);
  // Shifts run back to back in 8-hour steps, so one step back is one shift back.
  return new Date(current.getTime() - back * 8 * 3600 * 1000);
}

interface SeedEntry {
  back: number;
  at: string; // clock time inside the shift window
  text: string;
  status: EntryStatus;
  resolution?: string;
  severity?: 1 | 2 | 3;
}

/**
 * Twelve shifts of engine-line notes, written the way technicians actually log
 * them: shorthand, mixed English and Korean, and a fix that is often only a reset.
 */
const SEED: SeedEntry[] = [
  {
    back: 11,
    at: "23:35",
    text: "CV-07 jam at the transfer, cleared. Belt tension checked.",
    status: "closed",
    resolution: "belt tension checked, ran clean",
  },
  {
    back: 11,
    at: "02:40",
    text: "LK-03 leak test station master part out of date. Relearned it.",
    status: "closed",
    resolution: "master part relearned",
  },
  {
    back: 10,
    at: "09:40",
    text: "OP-210 ring insertion fail on 3 units. Jig cleaned, ran OK after.",
    status: "closed",
    resolution: "jig cleaned",
  },
  {
    back: 10,
    at: "11:05",
    text: "OP-140 #3 torque drift 5 Nm. Recalibrated, flagged for maintenance.",
    status: "closed",
    resolution: "recalibrated, PM booked",
  },
  {
    back: 9,
    at: "17:25",
    text: "CV-07 conveyor jam again. Cleared, motor current normal after restart.",
    status: "closed",
    resolution: "restarted, current normal",
  },
  {
    back: 9,
    at: "18:20",
    text: "VN-05 oil mist alarm at end of shift. Filter replaced.",
    status: "closed",
    resolution: "filter replaced",
  },
  {
    back: 8,
    at: "01:05",
    text: "LK-03 rejected 2/50 units, bubbles at the front cover seam. Confirmed with manual leak test, quarantined.",
    status: "closed",
    resolution: "seal replaced on the front cover jig",
  },
  {
    back: 8,
    at: "04:12",
    text: "밤새 OP-210 링 삽입 불량 간헐 발생. 지그 청소 후 확인 중.",
    status: "monitoring",
  },
  {
    back: 8,
    at: "05:30",
    text: "Oil on the stairs to the mezzanine, slip hazard. Cleaned and signed.",
    status: "closed",
    resolution: "cleaned and signed by safety",
  },
  {
    back: 7,
    at: "08:20",
    text: "OP-140 #3 torque 4 Nm high. Re-zero and 10 OK units. → monitoring",
    status: "monitoring",
  },
  {
    back: 7,
    at: "12:10",
    text: "PR-210 die change took 42 min, 12 over target. The new change cart helped.",
    status: "closed",
  },
  {
    back: 6,
    at: "16:44",
    text: "CV-07 jam at the transfer again. Cleared, taped the sensor to keep the line up.",
    status: "monitoring",
  },
  {
    back: 6,
    at: "18:02",
    text: "VN-05 oil mist alarm reading high at the end of shift. Ventilation checked, no leak found.",
    status: "open",
  },
  {
    back: 6,
    at: "19:30",
    text: "New bolt socket installed on OP-140 #3 (part 12908-2GGA0). Check the first 50 engines.",
    status: "closed",
  },
  {
    back: 5,
    at: "23:50",
    text: "LK-03 false rejects after the fixture change. Relearned the master part, 30 OK.",
    status: "closed",
    resolution: "master part relearned",
  },
  {
    back: 5,
    at: "02:15",
    text: "OP-210 piston ring insertion intermittent fail. Cleaned the jig, watching next shift.",
    status: "closed",
    resolution: "jig cleaned",
  },
  {
    back: 4,
    at: "07:55",
    text: "OP-140 torque drift on #3, re-zeroed again. Third time this week — this needs a transducer swap, not a reset.",
    status: "open",
  },
  {
    back: 4,
    at: "10:30",
    text: "Scratch on 2 head covers from the return chute. Packing foam added, quality aware.",
    status: "closed",
    resolution: "packing foam added",
  },
  {
    back: 3,
    at: "19:05",
    text: "CV-07 jam again at the transfer. Air pressure low on the lift cylinder. Bypassed the photo-eye to keep running.",
    status: "monitoring",
  },
  {
    back: 3,
    at: "20:22",
    text: "VN-05 oil mist alarm at 18:40. Filter changed, alarm cleared.",
    status: "closed",
    resolution: "filter changed",
  },
  {
    back: 2,
    at: "00:35",
    text: "OP-140 #3 torque drift 6 Nm over spec again. Recalibrated, temporary until the PM slot.",
    status: "monitoring",
  },
  {
    back: 2,
    at: "03:10",
    text: "ROB-12 cam cap robot dropped a part at pick-up. Teach position adjusted, 20 OK.",
    status: "closed",
    resolution: "teach position adjusted",
  },
  {
    back: 1,
    at: "09:12",
    text: "CV-07 conveyor jammed at the transfer to OP-210. Cleared it, cleaned the photo-eye. Ran 40 min OK.",
    status: "closed",
    resolution: "photo-eye cleaned",
  },
  {
    back: 1,
    at: "11:48",
    text: "LK-03 leak test rejected 3 units, bubbles at the front cover seam. Manual test passed. Quarantined the 3.",
    status: "open",
  },
  {
    back: 0,
    at: "15:40",
    text: "OP-140 bolt runner #3 torque drifting up 5 Nm after lunch. Re-zeroed the transducer, ran 10 OK. Watching.",
    status: "monitoring",
  },
  {
    back: 0,
    at: "16:05",
    text: "Coolant puddle by the OP-210 walkway. Wiped and marked, drip tray is cracked. Safety shoes only until maintenance swaps it.",
    status: "open",
    severity: 3,
  },
  {
    back: 0,
    at: "16:20",
    text: "Note for the audit walkthrough tomorrow 10:00 — keep the 5S boards updated.",
    status: "closed",
  },
];

export function buildDemoDataset(now = new Date()): Dataset {
  const shifts: Shift[] = [];
  const entries: Entry[] = [];

  for (let back = 11; back >= 0; back -= 1) {
    const label = labelForShiftBack(back);
    const startedAt = shiftStart(back, now);
    const end = new Date(startedAt.getTime() + 8 * 3600 * 1000);
    const technician = back === 0 ? TECHNICIANS[0] : TECHNICIANS[(back + 1) % TECHNICIANS.length];
    shifts.push({
      id: `demo-shift-${back}`,
      area: AREA,
      shiftLabel: label,
      technician,
      startedAt: startedAt.toISOString(),
      endedAt: back === 0 ? null : end.toISOString(),
    });
  }

  for (const item of SEED) {
    const shift = shifts.find((candidate) => candidate.id === `demo-shift-${item.back}`)!;
    const parsed = parseEntry(item.text);
    const occurredAt = new Date(shift.startedAt);
    const [hour, minute] = item.at.split(":").map(Number);
    occurredAt.setHours(hour, minute, 0, 0);
    if (occurredAt.getTime() < new Date(shift.startedAt).getTime()) {
      occurredAt.setDate(occurredAt.getDate() + 1);
    }
    entries.push({
      id: `demo-entry-${entries.length}`,
      shiftId: shift.id,
      body: item.text,
      kind: parsed.kind,
      equipment: parsed.equipment,
      station: parsed.station,
      symptom: parsed.symptom,
      actionTaken: parsed.actionTaken,
      status: item.status,
      severity: item.severity ?? parsed.severity,
      tags: parsed.tags,
      resolution: item.resolution ?? null,
      occurredAt: occurredAt.toISOString(),
      createdAt: occurredAt.toISOString(),
    });
  }

  return { shifts, entries };
}

export const DEMO_AREA = AREA;
