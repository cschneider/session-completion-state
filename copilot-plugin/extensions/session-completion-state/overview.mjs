// Project overview derived from consumer views, independent of the harness.
const week = 7 * 24 * 60 * 60 * 1000;
export const columns = {
  "needs-user": "Needs action by me",
  "needs-agent": "Agent work",
  "waiting-on-others": "Waiting on others",
  resolved: "Resolved",
  archived: "Archived with open work",
};
const sourceNames = new Map([
  ["jira", "Jira"], ["slack", "Slack"], ["github-pr", "GitHub PR"],
  ["github-issue", "GitHub issue"], ["other", "Other"], ["none", "No source"],
]);
const chipTags = { jira: "Jira", slack: "Slack", "github-pr": "PR", "github-issue": "Issue", other: "Link" };
const visibleChipLimit = 5;
const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

export const NUDGE_PROMPT = "Re-evaluate your completion criteria against current evidence and continue the agent's work. " +
  "This is an automatic nudge from the completion overview, not an answer to any question you asked the user.";

/** Records of one harness, without automated subsessions: their parent tracks the delegated work. */
export function ownRecords(views, harness) {
  return views.filter(view => view?.harness && view.harness === harness && !view.parent);
}

/**
 * Agent-work records the overview can nudge: `sessions` maps a session to what the harness reports
 * ({ idle, archived, parent }); a session the harness does not report is skipped. A record not
 * updated since its last nudge is skipped too, so a repeated click does not nudge it twice.
 */
export function nudgeTargets(views, sessions) {
  return views.filter(view => {
    if (classify(view) !== "needs-agent" || view.parent || view.sessionState === "archived") return false;
    const session = sessions.get(view.session);
    if (!session?.idle || session.archived || session.parent) return false;
    return !(Date.parse(view.nudgedAt) >= Date.parse(view.updatedAt));
  });
}

export function classify(view) {
  if (["completed", "abandoned", "not-ours"].includes(view.outcome?.kind)) return "resolved";
  // An archived session without an outcome stays with the archived work, whether or not criteria are open.
  if (view.orphaned || view.sessionState === "archived") return "archived";
  if (view.headline === "waiting-on-others") return "waiting-on-others";
  return view.headline === "needs-user" ? "needs-user" : "needs-agent";
}

export function recent(views, now = Date.now()) {
  return views.filter(view => {
    if (classify(view) !== "resolved") return true;
    const updated = Date.parse(view.updatedAt);
    return updated >= now - week && updated <= now;
  });
}

function initiatingSource(view) {
  return view.sources?.find(item => item.role === "initiating" && !item.removed);
}

function sourceInfo(source, labels = []) {
  if (!source) return { type: "none" };
  const { url, identity = "" } = source;
  const parsed = URL.parse(url);
  const path = parsed?.pathname ?? "";
  const host = parsed?.hostname;
  const jiraKey = /(?:^|\/)browse\/([A-Z][A-Z0-9_]*-\d+)(?:\/|$)/i.exec(path)?.[1];
  const github = /^\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)(?:\/|$)/.exec(path);
  const provider = identity?.split(":", 1)[0];

  if (provider === "jira-issue" || path.includes("/browse/")) {
    return { type: "jira", where: jiraKey?.toUpperCase().split("-")[0], label: jiraKey, name: jiraKey ?? host };
  }
  if (provider === "slack-thread" || /(?:^|\.)slack\.com$/i.test(parsed?.hostname ?? "")) {
    const channelId = /^[CGD][A-Z0-9]{2,}$/;
    const channelLabel = labels.find(({ id, value }) => id === "channel" && /^#[\w.-]{1,80}$/.test(value))?.value;
    const names = [/(?:^|[:/])#([a-z0-9_-]+)(?:$|[:/])/i.exec(identity ?? "")?.[1],
      parsed?.searchParams.get("channel"), parsed?.hash.slice(1),
      /\/(?:archives|channels|messages)\/(?:%23)?([^/]+)/i.exec(path)?.[1]];
    const identityParts = provider === "slack-thread" ? identity.split(/[:/]/) : [];
    const id = [...identityParts, ...names].find(value => value && channelId.test(value));
    const name = names.find(value => value && /^[a-z0-9_-]+$/i.test(value) && !channelId.test(value));
    const label = channelLabel ?? (name ? `#${name}` : undefined);
    return { type: "slack", where: channelLabel ?? id, label, name: channelLabel ?? id ?? label ?? host };
  }
  if (provider === "github-pr" || provider === "github-issue" || github) {
    const [, repo, kind, number] = github ?? [];
    const type = kind === "pull" || (!kind && provider === "github-pr") ? "github-pr" : "github-issue";
    return { type, where: repo, label: repo ? `${repo}#${number}` : undefined,
      name: repo ? `${repo.split("/")[1]}#${number}` : host };
  }
  return { type: "other", name: host };
}

