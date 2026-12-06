// Project overview derived from consumer views, independent of the harness.
const week = 7 * 24 * 60 * 60 * 1000;
export const columns = {
  "needs-action": "Needs action",
  "waiting-on-others": "Waiting on others",
  resolved: "Resolved",
  archived: "Archived with open work",
};
const sourceNames = new Map([
  ["jira", "Jira"], ["slack", "Slack"], ["github-pr", "GitHub PR"],
  ["github-issue", "GitHub issue"], ["other", "Other"], ["none", "No source"],
]);
const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

export function classify(view) {
  if (["completed", "abandoned", "not-ours"].includes(view.outcome?.kind)) return "resolved";
  if (view.orphaned) return "archived";
  return view.headline === "waiting-on-others" ? "waiting-on-others" : "needs-action";
}

export function recent(views, now = Date.now()) {
  return views.filter(view => {
    if (classify(view) !== "resolved") return true;
    const updated = Date.parse(view.updatedAt);
    return updated >= now - week && updated <= now;
  });
}

function sourceInfo(view) {
  const source = view.sources?.find(item => item.role === "initiating" && !item.removed);
  if (!source) return { type: "none" };
  const { url, identity = "" } = source;
  const parsed = URL.parse(url);
  const path = parsed?.pathname ?? "";
  const jiraKey = /(?:^|\/)browse\/([A-Z][A-Z0-9_]*-\d+)(?:\/|$)/i.exec(path)?.[1];
  const github = /^\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)(?:\/|$)/.exec(path);
  const provider = identity?.split(":", 1)[0];

  if (provider === "jira-issue" || path.includes("/browse/")) {
    return { url, type: "jira", where: jiraKey?.toUpperCase().split("-")[0], label: jiraKey };
  }
  if (provider === "slack-thread" || /(?:^|\.)slack\.com$/i.test(parsed?.hostname ?? "")) {
    const channelId = /^[CGD][A-Z0-9]{2,}$/;
    const where = provider === "slack-thread" ? identity.split(/[:/]/).find(part => channelId.test(part)) : undefined;
    const names = [/(?:^|[:/])#([a-z0-9_-]+)(?:$|[:/])/i.exec(identity ?? "")?.[1],
      parsed?.searchParams.get("channel"), parsed?.hash.slice(1),
      /\/(?:archives|channels|messages)\/(?:%23)?([^/]+)/i.exec(path)?.[1]];
    const name = names.find(value => value && /^[a-z0-9_-]+$/i.test(value) && !channelId.test(value));
    return { url, type: "slack", where, label: name ? `#${name}` : undefined };
  }
  if (provider === "github-pr" || provider === "github-issue" || github) {
    const [, repo, kind, number] = github ?? [];
    const type = kind === "pull" || (!kind && provider === "github-pr") ? "github-pr" : "github-issue";
    return { url, type, where: repo, label: repo ? `${repo}#${number}` : undefined };
  }
  return { url, type: "other" };
}

export function card(view) {
  const { url, label, type } = sourceInfo(view);
  const goal = titleText(view.goal, view.session);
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
  if (view.overdue?.length) badges.push("overdue");
  return {
    session: view.session,
    title: [label, title].filter(Boolean).join(" · "),
    meta: classify(view) === "waiting-on-others" && waiting ? `Waiting: ${waiting}` : view.status,
    source: type === "none" ? undefined : facetValue("source", type),
    updatedAt: view.updatedAt,
    badges,
    url,
  };
}

function titleText(text, session) {
  const value = text?.trim() ?? "";
  return value === session || /^ses_\S+$|^[a-z][a-z\d+.-]*:\/\/\S+$/i.test(value) ? "" : value;
}

const groupKey = label => `${label.namespace}/${label.id}`;

function valuesFor(view) {
  const { type, where } = sourceInfo(view);
  const values = new Map([["source", type], ["state", classify(view)]]);
  if (where) values.set("where", where);
  for (const label of view.labels ?? []) values.set(groupKey(label), label.value);
  return values;
}

export function facets(views, { visibleGroups = new Set(Object.keys(columns)), selected = {} } = {}) {
  const entries = new Map();
  for (const [key, values] of Object.entries(selected)) {
    if (values.length) entries.set(key, new Map(values.map(value => [value, 0])));
  }
  for (const view of views) {
    if (!visibleGroups.has(classify(view))) continue;
    for (const [key, value] of valuesFor(view)) {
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
  ];
  return menus.filter(({ groups }) => groups.some(group => selected[group.key]?.length) ||
    groups.reduce((count, group) => count + group.values.length, 0) >= 2);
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
