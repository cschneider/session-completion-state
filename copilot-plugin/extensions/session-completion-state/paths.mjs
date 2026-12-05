import { existsSync, linkSync, mkdirSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** The per-user state directory every harness and consumer shares. */
export function stateDirectory(env = process.env, platform = process.platform, home = homedir()) {
  if (env.COMPLETION_STATE_DIR) return env.COMPLETION_STATE_DIR;
  if (platform === "darwin") return join(home, "Library", "Application Support", "session-completion-state");
  if (platform === "win32") return join(env.LOCALAPPDATA || join(home, "AppData", "Local"), "session-completion-state");
  return join(env.XDG_STATE_HOME || join(home, ".local", "state"), "session-completion-state");
}

/** Where the first Copilot-only release kept its database. */
export function legacyDatabase(env = process.env, home = homedir()) {
  return join(env.COPILOT_HOME || join(home, ".copilot"), "extensions", "completion", "artifacts", "completion.sqlite");
}

/**
 * Returns the shared database path. On first use of the default location it copies a legacy
 * database, which stays in place as a backup. A concurrent first use by another process keeps
 * whichever copy landed first.
 */
export function databasePath(env = process.env, platform = process.platform, home = homedir()) {
  const directory = stateDirectory(env, platform, home);
  mkdirSync(directory, { mode: 0o700, recursive: true });
  const path = join(directory, "completion.sqlite");
  const legacy = legacyDatabase(env, home);
  // An explicit directory is isolated: it never adopts the legacy database.
  if (!env.COMPLETION_STATE_DIR && !existsSync(path) && existsSync(legacy)) {
    const staging = join(directory, `migrate-${process.pid}-${Date.now()}.sqlite`);
    const source = new DatabaseSync(legacy, { readOnly: true });
    try {
      source.prepare("VACUUM INTO ?").run(staging);
    } finally {
      source.close();
    }
    try {
      linkSync(staging, path);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    } finally {
      unlinkSync(staging);
    }
  }
  return path;
}
