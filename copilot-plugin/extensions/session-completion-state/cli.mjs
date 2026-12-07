#!/usr/bin/env node
// Consumer command line for Session Completion State. It uses the same application API as the
// harness adapters, with consumer authority for seeding and read access for everything else.
import { parseArgs } from "node:util";
import { databasePath } from "./paths.mjs";
import { openStore } from "./store.mjs";

const usage = `Usage: completion <command> [options]

  list [--label namespace/key=value]...   Record views; value "*" matches any value
  view <session>                          One record's view
  lookup (--url <url> | --identity <id>) [--harness <name>]  Sessions whose active goal sources match
  seed <session> --consumer <name> [--harness <name>] [--source-url <url> --source-kind <kind> --source-ask <text>
       [--source-identity <id>]] [--label key=value]... [--writable key]... [--guidance <ref>]
  export <session>                        Read-only snapshot with history
  changes [--after <cursor>] [--follow]   Committed changes; --follow keeps polling

Set COMPLETION_STATE_DIR to use another store directory.`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    label: { type: "string", multiple: true }, url: { type: "string" }, identity: { type: "string" }, harness: { type: "string" },
    consumer: { type: "string" }, "source-url": { type: "string" }, "source-kind": { type: "string" },
    "source-ask": { type: "string" }, "source-identity": { type: "string" }, writable: { type: "string", multiple: true },
    guidance: { type: "string" }, after: { type: "string" }, follow: { type: "boolean" }, help: { type: "boolean", short: "h" },
  },
});
const [command, session] = positionals;
const print = value => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
const pairs = list => Object.fromEntries((list ?? []).map(entry => {
  const at = entry.indexOf("=");
  if (at < 1) throw new Error(`Expected key=value, got ${entry}`);
  return [entry.slice(0, at), entry.slice(at + 1)];
}));
const need = (value, name) => {
  if (!value) throw new Error(`Missing ${name}.\n\n${usage}`);
  return value;
};

if (values.help || !command) {
  process.stdout.write(`${usage}\n`);
  process.exit(command || values.help ? 0 : 1);
}
const store = openStore(databasePath());
try {
  switch (command) {
    case "list":
      print(store.list({ labels: pairs(values.label) }));
      break;
    case "view":
      print(store.view(need(session, "session")));
      break;
    case "lookup":
      print(store.lookup({ url: values.url, identity: values.identity, harness: values.harness }));
      break;
    case "seed": {
      const input = { harness: values.harness };
      if (values["source-url"]) input.source = { url: values["source-url"], kind: need(values["source-kind"], "--source-kind"),
        ask: need(values["source-ask"], "--source-ask"), ...(values["source-identity"] ? { identity: values["source-identity"] } : {}) };
      if (values.label) input.labels = pairs(values.label);
      if (values.writable) input.writable = values.writable;
      if (values.guidance) input.guidance = values.guidance;
      store.seed(need(session, "session"), need(values.consumer, "--consumer"), input);
      print(store.view(session));
      break;
    }
    case "export":
      print(store.export(need(session, "session")));
      break;
    case "changes": {
      let cursor = Number(values.after ?? 0);
      if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error("--after must be a non-negative integer.");
      do {
        for (let batch = store.changes(cursor); batch.length; batch = store.changes(cursor)) {
          for (const change of batch) {
            process.stdout.write(`${JSON.stringify(change)}\n`);
            cursor = change.cursor;
          }
        }
        if (values.follow) await new Promise(resolve => setTimeout(resolve, 1000));
      } while (values.follow);
      break;
    }
    default:
      throw new Error(`Unknown command ${command}.\n\n${usage}`);
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  store.close();
}
