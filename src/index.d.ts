export type Kind = "success" | "error" | "port";

export interface Config {
  enabled: boolean;
  success: boolean;
  error: boolean;
  port: boolean;
  viewer?: boolean;
}

export interface ReactOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stream?: NodeJS.WriteStream;
  config?: Config;
  maxCols?: number;
  maxLines?: number;
  maxDurationMs?: number;
  sleep?: (ms: number) => Promise<void>;
  spawnImpl?: typeof import("node:child_process").spawn;
}

export const ASSETS: Readonly<Record<Kind, string>>;
export const MESSAGES: Readonly<Record<Kind, string>>;
export const STATUS: Readonly<Record<Kind, { color: string; label: string; hint: string }>>;

/** Colored status line printed above the GIF. */
export function headerText(kind: string): string;

/** Colored caption printed below the GIF. */
export function captionText(kind: string): string;

/** Absolute path to the GIF for a reaction kind, or null for unknown kinds. */
export function assetPath(kind: string): string | null;

/** React to a process outcome by showing the matching GIF and message. Never throws. */
export function react(kind: Kind, options?: ReactOptions): Promise<void>;
