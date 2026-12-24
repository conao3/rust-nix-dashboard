import { invoke as tauriInvoke } from "@tauri-apps/api/core";

/**
 * Calls a Tauri command. The development server serves sample data to regular
 * browsers. The production bundle contains no sample data.
 */
export async function invoke<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if ("__TAURI_INTERNALS__" in window) {
    return tauriInvoke<T>(cmd, args);
  }
  if (import.meta.env.DEV) {
    const { mockInvoke } = await import("./tauri.mock");
    return mockInvoke<T>(cmd, args);
  }
  throw new Error(
    "This page needs the nix-dashboard desktop app. Run 'make dev-web' to preview it with sample data.",
  );
}
