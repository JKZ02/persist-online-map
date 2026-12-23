(() => {
  const data = window.atlasEquipment;
  const sections = [...document.querySelectorAll("[data-section]")];
  const search = document.getElementById("equipment-search");
  const type = document.getElementById("equipment-type");
  const sort = document.getElementById("equipment-sort");
  const note = document.getElementById("equipment-note");
  const status = document.getElementById("equipment-status");
  const results = document.getElementById("equipment-results");
  const number = new Intl.NumberFormat("en-US", {maximumFractionDigits: 2});
  let section = "Weapons";

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function card(item) {
    const row = element("li", "", "recipe-card");
    const header = element("div", "", "recipe-title");
    if (item.icon) {
      const icon = element("img");
      icon.src = "images/equipment/" + item.icon + ".png";
      icon.alt = "";
      icon.loading = "lazy";
      header.append(icon);
    }
    const title = element("div");
    title.append(element("h3", item.name), element("p", item.type, "equipment-type"));
    header.append(title);
    row.append(header);
    if (item.description) row.append(element("p", item.description, "equipment-description"));
    if (item.stats && Object.keys(item.stats).length) {
      const list = element("dl", "", "equipment-stats");
      for (const [label, value] of Object.entries(item.stats)) {
        const stat = element("div");
        stat.append(element("dt", label), element("dd", typeof value === "number" ? number.format(value) : value));
        list.append(stat);
      }
      row.append(list);
    }
    return row;
  }

  function render() {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const items = data[section].filter(item => {
      const haystack = [item.name, item.type, item.description].join(" ").toLowerCase();
      return (!type.value || item.type === type.value) && terms.every(term => haystack.includes(term));
    });
    items.sort((a, b) => {
      const byStat = sort.value ? (b.stats?.[sort.value] ?? -Infinity) - (a.stats?.[sort.value] ?? -Infinity) : 0;
      return byStat || a.name.localeCompare(b.name);
    });
    results.replaceChildren(...items.map(card));
    status.textContent = items.length ? number.format(items.length) + (items.length === 1 ? " item" : " items") : "No matching items.";
  }

  function selectSection(next) {
    section = next;
    for (const button of sections) button.setAttribute("aria-pressed", String(button.dataset.section === section));
    const types = [...new Set(data[section].map(item => item.type))].sort();
    type.replaceChildren(new Option("All types", ""), ...types.map(label => new Option(label, label)));
    const stats = [...new Set(data[section].flatMap(item => Object.entries(item.stats || {})
      .filter(([, value]) => typeof value === "number").map(([label]) => label)))];
    sort.replaceChildren(new Option("Name", ""), ...stats.map(label => new Option(label + " · highest first", label)));
    note.textContent = section === "Weapons" || section === "Tools"
      ? "Base DPS is damage divided by time between attacks, before critical hits, reloads, or modifiers."
      : section === "Gear" ? "Armor ratings show the base values for each slot in Flexible and Sturdy styles."
        : "";
    render();
  }

  for (const button of sections) button.addEventListener("click", () => selectSection(button.dataset.section));
  search.addEventListener("input", render);
  type.addEventListener("change", render);
  sort.addEventListener("change", render);
  selectSection(section);
})();
