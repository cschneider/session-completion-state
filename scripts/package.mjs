// Builds the Copilot extension and the OpenChamber extension (with its OpenCode plugin) into
// dist/, then writes the release zips and SHA256SUMS.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { parseManifest } from "@openchamber/sdk/schemas";

const { version, license } = JSON.parse(await readFile("package.json", "utf8"));
const source = ".github/extensions/completion";
const copilot = "dist/copilot/completion";
const chamber = "dist/openchamber-extension";
await rm("dist", { recursive: true, force: true });
await Promise.all([copilot, `${chamber}/plugin`, `${chamber}/panel`, `${chamber}/service`].map(dir => mkdir(dir, { recursive: true })));

const copilotFiles = ["extension.mjs", "adapter.mjs", "api.mjs", "cli.mjs", "core.mjs", "paths.mjs", "server.mjs", "stop.mjs",
  "store.mjs", "panel.html", "panel.css", "panel.js"];
const node = { bundle: true, platform: "node", format: "esm", target: "node22", legalComments: "eof" };
const page = (await readFile(`${source}/panel.html`, "utf8")).replace('<script src="panel.js" defer></script>',
  '<script src="bridge.js"></script>\n  <script src="panel.js" defer></script>');
if (!page.includes("bridge.js")) throw new Error("panel.html no longer loads panel.js the expected way");
await Promise.all([
  ...copilotFiles.map(file => copyFile(`${source}/${file}`, `${copilot}/${file}`)),
  copyFile("LICENSE", `${copilot}/LICENSE`),
  writeFile(`${copilot}/version.json`, `${JSON.stringify({ version }, null, 2)}\n`),
  build({ ...node, entryPoints: ["opencode/plugin.mjs"], outfile: `${chamber}/plugin/index.js` }),
  build({ ...node, entryPoints: ["openchamber/service.mjs"], outfile: `${chamber}/service/main.mjs` }),
  build({ bundle: true, platform: "browser", format: "iife", legalComments: "eof", entryPoints: ["openchamber/bridge.mjs"],
    outfile: `${chamber}/panel/bridge.js` }),
  writeFile(`${chamber}/panel/index.html`, page),
  copyFile(`${source}/panel.css`, `${chamber}/panel/panel.css`),
  copyFile(`${source}/panel.js`, `${chamber}/panel/panel.js`),
  copyFile("LICENSE", `${chamber}/LICENSE`),
  copyFile("node_modules/@openchamber/sdk/LICENSE", `${chamber}/LICENSE-openchamber-sdk`),
]);
await writeFile(`${chamber}/plugin/package.json`, `${JSON.stringify({ name: "session-completion-state-opencode", type: "module",
  exports: "./index.js", version }, null, 2)}\n`);
const manifest = {
  name: "session-completion-state-openchamber", version, license,
  openchamber: {
    apiVersion: 1, engines: { openchamber: ">=2.8.2" },
    contributes: {
      opencodePlugin: "plugin",
      panel: { id: "session-completion-state", name: "Completion", icon: "checkbox-circle-line", entry: "panel/index.html", mobile: true },
      service: { entry: "service/main.mjs", runtime: "host", provides: ["opencode"] },
    },
  },
};
const parsed = parseManifest(manifest);
if (!parsed.ok) throw new Error(`Invalid OpenChamber manifest: ${JSON.stringify(parsed)}`);
await writeFile(`${chamber}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`);

const archives = [["session-completion-state-copilot.zip", "dist/copilot", "completion"],
  ["openchamber-extension.zip", chamber, "."]];
for (const [name, cwd, entry] of archives) {
  execFileSync("zip", ["-qrX", `${process.cwd()}/dist/${name}`, entry], { cwd });
}
const sums = await Promise.all(archives.map(async ([name]) =>
  `${createHash("sha256").update(await readFile(`dist/${name}`)).digest("hex")}  ${name}`));
await writeFile("dist/SHA256SUMS", `${sums.join("\n")}\n`);
console.log(`Built ${version}:\n${sums.join("\n")}`);
