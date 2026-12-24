(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const data = window.ashwaterAtlas;
  const error = $("map-error");
  if (!data) {
    error.textContent = "The location data could not be opened. Keep atlas-data.js beside index.html.";
    error.hidden = false;
    $("map").setAttribute("aria-busy", "false");
    return;
  }

  const layers = {
    safe_zone: { label: "Safe zones", color: "#a6deb1", start: true },
    encounter: { label: "Boss and elite areas", color: "#f5a298", start: true },
    animal_spawn: { label: "Animal spawns", color: "#e5aa66" },
    quest_site: { label: "Quest interactions", color: "#e8d591" },
    zone: { label: "Districts", color: "#e7bb55", start: true },
    npc: { label: "NPCs and quest givers", color: "#66d1d2", start: true },
    interactable: { label: "Map interactables", color: "#9bc5ff", start: true },
    stronghold: { label: "Faction strongholds", color: "#dc8ded", start: true },
    claim: { label: "Claim sites", color: "#f7a16d" },
    resource_node: { label: "Harvest and scavenging", color: "#9bd279" },
    loot_spawner: { label: "Loot spawns", color: "#f28a9d" },
    fishing_spawner: { label: "Fishing spawns", color: "#76dae9" },
    other: { label: "Other world objects", color: "#bcbab2" },
  };
  const kindLabels = {
    safe_zone: "Safe zone", sickbay: "Sickbay", quest_site: "Quest interaction",
    boss_arena: "Possible boss arena", named_elite: "Named elite encounter",
    animal_spawn: "Animal spawn area",
    zone: "District", npc: "NPC", interactable: "Map interactable", stronghold: "Faction stronghold",
    claim: "Claim site", resource_node: "Harvest or scavenging", loot_spawner: "Loot",
    fishing_spawner: "Fishing", interactable_spawner: "Interactive object",
    claim_spawner: "Claim site", capture_subclaim: "Capture point",
  };

  const canvas = $("canvas");
  const ctx = canvas.getContext("2d");
  const map = $("map");
  const bounds = data.bounds;
  const routePlanner = window.mountAtlasPlanner({
    points: data.points,
    initial: {
      x: data.safeZone.x, z: data.safeZone.z, label: "Start: Junction",
      px: (data.safeZone.x-bounds.minX)*bounds.width/(bounds.maxX-bounds.minX),
      py: (bounds.maxZ-data.safeZone.z)*bounds.height/(bounds.maxZ-bounds.minZ),
    },
    redraw: requestDraw,
    select: (point) => choose(point, true),
    focus: (points) => {
      const xs=points.map(p=>p.px), ys=points.map(p=>p.py);
      const l=Math.min(...xs), r=Math.max(...xs), t=Math.min(...ys), b=Math.max(...ys);
      centerOn((l+r)/2,(t+b)/2,Math.min(view.w*0.8/Math.max(1,r-l),view.h*0.72/Math.max(1,b-t),view.fit*12));
    },
  });
  const width = bounds.width;
  const height = bounds.height;
  const activeLayers = new Set();
  const layerInputs = new Map();
  const layerCounts = new Map();
  const number = new Intl.NumberFormat("en-US");
  const coordinates = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, useGrouping: false });
  const animalSpawns = window.atlasAnimalSpawns || [];
  const points = [...data.points, ...animalSpawns];
  window.mountAtlasQuestGuide({
    points,
    focusPoint(point) {
      choose(point, true, {questTarget: true});
    }
  });
  const counts = Object.create(null);
  const actions = new Set();
  const qualities = new Set();
  const qualityOrder = ["Poor", "Common", "Good", "Remarkable", "Excellent", "Superior", "Unverified"];
  const recipes = data.recipes || [];
  const pointerPositions = new Map();
  const hitContext = document.createElement("canvas").getContext("2d");
  const mapImages = {};
  const markerImages = new Map();
  const overlayImages = {};
  const view = { x: 0, y: 0, scale: 1, fit: 1, w: 0, h: 0, dpr: 1 };
  const minScale = () => view.fit * 0.8;
  const maxScale = () => Math.max(4, view.fit * 32);
  let paperStyle = "paper";
  let resourceAction = "";
  let animalSpecies = "";
  let resourceQuality = "";
  let visiblePoints = [];
  let selected = null;
  let selectedFromQuest = false;
  let hoveredZone = null;
  let drawnMarkers = [];
  let frame = 0;
  let gesture = null;
  let searchTimer = 0;

  function pointKind(point) {
    if (point.service) return point.service;
    return point.kind === "npc" && point.roles?.includes("quest_giver") ? "Quest giver" : kindLabels[point.kind];
  }

  function spaced(value) {
    return value.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  }

  function qualityLabel(quality) {
    return quality && quality !== "Unverified" ? quality + " Quality" : "Quality unverified";
  }

  function searchable(point) {
    const terms = [point.name, pointKind(point), point.water, point.npcTitle, point.enemy?.type,
      point.quality ? qualityLabel(point.quality) : null, point.serviceTitle,
      ...(point.zones || []), ...(point.dialogs || []), ...(point.quests || []).map((quest) => quest.title)]
      .filter(Boolean);
    return [...terms, ...terms.map(spaced)].join(" ").toLowerCase();
  }

  for (const point of points) {
    counts[point.layer] = (counts[point.layer] || 0) + 1;
    if (point.kind === "resource_node") {
      actions.add(point.name);
      qualities.add(point.quality || "Unverified");
    }
    point.searchName = point.name.toLowerCase();
    point.searchText = searchable(point);
  }

  const outlines = new Path2D();
  const zonePoints = new Map(points.filter((point) => point.kind === "zone").map((point) => [point.zoneId, point]));
  const zones = new Map();
  for (const zone of data.zones) {
    const path = new Path2D();
    const extent = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const outline of zone.paths) {
      for (let i = 0; i + 1 < outline.length; i += 2) {
        const x = (outline[i] - bounds.minX) * width / (bounds.maxX - bounds.minX);
        const y = (bounds.maxZ - outline[i + 1]) * height / (bounds.maxZ - bounds.minZ);
        extent.left = Math.min(extent.left, x);
        extent.top = Math.min(extent.top, y);
        extent.right = Math.max(extent.right, x);
        extent.bottom = Math.max(extent.bottom, y);
        if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
      }
      path.closePath();
    }
    const area = (extent.right - extent.left) * (extent.bottom - extent.top);
    zones.set(zone.id, { ...zone, path, extent, area, point: zonePoints.get(zone.id) });
    outlines.addPath(path);
  }
  const zoneHitOrder = [...zones.values()].filter((zone) => zone.point && zone.paths.length)
    .sort((a, b) => a.area - b.area);
  const previewCard = makeZoneCard($("zone-preview"));
  const selectedZoneCard = makeZoneCard($("selected-zone-card"));

  function loadImage(style, path) {
    const image = new Image();
    mapImages[style] = image;
    image.addEventListener("load", () => {
      if (paperStyle === style) error.hidden = true;
      requestDraw();
    });
    image.addEventListener("error", () => {
      if (paperStyle === style) {
        error.textContent = "The map image could not be opened. Keep the images folder beside index.html.";
        error.hidden = false;
        map.setAttribute("aria-busy", "false");
      }
    });
    image.src = path;
  }
  loadImage("paper", "images/ashwater-paper.png");

  function loadLayerImage(path) {
    const image = new Image();
    image.addEventListener("load", requestDraw);
    image.src = path;
    return image;
  }
  overlayImages.colors = loadLayerImage("images/ashwater-zone-colors.png");
  overlayImages.boundary = loadLayerImage("images/ashwater-starting-boundary.png");
  for (const name of new Set(points.flatMap((point) => point.icons || []))) {
    markerImages.set(name, loadLayerImage("images/markers/" + name + ".png"));
  }

  function ready(image) {
    return image?.complete && image.naturalWidth;
  }

  function drawZoneColors(x, y, scale) {
    const { colors, boundary } = overlayImages;
    if (ready(colors)) ctx.drawImage(colors, x, y, width * scale, height * scale);
    if (ready(boundary)) {
      const zone = data.safeZone;
      const scaleX = width / (bounds.maxX - bounds.minX);
      const scaleY = height / (bounds.maxZ - bounds.minZ);
      const left = (zone.x - zone.width / 2 - bounds.minX) * scaleX;
      const top = (bounds.maxZ - zone.z - zone.height / 2) * scaleY;
      ctx.drawImage(boundary, x + left * scale, y + top * scale,
        zone.width * scaleX * scale, zone.height * scaleY * scale);
    }
  }

  function drawGameIcon(point, x, y, height, enabled) {
    if (enabled && (point.kind === "safe_zone" || point.layer === "encounter")) {
      return drawLandmarkIcon(point, x, y, height);
    }
    const key = enabled && point.icons?.[0];
    const image = key && markerImages.get(key);
    if (!ready(image)) return null;
    if (key.startsWith("Emblem_")) {
      circle(x, y - height / 2, height / 2, "#172324", "#f0e2b9");
      ctx.drawImage(image, x - height / 2, y - height, height, height);
      return { x, y: y - height / 2, radius: height / 2 + 5 };
    }
    // The exported pin sheet leaves a transparent margin around each pin.
    const [sx, sy, sw, sh] = key === "readable" ? [48, 32, 160, 192] : [76, 65, 354, 436];
    const width = height * sw / sh;
    if (key === "readable") {
      circle(x, y - height / 2, height / 2, "#172324", "#dce9e7");
      const inset = height * 0.18;
      ctx.drawImage(image, sx, sy, sw, sh, x - width / 2 + inset / 2,
        y - height + inset, width - inset, height - 2 * inset);
    } else {
      ctx.drawImage(image, sx, sy, sw, sh, x - width / 2, y - height, width, height);
      if (key === "npc") circle(x, y - height * 0.61, 2.4, layers.npc.color, "#172324", 0.8);
    }
    return { x, y: y - height / 2, radius: Math.max(12, height / 2 + 4) };
  }

  function drawLandmarkIcon(point, x, y, height) {
    if (point.layer === "encounter") {
      const middle = y - height / 2;
      const radius = height * 0.43;
      circle(x, middle, radius, "#172324", layers[point.layer].color, point.kind === "boss_arena" ? 2.4 : 1.8);
      ctx.save();
      ctx.translate(x, middle + height * 0.60);
      ctx.scale(height / 40, height / 40);
      ctx.fillStyle = "#fff8ef";
      ctx.beginPath();
      ctx.ellipse(0, -26, 7.5, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-4, -24, 8, 7);
      ctx.fillStyle = "#172324";
      for (const eye of [-3, 3]) {
        ctx.beginPath();
        ctx.arc(eye, -26, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillRect(-0.7, -22.5, 1.4, 2);
      for (const tooth of [-2, 1.5]) ctx.fillRect(tooth, -18.8, 0.8, 2);
      ctx.restore();
      return { x, y: middle, radius: radius + 5 };
    }
    const middle = y - height / 2;
    const accent = layers[point.layer].color;
    const radius = height * 0.43;
    circle(x, middle, radius, "#172324", accent, point.kind === "safe_zone" || point.kind === "boss_arena" ? 2.4 : 1.8);
    ctx.save();
    ctx.translate(x, middle);
    ctx.scale(radius / 13, radius / 13);
    if (point.kind === "safe_zone") {
      ctx.beginPath();
      ctx.moveTo(-7, -6);
      ctx.lineTo(0, -9);
      ctx.lineTo(7, -6);
      ctx.lineTo(6, 3);
      ctx.lineTo(0, 9);
      ctx.lineTo(-6, 3);
      ctx.closePath();
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.strokeStyle = "#172324";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-3, 0);
      ctx.lineTo(-1, 2);
      ctx.lineTo(3, -3);
      ctx.stroke();
    }
    ctx.restore();
    return { x, y: middle, radius: radius + 5 };
  }

  function requestDraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; draw(); });
  }

  function fit() {
    view.scale = view.fit;
    view.x = (view.w - width * view.scale) / 2;
    view.y = (view.h - height * view.scale) / 2;
    requestDraw();
  }

  function constrainAxis(offset, content, viewport) {
    const keepVisible = Math.min(58, viewport / 3, content / 3);
    return Math.max(keepVisible - content, Math.min(viewport - keepVisible, offset));
  }

  function constrain() {
    view.x = constrainAxis(view.x, width * view.scale, view.w);
    view.y = constrainAxis(view.y, height * view.scale, view.h);
  }

  function resize() {
    const { width: w, height: h } = map.getBoundingClientRect();
    if (!w || !h) return;
    hideZonePreview();
    const centerX = (view.w / 2 - view.x) / view.scale;
    const centerY = (view.h / 2 - view.y) / view.scale;
    const wasFit = !view.w || (Math.abs(view.scale - view.fit) < 0.0001 &&
      Math.abs(centerX - width / 2) < 1 && Math.abs(centerY - height / 2) < 1);
    const multiplier = view.scale / view.fit;
    view.w = w;
    view.h = h;
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.fit = Math.min(w / width, h / height) * 0.96;
    canvas.width = Math.round(w * view.dpr);
    canvas.height = Math.round(h * view.dpr);
    if (wasFit) {
      fit();
    } else {
      view.scale = Math.min(maxScale(), Math.max(minScale(), view.fit * multiplier));
      view.x = w / 2 - centerX * view.scale;
      view.y = h / 2 - centerY * view.scale;
      constrain();
      requestDraw();
    }
  }

  function setZoom(scale, x = view.w / 2, y = view.h / 2, targetX = x, targetY = y) {
    const next = Math.min(maxScale(), Math.max(minScale(), scale));
    view.x = targetX - (x - view.x) * next / view.scale;
    view.y = targetY - (y - view.y) * next / view.scale;
    view.scale = next;
    constrain();
    requestDraw();
  }

  function centerOn(px, py, zoom) {
    view.scale = Math.min(maxScale(), Math.max(minScale(), zoom));
    view.x = view.w / 2 - px * view.scale;
    view.y = view.h * 0.46 - py * view.scale;
    constrain();
    requestDraw();
  }

  function circle(x, y, radius, fill, stroke, lineWidth = 1.5) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }

  function draw() {
    if (!view.w || !view.h) return;
    const { x, y, scale, dpr, w, h } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const paper = mapImages.paper;
    if (paper.complete && paper.naturalWidth) ctx.drawImage(paper, x, y, width * scale, height * scale);
    const terrain = mapImages.terrain;
    if (paperStyle === "terrain" && terrain?.complete && terrain.naturalWidth) {
      ctx.drawImage(terrain, x, y, width * scale, height * scale);
    }
    const styleLoaded = paperStyle === "paper" ? paper.complete : paper.complete && terrain?.complete;
    map.setAttribute("aria-busy", String(!styleLoaded && error.hidden));
    if ($("zone-colors").checked) drawZoneColors(x, y, scale);
    if ($("boundaries").checked) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.strokeStyle = paperStyle === "paper" ? "#54604b88" : "#404b3a90";
      ctx.lineWidth = 1.15 / scale;
      ctx.stroke(outlines);
      ctx.restore();
    }
    const highlighted = hoveredZone || zones.get(selected?.zoneId);
    if (highlighted && activeLayers.has("zone")) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.fillStyle = "#fff4b41c";
      ctx.fill(highlighted.path);
      ctx.strokeStyle = "#fbebbb";
      ctx.lineWidth = 2 / scale;
      ctx.stroke(highlighted.path);
      ctx.restore();
    }

    const showGameIcons = $("game-icons").checked;
    const zoomFactor = scale / view.fit;
    const cellSize = zoomFactor < 2.2 ? 42 : zoomFactor < 8 ? 30 : 20;
    const iconHeight = zoomFactor < 2.2 ? 22 : 26;
    const grid = new Map();
    const keyMarkers = [];
    const screenLimit = cellSize + 6;
    for (const point of visiblePoints) {
      if (point === selected) continue;
      const sx = point.px * scale + x;
      const sy = point.py * scale + y;
      if (sx < -screenLimit || sy < -screenLimit || sx > w + screenLimit || sy > h + screenLimit) continue;
      if (point.priority) {
        keyMarkers.push({ x: sx, y: sy, point });
        continue;
      }
      const key = Math.floor(point.px * scale / cellSize) + "," + Math.floor(point.py * scale / cellSize);
      let bin = grid.get(key);
      if (!bin) {
        bin = { points: [], sumX: 0, sumY: 0, layer: point.layer };
        grid.set(key, bin);
      } else if (bin.layer !== point.layer) {
        bin.layer = null;
      }
      bin.points.push(point);
      bin.sumX += sx;
      bin.sumY += sy;
    }

    drawnMarkers = [];
    const labels = [];
    for (const bin of grid.values()) {
      const count = bin.points.length;
      const sx = bin.sumX / count;
      const sy = bin.sumY / count;
      const color = bin.layer ? layers[bin.layer].color : "#e4d7ac";
      if (count > 1) {
        const radius = count >= 100 ? 15 : count >= 10 ? 13 : 11;
        circle(sx, sy, radius, "#172324", color, 2);
        ctx.fillStyle = "#fff4d8";
        ctx.font = "600 10px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(number.format(count), sx, sy + 0.5);
        drawnMarkers.push({ x: sx, y: sy, radius: radius + 4, points: bin.points });
      } else {
        const point = bin.points[0];
        const radius = point.layer === "resource_node" || point.layer === "loot_spawner" ? 3.6 : 5;
        const icon = drawGameIcon(point, sx, sy, iconHeight, showGameIcons);
        if (!icon) circle(sx, sy, radius, color, "#20302b", 1.7);
        if (point.kind === "zone") labels.push({ x: sx, y: sy, point });
        drawnMarkers.push({ ...(icon || { x: sx, y: sy, radius: 11 }), points: bin.points });
      }
    }
    if (scale / view.fit >= 2.3) drawLabels(labels);
    drawKeyMarkers(keyMarkers, iconHeight, showGameIcons);
    const projectRoutePoint = point => ({x: x + point.px * scale, y: y + point.py * scale});
    if (selectedFromQuest) routePlanner.draw(ctx, projectRoutePoint);
    if (selected) {
      const sx = selected.px * scale + x;
      const sy = selected.py * scale + y;
      if (selectedFromQuest) {
        circle(sx, sy, 19, "#172324", "#101617", 7);
        circle(sx, sy, 19, "#172324", "#ffdf74", 3);
      } else {
        circle(sx, sy, 8, "#172324", "#fff3c9", 2);
      }
      const icon = drawGameIcon(selected, sx, sy, 30 + (selected.priority || 0) * 5, showGameIcons);
      if (!icon) circle(sx, sy, selectedFromQuest ? 6 : 4, selectedFromQuest ? "#ffdf74" : layers[selected.layer].color, "#172324");
      drawnMarkers.push({ ...(icon || { x: sx, y: sy, radius: selectedFromQuest ? 22 : 14 }), points: [selected], priority: 4 });
      if (icon) drawnMarkers.push({ x: sx, y: sy, radius: 9, points: [selected], priority: 4 });
      if (selectedFromQuest) {
        ctx.save();
        ctx.font = "700 12px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.lineWidth = 4;
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#101617";
        ctx.fillStyle = "#ffdf74";
        ctx.strokeText("Quest target", sx, sy + 25);
        ctx.fillText("Quest target", sx, sy + 25);
        ctx.restore();
      }
    }
    if (!selectedFromQuest) routePlanner.draw(ctx, projectRoutePoint);
    $("zoom-display").textContent = Math.round(scale / view.fit * 100) + "%";
  }

  function drawKeyMarkers(markers, iconHeight, showGameIcons) {
    const groups = [];
    markers.sort((a, b) => b.point.priority - a.point.priority);
    for (const mark of markers) {
      const close = groups.find((group) => Math.hypot(group.x - mark.x, group.y - mark.y) < 23);
      if (close) close.points.push(mark.point);
      else groups.push({ ...mark, points: [mark.point] });
    }
    for (const group of groups.reverse()) {
      const { x, y, point, points } = group;
      const height = iconHeight + point.priority * 6;
      const icon = drawGameIcon(point, x, y, height, showGameIcons);
      const color = layers[point.layer].color;
      const hit = icon || { x, y, radius: 8 + point.priority * 2 };
      if (!icon) circle(x, y, hit.radius - 3, color, "#20302b", 2);
      if (points.length > 1) {
        const badgeX = hit.x + height * 0.36;
        const badgeY = hit.y - height * 0.26;
        const radius = points.length > 9 ? 10 : 8;
        circle(badgeX, badgeY, radius, "#172324", "#f0e2b9");
        ctx.font = "650 10px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#fff4d8";
        ctx.fillText(String(points.length), badgeX, badgeY + 0.5);
        drawnMarkers.push({ x: badgeX, y: badgeY, radius: radius + 3, points, priority: point.priority });
      }
      drawnMarkers.push({ ...hit, points, priority: point.priority });
      if (icon) drawnMarkers.push({ x, y, radius: 9, points, priority: point.priority });
    }
  }

  function drawLabels(labels) {
    ctx.font = "650 13px Segoe UI, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "#20302b";
    ctx.fillStyle = "#fbf1d7";
    const placed = [];
    for (const label of labels) {
      const x = label.x + 8;
      const y = label.y - 9;
      const right = x + ctx.measureText(label.point.name).width;
      if (placed.some((rect) => rect.x < right + 4 && rect.right > x - 4 && Math.abs(rect.y - y) < 16)) continue;
      ctx.strokeText(label.point.name, x, y);
      ctx.fillText(label.point.name, x, y);
      placed.push({ x, y, right });
    }
  }

  function syncLayers() {
    visiblePoints = points.filter((point) => activeLayers.has(point.layer) &&
      (point.layer !== "animal_spawn" || !animalSpecies || point.species.includes(animalSpecies)) &&
      (point.layer !== "resource_node" ||
        ((!resourceAction || point.name === resourceAction) &&
         (!resourceQuality || (point.quality || "Unverified") === resourceQuality))));
    $("resource-control").hidden = !activeLayers.has("resource_node");
    $("animal-control").hidden = !activeLayers.has("animal_spawn");
    const animalCount = animalSpecies ? animalSpawns.filter(point => point.species.includes(animalSpecies)).length : animalSpawns.length;
    layerCounts.get("animal_spawn").textContent = number.format(animalCount);
    const resourceCount = activeLayers.has("resource_node") ?
      visiblePoints.reduce((count, point) => count + (point.kind === "resource_node" ? 1 : 0), 0) : counts.resource_node;
    layerCounts.get("resource_node").textContent = number.format(resourceCount || 0);
    if (!activeLayers.has("zone")) hideZonePreview();
    if (selected && !visiblePoints.includes(selected)) clearSelection();
    requestDraw();
  }

  for (const [layer, style] of Object.entries(layers)) {
    const row = document.createElement("label");
    row.className = "layer-row";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = Boolean(style.start);
    if (style.start) activeLayers.add(layer);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) activeLayers.add(layer); else activeLayers.delete(layer);
      syncLayers();
    });
    const name = document.createElement("span");
    name.textContent = style.label;
    const count = document.createElement("span");
    count.className = "layer-count";
    count.textContent = number.format(counts[layer] || 0);
    row.append(checkbox, dot(layer), name, count);
    $("layers").append(row);
    layerInputs.set(layer, checkbox);
    layerCounts.set(layer, count);
  }

  function dot(layer) {
    const mark = document.createElement("span");
    mark.className = "dot";
    mark.setAttribute("aria-hidden", "true");
    mark.style.setProperty("--color", layers[layer].color);
    return mark;
  }

  for (const name of [...actions].sort((a, b) => a.localeCompare(b))) {
    $("resource-type").add(new Option(name, name));
  }
  for (const species of [...new Set(animalSpawns.flatMap(point => point.species))].sort()) {
    $("animal-species").add(new Option(species, species));
  }
  $("animal-species").addEventListener("change", (event) => {
    animalSpecies = event.target.value;
    syncLayers();
  });
  $("resource-type").addEventListener("change", (event) => {
    resourceAction = event.target.value;
    syncLayers();
  });
  for (const quality of qualityOrder) {
    if (qualities.has(quality)) $("resource-quality").add(new Option(qualityLabel(quality), quality));
  }
  $("resource-quality").addEventListener("change", (event) => {
    resourceQuality = event.target.value;
    syncLayers();
  });
  $("reset-layers").addEventListener("click", () => {
    activeLayers.clear();
    for (const [key, input] of layerInputs) {
      input.checked = Boolean(layers[key].start);
      if (input.checked) activeLayers.add(key);
    }
    resourceAction = $("resource-type").value = "";
    animalSpecies = $("animal-species").value = "";
    resourceQuality = $("resource-quality").value = "";
    $("boundaries").checked = false;
    $("zone-colors").checked = true;
    $("game-icons").checked = true;
    syncLayers();
  });
  $("boundaries").addEventListener("change", requestDraw);
  $("zone-colors").addEventListener("change", requestDraw);
  $("game-icons").addEventListener("change", requestDraw);

  function makeZoneCard(container) {
    const template = $("zone-card-template");
    container.append(template.content.cloneNode(true));
    return {
      container,
      canvas: container.querySelector(".zone-silhouette"),
      name: container.querySelector(".zone-card-name"),
      type: container.querySelector(".zone-card-type"),
      typeLabel: container.querySelector(".zone-type-label"),
      difficulty: container.querySelector(".zone-difficulty"),
    };
  }

  function renderZoneCard(card, zone) {
    card.name.textContent = zone.name;
    card.typeLabel.textContent = zone.areaType || (zone.builtUp ? "Town" : "Open area");
    card.type.classList.toggle("open-area", card.typeLabel.textContent !== "Town");
    card.difficulty.replaceChildren();
    card.difficulty.hidden = !zone.rings.length;
    for (const [index, level] of zone.rings.entries()) {
      const group = document.createElement("span");
      group.className = "zone-difficulty-group";
      const icon = document.createElement("img");
      icon.src = "images/difficulty/" + level + ".png";
      icon.alt = "Difficulty level " + level;
      group.append(icon);
      if (index < zone.rings.length - 1) {
        const comma = document.createElement("span");
        comma.textContent = ",";
        comma.setAttribute("aria-hidden", "true");
        group.append(comma);
      }
      card.difficulty.append(group);
    }

    const { canvas } = card;
    const graphic = canvas.getContext("2d");
    graphic.clearRect(0, 0, canvas.width, canvas.height);
    if (!zone.paths.length) return;
    const box = zone.extent;
    const size = Math.min(canvas.width, canvas.height) - 18;
    const scale = size / Math.max(box.right - box.left, box.bottom - box.top);
    graphic.save();
    graphic.translate(canvas.width / 2, canvas.height / 2);
    graphic.scale(scale, scale);
    graphic.translate(-(box.left + box.right) / 2, -(box.top + box.bottom) / 2);
    graphic.fillStyle = zone.color;
    graphic.fill(zone.path);
    graphic.strokeStyle = "#ecf2df";
    graphic.lineWidth = 2.5 / scale;
    graphic.stroke(zone.path);
    graphic.restore();
  }

  function zoneAt(position) {
    if (!activeLayers.has("zone")) return null;
    const x = (position.x - view.x) / view.scale;
    const y = (position.y - view.y) / view.scale;
    for (const zone of zoneHitOrder) {
      const box = zone.extent;
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom &&
          hitContext.isPointInPath(zone.path, x, y)) return zone;
    }
    return null;
  }

  function hideZonePreview() {
    if (!hoveredZone) return;
    hoveredZone = null;
    previewCard.container.hidden = true;
    requestDraw();
  }

  function showZonePreview(zone, position) {
    if (!zone || selected?.zoneId === zone.id) {
      hideZonePreview();
      return;
    }
    if (hoveredZone !== zone) {
      hoveredZone = zone;
      renderZoneCard(previewCard, zone);
      previewCard.container.hidden = false;
      requestDraw();
    }
    const tip = previewCard.container;
    const margin = 10;
    const space = 16;
    const right = position.x + space + tip.offsetWidth;
    const below = position.y + space + tip.offsetHeight;
    const left = right <= view.w - margin ? position.x + space : position.x - space - tip.offsetWidth;
    const top = below <= view.h - margin ? position.y + space : position.y - space - tip.offsetHeight;
    tip.style.left = Math.max(margin, Math.min(view.w - tip.offsetWidth - margin, left)) + "px";
    tip.style.top = Math.max(margin, Math.min(view.h - tip.offsetHeight - margin, top)) + "px";
  }

  function choose(point, center = false, {questTarget = false} = {}) {
    hideZonePreview();
    if (center) {
      activeLayers.add(point.layer);
      layerInputs.get(point.layer).checked = true;
      if (point.layer === "animal_spawn" && animalSpecies && !point.species.includes(animalSpecies)) {
        animalSpecies = $("animal-species").value = "";
      }
      if (point.layer === "resource_node" && resourceAction && resourceAction !== point.name) {
        resourceAction = $("resource-type").value = "";
      }
      if (point.layer === "resource_node" && resourceQuality && resourceQuality !== (point.quality || "Unverified")) {
        resourceQuality = $("resource-quality").value = "";
      }
      syncLayers();
      if (matchMedia("(max-width: 740px)").matches) map.scrollIntoView({ block: "nearest" });
      centerOn(point.px, point.py, Math.max(view.fit * 6, view.scale));
    }
    selected = point;
    selectedFromQuest = questTarget;
    const zone = zones.get(point.zoneId);
    selectedZoneCard.container.hidden = !zone;
    if (zone) renderZoneCard(selectedZoneCard, zone);
    $("point-kind").hidden = Boolean(zone);
    $("point-name").hidden = Boolean(zone);
    $("point-details").hidden = Boolean(zone);
    $("point-kind").textContent = pointKind(point);
    $("point-name").textContent = point.name;
    const altitude = point.elevation == null ? "" : " · Y " + coordinates.format(point.elevation);
    $("point-coordinates").textContent = "X " + coordinates.format(point.x) + " · Z " + coordinates.format(point.z) + altitude;
    $("point-quality").hidden = point.kind !== "resource_node";
    $("point-quality").textContent = qualityLabel(point.quality);
    const description = describePoint(point);
    $("point-details").hidden = Boolean(zone) || !description;
    const material = point.kind === "resource_node" ? point.name.match(/^(?:Harvest(?: Wild)?|Collect|Gather) (.+)$/i)?.[1]?.toLowerCase() : null;
    const uses = material ? recipes.filter(([, ingredients]) => ingredients.some(i => i.toLowerCase() === material)) : [];
    $("point-details").textContent = uses.length ?
      description + " Used in " + uses.map(([name]) => name).slice(0, 4).join(", ") + "." : description;
    const area = [point.water ? spaced(point.water) : null, ...(point.zones || [])].filter(Boolean).join(", ");
    $("point-area").hidden = Boolean(zone) || !area;
    $("point-area").textContent = area ? "Area: " + area : "";
    updateEnemyStats(point.enemy);
    updateQuestList(point.quests);
    $("selection").hidden = false;
    requestDraw();
  }

  function describePoint(point) {
    if (point.kind === "npc") {
      if (point.npcTitle || point.serviceTitle) return point.npcTitle || point.serviceTitle;
      return point.roles?.includes("quest_giver") ? "Speak with this character about quests." : "";
    }
    if (point.kind === "named_elite") return point.enemy?.type ? "Elite " + point.enemy.type : "Named elite enemy";
    if (point.kind === "animal_spawn") {
      const levels = point.difficultyLevels.join(", ");
      return "Possible spawn or patrol area · Difficulty " + levels + (point.elite ? " · Elite animals possible" : "");
    }
    if (point.encounterNote) return point.encounterNote;
    if (point.kind === "interactable") {
      const actions = {
        Recycler: "Break down unwanted gear and items.", Mailbox: "Send and collect mail.",
        Guild: "Manage guild membership and services.", Ranking: "Check player rankings.",
        Readable: "Read a note, sign, or other document.", FactionQuestBoard: "Check the board for faction assignments. Offers can vary.",
        MapJunction: "An information point in Junction.",
      };
      return (point.dialogs || []).map((dialog) => actions[dialog]).filter(Boolean).join(" ");
    }
    const descriptions = {
      safe_zone: "Protected area for new players.", stronghold: "Faction headquarters with a sickbay.",
      claim: "A place to claim territory.", claim_spawner: "A location for claiming territory.",
      capture_subclaim: "A point within a contested area.", resource_node: "Gather or salvage materials here.",
      loot_spawner: "Search here for loot.", fishing_spawner: "Cast your line here.",
      sickbay: "A recovery and respawn point.", quest_site: "Interact here when a quest directs you to this spot.",
      interactable_spawner: "An object you can interact with.",
    };
    return descriptions[point.kind] || "";
  }

  function updateEnemyStats(enemy) {
    const list = $("enemy-stats");
    list.replaceChildren();
    list.hidden = !enemy;
    if (!enemy) return;
    const entries = [
      ["Difficulty level", enemy.difficulty],
      ["Base health", enemy.health == null ? null : number.format(enemy.health)],
      ["Base XP", enemy.xp == null ? null : number.format(enemy.xp)],
      ["Setting", enemy.setting],
      ["Encounter time", enemy.schedule],
    ];
    for (const [label, value] of entries) {
      if (value == null) continue;
      const row = document.createElement("div");
      const term = document.createElement("dt");
      term.textContent = label;
      const definition = document.createElement("dd");
      definition.textContent = value;
      row.append(term, definition);
      list.append(row);
    }
  }

  function updateQuestList(quests = []) {
    const panel = $("point-quests");
    const list = $("point-quest-list");
    panel.hidden = !quests.length;
    panel.open = false;
    list.replaceChildren();
    $("point-quest-title").textContent = quests.length === 1 ? "1 quest" : number.format(quests.length) + " quests";
    for (const quest of quests) {
      const entry = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = quest.title;
      const meta = document.createElement("span");
      meta.className = "point-quest-meta";
      meta.textContent = quest.role + (quest.difficulty == null ? "" : " · Difficulty level " + quest.difficulty);
      entry.append(title, meta);
      if (quest.hint) {
        const hint = document.createElement("span");
        hint.className = "point-quest-hint";
        hint.textContent = quest.hint;
        entry.append(hint);
      }
      list.append(entry);
    }
  }

  function clearSelection() {
    selected = null;
    selectedFromQuest = false;
    $("selection").hidden = true;
    requestDraw();
  }
  $("close-selection").addEventListener("click", clearSelection);

  function showResults(matches, label) {
    $("results-panel").hidden = false;
    const maxResults = 80;
    $("results-label").textContent = label + (matches.length > maxResults ? " · first 80" : "");
    const list = $("results-list");
    list.replaceChildren();
    list.scrollTop = 0;
    for (const point of matches.slice(0, maxResults)) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.className = "result-item";
      button.type = "button";
      const text = document.createElement("span");
      text.textContent = point.name;
      const details = document.createElement("small");
      const query = $("search").value.trim().toLowerCase();
      const questMatch = query.length > 2 ? point.quests?.find((quest) => quest.title.toLowerCase().includes(query)) : null;
      details.textContent = [questMatch ? "Quest: " + questMatch.title : pointKind(point), point.quality ? qualityLabel(point.quality) : null,
        point.zones?.[0] || (point.water ? spaced(point.water) : null),
        coordinates.format(point.x) + ", " + coordinates.format(point.z)].filter(Boolean).join(" · ");
      text.append(details);
      button.append(dot(point.layer), text);
      button.addEventListener("click", () => choose(point, true));
      li.append(button);
      list.append(li);
    }
  }

  function runSearch() {
    const query = $("search").value.trim().toLowerCase();
    if (!query) {
      $("results-panel").hidden = true;
      return;
    }
    const words = query.split(/\s+/);
    const exact = [], prefix = [], other = [];
    for (const point of points) {
      if (!words.every((word) => point.searchText.includes(word))) continue;
      if (point.searchName === query) exact.push(point);
      else if (point.searchName.startsWith(query)) prefix.push(point);
      else other.push(point);
    }
    const count = exact.length + prefix.length + other.length;
    showResults([...exact, ...prefix, ...other], count ? number.format(count) + (count === 1 ? " match" : " matches") : "No matching locations");
  }
  $("search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 100);
  });
  $("search").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      clearTimeout(searchTimer);
      runSearch();
      $("results-list").querySelector("button")?.focus();
    }
  });
  $("clear-results").addEventListener("click", () => {
    clearTimeout(searchTimer);
    $("search").value = "";
    $("results-panel").hidden = true;
    $("search").focus();
  });

  function localPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function markerAt(x, y) {
    let closest = null;
    let nearestDistance = Infinity;
    for (let i = drawnMarkers.length - 1; i >= 0; i--) {
      const marker = drawnMarkers[i];
      const distance = Math.hypot(x - marker.x, y - marker.y);
      const priority = marker.priority || 0;
      const closestPriority = closest?.priority || 0;
      if (distance <= marker.radius &&
          (priority > closestPriority || (priority === closestPriority && distance < nearestDistance))) {
        closest = marker;
        nearestDistance = distance;
      }
    }
    return closest;
  }

  function mapClick(position) {
    const px=(position.x-view.x)/view.scale, py=(position.y-view.y)/view.scale;
    if (px>=0 && px<=width && py>=0 && py<=height && routePlanner.pick({
      px, py, x: bounds.minX+px*(bounds.maxX-bounds.minX)/width,
      z: bounds.maxZ-py*(bounds.maxZ-bounds.minZ)/height,
    })) return;
    const marker = markerAt(position.x, position.y);
    if (!marker) {
      const zone = zoneAt(position);
      if (zone) choose(zone.point); else clearSelection();
      return;
    }
    if (marker.points.length === 1) {
      choose(marker.points[0]);
      return;
    }
    if (view.scale < maxScale() * 0.99) {
      centerOn((marker.x - view.x) / view.scale, (marker.y - view.y) / view.scale, view.scale * 2.25);
    } else {
      showResults(marker.points, number.format(marker.points.length) + " locations in cluster");
      if (matchMedia("(max-width: 740px)").matches) $("results-panel").scrollIntoView({ block: "nearest" });
    }
  }

  function readCoordinates(position) {
    const u = (position.x - view.x) / (width * view.scale);
    const v = (position.y - view.y) / (height * view.scale);
    $("map-coordinate").textContent = u >= 0 && u <= 1 && v >= 0 && v <= 1 ?
      "X " + Math.round(bounds.minX + u * (bounds.maxX - bounds.minX)) +
      " · Z " + Math.round(bounds.maxZ - v * (bounds.maxZ - bounds.minZ)) : "X — · Z —";
  }

  function midpoint(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || pointerPositions.size >= 2) return;
    hideZonePreview();
    const position = localPoint(event);
    pointerPositions.set(event.pointerId, position);
    canvas.setPointerCapture(event.pointerId);
    if (pointerPositions.size === 1) gesture = { start: position, moved: false };
    else gesture.moved = true;
  });
  canvas.addEventListener("pointermove", (event) => {
    const position = localPoint(event);
    readCoordinates(position);
    const previous = pointerPositions.get(event.pointerId);
    if (!previous) {
      const marker = markerAt(position.x, position.y);
      const point = marker?.points.length === 1 ? marker.points[0] : null;
      const zone = marker ? zones.get(point?.zoneId) : zoneAt(position);
      canvas.classList.toggle("over-marker", Boolean(marker || zone));
      if (event.pointerType !== "touch") showZonePreview(zone, position);
      return;
    }
    const oldPositions = [...pointerPositions.values()];
    pointerPositions.set(event.pointerId, position);
    if (pointerPositions.size === 2) {
      const [oldA, oldB] = oldPositions;
      const [newA, newB] = pointerPositions.values();
      const previousDistance = Math.hypot(oldA.x - oldB.x, oldA.y - oldB.y);
      const distance = Math.hypot(newA.x - newB.x, newA.y - newB.y);
      if (previousDistance > 0) {
        const oldCenter = midpoint(oldA, oldB);
        const newCenter = midpoint(newA, newB);
        setZoom(view.scale * distance / previousDistance, oldCenter.x, oldCenter.y, newCenter.x, newCenter.y);
      }
    } else {
      if (Math.hypot(position.x - gesture.start.x, position.y - gesture.start.y) > 4) gesture.moved = true;
      if (gesture.moved) {
        canvas.classList.add("dragging");
        view.x += position.x - previous.x;
        view.y += position.y - previous.y;
        constrain();
        requestDraw();
      }
    }
  });

  function endPointer(event, cancelled) {
    if (!pointerPositions.delete(event.pointerId)) return;
    if (pointerPositions.size) return;
    canvas.classList.remove("dragging");
    if (!cancelled && gesture && !gesture.moved) mapClick(localPoint(event));
    gesture = null;
  }
  canvas.addEventListener("pointerup", (event) => endPointer(event, false));
  canvas.addEventListener("pointercancel", (event) => endPointer(event, true));
  canvas.addEventListener("lostpointercapture", (event) => endPointer(event, true));
  canvas.addEventListener("pointerleave", () => {
    $("map-coordinate").textContent = "X — · Z —";
    hideZonePreview();
  });
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    hideZonePreview();
    const where = localPoint(event);
    const adjusted = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? view.h : 1);
    setZoom(view.scale * Math.exp(-Math.max(-180, Math.min(180, adjusted)) * 0.004), where.x, where.y);
    readCoordinates(where);
  }, { passive: false });

  $("zoom-in").addEventListener("click", () => setZoom(view.scale * 1.55));
  $("zoom-out").addEventListener("click", () => setZoom(view.scale / 1.55));
  $("reset").addEventListener("click", fit);
  canvas.addEventListener("keydown", (event) => {
    const pan = { ArrowLeft: [44, 0], ArrowRight: [-44, 0], ArrowUp: [0, 44], ArrowDown: [0, -44] };
    if (pan[event.key]) {
      view.x += pan[event.key][0];
      view.y += pan[event.key][1];
      constrain();
      requestDraw();
    } else if (event.key === "+" || event.key === "=") setZoom(view.scale * 1.55);
    else if (event.key === "-") setZoom(view.scale / 1.55);
    else if (event.key === "Home") fit();
    else if (event.key === "Escape") clearSelection();
    else return;
    event.preventDefault();
  });

  for (const button of document.querySelectorAll("[data-map]")) {
    button.addEventListener("click", () => {
      paperStyle = button.dataset.map;
      error.hidden = true;
      if (!mapImages.terrain && paperStyle === "terrain") loadImage("terrain", "images/ashwater-terrain.png");
      for (const option of document.querySelectorAll("[data-map]")) {
        option.setAttribute("aria-pressed", String(option === button));
      }
      requestDraw();
    });
  }

  syncLayers();
  new ResizeObserver(resize).observe(map);
})();
