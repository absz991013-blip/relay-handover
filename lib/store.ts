import { backend } from "./backend";
import { buildDemoDataset } from "./seed";
import type { Dataset, Entry, EntryStatus, Shift } from "./types";

const KEY = "relay.workspace.v1";

export interface Repo {
  mode: "local" | "cloud";
  load(): Promise<Dataset>;
  addEntry(input: Omit<Entry, "id" | "createdAt">): Promise<Entry>;
  updateEntry(id: string, patch: { status: EntryStatus; resolution: string | null }): Promise<void>;
  addShift(input: Omit<Shift, "id">): Promise<Shift>;
  resetDemo?(): Promise<void>;
}

function readLocal(): Dataset | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Dataset;
    if (!parsed?.shifts?.length) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLocal(dataset: Dataset): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(dataset));
  } catch {
    // Private browsing or a full quota: the session keeps working in memory.
  }
}

/**
 * Local workspace: the demo floor, persisted in the browser. This is what a
 * technician gets when the plant network is down, and what a judge gets with
 * one click, with no account.
 */
export class LocalRepo implements Repo {
  mode = "local" as const;
  private cache: Dataset | null = null;

  async load(): Promise<Dataset> {
    if (this.cache) return this.cache;
    const existing = readLocal();
    if (existing) {
      this.cache = existing;
      return existing;
    }
    const seeded = buildDemoDataset(new Date());
    this.cache = seeded;
    writeLocal(seeded);
    return seeded;
  }

  async addEntry(input: Omit<Entry, "id" | "createdAt">): Promise<Entry> {
    const dataset = await this.load();
    const entry: Entry = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.cache = { ...dataset, entries: [...dataset.entries, entry] };
    writeLocal(this.cache);
    return entry;
  }

  async updateEntry(id: string, patch: { status: EntryStatus; resolution: string | null }): Promise<void> {
    const dataset = await this.load();
    this.cache = {
      ...dataset,
      entries: dataset.entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
    };
    writeLocal(this.cache);
  }

  async addShift(input: Omit<Shift, "id">): Promise<Shift> {
    const dataset = await this.load();
    const shift: Shift = { ...input, id: crypto.randomUUID() };
    this.cache = { ...dataset, shifts: [...dataset.shifts, shift] };
    writeLocal(this.cache);
    return shift;
  }

  async resetDemo(): Promise<void> {
    const seeded = buildDemoDataset(new Date());
    this.cache = seeded;
    writeLocal(seeded);
  }
}

interface ShiftRow {
  id: string;
  area: string;
  shift_label: string;
  technician: string | null;
  started_at: string;
  ended_at: string | null;
}

interface EntryRow {
  id: string;
  shift_id: string;
  body: string;
  kind: Entry["kind"];
  equipment: string | null;
  station: string | null;
  symptom: string | null;
  action_taken: string | null;
  status: EntryStatus;
  severity: number;
  tags: string[] | null;
  resolution: string | null;
  occurred_at: string;
  created_at: string;
}

function toShift(row: ShiftRow): Shift {
  return {
    id: row.id,
    area: row.area,
    shiftLabel: row.shift_label,
    technician: row.technician ?? "",
    startedAt: row.started_at,
    endedAt: row.ended_at,
  };
}

function toEntry(row: EntryRow): Entry {
  return {
    id: row.id,
    shiftId: row.shift_id,
    body: row.body,
    kind: row.kind,
    equipment: row.equipment,
    station: row.station,
    symptom: row.symptom,
    actionTaken: row.action_taken,
    status: row.status,
    severity: (row.severity === 3 ? 3 : row.severity === 2 ? 2 : 1) as Entry["severity"],
    tags: row.tags ?? [],
    resolution: row.resolution,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
  };
}

/**
 * Cloud workspace: Amplify Gen 3 backend (managed Postgres + row level security).
 * Rows are owner-scoped by the policies in migrations/, so the client never sends
 * an owner id.
 */
export class CloudRepo implements Repo {
  mode = "cloud" as const;

  private client() {
    const client = backend();
    if (!client) throw new Error("No Amplify backend is configured for this build.");
    return client;
  }

  async load(): Promise<Dataset> {
    const client = this.client();
    const [shifts, entries] = await Promise.all([
      client.from("shifts").select("*").order("started_at", { ascending: true }),
      client.from("entries").select("*").order("occurred_at", { ascending: true }),
    ]);
    if (shifts.error) throw new Error(shifts.error.message);
    if (entries.error) throw new Error(entries.error.message);
    return {
      shifts: ((shifts.data ?? []) as ShiftRow[]).map(toShift),
      entries: ((entries.data ?? []) as EntryRow[]).map(toEntry),
    };
  }

  async addShift(input: Omit<Shift, "id">): Promise<Shift> {
    const client = this.client();
    const id = crypto.randomUUID();
    const { data, error } = await client
      .from("shifts")
      .insert({
        id,
        area: input.area,
        shift_label: input.shiftLabel,
        technician: input.technician,
        started_at: input.startedAt,
        ended_at: input.endedAt,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return toShift(data as ShiftRow);
  }

  async addEntry(input: Omit<Entry, "id" | "createdAt">): Promise<Entry> {
    const client = this.client();
    const id = crypto.randomUUID();
    const { data, error } = await client
      .from("entries")
      .insert({
        id,
        shift_id: input.shiftId,
        body: input.body,
        kind: input.kind,
        equipment: input.equipment,
        station: input.station,
        symptom: input.symptom,
        action_taken: input.actionTaken,
        status: input.status,
        severity: input.severity,
        tags: input.tags,
        resolution: input.resolution,
        occurred_at: input.occurredAt,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return toEntry(data as EntryRow);
  }

  async updateEntry(id: string, patch: { status: EntryStatus; resolution: string | null }): Promise<void> {
    const client = this.client();
    const { error } = await client
      .from("entries")
      .update({ status: patch.status, resolution: patch.resolution })
      .eq("id", id);
    if (error) throw new Error(error.message);
  }
}
