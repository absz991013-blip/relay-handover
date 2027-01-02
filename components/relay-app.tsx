"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { buildBrief } from "@/lib/brief";
import { backend, backendConfigured } from "@/lib/backend";
import { currentLabel, DEMO_AREA } from "@/lib/seed";
import { CloudRepo, LocalRepo, type Repo } from "@/lib/store";
import type { Dataset, Entry, EntryStatus, Shift } from "@/lib/types";
import { AuthModal } from "./auth-modal";
import { HistoryView } from "./views/history";
import { LogView } from "./views/log";
import { PatternsView } from "./views/patterns";
import { TodayView } from "./views/today";
import { IconCheck, IconCloud, IconHistory, IconLog, IconRadar, IconToday } from "./icons";

type Tab = "today" | "log" | "patterns" | "history";

interface SessionUser {
  email: string;
  name: string;
}

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "today", label: "Handover", icon: <IconToday /> },
  { id: "log", label: "Shift log", icon: <IconLog /> },
  { id: "patterns", label: "Recurrence", icon: <IconRadar /> },
  { id: "history", label: "Shifts", icon: <IconHistory /> },
];

export default function RelayApp() {
  const [ready, setReady] = useState(false);
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [repo, setRepo] = useState<Repo | null>(null);
  const [mode, setMode] = useState<"local" | "cloud">("local");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("today");
  const [shiftId, setShiftId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sample, setSample] = useState(false);

  const showToast = useCallback((message: string) => setToast(message), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const bootLocal = useCallback(async () => {
    const local = new LocalRepo();
    const loaded = await local.load();
    setRepo(local);
    setMode("local");
    setDataset(loaded);
    setShiftId((current) => current ?? latestShiftId(loaded));
  }, []);

  const bootCloud = useCallback(async () => {
    const client = backend();
    if (!client) return;
    const { data } = await client.auth.getSession();
    const session = data.session?.user;
    if (!session) {
      setUser(null);
      await bootLocal();
      return;
    }
    const cloud = new CloudRepo();
    try {
      let loaded = await cloud.load();
      if (loaded.shifts.length === 0) {
        const seeded = await seedCloud(cloud);
        loaded = seeded;
        setSample(true);
      }
      setUser({ email: session.email ?? "", name: session.name ?? session.email ?? "" });
      setRepo(cloud);
      setMode("cloud");
      setDataset(loaded);
      setShiftId(latestShiftId(loaded));
    } catch {
      await bootLocal();
      showToast("Cloud workspace is unreachable — continuing locally.");
    }
  }, [bootLocal, showToast]);

  useEffect(() => {
    void (async () => {
      if (backendConfigured()) await bootCloud();
      else await bootLocal();
      setReady(true);
    })();
  }, [bootCloud, bootLocal]);

  const brief = useMemo(() => {
    if (!dataset || !shiftId) return null;
    return buildBrief(dataset, shiftId);
  }, [dataset, shiftId]);

  const shift: Shift | null = brief?.shift ?? null;
  const latestShift = useMemo(() => {
    if (!dataset) return null;
    const ordered = dataset.shifts.slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    return ordered[ordered.length - 1] ?? null;
  }, [dataset]);

  const addEntry = useCallback(
    async (body: string) => {
      if (!repo || !dataset || !shiftId) return;
      const { parseEntry } = await import("@/lib/parser");
      const parsed = parseEntry(body);
      const now = new Date();
      const entry = await repo.addEntry({
        shiftId,
        body,
        kind: parsed.kind,
        equipment: parsed.equipment,
        station: parsed.station,
        symptom: parsed.symptom,
        actionTaken: parsed.actionTaken,
        status: parsed.status,
        severity: parsed.severity,
        tags: parsed.tags,
        resolution: null,
        occurredAt: now.toISOString(),
      });
      setDataset((current) =>
        current ? { ...current, entries: [...current.entries, entry] } : current,
      );
      showToast(`Logged ${now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · parsed on device`);
    },
    [dataset, repo, shiftId, showToast],
  );

  // Vision Intake: the review is already locked behind human confirmation before this runs.
  const addVisionEntry = useCallback(
    async (input: Omit<Entry, "id" | "createdAt">) => {
      if (!repo) return;
      const entry = await repo.addEntry(input);
      setDataset((current) =>
        current ? { ...current, entries: [...current.entries, entry] } : current,
      );
      showToast(
        `Logged ${new Date(entry.occurredAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · read from photo, confirmed on screen`,
      );
    },
    [repo, showToast],
  );

  const updateStatus = useCallback(
    async (id: string, status: EntryStatus, resolution: string | null) => {
      if (!repo) return;
      await repo.updateEntry(id, { status, resolution });
      setDataset((current) =>
        current
          ? {
              ...current,
              entries: current.entries.map((entry) =>
                entry.id === id ? { ...entry, status, resolution } : entry,
              ),
            }
          : current,
      );
      showToast(status === "closed" ? "Closed with a note — the carry-over ledger is clear." : "Left on watch for the next shift.");
    },
    [repo, showToast],
  );

  if (!ready || !dataset || !brief || !shift) {
    return (
      <div className="skeleton-wrap">
        <div>
          <div className="spinner" />
          Loading the shift workspace…
        </div>
      </div>
    );
  }

  const readiness = brief.stats.readiness;
  const title =
    tab === "today"
      ? "Shift handover"
      : tab === "log"
        ? "Shift log"
        : tab === "patterns"
          ? "Recurrence radar"
          : "Shift history";

  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand">
          <div className="brand-mark">R</div>
          <div>
            <div className="brand-name">RELAY</div>
            <div className="brand-sub">Handover system</div>
          </div>
        </div>

        <nav className="nav" aria-label="Workspace">
          <div className="nav-label">Workspace</div>
          {TABS.map((item) => (
            <button
              key={item.id}
              className="nav-item"
              data-active={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
              {item.id === "today" && brief.stats.open > 0 ? (
                <span className="nav-count">{brief.stats.open}</span>
              ) : null}
              {item.id === "patterns" && brief.stats.patterns > 0 ? (
                <span className="nav-count">{brief.stats.patterns}</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="rail-foot">
          <div className="readiness">
            <div className="readiness-head">
              <span>Handover readiness</span>
              <span className="mono">{readiness}%</span>
            </div>
            <div className="readiness-value">
              {readiness}
              <small> / 100</small>
            </div>
            <div className="readiness-bar">
              <span style={{ width: `${readiness}%` }} />
            </div>
          </div>

          <button className="account" onClick={() => setAuthOpen(true)}>
            <span className="avatar">{mode === "cloud" ? initials(user?.name) : "JP"}</span>
            <span style={{ minWidth: 0 }}>
              <span className="account-name">
                {mode === "cloud" ? user?.email || "Signed in" : "J. Park"}
              </span>
              <span className="account-meta">
                {mode === "cloud" ? "Amplify cloud" : "Local workspace"}
              </span>
            </span>
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <div className="page-title">{title}</div>
            <div className="page-sub">{DEMO_AREA}</div>
          </div>

          <div className="shift-chip">
            <span className="shift-dot">{shift.shiftLabel}</span>
            <span>
              Shift {shift.shiftLabel} <span className="shift-time">·{" "}
              <span className="mono">
                {new Date(shift.startedAt).toLocaleTimeString("en-GB", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                –{shift.endedAt ? new Date(shift.endedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "now"}
              </span></span>
            </span>
          </div>

          <div className="topbar-right">
            {sample ? <span className="badge">Sample workspace</span> : null}
            <span className="badge" data-tone={mode === "cloud" ? "cloud" : "live"}>
              {mode === "cloud" ? <IconCloud /> : <span className="pulse" />}
              {mode === "cloud" ? "Synced to Amplify" : "Local workspace"}
            </span>
          </div>
        </header>

        <div className="content">
          {tab === "today" && (
            <TodayView
              dataset={dataset}
              brief={brief}
              isPast={Boolean(latestShift && latestShift.id !== brief.shift.id)}
              onBackToCurrent={() => setShiftId(latestShift?.id ?? null)}
              onOpenLog={() => setTab("log")}
              onOpenPatterns={() => setTab("patterns")}
              onUpdateStatus={updateStatus}
              toast={showToast}
            />
          )}
          {tab === "log" && latestShift && (
            <LogView
              dataset={dataset}
              shift={latestShift}
              onAddEntry={addEntry}
              onAddVisionEntry={addVisionEntry}
              onUpdateStatus={updateStatus}
            />
          )}
          {tab === "patterns" && <PatternsView dataset={dataset} onOpenLog={() => setTab("log")} />}
          {tab === "history" && (
            <HistoryView
              dataset={dataset}
              currentShiftId={shift.id}
              onSelect={(id) => {
                setShiftId(id);
                setTab("today");
              }}
            />
          )}
        </div>
      </main>

      {authOpen ? (
        <AuthModal
          configured={backendConfigured()}
          mode={mode}
          user={user}
          onClose={() => setAuthOpen(false)}
          onAuthenticated={async () => {
            setAuthOpen(false);
            await bootCloud();
            setTab("today");
            showToast("Signed in — this workspace now syncs to Amplify.");
          }}
          onResetDemo={() => {
            try {
              window.localStorage.removeItem("relay.workspace.v1");
            } catch {
              // nothing to reset if storage is unavailable
            }
            window.location.reload();
          }}
          onSignOut={async () => {
            const client = backend();
            if (client) await client.auth.signOut();
            setUser(null);
            setAuthOpen(false);
            await bootLocal();
            setTab("today");
            showToast("Signed out. Back to the local workspace.");
          }}
        />
      ) : null}

      {toast ? (
        <div className="toast" role="status">
          <IconCheck />
          {toast}
        </div>
      ) : null}
    </div>
  );
}

function latestShiftId(dataset: Dataset): string | null {
  const ordered = dataset.shifts.slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  return ordered.length > 0 ? ordered[ordered.length - 1].id : null;
}

function initials(name?: string): string {
  if (!name) return "JP";
  const parts = name.split(/[\s@.]+/).filter(Boolean);
  return (parts[0]?.[0] ?? "J").toUpperCase() + (parts[1]?.[0] ?? "").toUpperCase();
}

/**
 * A brand-new cloud account starts with the sample floor so the first screen is
 * never empty. Every row belongs to the signed-in user through RLS.
 */
async function seedCloud(repo: CloudRepo): Promise<Dataset> {
  const { buildDemoDataset } = await import("@/lib/seed");
  const demo = buildDemoDataset(new Date());
  const shifts: Shift[] = [];
  for (const shift of demo.shifts) {
    shifts.push(await repo.addShift(shift));
  }
  const idMap = new Map(demo.shifts.map((shift, index) => [shift.id, shifts[index].id]));
  const entries = [];
  for (const entry of demo.entries) {
    const created = await repo.addEntry({ ...entry, shiftId: idMap.get(entry.shiftId) ?? entry.shiftId });
    entries.push(created);
  }
  return { shifts, entries };
}

export { currentLabel };
