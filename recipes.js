(() => {
  const {recipes, icons} = window.atlasRecipes;
  const search = document.getElementById("recipe-search");
  const status = document.getElementById("recipe-status");
  const results = document.getElementById("recipe-results");
  const normalize = text => text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");

  function itemImage(name) {
    const image = document.createElement("img");
    image.src = "images/items/" + icons[name] + ".png";
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    return image;
  }

  function recipeCard(name, ingredients) {
    const card = document.createElement("li");
    card.className = "recipe-card";
    const title = document.createElement("div");
    title.className = "recipe-title";
    const heading = document.createElement("h3");
    heading.textContent = name;
    title.append(itemImage(name), heading);
    const list = document.createElement("ul");
    list.className = "ingredients";
    list.setAttribute("aria-label", "Ingredients");
    for (const ingredient of ingredients) {
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ingredient-button";
      button.title = "Search for " + ingredient;
      button.append(itemImage(ingredient), ingredient);
      button.addEventListener("click", () => {
        search.value = ingredient;
        search.focus();
        render();
      });
      row.append(button);
      list.append(row);
    }
    card.append(title, list);
    return card;
  }

  const entries = recipes.map(([name, ingredients]) => ({
    fields: [name, ...ingredients].map(normalize),
    card: recipeCard(name, ingredients)
  }));

  function render() {
    const terms = normalize(search.value).trim().split(/\s+/).filter(Boolean);
    const matches = entries.filter(({fields}) => terms.every(term => fields.some(field => field.includes(term))));
    results.replaceChildren(...matches.map(({card}) => card));
    status.textContent = matches.length === 0 ? "No recipes match your search." :
      matches.length + (matches.length === 1 ? " recipe" : " recipes");
  }

  search.addEventListener("input", render);
  render();
})();
