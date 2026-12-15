// Opt-in reminders that keep the completion record current: a check before each final reply and a
// follow-up after a turn that ended without one. Settings come from a per-user file.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SKILL } from "./api.mjs";
import { active } from "./core.mjs";
import { stateDirectory } from "./paths.mjs";

export const MODES = ["safety-net", "always"];
export const REMINDER_DESCRIPTION = "Completion check";
const SKILL_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const OFF = { enabled: false, mode: "safety-net", skill: SKILL, source: null, warning: null };

/** Folders a skill can be installed in, for a session working in `directory` (and its git root). */
export function skillFolders({ directory, gitRoot, home = homedir(), extra = [] } = {}) {
  const roots = [...new Set([directory, gitRoot].filter(Boolean))];
  return [...roots.flatMap(root => [join(root, ".opencode", "skills"), join(root, ".claude", "skills")]),
    join(home, ".config", "opencode", "skills"), join(home, ".claude", "skills"), ...extra];
}

export function findSkill(name, folders) {
  return folders.some(folder => existsSync(join(folder, name, "SKILL.md")));
}

/**
 * Reads `settings.json` from the state directory. A missing file means reminders are off; an
 * invalid file is reported and also leaves them off.
 */
export function loadReminderSettings(directory = stateDirectory()) {
  const path = join(directory, "settings.json");
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return { ...OFF };
  }
  let reminders;
  try {
    reminders = JSON.parse(text)?.reminders;
  } catch {
    return { ...OFF, warning: `Completion settings at ${path} are not valid JSON; reminders are off.` };
  }
  if (reminders === undefined) return { ...OFF };
  const valid = reminders && typeof reminders === "object" && !Array.isArray(reminders)
    && (reminders.enabled === undefined || typeof reminders.enabled === "boolean")
    && (reminders.mode === undefined || MODES.includes(reminders.mode))
    && (reminders.skill === undefined || (typeof reminders.skill === "string" && SKILL_NAME.test(reminders.skill)));
  if (!valid) return { ...OFF, warning: `Completion settings at ${path} have an invalid reminders entry; reminders are off.` };
  return { enabled: reminders.enabled === true, mode: reminders.mode ?? "safety-net", skill: reminders.skill ?? SKILL,
    source: "user settings", warning: null };
}

/** The organization skill in effect, or null when only the bundled skill applies. */
export function extraSkill(settings, folders) {
  if (!settings.enabled || settings.skill === SKILL) return { skill: null, warning: null };
  if (folders && !findSkill(settings.skill, folders)) {
    return { skill: null, warning: `The configured skill ${settings.skill} was not found; using ${SKILL} only.` };
  }
  return { skill: settings.skill, warning: null };
}

function skillsText(skill) {
  return skill ? `Follow the \`${SKILL}\` skill for how to maintain the record and the \`${skill}\` skill for when a record is needed and what it must contain.`
    : `Follow the \`${SKILL}\` skill.`;
}

/** One line that tells the agent and the user which reminder setup is active. */
export function setupLine(settings, skill = null, warning = null) {
  if (!settings.enabled) return "Reminders: off";
  const skills = skill ? `${SKILL} + ${skill}` : SKILL;
  return `Reminders: on (${settings.mode}) · skills: ${skills} (${settings.source})${warning ? ` · ${warning}` : ""}`;
}

function recordLine(record) {
  const current = record.criteria.filter(active);
  const settled = current.filter(c => ["met", "waived"].includes(c.state) && !c.recheck).length;
  const state = record.outcome ? `outcome ${record.outcome.kind}` : `${settled} of ${current.length} criteria settled`;
  return `Completion record r${record.revision}: ${state}.`;
}

/** Per-turn context while reminders are on. */
export function reminderContext(record, flag, skill) {
  if (record) {
    return [recordLine(record), "Before your final reply, check the completion record against what this turn did. " +
      "If the scope, evidence, next actor or anything settled changed, revise the goal, criteria, verdicts or status. " +
      (record.outcome ? "If a new request reopens or adds work, add criteria for it. " : "") + skillsText(skill)].join("\n");
  }
  if (flag) {
    return `No completion record: marked not needed by the ${flag.actor} (${JSON.stringify(flag.reason)}). ` +
      "If the work has grown beyond that (a change, a posted comment, a pull request, a decision to track), " +
      `create the record now; that clears the mark. ${skillsText(skill)}`;
  }
  return "Before your final reply, decide whether this session needs a completion record. If the turn is work, create one; " +
    `if it does not need one, record that with completion_update op no-record and a reason. ${skillsText(skill)}`;
}

/** Decides whether a finished turn gets a follow-up. `touched` is whether the turn read or updated the record. */
export function reminderPolicy({ settings, record, flag, touched, reminded }) {
  if (!settings.enabled || reminded || record?.outcome) return { kind: "allow" };
  if (!record && flag) return { kind: "allow" };
  if (settings.mode === "safety-net" && touched) return { kind: "allow" };
  return { kind: "remind", reason: record
    ? "Completion check: read the completion record and revise it if this turn changed the scope, evidence, next actor or anything settled. Reply in one line."
    : "Completion check: this session has no completion record. Create one if the turn was work, or record that none is needed with completion_update op no-record and a reason. Reply in one line." };
}
