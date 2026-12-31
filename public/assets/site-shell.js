(() => {
  const path = window.location.pathname || "/";
  const isHome = path === "/" || path === "/index.html";

  const NAV_ITEMS = [
    { label: "Inicio", href: "/" },
    { label: "Guías de Estudio", href: "/guias-estudio/" },
    { label: "Mundos Literarios", href: "/mundos-literarios-excusive/" },
    { label: "Cursos", href: "/cursos-disponibles/" },
    { label: "Juegos Beta", href: "/juegos-beta/" },
    { label: "Zona de Alumnos", href: "/zona-de-alumnos/" },
    { label: "Noticias", href: "/noticias/" },
  ];

  function isActive(href) {
    if (href === "/") return isHome;
    return path.startsWith(href.replace(/\/$/, ""));
  }

  // Inject top navigation shell on all subpages (homepage has its own custom header)
  if (!isHome && !document.getElementById("cm-shell-bar")) {
    document.body.classList.add("cm-has-shell");

    const bar = document.createElement("header");
    bar.id = "cm-shell-bar";
    bar.className = "cm-shell-bar";
    bar.innerHTML = `
      <div class="cm-shell-inner">
        <a href="/" class="cm-shell-brand">
          <img src="/assets/favicon.svg" alt="CM" width="28" height="28">
          <span>Carlos Martínez</span>
        </a>
        <nav class="cm-shell-links" aria-label="Navegación principal">
          ${NAV_ITEMS.map(
            (i) =>
              `<a href="${i.href}" class="cm-shell-link ${isActive(i.href) ? "is-active" : ""}">${i.label}</a>`
          ).join("")}
        </nav>
        <div class="cm-shell-actions">
          <button type="button" class="cm-shell-search-btn" data-cm-open-search aria-label="Buscar en todo el sitio">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <span>Buscar</span>
            <span class="cm-shell-kbd">⌘K</span>
          </button>
          <button type="button" class="cm-shell-menu-btn" id="cm-shell-menu-btn" aria-label="Menú">☰</button>
        </div>
      </div>
    `;

    const drawer = document.createElement("nav");
    drawer.id = "cm-shell-drawer";
    drawer.className = "cm-shell-drawer";
    drawer.innerHTML = NAV_ITEMS.map(
      (i) =>
        `<a href="${i.href}" class="cm-shell-link ${isActive(i.href) ? "is-active" : ""}">${i.label}</a>`
    ).join("");

    document.body.prepend(drawer);
    document.body.prepend(bar);

    const menuBtn = document.getElementById("cm-shell-menu-btn");
    menuBtn.addEventListener("click", () => {
      drawer.classList.toggle("is-open");
    });

    // Prevent overlap with subpages that define their own fixed/sticky top header
    const offsetFixedHeaders = () => {
      const shellIds = new Set(["cm-shell-bar", "cm-shell-drawer", "cm-search-overlay"]);
      const candidates = document.querySelectorAll("header, nav, [class*='fixed'], [class*='sticky']");
      candidates.forEach((el) => {
        if (shellIds.has(el.id) || el.closest("#cm-shell-bar, #cm-shell-drawer, #cm-search-overlay")) return;
        if (el.dataset.cmOffsetApplied) return;
        const cs = window.getComputedStyle(el);
        if ((cs.position === "fixed" || cs.position === "sticky") && parseFloat(cs.top) >= 0 && parseFloat(cs.top) < 56) {
          const rect = el.getBoundingClientRect();
          // Only offset horizontal header/nav bars, not full-screen backdrops or modals
          if (rect.height > 0 && rect.height < 180) {
            el.style.top = `${parseFloat(cs.top) + 56}px`;
            el.dataset.cmOffsetApplied = "1";
          }
        }
      });
    };
    offsetFixedHeaders();
    window.addEventListener("load", offsetFixedHeaders);
  }

  // Build global Command Search Modal (available everywhere including Home)
  const overlay = document.createElement("div");
  overlay.id = "cm-search-overlay";
  overlay.className = "cm-search-overlay";
  overlay.innerHTML = `
    <div class="cm-search-dialog" role="dialog" aria-modal="true" aria-label="Buscador global">
      <div class="cm-search-head">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input type="search" id="cm-search-input" class="cm-search-input" placeholder="Buscar guías, mundos literarios, cursos, física, cálculo..." autocomplete="off">
        <button type="button" id="cm-search-close" class="cm-search-close">ESC</button>
      </div>
      <div id="cm-search-results" class="cm-search-results">
        <div class="cm-search-empty">Escribe para buscar entre más de 150 guías, mundos y recursos...</div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const input = document.getElementById("cm-search-input");
  const resultsEl = document.getElementById("cm-search-results");
  const closeBtn = document.getElementById("cm-search-close");
  let indexData = null;

  function normalize(str) {
    return (str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  async function loadIndex() {
    if (indexData) return indexData;
    try {
      const res = await fetch("/assets/search-index.json");
      indexData = await res.json();
    } catch {
      indexData = [];
    }
    return indexData;
  }

  function renderResults(query) {
    if (!indexData) return;
    const q = normalize(query.trim());
    let matches;
    if (!q) {
      matches = indexData.slice(0, 12);
    } else {
      const tokens = q.split(/\s+/).filter(Boolean);
      matches = indexData
        .filter((item) => {
          const hay = normalize(`${item.label} ${item.title} ${item.category} ${item.path}`);
          return tokens.every((t) => hay.includes(t));
        })
        .slice(0, 24);
    }

    if (!matches.length) {
      resultsEl.innerHTML = `<div class="cm-search-empty">No encontramos resultados para "<strong>${query.replace(/</g, "&lt;")}</strong>".</div>`;
      return;
    }

    resultsEl.innerHTML = matches
      .map(
        (item) => `
        <a href="${item.path}" class="cm-search-item">
          <div>
            <span class="cm-search-item-title">${item.label}</span>
            <span class="cm-search-item-sub">${item.title}</span>
          </div>
          <span class="cm-search-badge">${item.category}</span>
        </a>`
      )
      .join("");
  }

  async function openSearch() {
    overlay.classList.add("is-open");
    input.value = "";
    await loadIndex();
    renderResults("");
    setTimeout(() => input.focus(), 20);
  }

  function closeSearch() {
    overlay.classList.remove("is-open");
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-cm-open-search]")) {
      e.preventDefault();
      openSearch();
    }
  });

  closeBtn.addEventListener("click", closeSearch);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeSearch();
  });

  input.addEventListener("input", () => renderResults(input.value));

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (overlay.classList.contains("is-open")) closeSearch();
      else openSearch();
    } else if (e.key === "Escape" && overlay.classList.contains("is-open")) {
      closeSearch();
    }
  });

  window.openSiteSearch = openSearch;
})();
