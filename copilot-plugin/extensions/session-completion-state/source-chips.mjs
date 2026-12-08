function node(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function sourceChip({ tag, name, url, ask, primary, met }, { openUrl, onError, linkFallback }) {
  const source = URL.parse(url);
  const valid = source && ["http:", "https:"].includes(source.protocol) && !source.username && !source.password;
  const element = valid && openUrl ? "button" : valid && linkFallback ? "a" : "span";
  const chip = node(element, "", "chip source-chip");
  if (primary) chip.classList.add("source-chip-primary");
  chip.title = [url, ask].filter(Boolean).join("\n");
  chip.append(node("span", tag, "source-chip-tag"), node("span", name));
  if (met) {
    const check = node("span", "✓", "source-chip-met");
    check.setAttribute("role", "img");
    check.setAttribute("aria-label", "End state met");
    chip.append(check);
  }
  if (element === "button") {
    chip.type = "button";
    chip.addEventListener("click", () => openUrl(source.href).catch(error => onError(error.message)));
  } else if (element === "a") {
    chip.href = source.href;
    chip.target = "_blank";
    chip.rel = "noopener noreferrer";
  }
  return chip;
}

export function renderSourceChips({ chips, overflow }, options) {
  const row = node("div", "", "source-chips");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Sources");
  row.append(node("span", "Sources", "record-metadata-title"), ...chips.map(chip => sourceChip(chip, options)));
  if (overflow.length) {
    let expanded = options.expanded;
    const extra = overflow.map(chip => sourceChip(chip, options));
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