export function sourceChips(view, initiating = initiatingSource(view), primaryInfo = sourceInfo(initiating, view.labels)) {
  const added = (view.sources ?? []).filter(source => !source.removed && source !== initiating);
  const ordered = initiating ? [initiating, ...added] : added;
  const chips = ordered.map(source => {
    const primary = source === initiating;
    const { type, name } = primary ? primaryInfo : sourceInfo(source);
    return { id: source.id, tag: chipTags[type], name: name ?? "Source", url: source.url, ask: source.ask,
      identity: source.identity ?? null, primary, met: source.endState === "met" };
  });
  return { chips: chips.slice(0, visibleChipLimit), overflow: chips.slice(visibleChipLimit) };
}

const labelName = id => id.replaceAll("-", " ").replace(/^./, first => first.toUpperCase());
const sameLabel = (a, b) => a.namespace === b.namespace && a.id === b.id && a.value === b.value;

/** Labels every one of several records carries with the same value; a section shows them once. */
export function commonLabels(views) {
  if (views.length < 2) return [];
  const [first, ...rest] = views;
  return (first.labels ?? []).filter(label => rest.every(view => view.labels?.some(other => sameLabel(label, other))));
}

/** A harness-assigned session title, without placeholders the harness gives an unnamed session. */
function sessionTitleText(text, session) {
  const value = titleText(text, session);
  return /^(?:new session|untitled)\b|^(?:child )?session\s*[-–]?\s*\d{4}-\d{2}-\d{2}/i.test(value) ? "" : value;
}

/**
 * Card display for one record. `headline` names a label key (`namespace/id`) the overview promotes
 * next to the title, with an explicit absence marker; `common` lists labels the section shows once.
 */
export function card(view, { headline, common = [] } = {}) {
  const initiating = initiatingSource(view);
  const info = sourceInfo(initiating, view.labels);
  const goal = titleText(view.goal, view.session);
  const sessionTitle = sessionTitleText(view.sessionTitle, view.session);
  const status = titleText(view.status, view.session);
  const firstSentence = sentences.segment(status).containing(0)?.segment.trim() ?? "";
  const updated = Date.parse(view.updatedAt);
  const date = Number.isFinite(updated) ? new Date(updated).toISOString().slice(0, 10) : "";
  const fallback = titleText(firstSentence, view.session);
  const characters = [...fallback];
  const shortStatus = characters.length > 120 ? `${characters.slice(0, 119).join("").trimEnd()}…` : fallback;
  const title = goal || shortStatus || ["Untitled session", date].filter(Boolean).join(" · ");
  const actor = view.nextActors?.find(next => next.kind === "external");
  const waiting = actor?.unblock || actor?.name;
  const badges = [];
  const section = classify(view);
  if (section === "needs-user" && view.nextActors?.some(next => next.kind === "agent" && !next.pending)) {
    badges.push("Agent can also act");
  }
  if (view.overdue?.length) badges.push("overdue");
  const nudgedAt = Number.isFinite(Date.parse(view.nudgedAt)) ? view.nudgedAt : undefined;
  let promoted;
  if (headline) {
    const label = (view.labels ?? []).find(item => groupKey(item) === headline);
    promoted = { name: labelName(headline.slice(headline.indexOf("/") + 1)), value: label?.value ?? null };
  }
  const labels = (view.labels ?? []).filter(label => groupKey(label) !== headline && !common.some(item => sameLabel(item, label)))
    .map(({ namespace, id, value }) => ({ key: `${namespace}/${id}`, name: labelName(id), value }));
  return {
    session: view.session,
    title: sessionTitle || [info.label, title].filter(Boolean).join(" · "),
    goal: sessionTitle && goal !== sessionTitle ? goal : "",
    headline: promoted,
    labels,
    meta: section === "waiting-on-others" && waiting ? `Waiting: ${waiting}` : view.status,
    source: info.type === "none" ? undefined : facetValue("source", info.type),
    updatedAt: view.updatedAt,
    nudgedAt,
    badges,
    ...sourceChips(view, initiating, info),
  };
}

