"use strict";
/* The figures of platform/docs/visual/index.html, drawn from FACTS in facts.js via kit.js. */
{
const { $, $$, esc, md, press, pickable } = Kit;

const verEl = $(".ver");
if (verEl) verEl.textContent = `Platform architecture ${FACTS.page.version}`;

/* Keep a caption's height stable across presets so the page does not jump. */
function lockHeight(cap, panels) {
  let fitted = 0;
  const fit = () => {
    if (!cap.clientWidth || cap.clientWidth === fitted) return;
    fitted = cap.clientWidth;
    const probe = cap.cloneNode(false);
    probe.removeAttribute("aria-live");
    probe.style.cssText = `position:absolute;visibility:hidden;min-height:0;width:${cap.offsetWidth}px`;
    cap.parentElement.append(probe);
    cap.style.minHeight = Math.max(...panels.map(html => { probe.innerHTML = html; return probe.offsetHeight; })) + "px";
    probe.remove();
  };
  new ResizeObserver(fit).observe(cap);
  fit();
}

const kvHtml = pairs => `<dl class="kv">${pairs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${md(v)}</dd></div>`).join("")}</dl>`;

/* 1. The morning chain: Asset-driven vs Control-M bridge */
{
  const fig = $("#chain figure"), host = $("#chainfig");
  const title = $(".fig-bar .t", fig), cap = $("figcaption", fig);
  const backBtn = $("[data-go=back]", fig), nextBtn = $("[data-go=next]", fig), playBtn = $("[data-go=play]", fig);
  const modeBtns = $$("#chain [data-mode]");
  const questions = [["What happens", "what"], ["Handoff", "handoff"], ["Failure or guard", "fail"]];
  const panel = s => `<dl class="steps" style="--q:${questions.length - 1}">${questions.filter(([, k]) => s[k]).map(([h, k]) => `<div><dt>${esc(h)}</dt><dd>${md(s[k])}</dd></div>`).join("")}</dl>`;
  let curMode = "asset", cur = 0, timer = 0;

  const allSteps = [...FACTS.chain.modes.asset.steps, ...FACTS.chain.modes.bridge.steps];
  lockHeight(cap, allSteps.map(panel));

  const showStep = (i, upto) => {
    const steps = FACTS.chain.modes[curMode].steps;
    const lim = upto === undefined ? steps.length : upto;
    cur = Math.max(0, Math.min(steps.length - 1, i));
    const s = steps[cur];
    title.textContent = `Step ${cur + 1} of ${steps.length}: ${s.title}`;
    $$("[data-step]", host).forEach(n => {
      const k = steps.findIndex(t => t.id === n.dataset.step);
      n.setAttribute("aria-pressed", String(k === cur));
      n.classList.toggle("later", k > lim);
    });
    cap.innerHTML = panel(s);
    backBtn.disabled = cur === 0;
    nextBtn.disabled = cur === steps.length - 1;
  };
  const pick = i => { clearTimeout(timer); showStep(i); };

  const drawMode = mode => {
    clearTimeout(timer);
    curMode = mode;
    press(modeBtns, $(`#chain [data-mode="${mode}"]`));
    const m = FACTS.chain.modes[mode];
    const stage = document.createElement("div");
    host.replaceChildren(stage);
    Kit.lanes(stage, { lanes: FACTS.chain.lanes, steps: m.steps, things: m.things, edges: m.edges, chain: m.chain !== false });
    showStep(0);
  };

  pickable(host, "data-step", id => {
    const steps = FACTS.chain.modes[curMode].steps;
    pick(steps.findIndex(s => s.id === id));
  });
  backBtn.onclick = () => pick(cur - 1);
  nextBtn.onclick = () => pick(cur + 1);
  playBtn.onclick = () => {
    clearTimeout(timer);
    const steps = FACTS.chain.modes[curMode].steps;
    const run = i => { showStep(i, i); if (i < steps.length - 1) timer = setTimeout(() => run(i + 1), 1700); else showStep(i); };
    run(0);
  };
  modeBtns.forEach(b => { b.onclick = () => drawMode(b.dataset.mode); });
  drawMode(curMode);
}

