(() => {
  const quality = ["Poor", "Common", "Good", "Remarkable", "Excellent", "Superior"];
  const {resources, yields} = window.atlasResourceYields;
  const nodeKey = name => "node:" + name;
  const goalLabel = key => key.startsWith("node:") ? key.slice(5) : key;
  const goalsFor = point => [...(yields[point.id] ?? []), nodeKey(point.name)];
  const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
  const length = (start,route,loop) => {
    let total=0, previous=start;
    for (const p of route) { total+=distance(previous,p); previous=p; }
    return total+(loop?distance(previous,start):0);
  };
  function improve(start, route, loop) {
    for (let pass=0; pass<10; pass++) {
      let changed=false;
      for (let i=0;i<route.length-1;i++) for (let j=i+1;j<route.length;j++) {
        const a=i?route[i-1]:start, b=route[i], c=route[j], d=route[j+1]||(loop?start:null);
        const delta=distance(a,c)-distance(a,b)+(d?distance(b,d)-distance(c,d):0);
        if (delta < -0.01) {
          route.splice(i,j-i+1,...route.slice(i,j+1).reverse());
          changed=true;
        }
      }
      if (!changed) break;
    }
    return route;
  }
  function solve(start, pools, goals, loop) {
    const quotas=new Map();
    for (const [type,n] of goals) {
      const available=pools.get(type)?.length||0;
      quotas.set(type,Math.min(n,available));
    }
    const viable=[...quotas].filter(([,n])=>n>0);
    let best=[], bestDistance=Infinity, bestUnfilled=Infinity, missing=new Map(goals);
    for (const first of [null,...viable.map(([type])=>type)]) {
      const remaining=new Map(viable), used=new Set(), route=[];
      let spot=start;
      while (remaining.size) {
        let next=null, score=Infinity;
        for (const type of remaining.keys()) {
          if (!route.length && first && first!==type) continue;
          for (const p of pools.get(type)) {
            if (used.has(p.id)) continue;
            const matches=goalsFor(p).filter(resource=>remaining.has(resource));
            const cost=(distance(spot,p)-(loop?0.12*distance(spot,start)-0.12*distance(p,start):0))/matches.length;
            if (cost<score) { score=cost; next={p,matches}; }
          }
        }
        if (!next) break;
        route.push(next.p); used.add(next.p.id); spot=next.p;
        for (const type of next.matches) {
          const count=remaining.get(type);
          if (count===1) remaining.delete(type); else remaining.set(type,count-1);
        }
      }
      improve(start,route,loop);
      const total=length(start,route,loop);
      const shortfall=new Map();
      for (const [type,n] of goals) {
        const unfilled=n-quotas.get(type)+(remaining.get(type)||0);
        if (unfilled) shortfall.set(type,unfilled);
      }
      const unfilled=[...shortfall.values()].reduce((sum,n)=>sum+n,0);
      if (unfilled<bestUnfilled || (unfilled===bestUnfilled && total<bestDistance)) {
        bestUnfilled=unfilled; bestDistance=total; best=route; missing=shortfall;
      }
    }
    return {stops:best,distance:bestDistance,missing};
  }
  window.mountAtlasPlanner = function ({points,initial,redraw,focus,select}) {
    const $=id=>document.getElementById(id);
    const all=new Map(resources.map(resource=>[resource,[]]));
    const nodeNames=new Set();
    for (const p of points) {
      if (p.kind!=="resource_node") continue;
      nodeNames.add(p.name);
      for (const type of goalsFor(p)) {
        if (!all.has(type)) all.set(type,[]);
        all.get(type).push(p);
      }
    }
    const nodes=[...nodeNames].sort((a,b)=>a.localeCompare(b)).map(nodeKey);
    const groups=[["Materials",resources],["Nodes",nodes]];
    const names=[...resources,...nodes];
    for (const [i,label] of quality.entries()) {
      $("route-min").add(new Option(label+" Quality",i));
      $("route-max").add(new Option(label+" Quality",i));
    }
    $("route-max").value="5";
    function addGoal(type) {
      const row=document.createElement("div"); row.className="route-goal";
      const name=document.createElement("select"); name.setAttribute("aria-label","Material or node");
      for (const [label,keys] of groups) {
        const group=document.createElement("optgroup");
        group.label=label;
        for (const key of keys) group.append(new Option(goalLabel(key),key));
        name.append(group);
      }
      if (type) name.value=type;
      const count=document.createElement("input"); count.type="number"; count.min="1"; count.max="60"; count.value="5"; count.setAttribute("aria-label","Stop count");
      const remove=document.createElement("button"); remove.type="button"; remove.textContent="×"; remove.setAttribute("aria-label","Remove resource");
      remove.onclick=()=>row.remove(); row.append(name,count,remove); $("route-goals").append(row);
    }
    addGoal("Wood");
    $("route-add").onclick=()=>addGoal(names.find(n=>![...$("route-goals").querySelectorAll("select")].some(s=>s.value===n)));
    let start=initial, picking=false, result=null, loop=false;
    $("route-pick").onclick=()=>{
      picking=!picking;
      $("route-pick").textContent=picking?"Cancel start selection":"Pick start on map";
      $("route-start-label").textContent=picking?"Click a starting point on the map.":start.label;
    };
    function clear() {
      result=null; $("route-summary").textContent=""; $("route-list").replaceChildren(); redraw();
    }
    $("route-clear").onclick=clear;
    $("route-generate").onclick=()=>{
      clear();
      const goals=new Map();
      for (const row of $("route-goals").children) {
        const type=row.querySelector("select").value, n=row.querySelector("input").valueAsNumber;
        if (!Number.isInteger(n)||n<1||n>60) { $("route-summary").textContent="Enter a whole number from 1 to 60 for each resource."; return; }
        goals.set(type,(goals.get(type)||0)+n);
      }
      const min=Number($("route-min").value),max=Number($("route-max").value);
      if (!goals.size||[...goals.values()].reduce((a,b)=>a+b,0)>60||min>max) {
        $("route-summary").textContent="Choose at least one resource, up to 60 total stops, and a valid quality range.";return;
      }
      const pools=new Map([...goals.keys()].map(type=>[type,all.get(type).filter(p=>{
        const i=quality.indexOf(p.quality);return i>=min&&i<=max;
      })]));
      loop=$("route-loop").checked;
      result=solve(start,pools,goals,loop);
      const shortage=[...result.missing].map(([type,n])=>n+" "+goalLabel(type)).join(", ");
      $("route-summary").textContent=result.stops.length?
        result.stops.length+" stops · "+Math.round(result.distance).toLocaleString()+" m estimated. Lines show stop order. Terrain and barriers are not accounted for."+(shortage?" Shortfall: "+shortage+".":""):
        "No matching stops in this quality range.";
      for (const p of result.stops) {
        const li=document.createElement("li"), button=document.createElement("button");
        const relevant=(yields[p.id] ?? []).filter(type=>goals.has(type));
        button.textContent=[...relevant,p.name,p.quality+" Quality"].join(" · ");
        button.onclick=()=>select(p); li.append(button); $("route-list").append(li);
      }
      if(result.stops.length)focus([start,...result.stops]);
      redraw();
    };
    return {
      pick(p) {
        if(!picking)return false;
        picking=false;start={...p,label:"Start: X "+Math.round(p.x)+" · Z "+Math.round(p.z)};
        $("route-start-label").textContent=start.label;
        $("route-pick").textContent="Pick start on map";clear();return true;
      },
      draw(ctx,project) {
        if(!result?.stops.length)return;
        const path=[start,...result.stops,...(loop?[start]:[])].map(project);
        ctx.save();ctx.beginPath();path.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
        ctx.lineJoin="round";ctx.lineCap="round";ctx.strokeStyle="#173837";ctx.lineWidth=7;ctx.stroke();
        ctx.strokeStyle="#59f0cd";ctx.lineWidth=3.5;ctx.stroke();
        ctx.font="bold 11px Segoe UI";ctx.textAlign="center";ctx.textBaseline="middle";
        path.slice(0,result.stops.length+1).forEach((p,i)=>{
          ctx.beginPath();ctx.arc(p.x,p.y,10,0,Math.PI*2);ctx.fillStyle="#173837";ctx.fill();
          ctx.strokeStyle="#59f0cd";ctx.lineWidth=2;ctx.stroke();ctx.fillStyle="white";ctx.fillText(i||"S",p.x,p.y);
        });
        ctx.restore();
      }
    };
  };
})();