function titleText(text, session) {
  const value = text?.trim() ?? "";
  return value === session || /^ses_\S+$|^[a-z][a-z\d+.-]*:\/\/\S+$/i.test(value) ? "" : value;
}

const groupKey = label => `${label.namespace}/${label.id}`;

function valuesFor(view) {
  const { type, where } = sourceInfo(initiatingSource(view), view.labels);
  const values = new Map([["source", type], ["state", classify(view)]]);
  if (where) values.set("where", where);
  if (view.repository) values.set("repository", view.repository);
  for (const label of view.labels ?? []) values.set(groupKey(label), label.value);
  return values;
}

export function facets(views, { visibleGroups = new Set(Object.keys(columns)), selected = {}, repositoryFacet = false } = {}) {
  const entries = new Map();
  for (const [key, values] of Object.entries(selected)) {
    if (values.length) entries.set(key, new Map(values.map(value => [value, 0])));
  }
  for (const view of views) {
    const visible = visibleGroups.has(classify(view));
    for (const [key, value] of valuesFor(view)) {
      if (key === "repository" ? !repositoryFacet : !visible) continue;
      if (!entries.has(key)) entries.set(key, new Map());
      const counts = entries.get(key);
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  const valuesForKey = key => {
    const values = [...(entries.get(key) ?? [])].map(([value, count]) => ({ value, count }));
    values.sort((a, b) => b.count - a.count || facetValue(key, a.value).localeCompare(facetValue(key, b.value)));
    return values;
  };
  const labelKeys = [...entries.keys()].filter(key => key.includes("/")).sort();
  const menus = [
    { key: "source", label: "Source", groups: [{ key: "source", values: valuesForKey("source") }] },
    { key: "where", label: "Where", groups: [{ key: "where", values: valuesForKey("where") }] },
    { key: "labels", label: "Labels", groups: labelKeys.map(key => ({ key, values: valuesForKey(key) })) },
    { key: "state", label: "State", groups: [{ key: "state", values: valuesForKey("state") }] },
    ...(repositoryFacet ? [
      { key: "repository", label: "Repository", groups: [{ key: "repository", values: valuesForKey("repository") }] },
    ] : []),
  ];
  return menus.filter(({ key, groups }) => groups.some(group => selected[group.key]?.length) ||
    groups.reduce((count, group) => count + group.values.length, 0) >= (key === "repository" ? 1 : 2));
}

export function facetValue(key, value) {
  if (key === "source") return sourceNames.get(value) ?? value;
  return key === "state" ? columns[value] ?? value : value;
}

export function filter(views, selected = {}) {
  const active = Object.entries(selected).filter(([, values]) => values.length > 0);
  if (!active.length) return views;
  return views.filter(view => {
    const values = valuesFor(view);
    return active.every(([key, choices]) => values.has(key) && choices.includes(values.get(key)));
  });
}
