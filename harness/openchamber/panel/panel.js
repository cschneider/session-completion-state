(() => {
  // .github/extensions/completion/core.mjs
  var RESULTS = ["met", "waived"];
  var initiatingSource = (record) => record?.sources.find((s) => !s.removed && s.role === "initiating") ?? null;
  var active = (c) => c.state !== "retired";
  var unresolved = (c) => active(c) && (c.recheck || ["open", "blocked"].includes(c.state));
  var eligible = (criteria) => criteria.some(active) && !criteria.some(unresolved);
  var clock = (now) => now === void 0 ? Date.now() : Date.parse(now);
  var overdue = (c, now) => unresolved(c) && Boolean(c.dueAt) && Date.parse(c.dueAt) <= clock(now);
  var nextKind = (c, now) => overdue(c, now) ? "agent" : c.next.kind;
  function waitingFor(record, c) {
    return (c.after ?? []).map((key2) => record.criteria.find((x) => x.id === key2)).filter((x) => x && unresolved(x));
  }
  var pendingOn = (record, c) => unresolved(c) && waitingFor(record, c).length > 0;
  function unblockers(record, c) {
    const seen = /* @__PURE__ */ new Set();
    const result = [];
    const visit = (criterion) => {
      for (const prerequisite of waitingFor(record, criterion)) {
        if (seen.has(prerequisite.id)) continue;
        seen.add(prerequisite.id);
        if (pendingOn(record, prerequisite)) visit(prerequisite);
        else result.push(prerequisite);
      }
    };
    visit(c);
    return result;
  }
  function acting(record) {
    const result = /* @__PURE__ */ new Map();
    for (const c of record.criteria.filter(unresolved)) {
      for (const x of pendingOn(record, c) ? unblockers(record, c) : [c]) result.set(x.id, x);
    }
    return [...result.values()];
  }
  function tracked(record) {
    return Boolean(record && (record.criteria.length || record.status || record.goal || record.outcome || record.sources.some((source) => source.origin !== "default")));
  }
  function summarize(record, now) {
    const pending = record.criteria.filter(unresolved);
    const kinds = new Set(acting(record).map((c) => nextKind(c, now)));
    const headline = record.outcome?.kind ?? (kinds.has("user") ? "needs-user" : !pending.length || kinds.has("agent") ? "needs-agent" : "waiting-on-others");
    return {
      headline,
      ready: eligible(record.criteria),
      overdue: pending.filter((c) => overdue(c, now)).map((c) => c.id),
      pending: pending.filter((c) => pendingOn(record, c)).map((c) => ({
        criterion: c.id,
        after: waitingFor(record, c).map((x) => x.id),
        unblockedBy: unblockers(record, c).map((x) => ({ criterion: x.id, kind: nextKind(x, now), name: x.next.name }))
      })),
      groups: record.groups.map((g) => ({
        ...g,
        labels: g.labels ?? [],
        complete: eligible(record.criteria.filter((c) => c.group === g.id))
      }))
    };
  }
  function view(record, { session, harness = null, sessionState = null, updatedAt = null } = {}, now) {
    const summary = summarize(record, now);
    const pending = record.criteria.filter(unresolved);
    const endStates = /* @__PURE__ */ new Map();
    for (const criterion of record.criteria) {
      if (!active(criterion) || !criterion.endState) continue;
      const state = RESULTS.includes(criterion.verdict?.result) ? "met" : "open";
      for (const { source } of criterion.refs) {
        if (endStates.get(source) !== "open") endStates.set(source, state);
      }
    }
    const sources = record.sources.map((s) => ({
      id: s.id,
      kind: s.kind,
      url: s.url,
      identity: s.identity ?? null,
      role: s.role,
      origin: s.origin ?? null,
      removed: s.removed,
      ask: s.ask,
      endState: endStates.get(s.id) ?? null
    }));
    return {
      session,
      harness,
      sessionState,
      updatedAt,
      revision: record.revision,
      status: record.status,
      goal: record.goal ?? null,
      outcome: record.outcome,
      headline: summary.headline,
      ready: summary.ready,
      orphaned: sessionState === "archived" && !record.outcome && pending.length > 0,
      labels: record.labels ?? [],
      guidance: record.guidance ?? null,
      nextActors: pending.map((c) => ({
        criterion: c.id,
        group: c.group,
        kind: nextKind(c, now),
        name: c.next.name,
        since: c.next.since,
        unblock: c.next.unblock,
        dueAt: c.dueAt ?? null,
        overdue: overdue(c, now),
        pending: pendingOn(record, c),
        after: waitingFor(record, c).map((x) => x.id),
        unblockedBy: pendingOn(record, c) ? unblockers(record, c).map((x) => ({
          criterion: x.id,
          kind: nextKind(x, now),
          name: x.next.name
        })) : []
      })),
      overdue: summary.overdue,
      groups: summary.groups.map((g) => ({
        id: g.id,
        title: g.title,
        summary: g.summary,
        labels: g.labels,
        complete: g.complete,
        unresolved: pending.filter((c) => c.group === g.id).map((c) => c.id)
      })),
      sources,
      links: record.links ?? [],
      defaultSelection: record.defaultSelection ?? null,
      initiatingSource: initiatingSource({ sources })
    };
  }

  // .github/extensions/completion/overview.mjs
  var week = 7 * 24 * 60 * 60 * 1e3;
  var chipTags = { jira: "Jira", slack: "Slack", "github-pr": "PR", "github-issue": "Issue", other: "Link" };
  var visibleChipLimit = 5;
  var sentences = new Intl.Segmenter("en", { granularity: "sentence" });
  function initiatingSource2(view2) {
    return view2.sources?.find((item) => item.role === "initiating" && !item.removed);
  }
  function sourceInfo(source, labels2 = []) {
    if (!source) return { type: "none" };
    const { url, identity = "" } = source;
    const parsed = URL.parse(url);
    const path = parsed?.pathname ?? "";
    const host2 = parsed?.hostname;
    const jiraKey = /(?:^|\/)browse\/([A-Z][A-Z0-9_]*-\d+)(?:\/|$)/i.exec(path)?.[1];
    const github = /^\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)(?:\/|$)/.exec(path);
    const provider = identity?.split(":", 1)[0];
    if (provider === "jira-issue" || path.includes("/browse/")) {
      return { type: "jira", where: jiraKey?.toUpperCase().split("-")[0], label: jiraKey, name: jiraKey ?? host2 };
    }
    if (provider === "slack-thread" || /(?:^|\.)slack\.com$/i.test(parsed?.hostname ?? "")) {
      const channelId = /^[CGD][A-Z0-9]{2,}$/;
      const channelLabel = labels2.find(({ id: id2, value }) => id2 === "channel" && /^#[\w.-]{1,80}$/.test(value))?.value;
      const names = [
        /(?:^|[:/])#([a-z0-9_-]+)(?:$|[:/])/i.exec(identity ?? "")?.[1],
        parsed?.searchParams.get("channel"),
        parsed?.hash.slice(1),
        /\/(?:archives|channels|messages)\/(?:%23)?([^/]+)/i.exec(path)?.[1]
      ];
      const identityParts = provider === "slack-thread" ? identity.split(/[:/]/) : [];
      const id = [...identityParts, ...names].find((value) => value && channelId.test(value));
      const name = names.find((value) => value && /^[a-z0-9_-]+$/i.test(value) && !channelId.test(value));
      const label = channelLabel ?? (name ? `#${name}` : void 0);
      return { type: "slack", where: channelLabel ?? id, label, name: channelLabel ?? id ?? label ?? host2 };
    }
    if (provider === "github-pr" || provider === "github-issue" || github) {
      const [, repo, kind, number] = github ?? [];
      const type = kind === "pull" || !kind && provider === "github-pr" ? "github-pr" : "github-issue";
      return {
        type,
        where: repo,
        label: repo ? `${repo}#${number}` : void 0,
        name: repo ? `${repo.split("/")[1]}#${number}` : host2
      };
    }
    return { type: "other", name: host2 };
  }
  function sourceChips(view2, initiating = initiatingSource2(view2), primaryInfo = sourceInfo(initiating, view2.labels)) {
    const added = (view2.sources ?? []).filter((source) => !source.removed && source !== initiating);
    const ordered = initiating ? [initiating, ...added] : added;
    const chips = ordered.map((source) => {
      const primary = source === initiating;
      const { type, name } = primary ? primaryInfo : sourceInfo(source);
      return {
        id: source.id,
        tag: chipTags[type],
        name: name ?? "Source",
        url: source.url,
        ask: source.ask,
        identity: source.identity ?? null,
        primary,
        met: source.endState === "met"
      };
    });
    return { chips: chips.slice(0, visibleChipLimit), overflow: chips.slice(visibleChipLimit) };
  }

  // .github/extensions/completion/source-chips.mjs
  function node(tag, text, className) {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function sourceChip(data, options) {
    const chip = chipElement(data, options);
    if (!options.menu) return chip;
    const item = node("span", "", "source-chip-item");
    item.append(chip, options.menu(data));
    return item;
  }
  function chipElement({ tag, name, url, ask, identity, primary, met }, { openUrl, onError, linkFallback }) {
    const source = URL.parse(url);
    const valid = source && ["http:", "https:"].includes(source.protocol) && !source.username && !source.password;
    const element = valid && openUrl ? "button" : valid && linkFallback ? "a" : "span";
    const chip = node(element, "", "chip source-chip");
    if (primary) chip.classList.add("source-chip-primary");
    chip.title = [url, ask, identity].filter(Boolean).join("\n");
    chip.append(node("span", tag, "source-chip-tag"), node("span", name));
    if (met) {
      const check = node("span", "\u2713", "source-chip-met");
      check.setAttribute("role", "img");
      check.setAttribute("aria-label", "End state met");
      chip.append(check);
    }
    if (element === "button") {
      chip.type = "button";
      chip.addEventListener("click", () => openUrl(source.href).catch((error) => onError(error.message)));
    } else if (element === "a") {
      chip.href = source.href;
      chip.target = "_blank";
      chip.rel = "noopener noreferrer";
    }
    return chip;
  }
  function renderSourceChips({ chips, overflow }, options) {
    const row = node("div", "", "source-chips");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Sources");
    if (options.title !== false) row.append(node("span", "Sources", "record-metadata-title"));
    row.append(...chips.map((chip) => sourceChip(chip, options)));
    if (overflow.length) {
      let expanded = options.expanded;
      const extra = overflow.map((chip) => sourceChip(chip, options));
      const toggle = node("button", "", "chip source-chip");
      toggle.type = "button";
      const update = () => {
        toggle.textContent = expanded ? "Show fewer" : `+${overflow.length} more`;
        toggle.setAttribute("aria-expanded", String(expanded));
        for (const chip of extra) chip.hidden = !expanded;
      };
      toggle.addEventListener("click", () => {
        expanded = !expanded;
        options.setExpanded(expanded);
        update();
      });
      update();
      row.append(toggle, ...extra);
    }
    return row;
  }

  // .github/extensions/completion/panel.js
  var $ = (id) => document.getElementById(id);
  var key = location.hash.slice(1);
  var host = globalThis.completionHost ?? {
    live: true,
    async request(path, command) {
      const options = { headers: { "X-Completion-Key": key } };
      if (command) {
        options.method = "POST";
        options.headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(command);
      }
      const response = await fetch(path, options);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      return data;
    }
  };
  var snapshot;
  var edit;
  var requestVersion = 0;
  var sessionVersion = 0;
  var historyVersion = 0;
  var nextRowId = 0;
  var sourcesExpanded = false;
  var pendingOpen = null;
  var labels = {
    completed: "Completed",
    abandoned: "Abandoned",
    "not-ours": "Not ours",
    "needs-user": "Needs user",
    "needs-agent": "Needs agent",
    "waiting-on-others": "Waiting on others"
  };
  function node2(tag, value = "", className) {
    const el = document.createElement(tag);
    el.textContent = value;
    if (className) el.className = className;
    return el;
  }
  function evidenceLink(value, title) {
    const el = node2("a", title);
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return node2("span", title);
    el.href = url.href;
    el.target = "_blank";
    el.rel = "noopener noreferrer";
    if (host.openUrl) el.addEventListener("click", (event) => {
      event.preventDefault();
      host.openUrl(url.href).catch((error) => message($("error"), error.message));
    });
    return el;
  }
  function message(el, value) {
    el.textContent = value;
    el.hidden = !value;
  }
  var request = (path, command) => host.request(path, command);
  var actionError = "";
  async function runAction(control, command) {
    const session = sessionVersion;
    control.disabled = true;
    actionError = "";
    try {
      await request("/state", command);
    } catch (error) {
      if (session === sessionVersion) actionError = error.message;
    } finally {
      if (session === sessionVersion) {
        await refresh();
        control.disabled = false;
      }
    }
  }
  function begin(title, prepare, statement) {
    edit = { revision: snapshot.record.revision, prepare, focus: rowFocus() };
    $("edit-title").textContent = title;
    $("edit-reason").value = "";
    const editing = statement !== void 0;
    $("edit-statement-label").hidden = !editing;
    $("edit-statement").required = editing;
    $("edit-statement").value = statement ?? "";
    message($("edit-error"), "");
    $("edit").showModal();
  }
  function button(title, run) {
    const el = node2("button", title);
    el.addEventListener("click", run);
    return el;
  }
  var iconPaths = {
    chevron: "m5 6 3 3 3-3",
    open: "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0Z",
    met: "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM5 8l2 2 4-4",
    waived: "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM4 12l8-8",
    user: "M10.5 4.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM3 14v-1a5 5 0 0 1 10 0v1",
    waiting: "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM8 4.5V8l2 1.5",
    recheck: "M13 8a5 5 0 1 1-1.5-3.6L13 6m0-4v4H9",
    overdue: "M8 2 1.5 14h13L8 2Zm0 4v3m0 2.5v.1",
    blocked: "M5 2h6l3 3v6l-3 3H5l-3-3V5Zm1 6h4",
    pending: "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM6.5 5.5v5m3-5v5",
    correct: "M3 11 11 3l2 2-8 8H3v-2Zm6.5-6.5 2 2",
    mark: "m3 8 3 3 7-7"
  };
  function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", iconPaths[name]);
    svg.append(path);
    return svg;
  }
  function iconControl(name, title, part, run) {
    const tip = node2("span", "", "icon-control");
    const control = button("", run);
    control.className = `icon-button ${name}`;
    control.dataset.part = part;
    control.setAttribute("aria-label", title);
    control.append(icon(name));
    const tooltip = node2("span", title, "icon-tooltip");
    tooltip.setAttribute("aria-hidden", "true");
    control.addEventListener("blur", () => tip.classList.remove("show-tip", "hide-tip"));
    tip.addEventListener("pointerleave", () => tip.classList.remove("hide-tip"));
    tip.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        tip.classList.remove("show-tip");
        tip.classList.add("hide-tip");
      }
    });
    tip.append(control, tooltip);
    return tip;
  }
  var actorName = (kind, name) => kind === "external" ? name : kind === "user" ? "You" : "Agent";
  function presentation(c, late, waiting) {
    const pending = c.recheck || c.state === "open" || c.state === "blocked";
    if (!pending) return { order: 3, name: c.state, status: c.state === "met" ? "Met" : "Waived" };
    const kind = late ? "agent" : c.next.kind;
    const actor = actorName(kind, c.next.name);
    if (waiting) return { order: 4, actor, name: "pending", status: "Pending", after: waiting };
    const order = kind === "user" ? 0 : kind === "agent" ? 1 : 2;
    if (late) return { order, actor, name: "overdue", status: c.recheck ? "Overdue \xB7 Needs recheck" : "Overdue" };
    if (c.recheck) return { order, actor, name: "recheck", status: "Needs recheck" };
    if (kind === "user") return { order, actor, name: "user", status: "Needs you" };
    if (kind === "external") return { order, actor, name: "waiting", status: "Waiting" };
    if (c.state === "blocked") return { order, actor, name: "blocked", status: "Blocked" };
    return { order, actor, name: "open", status: "Open" };
  }
  function criterionRow(c, sources, view2, late, expanded) {
    const article = node2("article", "", "criterion");
    article.dataset.criterion = c.id;
    const row = node2("div", "", "criterion-header");
    const detail = node2("div", "", "criterion-detail");
    detail.id = `criterion-detail-${++nextRowId}`;
    const toggle = button("", () => expand(detail.hidden));
    toggle.className = "criterion-toggle";
    toggle.dataset.part = "toggle";
    toggle.setAttribute("aria-controls", detail.id);
    const title = node2("span", c.statement, "criterion-title");
    toggle.append(icon("chevron"), title);
    const waitingActor = view2.order === 2 ? view2.actor?.trim() : "";
    let preview;
    if (waitingActor || view2.after) {
      title.id = `${detail.id}-title`;
      preview = node2("span", "", "criterion-preview");
      preview.id = `${detail.id}-preview`;
      if (view2.after) {
        for (const label of view2.after) preview.append(node2("span", `after: ${label}`, "after-chip"));
      } else {
        preview.append(node2("strong", waitingActor));
        const unblock = c.next.unblock?.trim();
        if (unblock) preview.append(` \xB7 ${unblock}`);
      }
      toggle.classList.add("has-preview");
      toggle.setAttribute("aria-labelledby", title.id);
      toggle.append(preview);
    }
    function expand(open) {
      detail.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      article.classList.toggle("expanded", open);
      if (preview) {
        preview.hidden = open;
        if (open) toggle.removeAttribute("aria-describedby");
        else toggle.setAttribute("aria-describedby", preview.id);
      }
    }
    expand(expanded);
    const status = view2.actor ? `${view2.status} \xB7 Next: ${view2.actor}` : view2.status;
    const indicator = iconControl(view2.name, status, "status", () => {
      indicator.classList.remove("hide-tip");
      indicator.classList.toggle("show-tip");
    });
    indicator.classList.add("criterion-status");
    row.append(indicator, toggle);
    if (view2.unblocks) {
      const count = node2("span", `unblocks ${view2.unblocks}`, "unblocks");
      count.title = `${view2.unblocks} pending criterion(s) wait for this one`;
      row.append(count);
    }
    article.append(row, detail);
    if (view2.actor) {
      detail.append(node2("p", `Next: ${view2.actor}`));
      if (c.next.unblock) detail.append(node2("p", `Unblock: ${c.next.unblock}`));
      detail.append(node2("small", `${late && c.next.kind !== "agent" ? "Previous assignment" : "Assigned"} ${new Date(c.next.since).toLocaleString()}`));
      if (c.next.handoff) detail.append(evidenceLink(c.next.handoff, "Open handoff"));
    }
    if (c.dueAt) {
      detail.append(node2("small", `${late ? "Overdue since" : "Due"} ${new Date(c.dueAt).toLocaleString()}`, late ? "wait" : ""));
    }
    if (c.draft) {
      const { state, target, text, url, error } = c.draft;
      const status2 = {
        pending: c.state === "waived" ? "Waived" : "Awaiting your approval",
        approved: "Approved \xB7 waiting to send",
        sending: "Sending\u2026",
        posted: "Posted",
        failed: "Send failed"
      }[state];
      const draft = node2("div", "", "draft-preview");
      draft.append(node2("strong", status2), evidenceLink(target, target), node2("pre", text));
      if (error) draft.append(node2("p", error, "wait"));
      if (url) draft.append(evidenceLink(url, "Open posted message"));
      if (state === "pending" && !snapshot.capabilities?.draftApproval) {
        draft.append(node2("small", "Reply in the session to approve this draft."));
      }
      detail.append(draft);
    }
    if (c.verdict) {
      detail.append(node2("small", `${c.recheck ? "Previous evidence \xB7 " : ""}${c.verdict.actor}: ${c.verdict.evidence}`));
      if (c.verdict.userDecision) detail.append(node2("small", `Decided in session: \u201C${c.verdict.userDecision}\u201D`));
      if (c.verdict.url) detail.append(evidenceLink(c.verdict.url, "Open evidence"));
    }
    if (c.documentedBy) detail.append(evidenceLink(c.documentedBy, "Documented goal"));
    if (c.proposedMove) detail.append(evidenceLink(c.proposedMove.url, "Proposed goal move"));
    for (const ref of c.refs) {
      const source = sources.find((item) => item.id === ref.source);
      if (source) {
        const line = node2("small");
        line.append(evidenceLink(source.url, ref.anchor), ref.revision ? ` \xB7 ${ref.revision}` : "");
        detail.append(line);
      }
    }
    if (c.state !== "retired") {
      const controls = node2("div", "", "criterion-actions");
      const draftState = c.draft?.state;
      if (snapshot.capabilities?.draftApproval && ["pending", "approved"].includes(draftState) && c.state !== "waived") {
        const approve = iconControl("mark", draftState === "pending" ? "Approve and send" : "Resume send", "approve-draft", (event) => runAction(event.currentTarget, { op: "approve-draft", id: c.id, criterionRevision: c.revision }));
        approve.classList.add("draft-action");
        controls.append(approve);
      }
      if (!c.draft || draftState === "pending") controls.append(iconControl("correct", "Correct", "correct", () => begin("Correct criterion", (reason, statement) => ({
        op: "criterion",
        id: c.id,
        statement,
        check: c.check,
        group: c.group,
        reason
      }), c.statement)));
      if (!c.draft && c.check === "manual" && view2.order === 0) {
        const expectedRevision = snapshot.record.revision;
        const reason = "Approved in the Completion panel.";
        const approve = iconControl("mark", "Approve", "mark", (event) => runAction(event.currentTarget, {
          op: "verdict",
          id: c.id,
          result: "met",
          criterionRevision: c.revision,
          evidence: reason,
          reason,
          expectedRevision
        }));
        controls.append(approve);
      } else if (!c.draft && (c.state !== "met" || c.recheck)) controls.append(iconControl("mark", "Mark met", "mark", () => begin("Record evidence", (reason) => ({
        op: "verdict",
        id: c.id,
        result: "met",
        criterionRevision: c.revision,
        evidence: reason,
        reason
      }))));
      if (c.state !== "waived" && (!c.draft || ["pending", "failed"].includes(draftState))) controls.append(iconControl("waived", "Waive", "waive", () => begin("Waive criterion", (reason) => ({
        op: "verdict",
        id: c.id,
        result: "waived",
        criterionRevision: c.revision,
        evidence: reason,
        reason
      }))));
      row.append(controls);
    }
    for (const link of detail.querySelectorAll("a")) link.dataset.part = JSON.stringify([link.textContent, link.href]);
    return article;
  }
  function labelLine(labels2) {
    return node2("small", labels2.map((l) => `${l.namespace}/${l.id}: ${l.value}`).join(" \xB7 "), "labels");
  }
  function appendRecordLabels(container, labels2) {
    if (!labels2.length) return;
    const metadata = node2("dl", "", "record-metadata");
    const chips = node2("dd", "", "record-labels");
    for (const { namespace, id, value } of labels2) {
      const chip = node2("span", "", "record-label");
      const name = id.replaceAll("-", " ").replace(/^./, (first) => first.toUpperCase());
      chip.title = `${namespace}/${id}`;
      chip.append(node2("small", name), node2("span", value));
      chips.append(chip);
    }
    metadata.append(node2("dt", "Labels"), chips);
    container.append(metadata);
  }
  function rowFocus() {
    const active2 = document.activeElement;
    const criterion = active2?.closest(".criterion");
    return criterion && { id: criterion.dataset.criterion, part: active2.dataset.part };
  }
  function restoreRowFocus(focus) {
    if (!focus) return;
    const row = [...$("groups").querySelectorAll(".criterion")].find((el) => el.dataset.criterion === focus.id);
    const target = row && [...row.querySelectorAll("[data-part]")].find((el) => el.dataset.part === focus.part);
    (target?.getClientRects().length ? target : row?.querySelector(".criterion-toggle"))?.focus({ preventScroll: true });
  }
  function appendGroup(section, group) {
    const body = node2("div", "", "criterion-group");
    body.append(node2("h3", group.title));
    if (group.summary) body.append(node2("p", group.summary));
    if (group.labels?.length) body.append(labelLine(group.labels));
    section.append(body);
    return body;
  }
  function renderCriteria(record, summary, open) {
    const late = new Set(summary.overdue);
    const groups = new Map(summary.groups.map((group) => [group.id, group]));
    const unused = new Set(groups.keys());
    const buckets = Array.from({ length: 5 }, () => /* @__PURE__ */ new Map());
    const pending = new Map((summary.pending ?? []).map((p) => [p.criterion, p]));
    const byId = new Map(record.criteria.map((c) => [c.id, c]));
    const blocking = /* @__PURE__ */ new Map();
    for (const { after } of pending.values()) for (const key2 of after) blocking.set(key2, (blocking.get(key2) ?? 0) + 1);
    const afterLabel = (key2) => {
      const prerequisite = byId.get(key2);
      if (!prerequisite) return key2;
      const chain = pending.get(key2)?.unblockedBy ?? [];
      const actors = chain.length ? chain.map((x) => actorName(late.has(x.criterion) ? "agent" : x.kind, x.name)) : [actorName(late.has(key2) ? "agent" : prerequisite.next.kind, prerequisite.next.name)];
      return `${prerequisite.statement} \xB7 ${[...new Set(actors)].join(", ")}`;
    };
    for (const c of record.criteria) {
      if (c.state === "retired") continue;
      const view2 = presentation(c, late.has(c.id), pending.has(c.id) ? pending.get(c.id).after.map(afterLabel) : null);
      view2.unblocks = blocking.get(c.id) ?? 0;
      const bucket = buckets[view2.order];
      if (!bucket.has(c.group)) bucket.set(c.group, []);
      bucket.get(c.group).push({ c, view: view2 });
    }
    const sections = [
      ["Needs action by me", 0],
      ["Agent work", 1],
      ["Waiting on others", 2],
      ["Pending", 4],
      ["Resolved", 3]
    ];
    for (const [title, order] of sections) {
      const bucket = buckets[order];
      if (!bucket.size) continue;
      const count = [...bucket.values()].reduce((n, rows) => n + rows.length, 0);
      const collapsible = title === "Pending";
      const section = node2(collapsible ? "details" : "section", "", "criterion-section");
      if (collapsible) {
        section.open = pendingOpen ?? count <= 3;
        section.addEventListener("toggle", () => {
          pendingOpen = section.open;
        });
        section.append(node2("summary", `Pending \xB7 ${count}`));
      } else section.append(node2("h2", title));
      for (const id of [...groups.keys(), null]) {
        const rows = bucket.get(id);
        if (!rows) continue;
        const body = id === null ? section : appendGroup(section, groups.get(id));
        unused.delete(id);
        for (const { c, view: view2 } of rows) {
          body.append(criterionRow(c, record.sources, view2, late.has(c.id), open.has(c.id)));
        }
      }
      if (section.childElementCount > 1) $("groups").append(section);
    }
    if (unused.size) {
      const section = node2("section", "", "criterion-section");
      section.append(node2("h2", "Groups without active criteria"));
      for (const id of unused) appendGroup(section, groups.get(id));
      $("groups").append(section);
    }
  }
  function sessionGoal(record) {
    if (record.goal) return record.goal;
    const sources = record.sources.filter((source) => !source.removed);
    const initiatingAsk = sources.find((source) => source.role === "initiating")?.ask?.trim();
    const sourceAsk = initiatingAsk || (sources.length === 1 ? sources[0].ask?.trim() : "");
    if (sourceAsk) return sourceAsk;
    const criteria = record.criteria.filter((criterion) => criterion.state !== "retired");
    return criteria.length === 1 ? criteria[0].statement : "";
  }
  function renderQuickActions(shortcuts = []) {
    const group = $("quick-actions");
    group.hidden = !shortcuts.length;
    group.querySelector(".row").replaceChildren(...shortcuts.map(({ id, label }) => button(label, (event) => runAction(event.currentTarget, { op: "shortcut", id }))));
  }
  function renderSessionLinks(record) {
    const section = $("session-links");
    const links = snapshot.capabilities?.linkedGoals ? record?.links ?? [] : [];
    const current = initiatingSource(record);
    section.hidden = !links.length;
    section.querySelector("ul").replaceChildren(...links.map((item) => {
      const row = node2("li", "", "row");
      row.append(evidenceLink(item.url, item.title || item.url));
      const source = record.sources.find((s) => s.url === item.url);
      if (source && source === current && current.origin === "user") row.append(node2("small", "Selected goal"));
      else row.append(button("Use as goal", (event) => runAction(event.currentTarget, {
        op: "use-linked-goal",
        url: item.url,
        expectedRevision: record.revision,
        reason: "Selected this linked item as the goal in the panel."
      })));
      return row;
    }));
  }
  function renderNoRecord() {
    const flag = snapshot.noRecord;
    const block = node2("div", "", "no-record");
    if (flag) {
      const by = flag.actor === "user" ? "you" : flag.actor;
      block.append(node2("h2", "No record needed"), node2("p", `\u201C${flag.reason}\u201D \xB7 set by ${by}`));
      const track = node2("button", "Track this session");
      track.type = "button";
      track.addEventListener("click", () => void runAction(track, {
        op: "no-record",
        clear: true,
        reason: "Cleared the no-record mark in the panel."
      }));
      block.append(track);
    } else {
      const skip = node2("button", "No record needed");
      skip.type = "button";
      skip.addEventListener("click", () => void runAction(skip, {
        op: "no-record",
        reason: "Marked as not needing a record in the panel."
      }));
      block.append(skip);
    }
    $("overview").append(block);
  }
  function render() {
    const { record, summary } = snapshot;
    $("automatic-control").hidden = snapshot.capabilities?.continuation === false;
    $("automatic").disabled = false;
    $("automatic").checked = record?.automatic ?? false;
    renderQuickActions(snapshot.capabilities?.shortcuts);
    renderSessionLinks(record);
    $("overview").replaceChildren();
    const focus = rowFocus();
    const open = new Set([...$("groups").querySelectorAll(".criterion.expanded")].map((el) => el.dataset.criterion));
    $("groups").replaceChildren();
    const sourceRow = $("sources").querySelector(".row");
    sourceRow.replaceChildren();
    $("sources").hidden = true;
    if (snapshot.capabilities?.reminders && !tracked(record)) renderNoRecord();
    if (!record) {
      if (!snapshot.noRecord) $("overview").append(node2("p", "No completion record yet. Ask the session to track the outcomes for this work."));
      return;
    }
    const goal = sessionGoal(record);
    const goalBlock = node2("div", "", "session-goal");
    goalBlock.append(node2("h2", "Session goal"), node2("p", goal || "No session goal recorded.", goal ? "" : "muted"));
    if (initiatingSource(record)?.origin === "default") goalBlock.append(node2("small", "from first eligible link \xB7 awaiting confirmation"));
    $("overview").append(goalBlock);
    $("overview").append(
      node2("h2", labels[summary.headline], summary.headline === "completed" ? "done" : ""),
      node2("p", record.outcome?.reason ?? record.status)
    );
    if (summary.pending?.length) {
      const waiting = new Set(summary.pending.map((p) => p.criterion));
      const late = new Set(summary.overdue);
      const ready = record.criteria.filter((c) => c.state !== "retired" && (c.recheck || ["open", "blocked"].includes(c.state)) && !waiting.has(c.id) && (late.has(c.id) || c.next.kind === "agent")).length;
      $("overview").append(node2("p", `Agent: ${ready} ready \xB7 ${waiting.size} pending`, "ready-count"));
    }
    if (summary.ready && !record.outcome) $("overview").append(node2("p", "Criteria are settled. No outcome has been recorded."));
    if (summary.overdue?.length) $("overview").append(node2("p", `${summary.overdue.length} overdue criterion(s).`, "wait"));
    if (record.guidance) $("overview").append(node2("small", `Guidance from ${record.guidance.consumer}: ${record.guidance.ref}`));
    const sources = record.sources.filter((source) => !source.removed);
    appendRecordLabels($("overview"), record.labels ?? []);
    if (sources.length) {
      $("sources").hidden = false;
      sourceRow.append(renderSourceChips(sourceChips(view(record)), {
        openUrl: host.openUrl,
        onError: (error) => message($("error"), error),
        linkFallback: true,
        title: false,
        menu: sourceMenu,
        expanded: sourcesExpanded,
        setExpanded: (expanded) => {
          sourcesExpanded = expanded;
        }
      }));
    }
    renderCriteria(record, summary, open);
    restoreRowFocus(focus);
  }
  function closeSourceMenus(except) {
    for (const menu of document.querySelectorAll(".source-menu:not([hidden])")) {
      if (menu === except) continue;
      menu.hidden = true;
      menu.previousElementSibling?.setAttribute("aria-expanded", "false");
    }
  }
  function sourceMenu({ id, name, url, ask, identity, primary }) {
    const wrapper = node2("span", "", "source-menu-wrapper");
    const toggle = node2("button", "\u22EF", "source-menu-button");
    toggle.type = "button";
    toggle.setAttribute("aria-label", `More about ${name}`);
    toggle.setAttribute("aria-expanded", "false");
    const menu = node2("div", "", "source-menu");
    menu.hidden = true;
    menu.setAttribute("role", "dialog");
    menu.setAttribute("aria-label", name);
    const details = node2("dl");
    details.append(node2("dt", "Asks"), node2("dd", ask || "\u2014"));
    if (identity || primary) details.append(node2("dt", "Identity"), node2("dd", [identity, primary ? "initiating" : ""].filter(Boolean).join(" \xB7 ")));
    const actions = node2("div", "", "row");
    actions.append(button("Remove\u2026", () => {
      closeSourceMenus();
      begin("Remove goal source", (reason) => ({ op: "remove-source", id, reason }));
    }));
    menu.append(evidenceLink(url, `${name} \u2197`), details, actions);
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      const open = menu.hidden;
      closeSourceMenus(menu);
      menu.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    });
    menu.addEventListener("click", (event) => event.stopPropagation());
    wrapper.append(toggle, menu);
    return wrapper;
  }
  document.addEventListener("click", () => closeSourceMenus());
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeSourceMenus();
  });
  async function refresh() {
    const version = ++requestVersion;
    try {
      const current = await request("/state");
      if (version !== requestVersion) return;
      const changed = !snapshot || current.record?.revision !== snapshot.record?.revision || current.summary?.overdue.join() !== snapshot.summary?.overdue.join() || JSON.stringify(current.noRecord ?? null) !== JSON.stringify(snapshot.noRecord ?? null);
      snapshot = current;
      if (changed) render();
      message($("error"), actionError);
      if ($("history").open) await refreshHistory();
    } catch (error) {
      if (version === requestVersion) message($("error"), error.message);
    }
  }
  async function refreshHistory() {
    const target = $("history").querySelector("div");
    const version = ++historyVersion;
    try {
      const events = await request("/history");
      if (version !== historyVersion) return;
      target.replaceChildren(...events.reverse().map((event) => node2(
        "p",
        `${new Date(event.at).toLocaleString()} \xB7 ${event.initiatingSourceChange?.origin ?? event.actor} \xB7 ${event.operation}: ${event.reason}`
      )));
    } catch (error) {
      if (version === historyVersion) target.textContent = error.message;
    }
  }
  $("history").addEventListener("toggle", () => {
    if ($("history").open) void refreshHistory();
  });
  $("automatic").addEventListener("change", async () => {
    const enabled = $("automatic").checked;
    $("automatic").disabled = true;
    try {
      await request("/state", {
        op: "automatic",
        expectedRevision: snapshot.record?.revision ?? 0,
        enabled,
        reason: enabled ? "Enabled automatic continuation" : "Disabled automatic continuation"
      });
      await refresh();
    } catch (error) {
      await refresh();
      $("automatic").checked = snapshot?.record?.automatic ?? false;
      message($("error"), error.message);
    } finally {
      $("automatic").disabled = false;
    }
  });
  var editDialog = $("edit");
  var saveButton = $("save");
  $("cancel").addEventListener("click", () => editDialog.close());
  editDialog.addEventListener("close", () => {
    if (!editDialog.open && document.activeElement === document.body) restoreRowFocus(edit?.focus);
  });
  async function saveEdit() {
    if (!editDialog.open || saveButton.disabled) return;
    for (const field of editDialog.querySelectorAll("input, textarea")) {
      if (!field.reportValidity()) return;
    }
    const pending = edit;
    const session = sessionVersion;
    saveButton.disabled = true;
    try {
      const command = pending.prepare($("edit-reason").value, $("edit-statement").value);
      await request("/state", { ...command, expectedRevision: pending.revision });
      if (session !== sessionVersion) return;
      if (edit === pending) editDialog.close();
      await refresh();
    } catch (error) {
      if (session !== sessionVersion) return;
      if (edit === pending) message($("edit-error"), error.message);
      await refresh();
    } finally {
      if (session === sessionVersion) saveButton.disabled = false;
    }
  }
  saveButton.addEventListener("click", saveEdit);
  editDialog.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    const { target } = event;
    if (!target.matches("input") && !(target.matches("textarea") && (event.ctrlKey || event.metaKey))) return;
    event.preventDefault();
    void saveEdit();
  });
  if (host.live) {
    const stream = new EventSource(`/events?key=${encodeURIComponent(key)}`);
    stream.onopen = stream.onmessage = refresh;
    stream.onerror = () => message($("error"), "Live updates disconnected. Reconnecting\u2026");
  } else {
    host.onSession?.(() => {
      sessionVersion++;
      historyVersion++;
      snapshot = void 0;
      sourcesExpanded = false;
      actionError = "";
      edit = void 0;
      editDialog.close();
      saveButton.disabled = false;
      $("automatic").disabled = true;
      renderQuickActions();
      pendingOpen = null;
      $("sources").hidden = true;
      $("session-links").hidden = true;
      $("session-links").querySelector("ul").replaceChildren();
      $("sources").querySelector(".row").replaceChildren();
      $("history").open = false;
      $("history").querySelector("div").replaceChildren();
      for (const id of ["overview", "groups"]) $(id).replaceChildren();
      message($("error"), "");
      void refresh();
    });
    setInterval(() => {
      if (document.visibilityState === "visible" && !$("edit").open) void refresh();
    }, 3e3);
  }
  void refresh();
})();
