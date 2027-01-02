"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Entry, Shift } from "@/lib/types";
import { KIND_LABEL, STATUS_LABEL } from "@/lib/types";
import {
  FIELD_LABEL,
  VISION_FIELDS,
  buildVisionEntry,
  confirmAllProposed,
  confirmRow,
  createReview,
  gateReview,
  isRowValueValid,
  setRowValue,
  type VisionField,
  type VisionReview,
} from "@/lib/vision";
import { RunnerOfflineError, extractWithRunner } from "@/lib/vision-runner";
import { IconAlert, IconCheck, IconPlus } from "./icons";

interface Props {
  shift: Shift;
  onSaveEntry: (input: Omit<Entry, "id" | "createdAt">) => Promise<void>;
}

interface Photo {
  blob: Blob;
  url: string;
  name: string;
}

type Phase = "idle" | "reading" | "review" | "none" | "error" | "saved";

const SAMPLES = [
  { id: "E1", label: "HMI alarm", file: "E1_hmi_overheat.png" },
  { id: "E2", label: "Work order", file: "E2_work_order.png" },
  { id: "E3", label: "Handwritten note", file: "E3_handwritten_ko.png" },
  { id: "H1", label: "Blurry note", file: "H1_blurry_dark_note.png" },
  { id: "N1", label: "Gauge (no record)", file: "N1_gauge_photo.png" },
];

const SEVERITY_OPTIONS = [
  { value: "", label: "Select severity…" },
  { value: "1", label: "S1 — minor / monitoring" },
  { value: "2", label: "S2 — quality defect / repeat, still open" },
  { value: "3", label: "S3 — line stop / safety" },
];

const STATUS_OPTIONS = [
  { value: "", label: "Select status…" },
  { value: "open", label: "Open — active, not handled" },
  { value: "monitoring", label: "Monitoring — on watch" },
  { value: "closed", label: "Closed — resolved" },
];

