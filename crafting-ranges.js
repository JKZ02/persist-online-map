(() => {
  const qualities = ["Poor", "Common", "Good", "Remarkable", "Excellent", "Superior"];
  const qualitySteps = [1, 1.4, 1.5, 1.5, 1.5, 1.5];
  const unsupportedTypes = new Set(["Improvised firearm"]);

  function supports(item) {
    return item.stats?.["Magazine capacity"] > 0 && !unsupportedTypes.has(item.type);
  }

  function bands(quality) {
    const index = qualities.indexOf(quality);
    if (index < 0) return [];
    return Array.from({length: 4}, (_, refinement) => {
      if (index === 0) return {refinement, label: "Refinement " + refinement + " · No level requirement"};
      const low = (index - 1) * 20 + refinement * 5 + 1;
      return {refinement, label: "Required character levels " + low + "–" + (low + 4)};
    });
  }

  function calculate(item, quality, refinement) {
    const index = qualities.indexOf(quality);
    if (!supports(item) || index < 0 || !Number.isInteger(refinement) || refinement < 0 || refinement > 3) return null;
    const base = item.stats;
    const qualityScale = qualitySteps.slice(0, index + 1).reduce((scale, step) => scale * step, 1);
    const spread = index === 0 ? 0.1 : 0.2;
    const high = (refinement + 1) / 4;
    // The lower endpoint excludes the previous refinement band's boundary.
    const low = refinement / 4 + (refinement ? high * 0.000001 : 0);
    const damage = [low, high].map(roll => base["Base damage"] * qualityScale * (1 - spread + 2 * spread * roll));
    const secondary = label => {
      const value = Number.parseFloat(base[label]);
      return [0, 1].map(roll => value * (25 + 15 * index + 75 * roll) / 100);
    };
    const interval = base["Attack interval (s)"];
    return {
      damage,
      dps: damage.map(value => value / interval),
      attacksPerSecond: 1 / interval,
      criticalChance: secondary("Critical chance"),
      criticalDamage: secondary("Critical damage bonus"),
      headshotDamage: secondary("Headshot damage bonus"),
      durability: index <= 1 ? [4500, 7500] : [2500, 7500]
    };
  }

  window.atlasCraftingRanges = {qualities, supports, bands, calculate};
})();
