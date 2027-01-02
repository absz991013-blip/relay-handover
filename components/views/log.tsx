"use client";

import { useMemo, useState } from "react";
import { titleOf } from "@/lib/brief";
import { parseEntry } from "@/lib/parser";
import type { Dataset, Entry, EntryStatus, Shift } from "@/lib/types";
import { KIND_LABEL } from "@/lib/types";
import { IconArrow, IconPlus } from "../icons";
import { VisionIntake } from "../vision-intake";

interface Props {
  dataset: Dataset;
  shift: Shift;
  onAddEntry: (body: string) => Promise<void>;
  onAddVisionEntry: (input: Omit<Entry, "id" | "createdAt">) => Promise<void>;
  onUpdateStatus: (id: string, status: EntryStatus, resolution: string | null) => Promise<void>;
}

const EXAMPLES = [
  "CV-07 jam at the transfer to OP-210 again, air pressure low. Cleared, watching.",
  "LK-03 leak test rejected 2 units, front cover seam. Manual test passed.",
];

export function LogView({ dataset, shift, onAddEntry, onAddVisionEntry, onUpdateStatus }: Props) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");

  const parsed = useMemo(() => parseEntry(text), [text]);
  const entries = dataset.entries
    .filter((entry) => entry.shiftId === shift.id)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  const save = async () => {
    const body = text.trim();
    if (body.length < 4 || saving) return;
    setSaving(true);
    try {
      await onAddEntry(body);
      setText("");
    } finally {
      setSaving(false);
    }
  };

  const close = async (entry: Entry) => {
    const note = resolution.trim();
    if (note.length < 3) return;
    await onUpdateStatus(entry.id, "closed", note);
    setClosing(null);
    setResolution("");
  };

  const hasSignal = Boolean(parsed.equipment || parsed.station || parsed.symptom);

  return (
    <>
      <div className="columns">
        <div className="stack">
          <VisionIntake shift={shift} onSaveEntry={onAddVisionEntry} />

          <section className="capture">
            <div className="capture-top">
              <span className="eyebrow">New note · Shift {shift.shiftLabel}</span>
              <span className="hint" style={{ marginLeft: "auto" }}>
                Log it the way you would say it
              </span>
            </div>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="e.g. OP-140 bolt runner #3 torque drifting up 5 Nm again. Re-zeroed, watching."
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void save();
              }}
            />
            <div className="parse-row">
              {!hasSignal ? (
                <span className="parse-empty">Equipment, station and defect are picked up as you type.</span>
              ) : (
                <>
                  {parsed.equipment ? (
                    <span className="parse-chip">
                      Equipment <b>{parsed.equipment}</b>
                    </span>
                  ) : null}
                  {parsed.station ? (
                    <span className="parse-chip">
                      Station <b>{parsed.station}</b>
                    </span>
                  ) : null}
                  {parsed.symptom ? (
                    <span className="parse-chip">
                      Defect <b>{parsed.symptom}</b>
                    </span>
                  ) : null}
                  <span className="parse-chip">
                    Kind <b>{KIND_LABEL[parsed.kind]}</b>
                  </span>
                  <span className="parse-chip">
                    Severity <b>S{parsed.severity}</b>
                  </span>
                  <span className="parse-chip">
                    Status <b>{parsed.status}</b>
                  </span>
                </>
              )}
            </div>
            <div className="capture-foot">
              <button className="btn" data-variant="accent" onClick={() => void save()} disabled={text.trim().length < 4 || saving}>
                <IconPlus /> Log to this shift
              </button>
              <span className="hint">⌘/Ctrl + Enter</span>
              <span className="hint" style={{ marginLeft: "auto" }}>
                {text.trim().length} chars
              </span>
            </div>
          </section>

          {text.length === 0 ? (
            <div className="examples">
              <span className="eyebrow">Try one</span>
              {EXAMPLES.map((example) => (
                <button key={example} className="example" onClick={() => setText(example)}>
                  {example}
                </button>
              ))}
            </div>
          ) : null}

          <section className="card">
            <div className="card-head">
              <div>
                <h2>
                  Shift {shift.shiftLabel} · {entries.length} notes
                </h2>
                <p>Newest first. Closing an item needs the cause, not just the fix.</p>
              </div>
            </div>
            <div className="card-body" style={{ paddingTop: 4 }}>
              {entries.length === 0 ? (
                <div className="empty">No notes on this shift yet. The first line sets the tone.</div>
              ) : (
                entries.map((entry) => (
                  <article className="entry" key={entry.id}>
                    <div className="entry-time mono">
                      {new Date(entry.occurredAt).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                    <div>
                      <div className="entry-head">
                        <span className="entry-title">{titleOf(entry)}</span>
                        <span className="pill" data-kind={entry.kind}>
                          {KIND_LABEL[entry.kind]}
                        </span>
                        <span className="pill" data-status={entry.status}>
                          {entry.status === "monitoring" ? "on watch" : entry.status}
                        </span>
                        <span className="pill" data-sev={entry.severity}>
                          S{entry.severity}
                        </span>
                        {entry.vision ? (
                          <span className="pill vision-pill" title="Read from a photo by VisionPsy2, confirmed on screen">
                            ◉ from photo
                          </span>
                        ) : null}
                      </div>
                      <div className="entry-body">{entry.body}</div>
                      <div className="entry-actions">
                        {entry.tags.slice(0, 5).map((tag) => (
                          <span className="tag" key={tag}>
                            {tag}
                          </span>
                        ))}
                      </div>
                      {entry.resolution ? (
                        <div className="resolution">
                          Closed: {entry.resolution}
                        </div>
                      ) : null}
                      {entry.vision ? (
                        <div className="vision-provenance" data-testid={`vision-provenance-${entry.id}`}>
                          <span className="eyebrow">VisionPsy2 · {entry.vision.model} · prompt {entry.vision.promptVersion}</span>
                          {entry.vision.notVisible.length > 0 ? (
                            <span className="vision-prov-chip">
                              not visible: {entry.vision.notVisible.join(", ")}
                            </span>
                          ) : null}
                          {entry.vision.corrections.length > 0 ? (
                            <span className="vision-prov-chip vision-prov-corrected">
                              {entry.vision.corrections.length} correction{entry.vision.corrections.length === 1 ? "" : "s"}
                            </span>
                          ) : (
                            <span className="vision-prov-chip">no corrections</span>
                          )}
                          {entry.vision.corrections.map((correction) => (
                            <span className="vision-correction" key={`${correction.field}-${correction.at}`}>
                              {correction.field}: {correction.modelValue === null ? "(blank)" : `“${correction.modelValue}”`} → “{correction.humanValue || "(blank)"}”
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="entry-actions">
                        {entry.status !== "closed" ? (
                          <>
                            <button
                              className="btn"
                              data-size="sm"
                              onClick={() => {
                                setClosing(closing === entry.id ? null : entry.id);
                                setResolution("");
                              }}
                            >
                              Close with a note
                            </button>
                            {entry.status !== "monitoring" ? (
                              <button
                                className="btn"
                                data-size="sm"
                                data-variant="ghost"
                                onClick={() => void onUpdateStatus(entry.id, "monitoring", null)}
                              >
                                Keep on watch
                              </button>
                            ) : null}
                          </>
                        ) : (
                          <button
                            className="btn"
                            data-size="sm"
                            data-variant="ghost"
                            onClick={() => void onUpdateStatus(entry.id, "open", null)}
                          >
                            Reopen
                          </button>
                        )}
                      </div>
                      {closing === entry.id ? (
                        <div className="resolve-form">
                          <input
                            autoFocus
                            value={resolution}
                            onChange={(event) => setResolution(event.target.value)}
                            placeholder="What actually fixed it? e.g. replaced the #3 transducer"
                            onKeyDown={(event) => {
                              if (event.key === "Enter") void close(entry);
                            }}
                          />
                          <button className="btn" data-size="sm" data-variant="primary" onClick={() => void close(entry)}>
                            Close
                          </button>
                        </div>
                      ) : null}
                    </div>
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
                <h2>How a note becomes a brief</h2>
                <p>Three deterministic steps, no cloud round trip.</p>
              </div>
            </div>
            <div className="card-body">
              <ol className="steps">
                <li>
                  <b>Structure.</b> A defect word plus a temporary fix is not a note. It becomes an
                  open item with a severity, so it can outlive the shift that wrote it.
                </li>
                <li>
                  <b>Match.</b> Equipment, station and symptom are compared with every earlier note
                  to find the same failure under a different sentence.
                </li>
                <li>
                  <b>Rank.</b> Open, repeated and carried over beat new and cosmetic. The first four
                  checks are what the incoming shift reads at the gate.
                </li>
              </ol>
              <div className="local-note" style={{ marginTop: 12 }}>
                <div>
                  Everything shown here runs in the browser. The AWS Amplify backend stores the same
                  rows when you sign in, scoped to you by row level security.
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>Shift footer</h2>
                <p>Who reads this next.</p>
              </div>
            </div>
            <div className="card-body">
              <div className="footer-row">
                <span className="eyebrow">Logged by</span>
                <span>{shift.technician}</span>
              </div>
              <div className="footer-row">
                <span className="eyebrow">Open at handover</span>
                <span>{entries.filter((entry) => entry.status !== "closed").length}</span>
              </div>
              <div className="footer-row">
                <span className="eyebrow">Temporary closes</span>
                <span>{entries.filter((entry) => entry.status === "monitoring").length}</span>
              </div>
              <button className="btn" data-size="sm" data-variant="ghost" style={{ marginTop: 10 }}>
                Print handover sheet <IconArrow />
              </button>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