export function VisionIntake({ shift, onSaveEntry }: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [review, setReview] = useState<VisionReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const startedAtRef = useRef(0);

  useEffect(() => {
    if (phase !== "reading") return;
    const timer = window.setInterval(() => setElapsed((Date.now() - startedAtRef.current) / 1000), 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  const pickPhoto = useCallback((blob: Blob, name: string) => {
    abortRef.current?.abort();
    setPhoto((previous) => {
      if (previous) URL.revokeObjectURL(previous.url);
      return { blob, url: URL.createObjectURL(blob), name };
    });
    setReview(null);
    setError(null);
    setPhase("idle");
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setPhoto((previous) => {
      if (previous) URL.revokeObjectURL(previous.url);
      return null;
    });
    setReview(null);
    setError(null);
    setPhase("idle");
    if (fileInput.current) fileInput.current.value = "";
  }, []);

  const loadSample = useCallback(
    async (sample: (typeof SAMPLES)[number]) => {
      try {
        const response = await fetch(`/visionpsy-samples/${sample.file}`);
        if (!response.ok) throw new Error(`sample ${sample.id} missing`);
        const blob = await response.blob();
        pickPhoto(blob, sample.file);
      } catch (err) {
        setError(`Could not load the sample image (${(err as Error).message}).`);
        setPhase("error");
      }
    },
    [pickPhoto],
  );

  const read = useCallback(async () => {
    if (!photo || phase === "reading") return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setReview(null);
    startedAtRef.current = Date.now();
    setElapsed(0);
    setPhase("reading");
    try {
      const response = await extractWithRunner(photo.blob, controller.signal);
      if (!response.ok || !response.data) {
        setError(
          response.error === "not_json"
            ? "VisionPsy2 did not return a valid record for this photo. Try again, or type the note by hand below."
            : `VisionPsy2 could not read the photo (${response.error ?? "unknown error"}). Try again or type the note by hand.`,
        );
        setPhase("error");
        return;
      }
      const next = createReview(response.data, {
        model: response.model ?? "VisionPsy2-850M",
        promptVersion: response.promptVersion ?? "v1",
        latencyS: response.latency_s ?? null,
      });
      setReview(next);
      setPhase(next.hasHandover ? "review" : "none");
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      if (err instanceof RunnerOfflineError) {
        setError(
          "The local VisionPsy2 runner is not running. Start it on this machine with “python3 tools/visionpsy/serve.py”, then press Read again — or type the note by hand.",
        );
      } else {
        setError(`Reading failed: ${(err as Error).message}`);
      }
      setPhase("error");
    }
  }, [photo, phase]);

  const confirm = useCallback((field: VisionField) => {
    setReview((current) => (current ? confirmRow(current, field) : current));
  }, []);

  const change = useCallback((field: VisionField, value: string) => {
    setReview((current) => (current ? setRowValue(current, field, value) : current));
  }, []);

  const confirmAll = useCallback(() => {
    setReview((current) => (current ? confirmAllProposed(current) : current));
  }, []);

  const gate = useMemo(() => (review ? gateReview(review) : { canSave: false, blockers: [] }), [review]);

  const save = useCallback(async () => {
    if (!review || saving) return;
    const current = gateReview(review);
    if (!current.canSave) return;
    setSaving(true);
    try {
      const input = buildVisionEntry(review, {
        shiftId: shift.id,
        occurredAt: new Date().toISOString(),
        imageRef: photo?.name ?? null,
      });
      await onSaveEntry(input);
      setPhase("saved");
      setReview(null);
    } catch (err) {
      setError(`Saving failed: ${(err as Error).message}`);
      setPhase("error");
    } finally {
      setSaving(false);
    }
  }, [onSaveEntry, photo, review, saving, shift.id]);

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = Array.from(event.dataTransfer.files).find((f) => f.type.startsWith("image/"));
    if (file) pickPhoto(file, file.name || "photo.png");
  };

  const onPaste = (event: React.ClipboardEvent) => {
    const file = Array.from(event.clipboardData.files).find((f) => f.type.startsWith("image/"));
    if (file) {
      event.preventDefault();
      pickPhoto(file, file.name || "pasted.png");
    }
  };

  return (
    <section className="card vision-panel" data-testid="vision-intake">
      <div className="card-head">
        <div>
          <h2>
            From a photo <span className="vision-chip">VisionPsy2-850M · on device</span>
          </h2>
          <p>
            HMI screen, work order or handwritten note. The model reads it on this CPU with llama.cpp — no
            cloud, no key — and nothing enters the ledger until you confirm every field.
          </p>
        </div>
      </div>
      <div className="card-body vision-body">
        <div className="vision-left">
          <div
            className={`vision-drop${dragging ? " is-drag" : ""}`}
            data-testid="vision-drop"
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onPaste={onPaste}
            tabIndex={0}
          >
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo.url} alt="Photo to read" className="vision-photo" />
            ) : (
              <div className="vision-drop-empty">
                <div className="vision-drop-icon">▣</div>
                <div>
                  <b>Drop a photo here</b>, paste from the clipboard, or
                </div>
                <label className="btn" data-size="sm">
                  Choose a file
                  <input
                    ref={fileInput}
                    data-testid="vision-file"
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) pickPhoto(file, file.name || "photo.png");
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          <div className="vision-samples">
            <span className="eyebrow">Synthetic samples</span>
            {SAMPLES.map((sample) => (
              <button
                key={sample.id}
                className="btn"
                data-size="sm"
                data-testid={`vision-sample-${sample.id}`}
                data-active={photo?.name === sample.file}
                onClick={() => void loadSample(sample)}
              >
                {sample.label}
              </button>
            ))}
          </div>

          {photo ? (
            <div className="vision-actions">
              <button
                className="btn"
                data-variant="accent"
                data-testid="vision-read"
                onClick={() => void read()}
                disabled={phase === "reading"}
              >
                <IconPlus /> {phase === "reading" ? "Reading…" : "Read with VisionPsy2"}
              </button>
              <button className="btn" data-variant="ghost" onClick={reset} disabled={phase === "reading"}>
                Remove photo
              </button>
              <span className="hint" style={{ marginLeft: "auto" }}>
                {photo.name}
              </span>
            </div>
          ) : (
            <div className="hint" style={{ marginTop: 8 }}>
              Sample images are synthetic and bundled with the app (eval/RelayBench-Vision).
            </div>
          )}
        </div>

        <div className="vision-right">
          {phase === "idle" && (
            <div className="vision-placeholder">
              <div className="vision-placeholder-title">The model proposes, you decide.</div>
              <ol className="steps">
                <li>
                  <b>Read.</b> VisionPsy2 returns six fields with the exact text it read and a confidence level.
                </li>
                <li>
                  <b>Confirm.</b> Each field needs your confirmation; blanks the photo does not show stay blank.
                </li>
                <li>
                  <b>Save.</b> The entry joins the shift log, the recurrence radar and the handover brief.
                </li>
              </ol>
            </div>
          )}

          {phase === "reading" && (
            <div className="vision-reading" data-testid="vision-status">
              <div className="spinner" />
              <div>
                <b>Reading on this device… {elapsed.toFixed(1)}s</b>
                <div className="hint">
                  VisionPsy2-850M · llama.cpp CPU · greedy · no network request leaves this machine
                </div>
              </div>
            </div>
          )}

          {phase === "error" && (
            <div className="vision-error" data-testid="vision-error" role="alert">
              <div className="vision-error-title">
                <IconAlert /> Could not read this photo
              </div>
              <p>{error}</p>
              <button className="btn" data-size="sm" onClick={reset}>
                Start over
              </button>
            </div>
          )}

          {phase === "none" && (
            <div className="vision-none" data-testid="vision-none">
              <div className="vision-none-title">No handover content found in this photo</div>
              <p>
                VisionPsy2 found no alarm, defect sheet or shift note here, so Relay created nothing. An
                unrelated photo never becomes an entry.
              </p>
              {review?.note ? <div className="vision-note">Model note: “{review.note}”</div> : null}
              <button className="btn" data-size="sm" onClick={reset}>
                Try another photo
              </button>
            </div>
          )}

          {phase === "saved" && (
            <div className="vision-saved" data-testid="vision-saved">
              <div className="vision-saved-title">
                <IconCheck size={14} /> Added to Shift {shift.shiftLabel} log
              </div>
              <p>
                The entry is in the ledger now — it feeds the recurrence radar and the next handover brief.
                Open <b>Handover</b> to see where it ranks.
              </p>
              <button className="btn" data-size="sm" onClick={reset}>
                Add another photo
              </button>
            </div>
          )}

          {phase === "review" && review && (
            <div className="vision-review" data-testid="vision-review">
              <div className="vision-review-head">
                <div>
                  <b>{review.model}</b> <span className="hint">· prompt {review.promptVersion}</span>
                  {review.latencyS !== null ? (
                    <span className="hint"> · {review.latencyS.toFixed(1)}s on CPU</span>
                  ) : null}
                </div>
                <button className="btn" data-size="sm" data-testid="vision-confirm-all" onClick={confirmAll}>
                  Confirm all shown
                </button>
              </div>

              {VISION_FIELDS.map((field) => {
                const row = review.rows[field];
                const confidenceLabel =
                  row.confidence === "none" ? "not found" : `${row.confidence} confidence`;
                const valid = isRowValueValid(field, row.value);
                const edited =
                  row.confirmed && row.value.trim().toLowerCase() !== (row.modelValue ?? "").trim().toLowerCase();
                return (
                  <div
                    className="vision-row"
                    key={field}
                    data-testid={`vision-row-${field}`}
                    data-confirmed={row.confirmed}
                    data-not-visible={row.notVisible}
                  >
                    <div className="vision-row-top">
                      <span className="vision-field">{FIELD_LABEL[field]}</span>
                      <span className="vision-conf" data-level={row.confidence}>
                        {confidenceLabel}
                      </span>
                      {row.notVisible ? <span className="vision-nv">not visible in photo</span> : null}
                      {row.confirmed ? (
                        <span className="vision-ok">
                          <IconCheck /> confirmed
                        </span>
                      ) : null}
                    </div>
                    <div className="vision-row-main">
                      {field === "severity" ? (
                        <select
                          data-testid={`vision-input-${field}`}
                          value={row.value}
                          onChange={(event) => change(field, event.target.value)}
                          aria-label={FIELD_LABEL[field]}
                        >
                          {SEVERITY_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      ) : field === "status" ? (
                        <select
                          data-testid={`vision-input-${field}`}
                          value={row.value}
                          onChange={(event) => change(field, event.target.value)}
                          aria-label={FIELD_LABEL[field]}
                        >
                          {STATUS_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      ) : field === "kind" ? (
                        <select
                          data-testid={`vision-input-${field}`}
                          value={row.value}
                          onChange={(event) => change(field, event.target.value)}
                          aria-label={FIELD_LABEL[field]}
                        >
                          <option value="">Select kind…</option>
                          {(Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).map((kind) => (
                            <option key={kind} value={kind}>
                              {KIND_LABEL[kind]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          data-testid={`vision-input-${field}`}
                          value={row.value}
                          onChange={(event) => change(field, event.target.value)}
                          placeholder={
                            row.notVisible ? "Not visible in the photo — type it yourself" : "Empty"
                          }
                          aria-label={FIELD_LABEL[field]}
                        />
                      )}
                      <button
                        className="btn"
                        data-size="sm"
                        data-variant={row.confirmed ? "ghost" : "primary"}
                        data-testid={`vision-confirm-${field}`}
                        disabled={row.confirmed || !valid}
                        onClick={() => confirm(field)}
                      >
                        {row.confirmed ? "Confirmed" : "Confirm"}
                      </button>
                    </div>
                    {row.evidence ? (
                      <div className="vision-evidence">
                        <span className="eyebrow">Read from image</span> “{row.evidence}”
                      </div>
                    ) : null}
                    {row.notVisible ? (
                      <div className="vision-row-hint">
                        Not visible in the photo — leave blank if it does not apply, or type it and confirm.
                      </div>
                    ) : null}
                    {edited ? (
                      <div className="vision-corrected">
                        Corrected — model said “{row.modelValue ?? "nothing"}” → you confirmed “{row.value}”
                      </div>
                    ) : null}
                  </div>
                );
              })}

              {review.note ? <div className="vision-note">Model note: “{review.note}”</div> : null}

              <div className="vision-gate" data-testid="vision-gate" data-ready={gate.canSave}>
                <div className="vision-gate-title">
                  {gate.canSave
                    ? "All fields confirmed — ready to add to the shift log."
                    : `Save locked · ${gate.blockers.length} item${gate.blockers.length === 1 ? "" : "s"} left`}
                </div>
                {!gate.canSave ? (
                  <ul className="vision-blockers" data-testid="vision-blockers">
                    {gate.blockers.map((blocker) => (
                      <li key={blocker}>{blocker}</li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <div className="vision-actions">
                <button
                  className="btn"
                  data-variant="primary"
                  data-testid="vision-save"
                  disabled={!gate.canSave || saving}
                  onClick={() => void save()}
                >
                  <IconPlus /> {saving ? "Saving…" : "Add to the shift log"}
                </button>
                <button className="btn" data-variant="ghost" onClick={reset} disabled={saving}>
                  Discard
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export { STATUS_LABEL };
