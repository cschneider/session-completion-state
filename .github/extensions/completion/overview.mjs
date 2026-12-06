// Project overview derived from consumer views, independent of the harness.
const week = 7 * 24 * 60 * 60 * 1000;
export const columns = {
  "needs-action": "Needs action",
  "waiting-on-others": "Waiting on others",
  resolved: "Resolved",
};

export function classify(view) {
  if (["completed", "abandoned", "not-ours"].includes(view.outcome?.kind)) return "resolved";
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
  const { url, label } = sourceInfo(view);
  const state = classify(view);
  const actor = view.nextActors?.find(next => next.kind === "external");
  const waiting = actor?.unblock || actor?.name;
  const badges = [];
  if (view.overdue?.length) badges.push("overdue");
  if (view.orphaned) badges.push("archived with open work");
  return {
    session: view.session,
    title: view.goal ? [label, view.goal].filter(Boolean).join(" — ") : url || view.session,
    meta: state === "waiting-on-others" && waiting ? `Waiting: ${waiting}` : state === "needs-action" ? view.status : undefined,
    badges,
    url,
  };
}

const groupKey = label => `${label.namespace}/${label.id}`;

function valuesFor(view) {
  const { type, where } = sourceInfo(view);
  const values = new Map([["source", type], ["state", classify(view)]]);
  if (where) values.set("where", where);
  for (const label of view.labels ?? []) values.set(groupKey(label), label.value);
  return values;
}

export function facets(views) {
  const entries = new Map([["source", new Map()], ["where", new Map()]]);
  for (const view of views) {
    for (const [key, value] of valuesFor(view)) {
      if (!entries.has(key)) entries.set(key, new Map());
      const counts = entries.get(key);
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  const labels = [...entries.keys()].filter(key => key.includes("/")).sort();
  return ["source", "where", ...labels, "state"].flatMap(key => {
    const counts = entries.get(key) ?? new Map();
    // Null is a missing label, distinct from a label whose value is literally "not set".
    if (key.includes("/")) {
      const missing = views.length - [...counts.values()].reduce((total, count) => total + count, 0);
      if (missing) counts.set(null, missing);
    }
    if (counts.size < 2) return [];
    const values = [...counts].map(([value, count]) => ({ value, count }));
    values.sort((a, b) => b.count - a.count || facetValue(key, a.value).localeCompare(facetValue(key, b.value)));
    return [{ key, label: { source: "Source", where: "Where", state: "State" }[key] ?? key, values }];
  });
}

export function facetValue(key, value) {
  return key === "state" ? columns[value] : value ?? "not set";
}

export function filter(views, selected = {}) {
  const active = Object.entries(selected).filter(([, values]) => values.length > 0);
  if (!active.length) return views;
  return views.filter(view => {
    const values = valuesFor(view);
    return active.every(([key, choices]) => choices.includes(values.get(key) ?? (key.includes("/") ? null : undefined)));
  });
}
