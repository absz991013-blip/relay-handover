import { createClient, type BackendClient } from "@aws-amplifygen3/backend-client-js";

let client: BackendClient | null = null;

/**
 * The URLs are inlined at build time by next.config.ts. Until an Amplify Gen 3
 * backend is attached, Relay runs in local workspace mode.
 */
export function backendConfigured(): boolean {
  return Boolean(process.env.AMPLIFY_BACKEND_URL && process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY);
}

export function backend(): BackendClient | null {
  if (!backendConfigured()) return null;
  if (!client) {
    client = createClient(
      process.env.AMPLIFY_BACKEND_URL as string,
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY as string,
    );
  }
  return client;
}
