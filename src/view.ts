import { makeCard } from "./card.js";
import type { Entry, View } from "./report.js";
import type { Grade } from "./model.js";

// Bundled into a standalone report. There is no companion server.
function render() {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const data = JSON.parse($("#data").textContent!) as View;
  const entries = data.entries;
  const byId = new Map(entries.map((row) => [row.id, row]));
  const order: Grade[] = ["broken", "changed", "uncertain", "same", "skipped"];
  const labels = {
    broken: "Broken",
    changed: "Changed",
    uncertain: "Uncertain",
    same: "Matched",
    skipped: "Skipped",
  };
  const names: Record<string, string> = {
    broken: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
    same: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    changed: '<path d="M12 2 22 12 12 22 2 12zM12 8v5m0 3v.1"/>',
    uncertain:
      '<circle cx="12" cy="12" r="9"/><path d="M9.3 9a2.8 2.8 0 1 1 4.2 2.4c-1 .6-1.5 1-1.5 2M12 16v.1"/>',
    skipped: '<circle cx="12" cy="12" r="9" stroke-dasharray="3.1 3.2"/><path d="M9 12h6"/>',
    play: '<path d="m7 4 12 8-12 8z" fill="currentColor"/>',
    stop: '<path d="M6 6h12v12H6z" fill="currentColor"/>',
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    next: '<path d="m9 5 7 7-7 7"/>',
    prev: '<path d="m15 5-7 7 7 7"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    home: '<path d="M3 10 12 3l9 7v10H3zM9 20v-7h6v7"/>',
    copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5v-.5A1.5 1.5 0 0 0 13.5 3h-9A1.5 1.5 0 0 0 3 4.5v9A1.5 1.5 0 0 0 4.5 15H5"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v.1"/>',
    layers: '<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
    zoom: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>',
    split: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
    code: '<path d="m7 6-6 6 6 6m10-12 6 6-6 6M14 4l-4 16"/>',
    replay: '<path d="M4 9a8 8 0 1 1 1 8M4 4v5h5"/><path d="M12 8v4l3 2"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    file: '<path d="M5 3h9l5 5v13H5zM14 3v5h5M9 12h6M9 16h4"/>',
    cursor: '<path d="M4 3 9 21l3-7 7-3zM13 14l6 6"/>',
  };
  const icon = (name: string, size = 17) =>
    `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${names[name]}</svg>`;
  const logo = `<svg aria-hidden="true" viewBox="0 0 32 32" width="31" height="31" fill="currentColor">
  <path d="M2 2 27 13l-11 3L12 28Z"/><path d="m17 19 3-3 9 9-3 3Z"/>
  <path d="M22 2h3v6h-3zm5 6 4-4 2 2-4 4z"/></svg>`;
  const entities: Record<string, string> = {
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    '"': "&quot;",
    "'": "&#39;",
  };
  const e = (value: string) => value.replace(/[&<>"']/g, (char) => entities[char]!);
  const titleOf = (entry: Entry) => entry.steps.at(-1) ?? "Open page";
  const issue = (g: Grade) => g === "broken" || g === "changed" || g === "uncertain";
  const issueCount = entries.filter((row) => issue(row.grade)).length;
  const button = (action: string, label: string, glyph: string, cls = "") =>
    `<button type="button" class="icon ${cls}" data-action="${action}" title="${label}" aria-label="${label}">${icon(glyph)}</button>`;
  const s = data.settings;
  let active = byId.get(location.hash.slice(1)) ?? entries[0]!;
  let selected = active;
  let query = "";
  let issuesOnly = false;
  let tab = "evidence";
  let overlay = false;
  let timer = 0;
  let toasting = 0;
  const label = (side: "before" | "after") =>
    data.demo ? (side === "before" ? "Original shop" : "Edited shop") : data[side];

  const summary = order
    .filter((grade) => data.counts[grade])
    .map(
      (grade) =>
        `<span class="summary-item ${grade}">${icon(grade, 16)}<strong>${data.counts[grade]}</strong> ${labels[grade].toLowerCase()}</span>`
    )
    .join("");
  $("#app").innerHTML = `<div class="backdrop" data-action="hide-rail"></div>
    <aside id="rail" aria-label="Recorded paths">
      <div class="brand">${logo}clickfork${button("hide-rail", "Close paths", "close", "mobile")}</div>
      <div class="filters">
        <label class="search">${icon("search")}<input type="search" aria-label="Filter paths" placeholder="Find a path…" id="search"><kbd>/</kbd></label>
        <div class="segmented">
          <button data-action="all">All paths <span>${entries.length}</span></button>
          <button data-action="issues">Findings <span>${issueCount}</span></button>
        </div>
      </div>
      <nav id="list"></nav>
      <button class="details" data-action="info">${icon("info")}Run details ${icon("next", 15)}</button>
    </aside>
    <main>
      <div class="toolbar">
        ${button("rail", "Show paths", "menu", "mobile")}
        <div class="summary">${summary}</div>
        <div class="nav-controls">
          <span id="position"></span>
          ${button("prev", "Previous path (K)", "prev")}${button("next", "Next path (J)", "next")}
        </div>
      </div>
      <div class="body">
        <section id="heading"></section>
        <section id="evidence"></section>
      </div>
    </main>
    <dialog id="modal"></dialog><div role="status" id="toast"></div>`;

  function visible() {
    return entries.filter(
      (row) =>
        (!issuesOnly || issue(row.grade)) &&
        (row.steps.join(" ") + " " + row.title + " " + row.id).toLowerCase().includes(query)
    );
  }

  function drawList() {
    const items = visible();
    $('[data-action="all"]').setAttribute("aria-pressed", String(!issuesOnly));
    $('[data-action="issues"]').setAttribute("aria-pressed", String(issuesOnly));
    $("#list").innerHTML =
      order
        .map((grade) => {
          const rows = items.filter((row) => row.grade === grade);
          if (!rows.length) return "";
          return `<section><h2>${labels[grade]}<span>${rows.length}</span></h2>${rows
            .map(
              (row) =>
                `<button class="route ${grade}" data-row="${row.id}" aria-current="${row === active}" title="${e(row.steps.join(" → ") || "Open page")}">
         ${icon(row.grade, 18)}<span><b>${e(titleOf(row))}</b>${row.steps.length > 1 ? `<small>${e(row.steps.slice(0, -1).join(" → "))}</small>` : ""}</span></button>`
            )
            .join("")}</section>`;
        })
        .join("") || '<p class="empty">No paths match this filter.</p>';
    const index = items.indexOf(active);
    $("#position").textContent = items.length ? `${index < 0 ? "—" : index + 1} / ${items.length}` : "0 / 0";
    for (const dir of ["prev", "next"])
      $<HTMLButtonElement>(`[data-action="${dir}"]`).disabled = items.length === 0;
  }

  function drawHeader() {
    const row = active;
    const heading =
      row.title === "Click stopped working" && titleOf(row).length <= 32
        ? `“${titleOf(row)}” stopped working`
        : row.title;
    const status = `<span class="tag ${row.grade}">${icon(row.grade, 15)}${labels[row.grade]}</span>`;
    const stepper = row.prefixes
      .map((id, i) => {
        const step = byId.get(id)!;
        return (
          (i ? icon("next", 15) : "") +
          `<button class="step" data-step="${id}" aria-pressed="${selected.id === id}">
          ${step.steps.length ? `<span>${step.steps.length}</span>` : icon("home", 16)}${e(titleOf(step))}</button>`
        );
      })
      .join("");
    $("#heading").innerHTML = `<div class="head">
        <div><div class="meta">${status}${row.repeated ? `<span>${icon("replay", 15)} Checked twice</span>` : ""}
          ${data.demo ? '<span class="demo">Demo</span>' : ""}</div>
          <h1>${e(heading)}</h1></div>
        <button class="primary" data-action="prompt">${icon("copy")}Copy for agent</button>
      </div>
      <p class="reason">${e(row.reason)}</p>
      <div class="pathline"><div class="steps">${stepper}</div>
        <div class="path-actions">
        ${row.prefixes.length > 1 ? `<button class="play" data-action="play">${icon(timer ? "stop" : "play", 14)}${timer ? "Stop" : "Play path"}</button>` : ""}
        ${row.before && row.after ? `<button class="play save" data-action="export" title="Save comparison image" aria-label="Save comparison image">${icon("download", 15)}<span>Save</span></button>` : ""}
        </div>
      </div>`;
  }

  function drawEvidence() {
    const row = selected;
    const frame = (side: "before" | "after") => {
      const image = row[side];
      return `<figure><figcaption><i class="dot ${side}"></i>${side === "before" ? "Before" : "After"}
        <span title="${e(label(side))}">${e(label(side))}</span>
        ${image ? button(side, "Enlarge " + side, "zoom") : ""}</figcaption>
        ${
          image
            ? `<button class="shot" data-action="${side}" aria-label="View ${side} screenshot"><img alt="${side} page after ${e(titleOf(row))}" src="data:image/jpeg;base64,${image}"></button>`
            : `<div class="placeholder">${row.grade === "skipped" ? "Path not reached" : "Screenshot unavailable"}</div>`
        }
        </figure>`;
    };
    const slider = `<div class="compare">
        <img alt="After" src="data:image/jpeg;base64,${row.after}">
        <img class="over" alt="Before" src="data:image/jpeg;base64,${row.before}">
        <div class="handle"></div><span>Before</span><span>After</span>
        <input aria-label="Reveal before or after" type="range" min="0" max="100" value="50" id="wipe">
      </div>`;
    const pair = Boolean(row.before && row.after);
    const tabs = [
      ["evidence", "Effects"],
      ["prompt", "Agent prompt"],
      ...(active.spec ? [["spec", "Playwright test"]] : []),
    ];
    if (tab === "spec" && !active.spec) tab = "evidence";
    $("#evidence").innerHTML = `${
      row.before || row.after
        ? overlay && pair
          ? slider
          : `<div class="frames">${frame("before")}${frame("after")}</div>`
        : ""
    }
      <div class="tabs">${tabs
        .map(([id, title]) => `<button data-tab="${id}" aria-pressed="${tab === id}">${title}</button>`)
        .join("")}
        ${
          pair
            ? `<button class="toggle" data-action="overlay" aria-label="${overlay ? "Side by side" : "Overlay"}" aria-pressed="${overlay}">${icon(overlay ? "split" : "layers", 16)}
          <span>${overlay ? "Side by side" : "Overlay"}</span></button>`
            : ""
        }
      </div><div id="panel"></div>`;

    if (tab !== "evidence") {
      const content = tab === "prompt" ? active.prompt : (active.spec ?? "");
      $("#panel").innerHTML =
        `<div class="codebox"><button class="small" data-action="copy">${icon("copy", 15)}Copy</button>
        <pre tabindex="0"><code>${e(content)}</code></pre></div>`;
      return;
    }
    const facts = (side: "left" | "right") => {
      const actual = side === "right";
      return `<section class="facts"><h2>${actual ? "After" : "Before"} the edit</h2>
        ${
          row[side].length
            ? `<ul>${row[side]
                .map(
                  (item) =>
                    `<li class="${item.different ? (actual ? "gain" : "loss") : ""}"><span>${item.different ? (actual ? "+" : "−") : "·"}</span>${e(item.text)}</li>`
                )
                .join("")}</ul>`
            : `<div class="notice ${row.grade}">${icon(row.grade, 18)}${actual && row.title === "Click stopped working" ? "No visible effect" : e(row.title)}</div>`
        }
        </section>`;
    };
    $("#panel").innerHTML = `<div class="columns">${facts("left")}${facts("right")}</div>
      ${row.notes.length ? `<p class="notes">${e(row.notes.join(" · "))}</p>` : ""}
      <div class="footnote">${icon("cursor", 15)} Path ${row.id} · ${s.width}×${s.height} · Chromium ${e(data.chromium)}</div>`;
  }

  function draw() {
    drawList();
    drawHeader();
    drawEvidence();
  }
  function stop() {
    if (timer) window.clearInterval(timer);
    timer = 0;
  }
  function choose(row: Entry) {
    stop();
    active = selected = row;
    document.body.classList.remove("open");
    if (location.hash !== "#" + row.id) location.hash = row.id;
    draw();
    $("main").scrollTop = 0;
    window.scrollTo(0, 0);
    $("#list [aria-current=true]")?.scrollIntoView({ block: "nearest" });
  }
  function play() {
    if (timer) {
      stop();
      selected = active;
    } else {
      let i = 0;
      const path = active.prefixes;
      selected = byId.get(path[i]!)!;
      tab = "evidence";
      timer = window.setInterval(() => {
        i++;
        selected = byId.get(path[i]!)!;
        if (i === path.length - 1) stop();
        drawHeader();
        drawEvidence();
      }, 1200);
    }
    drawHeader();
    drawEvidence();
  }
  const modal = $<HTMLDialogElement>("#modal");
  function open(content: string, cls: string) {
    stop();
    drawHeader();
    modal.className = cls;
    modal.innerHTML = button("close", "Close", "close") + content;
    modal.setAttribute("aria-label", modal.querySelector("h2")?.textContent ?? "Enlarged screenshot");
    modal.showModal();
  }
  let encoder: AbortController | undefined;
  let objectUrl: string | undefined;
  function releasePreview() {
    encoder?.abort();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
  }
  modal.addEventListener("close", releasePreview);
  function exportCard() {
    const entry = active;
    const frames = entry.prefixes.map((id) => byId.get(id)!);
    const animation = frames.length > 1 && frames.every((frame) => frame.before && frame.after);
    open(
      `<h2>Save comparison</h2>
      <p>Review all screenshots and labels for private data before sharing. Nothing is uploaded.</p>
      <div class="preview"></div>
      <div class="options">
        <div class="formats" role="group" aria-label="File format">
          <button data-format="png">PNG</button>
          ${animation ? '<button data-format="gif">GIF</button>' : ""}
        </div>
        <span class="size" role="status"></span>
        <a class="primary" hidden>Download</a>
      </div>`,
      "info card"
    );
    const link = modal.querySelector("a")!;
    const preview = $(".preview");
    const size = $(".size");
    const choices = modal.querySelectorAll<HTMLButtonElement>("[data-format]");
    async function select(format: "gif" | "png") {
      releasePreview();
      encoder = new AbortController();
      const { signal } = encoder;
      for (const choice of choices)
        choice.setAttribute("aria-pressed", String(choice.dataset.format === format));
      link.hidden = true;
      preview.textContent = "";
      size.textContent = "Preparing…";
      try {
        const blob = await makeCard(frames, format, signal);
        if (signal.aborted || !modal.open) return;
        objectUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.alt = "Comparison of " + (entry.steps.join(" then ") || "page load");
        img.src = objectUrl;
        preview.append(img);
        size.textContent = Math.ceil(blob.size / 1024) + " KB";
        link.download = "clickfork-" + entry.id + "." + format;
        link.href = objectUrl;
        link.hidden = false;
        link.textContent = "Save " + format.toUpperCase();
      } catch {
        if (!signal.aborted) size.textContent = "Preview unavailable";
      }
    }
    for (const choice of choices)
      choice.onclick = () => void select(choice.dataset.format === "gif" ? "gif" : "png");
    void select(animation && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "gif" : "png");
  }
  function details() {
    const settings = [
      ["Before", label("before")],
      ["After", label("after")],
      ["Recorded", new Date(data.recorded).toLocaleString()],
      ["Compared", new Date(data.created).toLocaleString()],
      ["Browser", "Chromium " + data.chromium],
      ["Viewport", s.width + " × " + s.height],
      ["Capture", s.limit + " paths · " + s.depth + " clicks deep"],
      ["Settle / timeout", s.settle + " ms / " + s.timeout + " ms"],
      ["Scope", s.scope ?? "Whole page"],
      ["Ignored", s.ignore ?? "None"],
      ["Duration", (data.durationMs / 1000).toFixed(1) + " s"],
    ];
    open(
      `<h2>Run details</h2><dl>${settings.map(([k, v]) => `<dt>${e(k!)}</dt><dd>${e(v!)}</dd>`).join("")}</dl>
      <h3>Outside the recorded paths</h3>
      <p>Clickfork explores labelled controls that appear or become enabled. It cannot cover every possible sequence. An unchanged path only means the recorded effects matched.</p>
      ${data.skipped
        .map(
          (skip) => `<div class="skip"><strong>${e(skip.reason)} · ${skip.count}</strong>
        <p>${e(skip.examples.join(" · "))}</p></div>`
        )
        .join("")}
      <p>Reports can include private page text and images. Review before sharing.</p>`,
      "info"
    );
  }
  function step(direction: number) {
    const rows = visible();
    if (!rows.length) return;
    const i = rows.indexOf(active);
    choose(rows[i < 0 ? 0 : (i + direction + rows.length) % rows.length]!);
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      $("#toast").textContent = "Copied to clipboard";
      $("#toast").classList.add("shown");
      clearTimeout(toasting);
      toasting = window.setTimeout(() => $("#toast").classList.remove("shown"), 2100);
    } catch {
      open(
        `<h2>Copy manually</h2><textarea readonly aria-label="Text to copy">${e(value)}</textarea>`,
        "info"
      );
      $<HTMLTextAreaElement>("textarea").select();
    }
  }

  window.addEventListener("hashchange", () => {
    const row = byId.get(location.hash.slice(1));
    if (row && row !== active) choose(row);
  });
  document.addEventListener("input", (event) => {
    const target = event.target as HTMLInputElement;
    if (target.id === "wipe") $(".compare").style.setProperty("--split", target.value + "%");
    if (target.id === "search") {
      query = target.value.trim().toLowerCase();
      drawList();
    }
  });
  document.addEventListener("click", (event) => {
    const target = (event.target as Element).closest<HTMLElement>("button,[data-action]");
    if (!target) return;
    const { row, step: prefix, action, tab: nextTab } = target.dataset;
    if (row) return choose(byId.get(row)!);
    if (prefix) {
      stop();
      selected = byId.get(prefix)!;
      tab = "evidence";
      drawHeader();
      drawEvidence();
      return;
    }
    if (nextTab) {
      tab = nextTab;
      if (tab !== "evidence") {
        stop();
        selected = active;
        drawHeader();
      }
      drawEvidence();
      return;
    }
    switch (action) {
      case "rail":
        document.body.classList.add("open");
        $("#search").focus();
        break;
      case "hide-rail":
        document.body.classList.remove("open");
        break;
      case "all":
      case "issues":
        issuesOnly = action === "issues";
        drawList();
        break;
      case "prev":
        step(-1);
        break;
      case "next":
        step(1);
        break;
      case "play":
        play();
        break;
      case "export":
        exportCard();
        break;
      case "prompt":
        void copy(active.prompt);
        break;
      case "copy":
        void copy(tab === "spec" ? active.spec! : active.prompt);
        break;
      case "overlay":
        overlay = !overlay;
        drawEvidence();
        break;
      case "info":
        details();
        break;
      case "before":
      case "after":
        open(`<img alt="${action} screenshot" src="data:image/jpeg;base64,${selected[action]}">`, "zoom");
        break;
      case "close":
        modal.close();
        break;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (modal.open || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape") {
      document.body.classList.remove("open");
      $("#search").blur();
      stop();
      drawHeader();
      return;
    }
    if (event.target instanceof HTMLInputElement) {
      if (event.key === "Enter" && event.target.id === "search" && visible()[0]) {
        event.target.blur();
        choose(visible()[0]!);
      }
      return;
    }
    if (event.key === "/") {
      event.preventDefault();
      if (window.innerWidth <= 860) document.body.classList.add("open");
      $("#search").focus();
    }
    if (["j", "ArrowRight"].includes(event.key)) step(1);
    if (["k", "ArrowLeft"].includes(event.key)) step(-1);
  });
  draw();
}

render();
