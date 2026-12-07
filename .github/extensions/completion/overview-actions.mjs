import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CompletionError, requireThat } from "./core.mjs";
import { ownRecords } from "./overview.mjs";
import { isSessionUuid } from "./session-id.mjs";

const run = promisify(execFile);

async function openInApp(url) {
  const command = {
    darwin: ["open", url],
    linux: ["xdg-open", url],
    win32: ["rundll32.exe", "url.dll,FileProtocolHandler", url],
  }[process.platform];
  if (!command) throw new Error("No URL opener for this platform.");
  const [file, ...args] = command;
  await run(file, args, { timeout: 10_000 });
}

export function overviewActions(store, open = openInApp) {
  return {
    read() {
      const records = ownRecords(store.list(), "copilot").map(({ directory, gitRoot, ...record }) => {
        // Keep the full local paths on the server, including in the model-facing read action.
        const repository = (gitRoot || directory)?.split(/[/\\]+/).filter(Boolean).at(-1);
        return { ...record, repository };
      });
      return { records };
    },
    async open_session(input) {
      requireThat(isSessionUuid(input?.session) && Object.keys(input).length === 1,
        "Expected only a UUID session ID.");
      try {
        await open(`ghapp://sessions/${input.session}`);
      } catch {
        throw new CompletionError("open_session", "Could not open the session in Copilot Desktop.");
      }
      return { opened: true };
    },
  };
}
