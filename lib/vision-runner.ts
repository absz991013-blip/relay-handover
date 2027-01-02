import type { VisionExtraction } from "./vision";

/**
 * Client for the local VisionPsy2 runner (`tools/visionpsy/serve.py`).
 * Everything is on 127.0.0.1 — the browser talks to the technician's own
 * machine, never to a cloud model.
 */
export const DEFAULT_RUNNER_URL = "http://127.0.0.1:8765";

export function runnerUrl(): string {
  return process.env.NEXT_PUBLIC_VISION_RUNNER_URL || DEFAULT_RUNNER_URL;
}

export interface RunnerResponse {
  ok: boolean;
  model?: string;
  promptVersion?: string;
  latency_s?: number;
  peak_rss_mb?: number;
  data?: VisionExtraction | null;
  problems?: string[];
  error?: string;
  raw_text?: string;
}

export class RunnerOfflineError extends Error {
  constructor() {
    super("Local VisionPsy2 runner is not running");
    this.name = "RunnerOfflineError";
  }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function extractWithRunner(blob: Blob, signal?: AbortSignal): Promise<RunnerResponse> {
  const imageBase64 = await blobToBase64(blob);
  const mimeType = blob.type || "image/png";
  let response: Response;
  try {
    response = await fetch(`${runnerUrl()}/extract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64, mimeType }),
      signal,
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    throw new RunnerOfflineError();
  }
  if (!response.ok) {
    let message = `runner replied ${response.status}`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // keep the status text
    }
    return { ok: false, error: message };
  }
  return (await response.json()) as RunnerResponse;
}
