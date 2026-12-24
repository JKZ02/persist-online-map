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
  const preview = document.getElementById("item-preview");
  const quality = document.getElementById("preview-quality");
  const level = document.getElementById("preview-level");
  const referenceButton = document.getElementById("preview-reference");
  const reference = {
    DPS: 94.3,
    "Damage per hit": 15.3,
    "Attacks per second": 6.17,
    "Critical chance": "4.5%",
    "Critical damage bonus": "+27.3%",
    "Headshot damage bonus": "+16.9%",
    "Reload time (s)": 4,
    Range: "Long",
    Ammunition: "100 × 7.62 R",
    "Durability in example": "7,216 / 7,483",
    Perk: "Penetrating 3"
  };
  const crafting = window.atlasCraftingRanges;
  for (const label of crafting.qualities) {
    quality.add(new Option(label, label));
  }
  let section = "Weapons";
  let previewItem, showReference = false;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function statRow(label, value) {
    const stat = element("div");
    stat.append(element("dt", label), element("dd", typeof value === "number" ? number.format(value) : value));
    return stat;
  }

  function renderPreview() {
    const note = document.getElementById("preview-note");
    const calculated = !showReference && level.value !== "" ? crafting.calculate(previewItem, quality.value, Number(level.value)) : null;
    const formatRange = (values, decimals, suffix = "") => values.map(value => value.toLocaleString("en-US", {
      minimumFractionDigits: decimals, maximumFractionDigits: decimals
    }) + suffix).join("–");
    const base = previewItem.stats || {};
    const stats = calculated ? {
      "Damage per hit": formatRange(calculated.damage, 1),
      "Attacks per second": number.format(calculated.attacksPerSecond),
      "Critical chance": formatRange(calculated.criticalChance, 1, "%"),
      "Critical damage bonus": formatRange(calculated.criticalDamage, 1, "%"),
      "Headshot damage bonus": formatRange(calculated.headshotDamage, 1, "%"),
      "Maximum durability": formatRange(calculated.durability, 0),
      "Reload time (s)": base["Reload time (s)"],
      "Magazine capacity": base["Magazine capacity"],
      ...(base["Full-damage range (m)"] == null ? {} : {"Full-damage range (m)": base["Full-damage range (m)"]})
    } : showReference ? reference : base;
    const dps = showReference ? stats.DPS : base["Base DPS"];
    document.getElementById("preview-dps").hidden = dps == null;
    document.getElementById("preview-dps-value").textContent = calculated ? formatRange(calculated.dps, 1) :
      dps == null ? "" : number.format(dps);
    document.getElementById("preview-stats").replaceChildren(...Object.entries(stats)
      .filter(([label]) => label !== "DPS" && label !== "Base DPS")
      .map(([label, amount]) => statRow(label, amount)));
    if (showReference) {
      note.textContent = "Common PKM · Requires character level 15 · Values from one in-game example.";
    } else if (calculated) {
      note.textContent = quality.value + " · " + level.selectedOptions[0].textContent + " · Possible crafted rolls";
    } else {
      note.textContent = Object.keys(stats).length
        ? (crafting.supports(previewItem) ? "Base values" : "Base values · Crafting ranges unavailable")
        : "No numerical stats available.";
    }
    referenceButton.setAttribute("aria-pressed", String(showReference));
    referenceButton.textContent = showReference ? "Show base values" : "Show in-game example";
  }

  function updateBands() {
    const bands = crafting.bands(quality.value);
    level.replaceChildren(...(bands.length ? bands.map(band => new Option(band.label, String(band.refinement))) :
      [new Option("Select a quality", "")]));
    level.disabled = !bands.length;
  }

  function openPreview(item) {
    previewItem = item;
    showReference = false;
    quality.value = "";
    updateBands();
    document.getElementById("preview-title").textContent = item.name;
    document.getElementById("preview-type").textContent = item.type;
    const image = document.getElementById("preview-icon");
    image.hidden = !item.icon;
    if (item.icon) image.src = "images/equipment/" + item.icon + ".png";
    else image.removeAttribute("src");
    document.getElementById("preview-description").textContent = item.description || "";
    document.getElementById("preview-controls").hidden = !crafting.supports(item);
    referenceButton.hidden = item.name !== "PKM";
    renderPreview();
    preview.showModal();
  }

  referenceButton.addEventListener("click", () => { showReference = !showReference; renderPreview(); });
  quality.addEventListener("change", () => { showReference = false; updateBands(); renderPreview(); });
  level.addEventListener("change", () => { showReference = false; renderPreview(); });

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
        list.append(statRow(label, value));
      }
      row.append(list);
    }
    const button = element("button", "Preview", "preview-button");
    button.type = "button";
    button.setAttribute("aria-label", "Preview " + item.name);
    button.addEventListener("click", () => openPreview(item));
    row.append(button);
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