/* 2. Layers and build status (with interactive dependency highlighting) */
{
  const grid = $("#layerfig"), cap = $("#layercap");
  const filterBtns = $$("#layers [data-filter]");
  let filter = "all", selected = FACTS.layers.nodes[0].id;

  const capFor = n => kvHtml([
    ["Status", n.status],
    ["Single job", n.job],
    ["Depends on", n.depends],
    ["Excluded", n.excluded],
  ]);

  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", `Three platform layers holding ${FACTS.layers.nodes.length} components grouped into Foundation, Execution, and Experience.`);
  grid.innerHTML = FACTS.layers.bands.map(b => {
    const items = FACTS.layers.nodes.filter(n => n.band === b.id).sort((a, c) => a.col - c.col);
    return `<div class="band"><div class="band-h"><b>${esc(b.title)}</b><small>${esc(b.note)}</small></div>`
      + items.map(n => `<button class="comp" data-comp="${esc(n.id)}" data-role="${esc(n.role)}" aria-pressed="false"><b>${esc(n.name)}</b><span>${esc(n.status)}</span></button>`).join("")
      + `</div>`;
  }).join("");

  const render = () => {
    press(filterBtns, $(`#layers [data-filter="${filter}"]`));
    const cur = FACTS.layers.nodes.find(x => x.id === selected);
    const depSet = new Set(cur.depends_ids || []);
    const usedBySet = new Set(FACTS.layers.nodes.filter(x => (x.depends_ids || []).includes(cur.id)).map(x => x.id));
    $$(".comp", grid).forEach(el => {
      const n = FACTS.layers.nodes.find(x => x.id === el.dataset.comp);
      const match = filter === "all" || n.role === filter;
      el.classList.toggle("dim", !match);
      el.classList.toggle("rel", n.id !== cur.id && (depSet.has(n.id) || usedBySet.has(n.id)));
      el.setAttribute("aria-pressed", String(n.id === selected));
    });
    cap.innerHTML = capFor(cur);
  };

  pickable(grid, "data-comp", id => { selected = id; render(); });
  filterBtns.forEach(b => {
    b.onclick = () => {
      filter = b.dataset.filter;
      const cur = FACTS.layers.nodes.find(x => x.id === selected);
      if (filter !== "all" && cur.role !== filter) {
        const first = FACTS.layers.nodes.find(x => x.role === filter);
        if (first) selected = first.id;
      }
      render();
    };
  });
  lockHeight(cap, FACTS.layers.nodes.map(capFor));
  render();
}

/* 3. The data contract, four consumers */
{
  const bar = $("#data-chips"), body = $("#data-body"), cap = $("#data-cap");
  body.setAttribute("role", "region");
  body.setAttribute("aria-label", "Selected consumer call snippet and build status.");
  bar.innerHTML = FACTS.data.consumers.map(c => `<button class="chip" data-consumer="${esc(c.id)}" aria-pressed="false">${esc(c.label)}</button>`).join("");
  const btns = $$(".chip", bar);

  const capFor = c => kvHtml([["What it reads", c.reads], ["Boundary rule", c.boundary], ["Wire format", c.wire]]);
  const show = id => {
    const c = FACTS.data.consumers.find(x => x.id === id);
    press(btns, $(`[data-consumer="${id}"]`, bar));
    body.innerHTML = `<div class="two"><div class="src"><b>Row and Dataset consumer</b><pre><code>${esc(c.code)}</code></pre></div>`
      + `<div class="route-card" data-role="${esc(c.role)}"><b>${esc(c.label)}</b><span>${esc(c.tag)}</span></div></div>`;
    cap.innerHTML = capFor(c);
  };
  pickable(bar, "data-consumer", show);
  lockHeight(cap, FACTS.data.consumers.map(capFor));
  show(FACTS.data.consumers[0].id);
}

/* 4. Backend cutover without code edits (neutral backend cards; built in fi-core 0.2.0) */
{
  const bar = $("#cut-chips"), body = $("#cut-body"), cap = $("#cut-cap");
  body.setAttribute("role", "region");
  body.setAttribute("aria-label", "environments.toml routing snippet and active backend providers for the selected cutover stage.");
  bar.innerHTML = FACTS.cutover.stages.map(s => `<button class="chip" data-stage="${esc(s.id)}" aria-pressed="false">${esc(s.label)}</button>`).join("");
  const btns = $$(".chip", bar);

  const capFor = s => kvHtml([["What happens", s.what], ["Provenance & artifacts", s.artifact], ["Failure isolation", s.safety]]);
  const show = id => {
    const s = FACTS.cutover.stages.find(x => x.id === id);
    press(btns, $(`[data-stage="${id}"]`, bar));
    const legActive = s.primary === "legacy";
    const v2Active = s.primary === "target_v2" || s.shadow === "target_v2";
    const v2Label = s.primary === "target_v2" ? "Primary backend" : s.shadow === "target_v2" ? "Shadow (isolated comparison)" : "Inactive";
    body.innerHTML = `<div class="two"><div class="src"><b>environments.toml</b><pre><code>${esc(s.config)}</code></pre></div>`
      + `<div class="route-row">`
      + `<div class="route-card${legActive ? " active" : " off"}"><b>legacy</b><span>${legActive ? "Primary backend" : "Inactive"}</span></div>`
      + `<div class="route-card${v2Active ? " active" : " off"}"><b>target_v2</b><span>${esc(v2Label)}</span></div>`
      + `</div></div>`;
    cap.innerHTML = capFor(s);
  };
  pickable(bar, "data-stage", show);
  lockHeight(cap, FACTS.cutover.stages.map(capFor));
  show(FACTS.cutover.stages[0].id);
}

