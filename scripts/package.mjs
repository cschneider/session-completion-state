// Builds one artifact per harness, each installing the adapter and the completion-criteria skill
// together. Refreshes the Git-installable packages and writes release zips and SHA256SUMS.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { parseManifest } from "@openchamber/sdk/schemas";
import { GUEST_SESSION_EVENT_TYPES } from "@openchamber/sdk";

const pkg = JSON.parse(await readFile("package.json", "utf8"));
const { version, license, description } = pkg;
const source = ".github/extensions/completion";
const copilot = "dist/copilot-plugin";
const chamber = "dist/openchamber-extension";
const stamp = `${JSON.stringify({ version }, null, 2)}\n`;
await rm("dist", { recursive: true, force: true });
await Promise.all([`${copilot}/extensions/session-completion-state`, `${chamber}/plugin`, `${chamber}/panel`, `${chamber}/overview`, `${chamber}/service`]
  .map(dir => mkdir(dir, { recursive: true })));

async function addSkill(root, name) {
  const destination = `${root}/skills/${name}`;
  await cp(`skills/${name}`, destination, { recursive: true });
  await writeFile(`${destination}/version.json`, stamp);
}

const extensionFiles = ["extension.mjs", "adapter.mjs", "api.mjs", "cli.mjs", "core.mjs", "paths.mjs", "server.mjs", "stop.mjs",
  "store.mjs", "panel.html", "panel.css", "panel.js", "overview.html", "overview.css", "overview.mjs", "overview-page.mjs",
  "overview-actions.mjs", "session-id.mjs", "copilot-overview.mjs", "source-chips.mjs", "source-chips.css"];
const node = { bundle: true, platform: "node", format: "esm", target: "node22", legalComments: "eof",
  define: { __COMPLETION_VERSION__: JSON.stringify(version) } };
const page = (await readFile(`${source}/panel.html`, "utf8")).replace('<script type="module" src="panel.js"></script>',
  '<script src="bridge.js"></script>\n  <script src="panel.js" defer></script>');
if (!page.includes("bridge.js")) throw new Error("panel.html no longer loads panel.js the expected way");
const overviewPage = (await readFile(`${source}/overview.html`, "utf8")).replace(
  '<script type="module" src="copilot-overview.mjs"></script>', '<script src="overview.js"></script>');
if (!overviewPage.includes('src="overview.js"')) throw new Error("overview.html no longer loads the expected entry point");
await Promise.all([
  ...extensionFiles.map(file => cp(`${source}/${file}`, `${copilot}/extensions/session-completion-state/${file}`)),
  writeFile(`${copilot}/extensions/session-completion-state/version.json`, stamp),
  addSkill(copilot, "completion-criteria"),
  addSkill(copilot, "completion-overview"),
  cp("LICENSE", `${copilot}/LICENSE`),
  writeFile(`${copilot}/plugin.json`, `${JSON.stringify({ name: "session-completion-state", description, version, license,
    extensions: "extensions/", skills: "skills/" }, null, 2)}\n`),
  build({ ...node, entryPoints: ["opencode/plugin.mjs"], outfile: `${chamber}/plugin/index.js` }),
  build({ ...node, entryPoints: ["openchamber/service.mjs"], outfile: `${chamber}/service/main.mjs` }),
  build({ bundle: true, platform: "browser", format: "iife", legalComments: "eof", entryPoints: ["openchamber/bridge.mjs"],
    outfile: `${chamber}/panel/bridge.js` }),
  writeFile(`${chamber}/panel/index.html`, page),
  cp(`${source}/panel.css`, `${chamber}/panel/panel.css`),
  build({ bundle: true, platform: "browser", format: "iife", entryPoints: [`${source}/panel.js`],
    outfile: `${chamber}/panel/panel.js` }),
  cp(`${source}/source-chips.css`, `${chamber}/panel/source-chips.css`),
  build({ bundle: true, platform: "browser", format: "iife", legalComments: "eof", entryPoints: ["openchamber/overview/overview.mjs"],
    outfile: `${chamber}/overview/overview.js` }),
  writeFile(`${chamber}/overview/index.html`, overviewPage),
  cp(`${source}/overview.css`, `${chamber}/overview/overview.css`),
  cp(`${source}/source-chips.css`, `${chamber}/overview/source-chips.css`),
  addSkill(chamber, "completion-criteria"),
  cp("LICENSE", `${chamber}/LICENSE`),
  cp("node_modules/@openchamber/sdk/LICENSE", `${chamber}/LICENSE-openchamber-sdk`),
]);
await writeFile(`${chamber}/plugin/package.json`, `${JSON.stringify({ name: "session-completion-state-opencode", type: "module",
  exports: "./index.js", version }, null, 2)}\n`);
const manifest = {
  name: "session-completion-state-openchamber", version, license,
  openchamber: {
    apiVersion: 1, engines: { openchamber: ">=2.8.2" },
    contributes: {
      opencodePlugin: "plugin",
      skills: "skills",
      panel: { id: "session-completion-state", name: "Completion", icon: "checkbox-circle-line", entry: "panel/index.html", mobile: true },
      page: { entry: "overview/index.html", title: "Completion overview", mobile: true },
      capabilities: ["sessions"],
      sessionControl: {},
      sessionEvents: { events: [...GUEST_SESSION_EVENT_TYPES] },
      service: { entry: "service/main.mjs", runtime: "host", provides: ["opencode"] },
    },
  },
};
const parsed = parseManifest(manifest);
if (!parsed.ok) throw new Error(`Invalid OpenChamber manifest: ${JSON.stringify(parsed)}`);
await writeFile(`${chamber}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`);

// Git installs use the committed Copilot package and the OpenChamber manifest at the repo root.
await rm("copilot-plugin", { recursive: true, force: true });
await cp(copilot, "copilot-plugin", { recursive: true });
const gitExtension = "harness/openchamber";
await rm(gitExtension, { recursive: true, force: true });
await cp(chamber, gitExtension, { recursive: true, filter: path => path !== `${chamber}/package.json` });
const gitManifest = structuredClone(manifest.openchamber);
const contributes = gitManifest.contributes;
contributes.opencodePlugin = `${gitExtension}/${contributes.opencodePlugin}`;
contributes.skills = `${gitExtension}/${contributes.skills}`;
contributes.panel.entry = `${gitExtension}/${contributes.panel.entry}`;
contributes.page.entry = `${gitExtension}/${contributes.page.entry}`;
contributes.service.entry = `${gitExtension}/${contributes.service.entry}`;
pkg.openchamber = gitManifest;
const parsedGitManifest = parseManifest(pkg);
if (!parsedGitManifest.ok) throw new Error(`Invalid Git install manifest: ${JSON.stringify(parsedGitManifest)}`);
await writeFile("package.json", `${JSON.stringify(pkg, null, 2)}\n`);

const archives = [["session-completion-state-copilot-plugin.zip", "dist", "copilot-plugin"],
  ["openchamber-extension.zip", chamber, "."]];
for (const [name, cwd, entry] of archives) execFileSync("zip", ["-qrX", `${process.cwd()}/dist/${name}`, entry], { cwd });
const sums = await Promise.all(archives.map(async ([name]) =>
  `${createHash("sha256").update(await readFile(`dist/${name}`)).digest("hex")}  ${name}`));
await writeFile("dist/SHA256SUMS", `${sums.join("\n")}\n`);
console.log(`Built ${version}:\n${sums.join("\n")}`);
