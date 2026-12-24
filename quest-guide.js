(() => {
  window.mountAtlasQuestGuide = function ({points, focusPoint}) {
    const $ = id => document.getElementById(id);
    const mapButton = $("show-map-controls");
    const questButton = $("show-quest-guide");
    const guide = $("quest-guide");
    const search = $("quest-search");
    const mapped = $("quest-mapped");
    const results = $("quest-guide-results");
    const status = $("quest-results-status");
    const byId = new Map(points.map(point => [point.id, point]));
    const normalize = value => value.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");
    const entries = window.atlasQuestGuide.map(quest => ({
      quest,
      locations: quest.locations.filter(location => byId.has(location.id)),
      searchText: normalize([quest.title, ...(quest.objectives || []), quest.briefing || "",
        ...(quest.walkthrough?.steps || []).map(step => step.text), quest.walkthrough?.clue || "",
        ...quest.locations.map(location => location.label)].join(" "))
    }));

    function element(tag, value) {
      const el = document.createElement(tag);
      if (value) el.textContent = value;
      return el;
    }

    function card({quest, locations}) {
      const details = element("details");
      details.className = "quest-guide-card";
      details.append(element("summary", quest.title));
      const body = element("div");
      if (quest.difficulty > 0) body.append(element("p", "Difficulty level " + quest.difficulty));
      if (quest.objectives?.length) {
        body.append(element("h3", "Objectives"));
        const objectives = element("ul");
        for (const objective of quest.objectives) objectives.append(element("li", objective));
        body.append(objectives);
      } else if (quest.briefing) {
        body.append(element("h3", "Quest briefing"), element("p", quest.briefing));
      } else {
        body.append(element("p", "Objective details unavailable."));
      }
      if (quest.walkthrough) {
        body.append(element("h3", "Walkthrough"));
        const steps = element("ol");
        steps.className = "quest-walkthrough";
        for (const step of quest.walkthrough.steps) {
          const row = element("li", step.text);
          if (byId.has(step.id)) {
            const button = element("button", step.label || "Show on map");
            button.type = "button";
            button.addEventListener("click", () => focusPoint(byId.get(step.id)));
            row.append(button);
          }
          steps.append(row);
        }
        body.append(steps);
        if (quest.walkthrough.clue) body.append(element("p", quest.walkthrough.clue));
      }
      if (locations.length) {
        body.append(element("h3", "Map locations"));
        const list = element("div");
        list.className = "quest-guide-locations";
        for (const location of locations) {
          const button = element("button");
          button.type = "button";
          button.append(element("small", location.role), element("span", location.label));
          button.addEventListener("click", () => focusPoint(byId.get(location.id)));
          list.append(button);
        }
        body.append(list);
      } else {
        body.append(element("p", "No mapped locations for this quest."));
      }
      details.append(body);
      return details;
    }

    function render() {
      const words = normalize(search.value).trim().split(/\s+/).filter(Boolean);
      const matches = entries.filter(entry => (!mapped.checked || entry.locations.length) &&
        words.every(word => entry.searchText.includes(word)));
      results.replaceChildren(...matches.map(card));
      status.textContent = matches.length ? matches.length + (matches.length === 1 ? " quest" : " quests") : "No matching quests.";
    }

    function showQuests(open) {
      guide.hidden = !open;
      $("map-controls").hidden = open;
      mapButton.setAttribute("aria-pressed", String(!open));
      questButton.setAttribute("aria-pressed", String(open));
      if (open) {
        if (!status.textContent) render();
        search.focus({preventScroll: true});
      }
    }

    mapButton.addEventListener("click", () => showQuests(false));
    questButton.addEventListener("click", () => showQuests(true));
    search.addEventListener("input", render);
    mapped.addEventListener("change", render);
  };
})();
