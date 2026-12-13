"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDay, formatShiftWindow, titleOf, type Brief } from "@/lib/brief";
import type { Dataset, EntryStatus } from "@/lib/types";
import { IconAlert, IconArrow, IconCheck, IconCopy, IconPrint, SectionLabel } from "../icons";

interface Props {
  dataset: Dataset;
  brief: Brief;
  isPast: boolean;
  onBackToCurrent: () => void;
  onOpenLog: () => void;
  onOpenPatterns: () => void;
  onUpdateStatus: (id: string, status: EntryStatus, resolution: string | null) => Promise<void>;
  toast: (message: string) => void;
}

export function TodayView({ dataset, brief, isPast, onBackToCurrent, onOpenLog, onOpenPatterns, toast }: Props) {
  const [preview, setPreview] = useState(false);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const storageKey = `relay.checklist.${brief.shift.id}`;

  useEffect(() => {
    // Reading the per-shift checklist after mount keeps the server render stable.
    try {
      const raw = window.localStorage.getItem(storageKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDone(raw ? (JSON.parse(raw) as Record<string, boolean>) : {});
    } catch {
      setDone({});
    }
  }, [storageKey]);

  const toggle = (id: string) => {
    setDone((current) => {
      const next = { ...current, [id]: !current[id] };
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(brief.narrative);
      toast("Brief copied — paste it into KakaoTalk or Teams.");
    } catch {
      toast("Copy is blocked by this browser. Select the preview text instead.");
    }
  };

  const print = () => window.print();

  const oldest = useMemo(() => brief.open.reduce((max, item) => (item.age > max.age ? item : max), brief.open[0]), [brief.open]);
  const temporaryCloses = brief.watch.reduce((sum, pattern) => sum + pattern.temporaryCloseCount, 0);
  const shiftsCovered = new Set(brief.open.map((item) => item.entry.shiftId)).size;
  const notes = dataset.entries.filter((entry) => entry.shiftId === brief.shift.id).length;
  const firstPatterns = new Set(brief.firstTen.map((item) => item.pattern?.id).filter(Boolean) as string[]);
  const seen = new Set<string>();
  const others = brief.open.filter((item) => {
    if (brief.firstTen.some((first) => first.entry.id === item.entry.id)) return false;
    if (item.pattern && firstPatterns.has(item.pattern.id)) return false;
    const key = item.pattern?.id ?? item.entry.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const recentShifts = dataset.shifts
    .slice()
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    .slice(-8);

  return (
    <>
      {isPast ? (
        <div className="past-banner">
          <span>
            Reading a past shift: {formatDay(brief.shift.startedAt)} · Shift {brief.shift.shiftLabel}
          </span>
          <button className="btn" data-size="sm" onClick={onBackToCurrent}>
            Back to the current handover
          </button>
        </div>
      ) : null}

      <div className="stat-row">
        <div className="stat">
          <div className="stat-label">Open carry-over</div>
          <div className="stat-value">
            {brief.stats.open}
            <small>items</small>
          </div>
          <div className="stat-foot">
            {shiftsCovered > 1 ? `spread over ${shiftsCovered} shifts` : "raised this shift"}
          </div>
        </div>

        <div className="stat" data-tone={temporaryCloses > 0 ? "warn" : undefined}>
          <div className="stat-label">Repeat patterns</div>
          <div className="stat-value">
            {brief.stats.patterns}
            <small>live</small>
          </div>
          <div className="stat-foot">
            {temporaryCloses > 0 ? `${temporaryCloses} closed as temporary` : "no temporary closes"}
          </div>
        </div>

        <div className="stat" data-tone={brief.stats.oldest >= 2 ? "warn" : undefined}>
          <div className="stat-label">Oldest carry-over</div>
          <div className="stat-value">
            {brief.stats.oldest}
            <small>shifts</small>
          </div>
          <div className="stat-foot">{oldest ? titleOf(oldest.entry) : "nothing carried"}</div>
        </div>

        <div className="stat">
          <div className="stat-label">Handover readiness</div>
          <div className="stat-value">
            {brief.stats.readiness}
            <small>%</small>
          </div>
          <div className="stat-foot">target 85% before the gate</div>
        </div>
      </div>

      <div className="columns">
        <div className="stack">

          <section className="card">
            <div className="card-head brief-head">
              <div>
                <div className="brief-title">
                  <h2>Handover brief</h2>
                  <span className="pill" data-kind="change">
                    live
                  </span>
                </div>
                <p>
                  Shift {brief.shift.shiftLabel} · {formatShiftWindow(brief.shift)} · {notes} notes logged · {brief.shift.technician}
                </p>
              </div>
              <div className="brief-actions">
                <button className="btn" data-size="sm" onClick={copy}>
                  <IconCopy /> Copy
                </button>
                <button className="btn" data-size="sm" data-variant="ghost" onClick={print} title="Print">
                  <IconPrint />
                </button>
                <button
                  className="btn"
                  data-size="sm"
                  data-variant={preview ? "primary" : "ghost"}
                  onClick={() => setPreview((value) => !value)}
                >
                  {preview ? "Brief" : "Message preview"}
                </button>
              </div>
            </div>

            {preview ? (
              <pre className="message-preview">{brief.narrative}</pre>
            ) : (
              <>
                <div className="brief-section">
                  <SectionLabel
                    title="First 10 minutes"
                    note={`${brief.firstTen.length} checks · ordered by risk`}
                  />
                  {brief.firstTen.length === 0 ? (
                    <div className="empty">Nothing critical carried over. Start with the standard walk.</div>
                  ) : (
                    brief.firstTen.map((item) => (
                      <button
                        key={item.entry.id}
                        className="check-item"
                        data-done={Boolean(done[item.entry.id])}
                        onClick={() => toggle(item.entry.id)}
                      >
                        <span className="check-box" data-done={Boolean(done[item.entry.id])}>
                          <IconCheck />
                        </span>
                        <span style={{ minWidth: 0, textAlign: "left" }}>
                          <span className="check-title">{titleOf(item.entry)}</span>
                          <div className="check-reason">
                            {item.reason} · first raised {formatDay(item.entry.occurredAt)}
                          </div>
                          <div className="check-body">{item.entry.body}</div>
                        </span>
                        <span className="pill" data-sev={item.entry.severity}>
                          S{item.entry.severity}
                        </span>
                      </button>
                    ))
                  )}
                </div>

                <div className="brief-section">
                  <SectionLabel title="Still open" note={`${others.length} more on the ledger`} />
                  {others.length === 0 ? (
                    <div className="empty">The ledger is clear for this handover.</div>
                  ) : (
                    others.slice(0, 6).map((item) => (
                      <div className="open-row" key={item.entry.id}>
                        <span className="pill" data-status={item.entry.status}>
                          {item.entry.status === "monitoring" ? "watch" : item.entry.status}
                        </span>
                        <span className="open-main">
                          <span className="open-title">{titleOf(item.entry)}</span>
                          <span className="open-reason">
                            {item.reason}
                            {item.age > 0 ? ` · ${item.age} shift${item.age === 1 ? "" : "s"} old` : ""}
                          </span>
                        </span>
                        <span className="pill" data-sev={item.entry.severity}>
                          S{item.entry.severity}
                        </span>
                      </div>
                    ))
                  )}
                  <button className="btn" data-size="sm" data-variant="ghost" onClick={onOpenLog} style={{ marginTop: 8 }}>
                    Open the shift log <IconArrow />
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>What the incoming shift should not re-learn</h2>
                <p>Each line below is a failure that has already been diagnosed once.</p>
              </div>
              <span className="spacer" />
              <button className="btn" data-size="sm" data-variant="ghost" onClick={onOpenPatterns}>
                Recurrence radar <IconArrow />
              </button>
            </div>
            <div className="card-body">
              {brief.watch.length === 0 ? (
                <div className="empty">No repeat pattern is open right now.</div>
              ) : (
                brief.watch.slice(0, 3).map((pattern) => (
                  <div className="watch-item" key={pattern.id}>
                    <div className="watch-top">
                      <span className="watch-title">{pattern.title}</span>
                      <span className="watch-count">
                        {pattern.count}× · {pattern.shiftIds.length} shifts
                      </span>
                    </div>
                    <div className="watch-meta">
                      Last seen {formatDay(pattern.lastSeen)}
                      {pattern.temporaryCloseCount > 0
                        ? ` · closed as temporary ${pattern.temporaryCloseCount}×`
                        : " · no permanent fix recorded"}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>Watch list</h2>
                <p>Open repeat patterns, newest first.</p>
              </div>
            </div>
            <div className="card-body">
              {brief.watch.length === 0 ? (
                <div className="empty">Nothing on watch.</div>
              ) : (
                brief.watch.map((pattern) => (
                  <div className="watch-item" key={pattern.id}>
                    <div className="watch-top">
                      <span className="watch-title">{pattern.title}</span>
                      <span className="pill" data-sev={pattern.maxSeverity}>
                        S{pattern.maxSeverity}
                      </span>
                    </div>
                    <div className="watch-meta">
                      {pattern.count}× across {pattern.shiftIds.length} shifts
                      {pattern.temporaryCloseCount > 0
                        ? ` — ${pattern.temporaryCloseCount} temporary close${pattern.temporaryCloseCount === 1 ? "" : "s"}`
                        : ""}
                    </div>
                    <div className="spark" aria-hidden>
                      {recentShifts.map((recent) => {
                        const count = pattern.entryIds.filter((id) =>
                          dataset.entries.some((entry) => entry.id === id && entry.shiftId === recent.id),
                        ).length;
                        return (
                          <span
                            key={recent.id}
                            data-hot={count > 0}
                            style={{ height: `${count === 0 ? 10 : Math.min(100, 32 + count * 24)}%` }}
                          />
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>Changes carried forward</h2>
                <p>Fixes and swaps the next shift must not undo.</p>
              </div>
            </div>
            <div className="card-body">
              {brief.changes.length === 0 ? (
                <div className="empty">No changes logged this rotation.</div>
              ) : (
                brief.changes.map((entry) => (
                  <div className="change-row" key={entry.id}>
                    <span className="change-dot" />
                    <span>
                      <span className="open-title">{titleOf(entry)}</span>
                      <span className="open-reason">
                        {formatDay(entry.occurredAt)} · {entry.body}
                      </span>
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="card explainer">
            <div className="card-body">
              <div className="eyebrow">Why this exists</div>
              <p className="explainer-text">
                Verbal handover keeps the story, not the history. Relay writes the brief the next
                shift actually reads, and keeps every open item on a ledger until someone closes it
                with a real cause.
              </p>
              <div className="explainer-foot">
                <IconAlert />
                Parsing runs on the device, so capture still works where the plant network does not.
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}


