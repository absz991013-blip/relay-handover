"use client";

import { formatDay, formatShiftWindow, shiftSummary } from "@/lib/brief";
import type { Dataset } from "@/lib/types";
import { IconArrow } from "../icons";

interface Props {
  dataset: Dataset;
  currentShiftId: string;
  onSelect: (id: string) => void;
}

export function HistoryView({ dataset, currentShiftId, onSelect }: Props) {
  const shifts = dataset.shifts.slice().sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Shift history</h2>
          <p>Twelve shifts of notes. Open any shift to read the brief it produced.</p>
        </div>
        <span className="spacer" />
        <span className="badge">{shifts.length} shifts</span>
      </div>
      <div>
        {shifts.map((shift) => {
          const summary = shiftSummary(dataset, shift.id);
          const entries = dataset.entries.filter((entry) => entry.shiftId === shift.id);
          const lead = entries.find((entry) => entry.status !== "closed") ?? entries[0];
          return (
            <button
              key={shift.id}
              className="shift-row"
              data-current={shift.id === currentShiftId}
              onClick={() => onSelect(shift.id)}
            >
              <span className="shift-date">
                {formatDay(shift.startedAt)}
                <small>{formatShiftWindow(shift)}</small>
              </span>
              <span className="shift-badge">{shift.shiftLabel}</span>
              <span style={{ minWidth: 0 }}>
                <span className="shift-note" style={{ color: "var(--ink)", fontWeight: 600, display: "block" }}>
                  {summary.total} notes · {summary.open} open · {shift.technician}
                </span>
                <span className="shift-note">{lead ? lead.body : "No notes recorded."}</span>
              </span>
              <span className="badge">
                {shift.id === currentShiftId ? "Current" : "Read"} <IconArrow size={12} />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