/* 5. Execution contract across runtimes (neutral for non-failure verdicts, bad only for fail-fast) */
{
  const bar = $("#contract-chips"), cap = $("#contract-cap"), banner = $("#contract-banner");
  bar.innerHTML = FACTS.contract.cases.map(c => `<button class="chip" data-case="${esc(c.id)}" aria-pressed="false">${esc(c.label)}</button>`).join("");
  const btns = $$(".chip", bar);

  const capFor = c => kvHtml([
    ["Termination status or pod signal", c.term],
    ["Planned classifier verdict", c.verdict],
    ["Planned Airflow 3 action", c.airflow],
    ["Alerting and recovery", c.alert],
  ]);
  const show = id => {
    const c = FACTS.contract.cases.find(x => x.id === id);
    press(btns, $(`[data-case="${id}"]`, bar));
    if (c.fail_fast) banner.setAttribute("data-role", "bad");
    else banner.removeAttribute("data-role");
    banner.innerHTML = `${esc(c.kind)} ${esc(c.label)}: verdict ${md(c.verdict)}`;
    cap.innerHTML = capFor(c);
  };
  pickable(bar, "data-case", show);
  lockHeight(cap, FACTS.contract.cases.map(capFor));
  show("exit-3");
}

/* 6. Who owns what in production */
{
  const host = $("#own-grid"), cap = $("#own-cap");
  host.setAttribute("role", "group");
  host.setAttribute("aria-label", "Three production repository owners: Model or job repo, Central Airflow 3 DAGs repo, and Infrastructure Kustomize repo.");
  host.innerHTML = FACTS.boundaries.owners.map(o =>
    `<button class="own-card" data-owner="${esc(o.id)}" data-role="${esc(o.role)}" aria-pressed="false"><b>${esc(o.title)}</b><span>${esc(o.tag)}</span></button>`
  ).join("");
  const btns = $$(".own-card", host);

  const capFor = o => kvHtml([["Owns", o.owns], ["Handoff contract", o.handoff], ["Never holds", o.excluded]]);
  const show = id => {
    const o = FACTS.boundaries.owners.find(x => x.id === id);
    press(btns, $(`[data-owner="${id}"]`, host));
    cap.innerHTML = capFor(o);
  };
  pickable(host, "data-owner", show);
  lockHeight(cap, FACTS.boundaries.owners.map(capFor));
  show(FACTS.boundaries.owners[0].id);
}

/* 7. Snapshots do three jobs */
{
  const host = $("#snap-grid");
  host.setAttribute("role", "group");
  host.setAttribute("aria-label", "Three uses of immutable Parquet snapshots: deterministic QA replay, regression and planned scenarios, and what-ifs and triage.");
  host.innerHTML = FACTS.snapshots.uses.map(u =>
    `<div class="snap-card" data-role="${esc(u.role)}"><b>${esc(u.label)}</b>`
    + `<p><strong>Problem:</strong> ${md(u.problem)}</p>`
    + `<p><strong>Mechanism:</strong> ${md(u.how)}</p>`
    + `<p><strong>Guarantee:</strong> ${md(u.why)}</p></div>`
  ).join("");
}

/* 8. Repository map and rollout */
{
  const tbody = $("#repos-table tbody");
  const filterBtns = $$("#repos [data-rfilter]");
  const drawRows = status => {
    press(filterBtns, $(`#repos [data-rfilter="${status}"]`));
    const rows = status === "all" ? FACTS.repos.rows : FACTS.repos.rows.filter(r => r.status.toLowerCase() === status);
    tbody.innerHTML = rows.map(r =>
      `<tr>`
      + `<td data-l="Repository"><code>${esc(r.id)}</code></td>`
      + `<td data-l="Layer">${esc(r.layer)}</td>`
      + `<td data-l="Status"><span class="tag" data-role="${esc(r.role)}">${esc(r.status)} ${esc(r.version)}</span></td>`
      + `<td data-l="Single job">${md(r.job)}</td>`
      + `<td data-l="Dependencies">${md(r.deps)}</td>`
      + `</tr>`
    ).join("");
  };
  filterBtns.forEach(b => { b.onclick = () => drawRows(b.dataset.rfilter); });
  drawRows("all");

  $("#rollout-strip").innerHTML = FACTS.repos.stages.map(s =>
    `<li${s.role ? ` data-role="${esc(s.role)}"` : ""}><b>${esc(s.title)}</b>${md(s.text)}</li>`
  ).join("");
}

Kit.toc();
Kit.footer($("footer"), FACTS);
}
