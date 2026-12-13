"use client";

import { useMemo, useState } from "react";
import { formatDay } from "@/lib/brief";
import { findPatterns, daysBetween } from "@/lib/recurrence";
import type { Dataset, Pattern, Shift } from "@/lib/types";
import { IconAlert, IconArrow, SectionLabel } from "../icons";

interface Props {
  dataset: Dataset;
  onOpenLog: () => void;
}

export function PatternsView({ dataset, onOpenLog }: Props) {
  const patterns = useMemo(() => findPatterns(dataset.entries), [dataset.entries]);
  const [openId, setOpenId] = useState<string | null>(null);

  const shiftById = new Map(dataset.shifts.map((shift) => [shift.id, shift]));
  const serious = patterns.filter((pattern) => pattern.count >= 3);
  const covered = new Set(serious.flatMap((pattern) => pattern.entryIds)).size;
  const share = dataset.entries.length > 0 ? Math.round((covered / dataset.entries.length) * 100) : 0;

  return (
    <>
      <div className="stat-row">
        <div className="stat">
          <div className="stat-label">Notes in the window</div>
          <div className="stat-value">{dataset.entries.length}</div>
          <div className="stat-foot">{dataset.shifts.length} shifts of history</div>
        </div>
        <div className="stat" data-tone="warn">
          <div className="stat-label">Repeat patterns</div>
          <div className="stat-value">
            {patterns.length}
            <small>found</small>
          </div>
          <div className="stat-foot">{serious.length} logged three times or more</div>
        </div>
        <div className="stat">
          <div className="stat-label">Share of notes</div>
          <div className="stat-value">
            {share}
            <small>%</small>
          </div>
          <div className="stat-foot">belong to a repeat pattern</div>
        </div>
        <div className="stat">
          <div className="stat-label">Temporary closes</div>
          <div className="stat-value">
            {patterns.reduce((sum, pattern) => sum + pattern.temporaryCloseCount, 0)}
          </div>
          <div className="stat-foot">fixes that were really a reset</div>
        </div>
      </div>

      <div className="columns">
        <div className="stack">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>Recurrence radar</h2>
                <p>
                  Notes are grouped by equipment, station and the words that describe the failure —
                  so a re-worded sentence still lands on the same problem.
                </p>
              </div>
            </div>
            <div className="card-body" style={{ paddingTop: 8 }}>
              {patterns.length === 0 ? (
                <div className="empty">No repeat pattern yet. Log a few more shifts.</div>
              ) : (
                patterns.map((pattern) => (
                  <article className="pattern" key={pattern.id}>
                    <div className="pattern-head">
                      <div style={{ minWidth: 0 }}>
                        <div className="pattern-title">{pattern.title}</div>
                        <div className="pattern-sub">
                          First {formatDay(pattern.firstSeen)} · last {formatDay(pattern.lastSeen)} ·{" "}
                          {Math.max(1, daysBetween(pattern.firstSeen, pattern.lastSeen))} days
                        </div>
                      </div>
                      <div className="pattern-figure">
                        <div className="pattern-count">
                          {pattern.count}
                          <small>occurrences</small>
                        </div>
                      </div>
                    </div>

                    <div className="pattern-stats">
                      <span className="pattern-stat">
                        <b>{pattern.shiftIds.length}</b> shifts
                      </span>
                      <span className="pattern-stat">
                        <b>{pattern.openCount}</b> still open
                      </span>
                      <span className="pattern-stat">
                        <b>{pattern.temporaryCloseCount}</b> temporary closes
                      </span>
                      <span className="pattern-stat">
                        worst severity <b>S{pattern.maxSeverity}</b>
                      </span>
                    </div>

                    {pattern.temporaryCloseCount >= 2 ? (
                      <div className="insight">
                        <IconAlert />
                        <span>
                          This keeps being closed without a permanent fix. {pattern.count} notes,{" "}
                          {pattern.temporaryCloseCount} of them a reset, a watch or a bypass — the
                          cause is still on the line.
                        </span>
                      </div>
                    ) : null}

                    <div className="entry-actions">
                      <button
                        className="btn"
                        data-size="sm"
                        data-variant="ghost"
                        onClick={() => setOpenId(openId === pattern.id ? null : pattern.id)}
                      >
                        {openId === pattern.id ? "Hide timeline" : "Show timeline"} <IconArrow />
                      </button>
                    </div>

                    {openId === pattern.id ? (
                      <div className="timeline">
                        {pattern.entryIds.map((id) => {
                          const entry = dataset.entries.find((candidate) => candidate.id === id);
                          if (!entry) return null;
                          const shift = shiftById.get(entry.shiftId);
                          return (
                            <div className="timeline-row" key={id} data-open={entry.status !== "closed"}>
                              <time>
                                {formatDay(entry.occurredAt)} · {shift?.shiftLabel ?? "?"}
                              </time>
                              <span className="timeline-dot" />
                              <span>
                                {entry.body}
                                <span className="timeline-status">
                                  {" "}
                                  — {entry.status === "closed" ? "closed" : entry.status}
                                  {entry.resolution ? `: ${entry.resolution}` : ""}
                                </span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </article>
                ))
              )}
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>What this changes</h2>
                <p>The handover stops starting from zero.</p>
              </div>
            </div>
            <div className="card-body">
              <div className="explainer-text">
                A verbal handover carries the story, not the history. The radar keeps the history:
                which station keeps drifting, which fix was only a reset, and how many shifts an item
                has survived.
              </div>
              <ul className="bullet-list">
                <li>Same failure, new wording — still one pattern.</li>
                <li>Every temporary close is counted, not buried.</li>
                <li>Oldest item is promoted into the first ten minutes.</li>
              </ul>
              <button className="btn" data-size="sm" data-variant="ghost" onClick={onOpenLog}>
                Log another note <IconArrow />
              </button>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>Matching rules</h2>
                <p>Deterministic, inspectable, and fast.</p>
              </div>
            </div>
            <div className="card-body">
              <SectionLabel title="Score" />
              <div className="rule-row">
                <span>Word overlap (Jaccard)</span>
                <b>55%</b>
              </div>
              <div className="rule-row">
                <span>Same equipment</span>
                <b>22%</b>
              </div>
              <div className="rule-row">
                <span>Same symptom</span>
                <b>20%</b>
              </div>
              <div className="rule-row">
                <span>Same station</span>
                <b>10%</b>
              </div>
              <p className="rule-note">Two notes join one pattern at 50% or more.</p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

export function patternSidebarShifts(pattern: Pattern, shifts: Shift[]): Shift[] {
  return shifts.filter((shift) => pattern.shiftIds.includes(shift.id));
}
