/* ==========================================================================
   Rajesh's Kitchen — Interactive Heirloom Cookbook Engine
   ========================================================================== */

(function () {
  "use strict";

  const DATA = window.COOKBOOK_DATA || { cookbook: {}, recipes: [] };
  const STORAGE_KEYS = {
    theme: "rajesh_cookbook_theme",
    shopping: "rajesh_cookbook_shopping",
    drafts: "rajesh_cookbook_drafts",
    logs: "rajesh_cookbook_logs",
    author: "rajesh_cookbook_author",
  };

  // Merge compiled recipes with any in-browser preview drafts
  function getAllRecipes() {
    const drafts = loadJson(STORAGE_KEYS.drafts, []);
    const map = new Map();
    for (const r of DATA.recipes || []) map.set(r.id, r);
    for (const d of drafts) map.set(d.id, d);
    return Array.from(map.values());
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  // Application State
  const state = {
    view: "browse",
    activeRecipeId: null,
    search: "",
    dietary: "",
    itemType: "all",
    cuisine: "",
    category: "",
    maxTime: "",
    spice: "",
    tag: "",
    sort: "cuisine",
    tocDietary: "",
    indexTab: "az",
    ingredientFilter: "",
    scale: 1,
    unitMode: "original",
    showJainSwaps: false,
    checkedIngredients: new Set(),
    doneSteps: new Set(),
    cookStepIndex: 0,
    timers: [],
    shoppingList: loadJson(STORAGE_KEYS.shopping, []),
  };

  // ---------- Helpers ----------
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function slugify(str) {
    return String(str || "recipe")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  }

  function formatMinutes(mins) {
    const m = Number(mins) || 0;
    if (m <= 0) return "—";
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem ? `${h}h ${rem}m` : `${h}h`;
  }

  function formatFraction(num) {
    if (num == null || isNaN(num)) return "";
    const whole = Math.floor(num + 1e-6);
    const frac = num - whole;
    const fracs = [
      [0, ""],
      [1 / 8, "⅛"],
      [1 / 4, "¼"],
      [1 / 3, "⅓"],
      [3 / 8, "⅜"],
      [1 / 2, "½"],
      [5 / 8, "⅝"],
      [2 / 3, "⅔"],
      [3 / 4, "¾"],
      [7 / 8, "⅞"],
      [1, "1"],
    ];
    let best = fracs[0];
    let minDiff = Infinity;
    for (const f of fracs) {
      const diff = Math.abs(frac - f[0]);
      if (diff < minDiff) {
        minDiff = diff;
        best = f;
      }
    }
    if (minDiff > 0.06) {
      return Number(num.toFixed(2)).toString();
    }
    if (best[0] === 1) return String(whole + 1);
    if (whole === 0) return best[1] || "0";
    return best[1] ? `${whole} ${best[1]}` : String(whole);
  }

  // Unit conversion helper
  function convertUnit(amount, unit, mode) {
    if (amount == null || !unit || mode === "original") {
      return { amount, unit };
    }
    const u = unit.toLowerCase().trim();
    if (mode === "metric") {
      if (u === "cup" || u === "cups") return { amount: Math.round(amount * 240), unit: "ml" };
      if (u === "tbsp" || u === "tablespoon" || u === "tablespoons") return { amount: Math.round(amount * 15), unit: "ml" };
      if (u === "tsp" || u === "teaspoon" || u === "teaspoons") return { amount: Math.round(amount * 5), unit: "ml" };
      if (u === "oz" || u === "ounce" || u === "ounces") return { amount: Math.round(amount * 28.35), unit: "g" };
      if (u === "lb" || u === "lbs" || u === "pound" || u === "pounds") return { amount: Math.round(amount * 453.6), unit: "g" };
    }
    if (mode === "us") {
      if (u === "g" || u === "gram" || u === "grams") {
        return amount >= 450
          ? { amount: amount / 453.6, unit: "lb" }
          : { amount: amount / 28.35, unit: "oz" };
      }
      if (u === "kg") return { amount: amount * 2.205, unit: "lb" };
      if (u === "ml") {
        if (amount >= 60) return { amount: amount / 240, unit: "cup" };
        if (amount >= 15) return { amount: amount / 15, unit: "tbsp" };
        return { amount: amount / 5, unit: "tsp" };
      }
      if (u === "l" || u === "liter" || u === "liters") return { amount: amount * 4.227, unit: "cup" };
    }
    return { amount, unit };
  }

  function renderSpiceMeter(level) {
    const n = Math.max(0, Math.min(4, Number(level) || 0));
    if (n === 0) return `<span title="Mild / No heat">Mild</span>`;
    return `<span title="Spice level ${n} of 4">${"🌶️".repeat(n)}</span>`;
  }

  function renderDietaryEmblem(d) {
    const dl = d.toLowerCase();
    if (dl === "veg") return `<span class="diet-emblem veg" title="Vegetarian"><i></i></span>`;
    if (dl === "nv" || dl === "non-veg") return `<span class="diet-emblem nv" title="Non-Vegetarian"><i></i></span>`;
    if (dl === "jain") return `<span class="diet-emblem jain" title="Jain"><i></i></span>`;
    return "";
  }

  function renderDietaryBadge(d) {
    const dl = d.toLowerCase();
    if (dl === "veg") return `<span class="diet-badge veg">${renderDietaryEmblem(d)} Veg</span>`;
    if (dl === "nv" || dl === "non-veg") return `<span class="diet-badge nv">${renderDietaryEmblem(d)} Non-Veg</span>`;
    if (dl === "jain") return `<span class="diet-badge jain">${renderDietaryEmblem(d)} Jain</span>`;
    if (dl.includes("adaptable")) return `<span class="diet-badge adaptable">✦ ${esc(d)}</span>`;
    return `<span class="diet-badge other">${esc(d)}</span>`;
  }

  function matchesDietary(recipe, filterVal) {
    if (!filterVal) return true;
    const f = filterVal.toLowerCase();
    const list = (recipe.dietary || []).map((x) => x.toLowerCase());
    if (f === "nv") return list.includes("nv") || list.includes("non-veg");
    return list.includes(f);
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  // ---------- Audio Chime for Timers ----------
  function playChime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + idx * 0.16 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.16 + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.16);
        osc.stop(ctx.currentTime + idx * 0.16 + 0.48);
      });
    } catch {}
  }

  // ---------- Timers ----------
  function startTimer(seconds, label) {
    if (!seconds || seconds <= 0) return;
    const id = Date.now() + Math.random();
    state.timers.push({
      id,
      label: label || "Kitchen Timer",
      total: seconds,
      remaining: seconds,
      running: true,
      done: false,
    });
    renderTimers();
    showToast(`Timer started: ${label}`);
  }

  setInterval(() => {
    let changed = false;
    for (const t of state.timers) {
      if (t.running && t.remaining > 0) {
        t.remaining -= 1;
        changed = true;
        if (t.remaining === 0) {
          t.running = false;
          t.done = true;
          playChime();
          showToast(`⏰ Timer complete: ${t.label}`);
        }
      }
    }
    if (changed) renderTimers();
  }, 1000);

  function formatClock(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function renderTimers() {
    const dock = document.getElementById("timerDock");
    if (!state.timers.length) {
      dock.classList.add("hidden");
      dock.innerHTML = "";
      return;
    }
    dock.classList.remove("hidden");
    dock.innerHTML = state.timers
      .map(
        (t) => `
      <div class="timer-pill ${t.done ? "done" : ""}">
        <span class="timer-clock">${formatClock(t.remaining)}</span>
        <span class="timer-name">${esc(t.label)}</span>
        <button class="timer-mini-btn" data-timer-toggle="${t.id}">${t.done ? "↻" : t.running ? "❚❚" : "▶"}</button>
        <button class="timer-mini-btn" data-timer-remove="${t.id}">✕</button>
      </div>`
      )
      .join("");

    dock.querySelectorAll("[data-timer-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = state.timers.find((x) => String(x.id) === btn.dataset.timerToggle);
        if (!t) return;
        if (t.done) {
          t.remaining = t.total;
          t.done = false;
          t.running = true;
        } else {
          t.running = !t.running;
        }
        renderTimers();
      });
    });

    dock.querySelectorAll("[data-timer-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.timers = state.timers.filter((x) => String(x.id) !== btn.dataset.timerRemove);
        renderTimers();
      });
    });
  }

  // ---------- View Navigation ----------
  function setView(viewName, recipeId = null) {
    state.view = viewName;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    document.getElementById(`view-${viewName}`).classList.add("active");

    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.view === viewName);
    });

    if (viewName === "browse") {
      renderBrowse();
    } else if (viewName === "toc") {
      renderTOC();
    } else if (viewName === "index") {
      renderIndex();
    } else if (viewName === "detail" && recipeId) {
      openRecipeDetail(recipeId);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- Filter & Search Logic ----------
  function getFilteredRecipes() {
    const q = state.search.trim().toLowerCase();
    const list = getAllRecipes().filter((r) => {
      if (state.dietary && !matchesDietary(r, state.dietary)) return false;
      if (state.itemType !== "all" && r.item_type !== state.itemType) return false;
      if (state.cuisine && r.cuisine !== state.cuisine) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.maxTime && (r.total_time || 0) > Number(state.maxTime)) return false;
      if (state.spice !== "" && String(r.spice_level) !== state.spice) return false;
      if (state.tag && !(r.tags || []).includes(state.tag)) return false;

      if (q) {
        const ingText = (r.ingredients || [])
          .flatMap((g) => g.items.map((i) => `${i.item} ${i.note} ${i.jain_swap}`))
          .join(" ");
        const stepText = (r.method || [])
          .flatMap((p) => p.steps.map((s) => `${s.title} ${s.text} ${s.tips.join(" ")}`))
          .join(" ");
        const notesText = (r.chefs_notes || []).map((n) => `${n.label} ${n.text}`).join(" ");
        const haystack = [
          r.title,
          r.subtitle,
          r.cuisine,
          r.subcuisine,
          r.category,
          r.story,
          (r.dietary || []).join(" "),
          (r.tags || []).join(" "),
          (r.key_ingredients || []).join(" "),
          ingText,
          stepText,
          notesText,
        ]
          .join(" ")
          .toLowerCase();
        if (!q.split(/\s+/).every((word) => haystack.includes(word))) return false;
      }
      return true;
    });

    const courseOrder = DATA.cookbook.course_order || [];
    const prepOrder = DATA.cookbook.prep_order || [];

    list.sort((a, b) => {
      if (state.sort === "title") return a.title.localeCompare(b.title);
      if (state.sort === "time") return (a.total_time || 999) - (b.total_time || 999);
      if (state.sort === "calories") {
        const ca = a.nutrition && a.nutrition.calories != null ? a.nutrition.calories : 99999;
        const cb = b.nutrition && b.nutrition.calories != null ? b.nutrition.calories : 99999;
        return ca - cb;
      }
      if (state.sort === "protein") {
        const pa = a.nutrition && a.nutrition.protein_g != null ? a.nutrition.protein_g : -1;
        const pb = b.nutrition && b.nutrition.protein_g != null ? b.nutrition.protein_g : -1;
        return pb - pa;
      }
      if (state.sort === "rating") return (b.rating || 0) - (a.rating || 0);
      if (state.sort === "tested") {
        const da = (a.tested_dates || [])[0] || "";
        const db = (b.tested_dates || [])[0] || "";
        return db.localeCompare(da);
      }
      // Default: cuisine -> meal before prep -> course order -> title
      if (a.cuisine !== b.cuisine) return a.cuisine.localeCompare(b.cuisine);
      if (a.item_type !== b.item_type) return a.item_type === "meal" ? -1 : 1;
      const ord = a.item_type === "prep" ? prepOrder : courseOrder;
      const ia = ord.indexOf(a.category);
      const ib = ord.indexOf(b.category);
      if (ia !== ib) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return a.title.localeCompare(b.title);
    });
    return list;
  }

  // ---------- Populate Filter Controls ----------
  function populateFilterControls() {
    const recipes = getAllRecipes();
    const cuisines = [...new Set(recipes.map((r) => r.cuisine).filter(Boolean))].sort();
    const categories = [...new Set(recipes.map((r) => r.category).filter(Boolean))].sort();
    const tags = [...new Set(recipes.flatMap((r) => r.tags || []))].sort();

    // Hero stats
    const mealCount = recipes.filter((r) => r.item_type !== "prep").length;
    const prepCount = recipes.filter((r) => r.item_type === "prep").length;
    document.getElementById("heroStats").innerHTML = `
      <span class="hero-stat"><strong>${recipes.length}</strong> Recipe${recipes.length === 1 ? "" : "s"}</span>
      <span class="hero-stat"><strong>${cuisines.length}</strong> Cuisine${cuisines.length === 1 ? "" : "s"}</span>
      <span class="hero-stat"><strong>${mealCount}</strong> Meals · <strong>${prepCount}</strong> Prep Foundations</span>
    `;

    // Dietary pills
    const dietOptions = [
      { value: "", label: "All Diets", cls: "" },
      { value: "Veg", label: "Veg", emblem: "veg", activeCls: "active-veg" },
      { value: "NV", label: "Non-Veg", emblem: "nv", activeCls: "active-nv" },
      { value: "Jain", label: "Jain", emblem: "jain", activeCls: "active-jain" },
      { value: "Jain-Adaptable", label: "Jain-Adaptable", activeCls: "active-jain" },
      { value: "Vegan", label: "Vegan", activeCls: "active-veg" },
      { value: "Gluten-Free", label: "Gluten-Free", activeCls: "active" },
    ];

    const pillsWrap = document.getElementById("dietaryPills");
    pillsWrap.innerHTML = dietOptions
      .map((opt) => {
        const isActive = state.dietary === opt.value;
        const activeClass = isActive ? opt.activeCls || "active" : "";
        const emblem = opt.emblem ? `<span class="diet-emblem ${opt.emblem}"><i></i></span>` : "";
        return `<button class="filter-pill ${activeClass}" data-diet="${esc(opt.value)}">${emblem}${esc(opt.label)}</button>`;
      })
      .join("");

    pillsWrap.querySelectorAll(".filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.dietary = btn.dataset.diet;
        populateFilterControls();
        renderBrowse();
      });
    });

    // Selects
    const cSel = document.getElementById("cuisineSelect");
    cSel.innerHTML = `<option value="">All Cuisines</option>` + cuisines.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    cSel.value = state.cuisine;

    const catSel = document.getElementById("categorySelect");
    catSel.innerHTML = `<option value="">All Categories</option>` + categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    catSel.value = state.category;

    // Tags
    const tagStrip = document.getElementById("tagStrip");
    tagStrip.innerHTML = tags
      .map(
        (t) =>
          `<button class="tag-chip ${state.tag === t ? "active" : ""}" data-tag="${esc(t)}"># ${esc(t)}</button>`
      )
      .join("");
    tagStrip.querySelectorAll(".tag-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tag = state.tag === btn.dataset.tag ? "" : btn.dataset.tag;
        populateFilterControls();
        renderBrowse();
      });
    });
  }

  function hasActiveFilters() {
    return Boolean(
      state.search || state.dietary || state.itemType !== "all" || state.cuisine || state.category || state.maxTime || state.spice !== "" || state.tag
    );
  }

  // ---------- Render Browse Grid ----------
  function renderBrowse() {
    const filtered = getFilteredRecipes();
    const total = getAllRecipes().length;
    document.getElementById("resultsCount").textContent =
      total === 0
        ? "Your cookbook shelf is ready for its first recipes."
        : `Showing ${filtered.length} of ${total} recipe${total === 1 ? "" : "s"}`;

    document.getElementById("resetFiltersBtn").classList.toggle("hidden", !hasActiveFilters());

    const grid = document.getElementById("recipeGrid");
    if (!filtered.length) {
      grid.innerHTML = `
        <div class="empty-state">
          <h3>${total === 0 ? "Ready for Your First Tried & Tested Recipes" : "No Matching Recipes Found"}</h3>
          <p class="muted-small">${
            total === 0
              ? "Add your first Markdown recipe to <code>recipes/</code> and run <code>python build.py</code>, or click <strong>+ New</strong> above to draft one right now."
              : "Try widening your search terms or clearing a dietary/cuisine filter."
          }</p>
        </div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((r) => {
        const media = r.image
          ? `<img src="${esc(r.image)}" alt="${esc(r.title)}" loading="lazy" onerror="this.parentElement.innerHTML='<div class=card-placeholder><span>${esc(r.title)}</span></div>'" />`
          : `<div class="card-placeholder">
               <svg viewBox="0 0 48 48" width="42" height="42" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="24" cy="24" r="18" opacity="0.35"/><path d="M16 30c2-7 8-13 16-14-1 8-7 14-14 16z"/></svg>
               <span>${esc(r.cuisine)} · ${esc(r.category)}</span>
             </div>`;

        const refBadge = r.image && r.image_is_reference
          ? `<span class="ref-photo-ribbon">Reference photo · swap later</span>`
          : "";

        return `
          <article class="recipe-card" data-open-recipe="${esc(r.id)}" tabindex="0">
            <div class="card-media">
              ${media}
              <div class="card-badges-top">
                <span class="cuisine-pill">${esc(r.cuisine)}</span>
                ${r.item_type === "prep" ? `<span class="prep-pill">Prep Item</span>` : ""}
              </div>
              ${refBadge}
            </div>
            <div class="card-body">
              <div class="card-kicker">
                <span>${esc(r.category)}${r.subcuisine ? ` · ${esc(r.subcuisine)}` : ""}</span>
                <span>${renderSpiceMeter(r.spice_level)}</span>
              </div>
              <h3 class="card-title">${esc(r.title)}</h3>
              <p class="card-subtitle">${esc(r.subtitle || "")}</p>
              <div class="card-dietary-row">
                ${(r.dietary || []).map(renderDietaryBadge).join("")}
              </div>
              <div class="card-footer">
                <span>⏱ ${formatMinutes(r.total_time)} · ${esc(r.difficulty)}${r.nutrition && r.nutrition.calories != null ? ` · ~${r.nutrition.calories} kcal` : ""}</span>
                <span class="stars" title="${r.rating || 5}/5">${"★".repeat(r.rating || 5)}</span>
              </div>
            </div>
          </article>`;
      })
      .join("");

    grid.querySelectorAll("[data-open-recipe]").forEach((card) => {
      const open = () => setView("detail", card.dataset.openRecipe);
      card.addEventListener("click", open);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    });
  }

  // ---------- Render Stratified Table of Contents ----------
  function renderTOC() {
    const filterWrap = document.getElementById("tocDietaryFilter");
    const opts = [
      { value: "", label: "All Recipes" },
      { value: "Veg", label: "Veg Only", emblem: "veg", activeCls: "active-veg" },
      { value: "NV", label: "Non-Veg", emblem: "nv", activeCls: "active-nv" },
      { value: "Jain", label: "Jain", emblem: "jain", activeCls: "active-jain" },
      { value: "Jain-Adaptable", label: "Jain-Adaptable", activeCls: "active-jain" },
    ];
    filterWrap.innerHTML = opts
      .map((o) => {
        const isActive = state.tocDietary === o.value;
        const emblem = o.emblem ? `<span class="diet-emblem ${o.emblem}"><i></i></span>` : "";
        return `<button class="filter-pill ${isActive ? o.activeCls || "active" : ""}" data-toc-diet="${esc(o.value)}">${emblem}${esc(o.label)}</button>`;
      })
      .join("");

    filterWrap.querySelectorAll("[data-toc-diet]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tocDietary = btn.dataset.tocDiet;
        renderTOC();
      });
    });

    const recipes = getAllRecipes().filter((r) => matchesDietary(r, state.tocDietary));
    const container = document.getElementById("tocContainer");

    if (!recipes.length) {
      container.innerHTML = `<div class="empty-state"><h3>No recipes in this view yet</h3></div>`;
      return;
    }

    const byCuisine = {};
    for (const r of recipes) {
      (byCuisine[r.cuisine] = byCuisine[r.cuisine] || []).push(r);
    }

    const courseOrder = DATA.cookbook.course_order || [];
    const prepOrder = DATA.cookbook.prep_order || [];
    const roman = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

    const renderGroupBlock = (items, orderList) => {
      const byCat = {};
      for (const r of items) (byCat[r.category] = byCat[r.category] || []).push(r);
      const cats = Object.keys(byCat).sort((a, b) => {
        const ia = orderList.indexOf(a);
        const ib = orderList.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
      });
      return cats
        .map(
          (cat) => `
          <div class="toc-category">
            <h4>${esc(cat)}</h4>
            ${byCat[cat]
              .sort((a, b) => a.title.localeCompare(b.title))
              .map(
                (r) => `
                <div class="toc-entry" data-open-recipe="${esc(r.id)}">
                  <span class="toc-entry-name">${esc(r.title)}</span>
                  <span class="toc-dots"></span>
                  <span class="toc-entry-meta">
                    ${(r.dietary || []).map(renderDietaryEmblem).join("")}
                    <span>${formatMinutes(r.total_time)}</span>
                  </span>
                </div>`
              )
              .join("")}
          </div>`
        )
        .join("");
    };

    container.innerHTML = Object.keys(byCuisine)
      .sort()
      .map((cuisine, idx) => {
        const items = byCuisine[cuisine];
        const meals = items.filter((r) => r.item_type !== "prep");
        const preps = items.filter((r) => r.item_type === "prep");
        return `
          <section class="toc-chapter">
            <div class="toc-chapter-head">
              <h3 class="toc-chapter-title">Chapter ${roman[idx] || idx + 1} — ${esc(cuisine)}</h3>
              <span class="muted-small">${items.length} recipe${items.length === 1 ? "" : "s"}</span>
            </div>
            <div class="toc-split">
              ${
                meals.length
                  ? `<div><div class="toc-group-label">Meals &amp; Courses</div>${renderGroupBlock(meals, courseOrder)}</div>`
                  : ""
              }
              ${
                preps.length
                  ? `<div><div class="toc-group-label">Prep &amp; Pantry Foundations</div>${renderGroupBlock(preps, prepOrder)}</div>`
                  : ""
              }
            </div>
          </section>`;
      })
      .join("");

    container.querySelectorAll("[data-open-recipe]").forEach((el) => {
      el.addEventListener("click", () => setView("detail", el.dataset.openRecipe));
    });
  }

  // ---------- Render Index (A-Z, Ingredient, Dietary/Tags) ----------
  function renderIndex() {
    const recipes = getAllRecipes();
    const container = document.getElementById("indexContainer");

    if (!recipes.length) {
      container.innerHTML = `<div class="empty-state"><h3>Index will populate automatically as you add recipes</h3></div>`;
      return;
    }

    if (state.indexTab === "az") {
      const byLetter = {};
      for (const r of [...recipes].sort((a, b) => a.title.localeCompare(b.title))) {
        const ch = (r.title[0] || "#").toUpperCase();
        const key = /[A-Z]/.test(ch) ? ch : "#";
        (byLetter[key] = byLetter[key] || []).push(r);
      }
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
      container.innerHTML = `
        <div class="alpha-strip no-print">
          ${alphabet
            .map(
              (l) =>
                `<button class="alpha-btn" ${byLetter[l] ? `data-jump="${l}"` : "disabled"}>${l}</button>`
            )
            .join("")}
        </div>
        <div class="index-columns">
          ${Object.keys(byLetter)
            .sort()
            .map(
              (l) => `
              <div class="index-group" id="idx-${l}">
                <h3 class="index-letter">${l}</h3>
                ${byLetter[l]
                  .map(
                    (r) => `
                    <div class="index-item">
                      <button class="index-link" data-open-recipe="${esc(r.id)}">${esc(r.title)}</button>
                      <span class="index-sub">${esc(r.cuisine)} · ${r.item_type === "prep" ? "Prep: " : ""}${esc(r.category)} · ${(r.dietary || []).join(", ")}</span>
                    </div>`
                  )
                  .join("")}
              </div>`
            )
            .join("")}
        </div>`;

      container.querySelectorAll("[data-jump]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const target = document.getElementById(`idx-${btn.dataset.jump}`);
          if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      });
    } else if (state.indexTab === "ingredients") {
      const byIng = {};
      for (const r of recipes) {
        const keys = new Set(r.key_ingredients || []);
        for (const k of keys) {
          const clean = k.trim();
          if (clean) (byIng[clean] = byIng[clean] || []).push(r);
        }
      }
      const q = state.ingredientFilter.toLowerCase();
      const sortedIngs = Object.keys(byIng)
        .filter((k) => !q || k.toLowerCase().includes(q))
        .sort((a, b) => a.localeCompare(b));

      container.innerHTML = `
        <div class="ingredient-search-inline no-print">
          <input type="search" id="ingFilterInput" placeholder="Filter ingredient index (e.g., Sweet Potato, Cashews…)" value="${esc(state.ingredientFilter)}" />
        </div>
        <div class="ing-index-grid">
          ${sortedIngs
            .map(
              (ing) => `
              <div class="ing-index-card">
                <h4>${esc(ing)}</h4>
                <ul>
                  ${byIng[ing]
                    .sort((a, b) => a.title.localeCompare(b.title))
                    .map(
                      (r) =>
                        `<li><button class="index-link" data-open-recipe="${esc(r.id)}">${esc(r.title)}</button> <span class="index-sub">(${esc(r.cuisine)})</span></li>`
                    )
                    .join("")}
                </ul>
              </div>`
            )
            .join("")}
        </div>`;

      const inp = document.getElementById("ingFilterInput");
      if (inp) {
        inp.addEventListener("input", () => {
          state.ingredientFilter = inp.value;
          renderIndex();
          const newInp = document.getElementById("ingFilterInput");
          if (newInp) {
            newInp.focus();
            newInp.setSelectionRange(newInp.value.length, newInp.value.length);
          }
        });
      }
    } else {
      // Dietary & Tags Index
      const byDiet = {};
      const byTag = {};
      for (const r of recipes) {
        for (const d of r.dietary || []) (byDiet[d] = byDiet[d] || []).push(r);
        for (const t of r.tags || []) (byTag[t] = byTag[t] || []).push(r);
      }

      container.innerHTML = `
        <h3 class="index-letter">By Dietary Mark</h3>
        <div class="ing-index-grid" style="margin-bottom:32px;">
          ${Object.keys(byDiet)
            .sort()
            .map(
              (d) => `
              <div class="ing-index-card">
                <h4>${renderDietaryEmblem(d)} ${esc(d)} (${byDiet[d].length})</h4>
                <ul>
                  ${byDiet[d]
                    .map((r) => `<li><button class="index-link" data-open-recipe="${esc(r.id)}">${esc(r.title)}</button></li>`)
                    .join("")}
                </ul>
              </div>`
            )
            .join("")}
        </div>
        <h3 class="index-letter">By Tag</h3>
        <div class="ing-index-grid">
          ${Object.keys(byTag)
            .sort()
            .map(
              (t) => `
              <div class="ing-index-card">
                <h4># ${esc(t)} (${byTag[t].length})</h4>
                <ul>
                  ${byTag[t]
                    .map((r) => `<li><button class="index-link" data-open-recipe="${esc(r.id)}">${esc(r.title)}</button></li>`)
                    .join("")}
                </ul>
              </div>`
            )
            .join("")}
        </div>`;
    }

    container.querySelectorAll("[data-open-recipe]").forEach((el) => {
      el.addEventListener("click", () => setView("detail", el.dataset.openRecipe));
    });
  }

  // ---------- Recipe Detail View ----------
  function openRecipeDetail(id) {
    const recipe = getAllRecipes().find((r) => r.id === id);
    if (!recipe) {
      setView("browse");
      return;
    }
    if (state.activeRecipeId !== id) {
      state.activeRecipeId = id;
      state.scale = 1;
      state.unitMode = "original";
      state.showJainSwaps = false;
      state.checkedIngredients = new Set();
      state.doneSteps = new Set();
    }
    renderRecipeDetail(recipe);
  }

  function renderIngredientsHTML(recipe) {
    let idx = 0;
    return (recipe.ingredients || [])
      .map((grp) => {
        const heading = grp.group ? `<div class="ing-group-title">${esc(grp.group)}</div>` : "";
        const rows = grp.items
          .map((item) => {
            const key = `ing-${idx++}`;
            const checked = state.checkedIngredients.has(key);
            let qtyHtml = "";
            if (item.scalable && item.amount != null) {
              const scaled = item.amount * state.scale;
              const conv = convertUnit(scaled, item.unit, state.unitMode);
              qtyHtml = `<span class="ing-qty">${formatFraction(conv.amount)}${conv.unit ? " " + esc(conv.unit) : ""}</span> `;
            } else if (item.amount_raw || item.unit) {
              qtyHtml = `<span class="ing-qty">${esc(item.amount_raw)} ${esc(item.unit)}</span> `;
            }
            const jainHtml =
              state.showJainSwaps && item.jain_swap
                ? `<span class="jain-swap-note">✦ Jain swap: ${esc(item.jain_swap)}</span>`
                : "";
            return `
              <li class="ing-row ${checked ? "checked" : ""}">
                <input type="checkbox" data-ing-key="${key}" ${checked ? "checked" : ""} />
                <div class="ing-text">
                  ${qtyHtml}${esc(item.item)}${item.note ? ` <span class="ing-note">— ${esc(item.note)}</span>` : ""}
                  ${jainHtml}
                </div>
              </li>`;
          })
          .join("");
        return `${heading}<ul class="ing-list">${rows}</ul>`;
      })
      .join("");
  }

  function renderNutritionHTML(recipe) {
    const n = recipe.nutrition;
    if (!n || (n.calories == null && n.protein_g == null && n.carbs_g == null && n.fat_g == null)) {
      return "";
    }
    const fmtVal = (v, unit = "") => (v == null || v === "" ? "—" : `${v}${unit}`);
    const pCal = (Number(n.protein_g) || 0) * 4;
    const cGram = n.net_carbs_g != null ? Number(n.net_carbs_g) : (Number(n.carbs_g) || 0);
    const cCal = Math.max(0, cGram) * 4;
    const fCal = (Number(n.fat_g) || 0) * 9;
    const macroSum = pCal + cCal + fCal;
    const pPct = macroSum > 0 ? Math.round((pCal / macroSum) * 100) : 0;
    const cPct = macroSum > 0 ? Math.round((cCal / macroSum) * 100) : 0;
    const fPct = macroSum > 0 ? Math.max(0, 100 - pPct - cPct) : 0;

    return `
      <div class="panel-card nutrition-panel">
        <div class="nutrition-header">
          <div>
            <h3 class="panel-heading" style="margin-bottom:2px;">Nutrition per Serving</h3>
            <p class="muted-small">Values remain per individual serving regardless of batch scaling</p>
          </div>
          ${n.calories != null ? `<div class="nutrition-kcal-badge"><strong>~${esc(n.calories)}</strong><span>kcal</span></div>` : ""}
        </div>

        <div class="nutrition-grid">
          <div class="nut-tile nut-protein">
            <span class="nut-val">${esc(fmtVal(n.protein_g, "g"))}</span>
            <span class="nut-lbl">Protein</span>
          </div>
          <div class="nut-tile nut-carbs">
            <span class="nut-val">${esc(fmtVal(n.carbs_g, "g"))}</span>
            <span class="nut-lbl">Total Carbs</span>
          </div>
          <div class="nut-tile">
            <span class="nut-val">${esc(fmtVal(n.fiber_g, "g"))}</span>
            <span class="nut-lbl">Fiber</span>
          </div>
          <div class="nut-tile">
            <span class="nut-val">${esc(fmtVal(n.net_carbs_g, "g"))}</span>
            <span class="nut-lbl">Net Carbs</span>
          </div>
          <div class="nut-tile nut-fat">
            <span class="nut-val">${esc(fmtVal(n.fat_g, "g"))}</span>
            <span class="nut-lbl">Fat</span>
          </div>
          <div class="nut-tile">
            <span class="nut-val">${esc(fmtVal(n.sodium_mg, " mg"))}</span>
            <span class="nut-lbl">Sodium</span>
          </div>
        </div>

        ${
          macroSum > 0
            ? `<div class="macro-bar-wrap" aria-label="Macro calorie split">
                 <div class="macro-bar">
                   <span class="macro-seg seg-protein" style="width:${pPct}%" title="Protein ${pPct}%"></span>
                   <span class="macro-seg seg-carbs" style="width:${cPct}%" title="Net Carbs ${cPct}%"></span>
                   <span class="macro-seg seg-fat" style="width:${fPct}%" title="Fat ${fPct}%"></span>
                 </div>
                 <div class="macro-legend">
                   <span><i class="dot-protein"></i> Protein ${pPct}%</span>
                   <span><i class="dot-carbs"></i> Carbs ${cPct}%</span>
                   <span><i class="dot-fat"></i> Fat ${fPct}%</span>
                 </div>
               </div>`
            : ""
        }

        ${n.note ? `<p class="nutrition-note">${esc(n.note)}</p>` : ""}
        <p class="nutrition-disclaimer">Estimated from standard USDA/ingredient profiles; actual values vary by brand and exact portion.</p>
      </div>`;
  }

  function renderRecipeDetail(recipe) {
    const container = document.getElementById("recipeDetailContainer");
    const allRecipes = getAllRecipes();
    const hasJainSwaps = (recipe.ingredients || []).some((g) => g.items.some((i) => i.jain_swap));
    const scaledServings = formatFraction((recipe.servings || 4) * state.scale);

    // Merge local quick-logs with Markdown tasting log
    const localLogs = loadJson(STORAGE_KEYS.logs, {})[recipe.id] || [];
    const savedAuthor = localStorage.getItem(STORAGE_KEYS.author) || "";
    const combinedLogs = [
      ...(recipe.tasting_log || []).map((n) => ({ ...n, isLocal: false })),
      ...localLogs.map((n) => ({ ...n, isLocal: true })),
    ];

    const mediaHtml = recipe.image
      ? `<img src="${esc(recipe.image)}" alt="${esc(recipe.title)}" />
         ${
           recipe.image_is_reference
             ? `<div class="detail-photo-note no-print">Reference image · Drop your own photo into <code>Cookbook/images/</code> and update <code>${esc(recipe.file || "recipes/")}</code> anytime.</div>`
             : recipe.image_credit
             ? `<div class="detail-photo-note">${esc(recipe.image_credit)}</div>`
             : ""
         }`
      : `<div class="card-placeholder">
           <svg viewBox="0 0 48 48" width="54" height="54" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="24" cy="24" r="18" opacity="0.35"/><path d="M16 30c2-7 8-13 16-14-1 8-7 14-14 16z"/></svg>
           <span>Add your photo in images/</span>
         </div>`;

    let stepNum = 0;
    const methodHtml = (recipe.method || [])
      .map((phase) => {
        const pHead = phase.phase ? `<h3 class="phase-heading">${esc(phase.phase)}</h3>` : "";
        const steps = phase.steps
          .map((s) => {
            stepNum += 1;
            const n = stepNum;
            const isDone = state.doneSteps.has(n);
            const timerBtn =
              s.timer_seconds > 0
                ? `<div><button class="timer-trigger no-print" data-start-timer="${s.timer_seconds}" data-timer-label="Step ${n}: ${esc(s.title || recipe.title)}">⏱ Start ${esc(s.timer_label)} timer</button></div>`
                : "";
            const tipsHtml = (s.tips || [])
              .map((tip) => `<div class="chef-tip"><strong>Chef's Tip:</strong> ${esc(tip)}</div>`)
              .join("");
            return `
              <div class="step-card ${isDone ? "done" : ""}" data-step-num="${n}">
                <div class="step-num" title="Click to mark step done">${isDone ? "✓" : n}</div>
                <div class="step-content">
                  ${s.title ? `<span class="step-title">${esc(s.title)}:</span>` : ""}
                  <span>${esc(s.text)}</span>
                  ${timerBtn}
                  ${tipsHtml}
                </div>
              </div>`;
          })
          .join("");
        return pHead + steps;
      })
      .join("");

    const relatedPrepChips = (recipe.related_prep || [])
      .map((slug) => {
        const target = allRecipes.find((x) => x.id === slug);
        if (target) {
          return `<button class="chip-link" data-jump-recipe="${esc(target.id)}">🧂 ${esc(target.title)}</button>`;
        }
        return `<span class="chip-link">🧂 ${esc(slug.replace(/-/g, " "))}</span>`;
      })
      .join("");

    container.innerHTML = `
      <div class="detail-topbar no-print">
        <div class="breadcrumb">
          <button class="text-btn" id="backToBrowseBtn">← All Recipes</button>
          <span>/</span>
          <span>${esc(recipe.cuisine)}</span>
          <span>/</span>
          <span>${recipe.item_type === "prep" ? "Prep & Pantry" : "Meals"}</span>
          <span>/</span>
          <span>${esc(recipe.category)}</span>
        </div>
        <div class="detail-actions">
          <button class="btn-primary" id="startCookModeBtn">🍳 Cook Mode</button>
          <button class="btn-outline" id="addToShoppingBtn">+ Shopping List</button>
          <button class="btn-outline" id="printRecipeBtn">🖨 Print / PDF</button>
        </div>
      </div>

      <section class="detail-hero">
        <div class="detail-hero-media">${mediaHtml}</div>
        <div class="detail-hero-info">
          <div class="detail-kicker">${esc(recipe.cuisine)}${recipe.subcuisine ? ` · ${esc(recipe.subcuisine)}` : ""} · ${recipe.item_type === "prep" ? "Prep Foundation" : esc(recipe.category)}</div>
          <h1 class="detail-title">${esc(recipe.title)}</h1>
          ${recipe.subtitle ? `<p class="detail-subtitle">${esc(recipe.subtitle)}</p>` : ""}
          <div class="card-dietary-row">${(recipe.dietary || []).map(renderDietaryBadge).join("")}</div>
          <div class="detail-rating-row">
            <span class="stars">${"★".repeat(recipe.rating || 5)}</span>
            <span>Spice: ${renderSpiceMeter(recipe.spice_level)}</span>
            <span>Source: ${esc(recipe.source)}</span>
          </div>
          <div class="tag-strip" style="margin-top:6px;">
            ${(recipe.tags || []).map((t) => `<span class="tag-chip" data-filter-tag="${esc(t)}"># ${esc(t)}</span>`).join("")}
          </div>
        </div>
      </section>

      <div class="meta-ribbon">
        <div class="meta-cell"><span class="meta-label">Prep</span><span class="meta-val">${formatMinutes(recipe.prep_time)}</span></div>
        <div class="meta-cell"><span class="meta-label">Cook</span><span class="meta-val">${formatMinutes(recipe.cook_time)}</span></div>
        ${recipe.rest_time ? `<div class="meta-cell"><span class="meta-label">Rest / Marinate</span><span class="meta-val">${formatMinutes(recipe.rest_time)}</span></div>` : ""}
        <div class="meta-cell"><span class="meta-label">Total Time</span><span class="meta-val">${formatMinutes(recipe.total_time)}</span></div>
        <div class="meta-cell"><span class="meta-label">Yield</span><span class="meta-val" id="yieldDisplay">${scaledServings} ${esc(recipe.servings_unit)}</span></div>
        ${
          recipe.nutrition && recipe.nutrition.calories != null
            ? `<div class="meta-cell"><span class="meta-label">Per Serving</span><span class="meta-val">~${esc(recipe.nutrition.calories)} kcal${recipe.nutrition.protein_g != null ? ` · ${esc(recipe.nutrition.protein_g)}g P` : ""}</span></div>`
            : ""
        }
        <div class="meta-cell"><span class="meta-label">Difficulty</span><span class="meta-val">${esc(recipe.difficulty)}</span></div>
        ${recipe.tested_dates && recipe.tested_dates.length ? `<div class="meta-cell"><span class="meta-label">Last Tested</span><span class="meta-val">${esc(recipe.tested_dates[0])}</span></div>` : ""}
      </div>

      ${
        recipe.story
          ? `<div class="story-box">${recipe.story
              .split(/\n\n+/)
              .map((p) => `<p>${esc(p)}</p>`)
              .join("")}</div>`
          : ""
      }

      <div class="recipe-spread">
        <aside class="panel-card ingredients-panel">
          <h2 class="panel-heading">Ingredients</h2>
          <div class="scaler-bar no-print">
            <div class="scaler-row">
              <span style="font-size:0.78rem;font-weight:600;color:var(--ink-soft);">Scale Yield</span>
              <div class="scaler-pills">
                ${[0.5, 1, 1.5, 2, 3]
                  .map(
                    (s) =>
                      `<button class="scale-btn ${state.scale === s ? "active" : ""}" data-scale="${s}">${s}×</button>`
                  )
                  .join("")}
              </div>
            </div>
            <div class="scaler-row">
              <span style="font-size:0.78rem;font-weight:600;color:var(--ink-soft);">Units</span>
              <div class="scaler-pills">
                ${[
                  ["original", "Orig"],
                  ["metric", "Metric"],
                  ["us", "US"],
                ]
                  .map(
                    ([val, lbl]) =>
                      `<button class="scale-btn ${state.unitMode === val ? "active" : ""}" data-unit="${val}">${lbl}</button>`
                  )
                  .join("")}
              </div>
            </div>
          </div>
          ${
            hasJainSwaps
              ? `<label class="jain-toggle-row no-print">
                   <input type="checkbox" id="jainSwapToggle" ${state.showJainSwaps ? "checked" : ""} />
                   <span>Highlight Jain Substitutions</span>
                 </label>`
              : ""
          }
          <div id="ingredientsListWrap">${renderIngredientsHTML(recipe)}</div>
        </aside>

        <div class="panel-card">
          <h2 class="panel-heading">Method</h2>
          ${methodHtml || `<p class="muted-small">No steps recorded yet.</p>`}
        </div>
      </div>

      <div class="detail-extras">
        ${renderNutritionHTML(recipe)}

        ${
          recipe.chefs_notes && recipe.chefs_notes.length
            ? `<div class="panel-card">
                 <h3 class="panel-heading">Chef's Notes</h3>
                 <ul class="notes-list">
                   ${recipe.chefs_notes
                     .map((n) => `<li>${n.label ? `<strong>${esc(n.label)}:</strong> ` : ""}${esc(n.text)}</li>`)
                     .join("")}
                 </ul>
               </div>`
            : ""
        }

        ${
          recipe.dietary_adaptations && recipe.dietary_adaptations.length
            ? `<div class="panel-card">
                 <h3 class="panel-heading">Dietary &amp; Jain Adaptations</h3>
                 <ul class="notes-list">
                   ${recipe.dietary_adaptations
                     .map((n) => `<li>${n.label ? `<strong>${esc(n.label)}:</strong> ` : ""}${esc(n.text)}</li>`)
                     .join("")}
                 </ul>
               </div>`
            : ""
        }

        ${
          (recipe.pairings && recipe.pairings.length) || relatedPrepChips
            ? `<div class="panel-card">
                 <h3 class="panel-heading">Pairings &amp; Linked Prep</h3>
                 ${
                   relatedPrepChips
                     ? `<div style="margin-bottom:12px;"><div class="toc-group-label">Prep Foundations Used</div>${relatedPrepChips}</div>`
                     : ""
                 }
                 ${
                   recipe.pairings && recipe.pairings.length
                     ? `<div><div class="toc-group-label">Serve Alongside</div>${recipe.pairings
                         .map((p) => `<span class="chip-link">🍽 ${esc(p)}</span>`)
                         .join("")}</div>`
                     : ""
                 }
               </div>`
            : ""
        }

        <div class="panel-card">
          <div class="panel-heading-row">
            <h3 class="panel-heading">Tried &amp; Tested Kitchen Log</h3>
            <button type="button" class="btn-outline btn-sm no-print" id="copyLogMdBtn" title="Copy all kitchen log entries formatted for your recipe .md file" ${combinedLogs.length ? "" : "disabled"}>Copy Log as Markdown</button>
          </div>
          ${
            combinedLogs.length
              ? `<ul class="notes-list">${combinedLogs
                  .map(
                    (n) =>
                      `<li>${n.label ? `<strong>${esc(n.label)}:</strong> ` : ""}${esc(n.text)}${
                        n.isLocal ? ` <span class="local-note-tag no-print" title="Saved in this browser only — send via WhatsApp/Email or copy as Markdown to add permanently">browser</span>` : ""
                      }</li>`
                  )
                  .join("")}</ul>`
              : `<p class="muted-small">No tasting notes logged yet.</p>`
          }
          <form class="quick-log-form no-print" id="quickLogForm">
            <input type="text" id="quickLogAuthor" class="quick-log-author" placeholder="Your name" value="${esc(savedAuthor)}" aria-label="Your name" />
            <input type="text" id="quickLogInput" placeholder="Log today's tweak or tasting note…" required />
            <button type="submit" class="btn-outline">+ Log</button>
          </form>
          <div class="log-share-bar no-print">
            <span class="muted-small">Share notes for the family cookbook:</span>
            <div class="log-share-btns">
              <button type="button" class="btn-outline btn-sm btn-whatsapp" id="shareLogWaBtn" title="Send your tasting note via WhatsApp">Send via WhatsApp</button>
              <button type="button" class="btn-outline btn-sm" id="shareLogEmailBtn" title="Send your tasting note via Email">Send via Email</button>
            </div>
          </div>
        </div>
      </div>
    `;

    // Wire Detail Events
    document.getElementById("backToBrowseBtn").addEventListener("click", () => setView("browse"));
    document.getElementById("printRecipeBtn").addEventListener("click", () => window.print());
    document.getElementById("startCookModeBtn").addEventListener("click", () => openCookMode(recipe));
    document.getElementById("addToShoppingBtn").addEventListener("click", () => addRecipeToShopping(recipe));

    container.querySelectorAll("[data-scale]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.scale = Number(btn.dataset.scale);
        renderRecipeDetail(recipe);
      });
    });

    container.querySelectorAll("[data-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.unitMode = btn.dataset.unit;
        renderRecipeDetail(recipe);
      });
    });

    const jainToggle = document.getElementById("jainSwapToggle");
    if (jainToggle) {
      jainToggle.addEventListener("change", () => {
        state.showJainSwaps = jainToggle.checked;
        renderRecipeDetail(recipe);
      });
    }

    container.querySelectorAll("[data-ing-key]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) state.checkedIngredients.add(cb.dataset.ingKey);
        else state.checkedIngredients.delete(cb.dataset.ingKey);
        cb.closest(".ing-row").classList.toggle("checked", cb.checked);
      });
    });

    container.querySelectorAll(".step-num").forEach((numEl) => {
      numEl.addEventListener("click", () => {
        const card = numEl.closest(".step-card");
        const n = Number(card.dataset.stepNum);
        if (state.doneSteps.has(n)) state.doneSteps.delete(n);
        else state.doneSteps.add(n);
        renderRecipeDetail(recipe);
      });
    });

    container.querySelectorAll("[data-start-timer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        startTimer(Number(btn.dataset.startTimer), btn.dataset.timerLabel);
      });
    });

    container.querySelectorAll("[data-jump-recipe]").forEach((btn) => {
      btn.addEventListener("click", () => setView("detail", btn.dataset.jumpRecipe));
    });

    container.querySelectorAll("[data-filter-tag]").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.tag = chip.dataset.filterTag;
        populateFilterControls();
        setView("browse");
      });
    });

    const copyLogBtn = document.getElementById("copyLogMdBtn");
    if (copyLogBtn) {
      copyLogBtn.addEventListener("click", async () => {
        if (!combinedLogs.length) {
          showToast("No kitchen log notes to copy yet.");
          return;
        }
        const mdLines = [
          "## Tried & Tested Log",
          ...combinedLogs.map((n) => (n.label ? `- **${n.label}:** ${n.text}` : `- ${n.text}`)),
        ].join("\n");
        let copied = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(mdLines);
            copied = true;
          }
        } catch {}
        if (!copied) {
          const ta = document.createElement("textarea");
          ta.value = mdLines;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          try {
            document.execCommand("copy");
            copied = true;
          } catch {}
          ta.remove();
        }
        if (copied) {
          const orig = copyLogBtn.textContent;
          copyLogBtn.textContent = "Copied ✓";
          showToast("Kitchen log copied as Markdown!");
          setTimeout(() => {
            if (copyLogBtn) copyLogBtn.textContent = orig;
          }, 2000);
        } else {
          showToast("Could not copy automatically — please copy from the log list.");
        }
      });
    }

    function buildLogSharePayload() {
      const pendingText = (document.getElementById("quickLogInput")?.value || "").trim();
      const author = (document.getElementById("quickLogAuthor")?.value || "").trim();
      const today = new Date().toISOString().slice(0, 10);
      const notesToShare = localLogs.length ? [...localLogs] : [...combinedLogs];
      if (pendingText) {
        const lbl = author ? `${today} · ${author}` : today;
        notesToShare.push({ label: lbl, text: pendingText });
      }
      if (!notesToShare.length) return null;
      const lines = [
        `Kitchen Note for: ${recipe.title}`,
        `File: ${recipe.file || `recipes/${recipe.id}.md`}`,
        "",
        ...notesToShare.map((n) => (n.label ? `- **${n.label}:** ${n.text}` : `- ${n.text}`)),
      ];
      return lines.join("\n");
    }

    const shareLogWaBtn = document.getElementById("shareLogWaBtn");
    if (shareLogWaBtn) {
      shareLogWaBtn.addEventListener("click", () => {
        const msg = buildLogSharePayload();
        if (!msg) {
          showToast("Type or log a note first before sharing.");
          return;
        }
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      });
    }

    const shareLogEmailBtn = document.getElementById("shareLogEmailBtn");
    if (shareLogEmailBtn) {
      shareLogEmailBtn.addEventListener("click", () => {
        const msg = buildLogSharePayload();
        if (!msg) {
          showToast("Type or log a note first before sharing.");
          return;
        }
        const subject = `Kitchen Note: ${recipe.title} (Nathani Family Recipes)`;
        window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(msg)}`;
      });
    }

    document.getElementById("quickLogForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("quickLogInput");
      const authorInput = document.getElementById("quickLogAuthor");
      const text = input.value.trim();
      if (!text) return;
      const author = (authorInput?.value || "").trim();
      if (author) localStorage.setItem(STORAGE_KEYS.author, author);
      const today = new Date().toISOString().slice(0, 10);
      const label = author ? `${today} · ${author}` : today;
      const allLogs = loadJson(STORAGE_KEYS.logs, {});
      allLogs[recipe.id] = allLogs[recipe.id] || [];
      allLogs[recipe.id].push({ label, text });
      saveJson(STORAGE_KEYS.logs, allLogs);
      showToast("Tasting note saved! Tap WhatsApp or Email to share with the family.");
      renderRecipeDetail(recipe);
    });
  }

  // ---------- Cook Mode ----------
  function getFlatSteps(recipe) {
    const out = [];
    for (const p of recipe.method || []) {
      for (const s of p.steps || []) {
        out.push({ phase: p.phase, ...s });
      }
    }
    return out;
  }

  function openCookMode(recipe) {
    const steps = getFlatSteps(recipe);
    if (!steps.length) {
      showToast("No method steps available for Cook Mode.");
      return;
    }
    state.cookStepIndex = 0;
    document.getElementById("cookModeTitle").textContent = recipe.title;
    document.getElementById("cookModeOverlay").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    renderCookMode(recipe);
  }

  function renderCookMode(recipe) {
    const steps = getFlatSteps(recipe);
    const idx = Math.max(0, Math.min(steps.length - 1, state.cookStepIndex));
    state.cookStepIndex = idx;
    const step = steps[idx];

    document.getElementById("cookIngSidebar").innerHTML = `
      <h3 class="panel-heading" style="font-size:1.35rem;">Ingredients (${state.scale}×)</h3>
      ${renderIngredientsHTML(recipe)}`;

    document.getElementById("cookProgress").innerHTML = `<div class="cook-progress-fill" style="width:${((idx + 1) / steps.length) * 100}%"></div>`;
    document.getElementById("cookStepCounter").textContent = `Step ${idx + 1} of ${steps.length}`;
    document.getElementById("cookPrevBtn").disabled = idx === 0;
    document.getElementById("cookNextBtn").textContent = idx === steps.length - 1 ? "Finish ✓" : "Next Step →";

    document.getElementById("cookStepCard").innerHTML = `
      ${step.phase ? `<div class="cook-step-phase">${esc(step.phase)}</div>` : ""}
      ${step.title ? `<div style="font-weight:700;font-size:1.1rem;margin-bottom:8px;">${esc(step.title)}</div>` : ""}
      <p class="cook-step-text">${esc(step.text)}</p>
      ${
        step.timer_seconds > 0
          ? `<button class="timer-trigger" id="cookTimerBtn">⏱ Start ${esc(step.timer_label)} Timer</button>`
          : ""
      }
      ${(step.tips || []).map((tip) => `<div class="chef-tip" style="margin-top:16px;"><strong>Chef's Tip:</strong> ${esc(tip)}</div>`).join("")}
    `;

    const tBtn = document.getElementById("cookTimerBtn");
    if (tBtn) {
      tBtn.addEventListener("click", () => startTimer(step.timer_seconds, `Step ${idx + 1}: ${step.title || recipe.title}`));
    }
  }

  function closeCookMode() {
    document.getElementById("cookModeOverlay").classList.add("hidden");
    document.body.style.overflow = "";
  }

  // ---------- Shopping List ----------
  function addRecipeToShopping(recipe) {
    const items = (recipe.ingredients || []).flatMap((g) => g.items);
    for (const item of items) {
      let qty = "";
      if (item.scalable && item.amount != null) {
        const conv = convertUnit(item.amount * state.scale, item.unit, state.unitMode);
        qty = `${formatFraction(conv.amount)}${conv.unit ? " " + conv.unit : ""}`;
      }
      state.shoppingList.push({
        id: `${recipe.id}-${Math.random().toString(36).slice(2, 8)}`,
        recipeTitle: recipe.title,
        text: `${qty ? qty + " " : ""}${item.item}`,
        checked: false,
      });
    }
    saveJson(STORAGE_KEYS.shopping, state.shoppingList);
    updateShoppingBadge();
    showToast(`Added ${items.length} items from ${recipe.title} to shopping list`);
  }

  function updateShoppingBadge() {
    const unchecked = state.shoppingList.filter((i) => !i.checked).length;
    const badge = document.getElementById("shoppingCount");
    badge.textContent = unchecked;
    badge.classList.toggle("hidden", unchecked === 0);
  }

  function renderShoppingDrawer() {
    const body = document.getElementById("shoppingListBody");
    const sub = document.getElementById("shoppingSubtitle");
    if (!state.shoppingList.length) {
      sub.textContent = "Your basket is empty";
      body.innerHTML = `<p class="muted-small">Open any recipe and click <strong>+ Shopping List</strong> to collect ingredients (scaled to your chosen serving size).</p>`;
      return;
    }
    sub.textContent = `${state.shoppingList.filter((x) => !x.checked).length} item(s) remaining`;
    const grouped = {};
    for (const item of state.shoppingList) {
      (grouped[item.recipeTitle] = grouped[item.recipeTitle] || []).push(item);
    }
    body.innerHTML = Object.entries(grouped)
      .map(
        ([title, items]) => `
        <div class="ing-group-title">${esc(title)}</div>
        <ul class="ing-list">
          ${items
            .map(
              (item) => `
              <li class="ing-row ${item.checked ? "checked" : ""}">
                <input type="checkbox" data-shop-id="${esc(item.id)}" ${item.checked ? "checked" : ""} />
                <span class="ing-text">${esc(item.text)}</span>
              </li>`
            )
            .join("")}
        </ul>`
      )
      .join("");

    body.querySelectorAll("[data-shop-id]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const found = state.shoppingList.find((x) => x.id === cb.dataset.shopId);
        if (found) found.checked = cb.checked;
        saveJson(STORAGE_KEYS.shopping, state.shoppingList);
        updateShoppingBadge();
        renderShoppingDrawer();
      });
    });
  }

  // ---------- New Recipe Builder Modal ----------
  function formToRecipeAndMd(form) {
    const fd = new FormData(form);
    const title = String(fd.get("title") || "").trim();
    const author = String(fd.get("author") || "").trim();
    if (author) localStorage.setItem(STORAGE_KEYS.author, author);
    const sourceLabel = author ? `Contributed by ${author} · Nathani Family Kitchen` : "Nathani Family Kitchen";
    const id = slugify(title);
    const today = new Date().toISOString().slice(0, 10);
    const dietary = String(fd.get("dietary") || "").split(",").map((s) => s.trim()).filter(Boolean);
    const tags = String(fd.get("tags") || "").split(",").map((s) => s.trim()).filter(Boolean);
    const keyIngs = String(fd.get("key_ingredients") || "").split(",").map((s) => s.trim()).filter(Boolean);
    const prep = Number(fd.get("prep_time")) || 0;
    const cook = Number(fd.get("cook_time")) || 0;
    const servings = Number(fd.get("servings")) || 4;
    const spice = Number(fd.get("spice_level")) || 0;
    const ingLines = String(fd.get("ingredients") || "").split("\n").map((s) => s.trim()).filter(Boolean);
    const stepLines = String(fd.get("method") || "").split("\n").map((s) => s.trim()).filter(Boolean);

    const optNum = (name) => {
      const raw = String(fd.get(name) || "").trim();
      if (!raw) return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    };
    const nCal = optNum("calories");
    const nPro = optNum("protein_g");
    const nCarb = optNum("carbs_g");
    const nFib = optNum("fiber_g");
    const nFat = optNum("fat_g");
    const nSod = optNum("sodium_mg");
    const hasNut = [nCal, nPro, nCarb, nFib, nFat, nSod].some((v) => v != null);
    const nNet = nCarb != null && nFib != null ? Math.round(Math.max(0, nCarb - nFib) * 10) / 10 : null;
    const nutritionObj = hasNut
      ? { calories: nCal, protein_g: nPro, carbs_g: nCarb, fiber_g: nFib, net_carbs_g: nNet, fat_g: nFat, sodium_mg: nSod, note: "Per serving (estimate)" }
      : null;
    const nutritionYaml = hasNut
      ? `\nnutrition:${nCal != null ? `\n  calories: ${nCal}` : ""}${nPro != null ? `\n  protein_g: ${nPro}` : ""}${nCarb != null ? `\n  carbs_g: ${nCarb}` : ""}${nFib != null ? `\n  fiber_g: ${nFib}` : ""}${nFat != null ? `\n  fat_g: ${nFat}` : ""}${nSod != null ? `\n  sodium_mg: ${nSod}` : ""}\n  note: Per serving (estimate)`
      : "";

    const md = `---
id: ${id}
title: ${title}
subtitle: ${String(fd.get("subtitle") || "").trim()}
cuisine: ${String(fd.get("cuisine") || "Indian").trim()}
subcuisine: ${String(fd.get("subcuisine") || "").trim()}
item_type: ${String(fd.get("item_type") || "meal")}
category: ${String(fd.get("category") || "Mains")}
dietary: [${dietary.join(", ")}]
tags: [${tags.join(", ")}]
spice_level: ${spice}
prep_time: ${prep}
cook_time: ${cook}
rest_time: 0
servings: ${servings}
servings_unit: servings
difficulty: Medium
rating: 5
tested_dates: [${today}]
source: ${sourceLabel}
image:
image_is_reference: false
key_ingredients: [${keyIngs.join(", ")}]
related_prep: []
pairings: []${nutritionYaml}
---

## Story
${String(fd.get("story") || "").trim()}

## Ingredients
${ingLines.map((l) => `- ${l}`).join("\n")}

## Method
${stepLines.map((l, i) => `${i + 1}. ${l}`).join("\n")}

## Tried & Tested Log
- **${author ? `${today} · ${author}` : today}:** Contributed to Nathani Family Recipes cookbook.
`;

    const recipeObj = {
      id,
      file: `recipes/${id}.md`,
      title,
      subtitle: String(fd.get("subtitle") || "").trim(),
      cuisine: String(fd.get("cuisine") || "Indian").trim(),
      subcuisine: String(fd.get("subcuisine") || "").trim(),
      item_type: String(fd.get("item_type") || "meal"),
      category: String(fd.get("category") || "Mains"),
      dietary,
      tags,
      spice_level: spice,
      prep_time: prep,
      cook_time: cook,
      rest_time: 0,
      total_time: prep + cook,
      servings,
      servings_unit: "servings",
      difficulty: "Medium",
      rating: 5,
      tested_dates: [today],
      source: `${sourceLabel} (Browser Draft)`,
      image: "",
      image_is_reference: false,
      key_ingredients: keyIngs,
      related_prep: [],
      pairings: [],
      nutrition: nutritionObj,
      story: String(fd.get("story") || "").trim(),
      ingredients: [
        {
          group: "",
          items: ingLines.map((raw) => {
            if (raw.includes("|")) {
              const p = raw.split("|").map((x) => x.trim());
              const num = parseFloat(p[0]);
              return {
                amount: isNaN(num) ? null : num,
                amount_raw: p[0] || "",
                unit: p[1] || "",
                item: p[2] || "",
                note: p[3] || "",
                jain_swap: "",
                scalable: !isNaN(num),
              };
            }
            return { amount: null, amount_raw: "", unit: "", item: raw, note: "", jain_swap: "", scalable: false };
          }),
        },
      ],
      method: [
        {
          phase: "",
          steps: stepLines.map((line) => ({
            title: "",
            text: line.replace(/\{timer:[^}]+\}/gi, "").trim(),
            timer_seconds: 0,
            timer_label: "",
            tips: [],
          })),
        },
      ],
      chefs_notes: [],
      dietary_adaptations: [],
      tasting_log: [{ label: today, text: "Added via cookbook builder." }],
    };
    return { recipeObj, md };
  }

  // ---------- Bootstrap & Event Wiring ----------
  function init() {
    // Theme
    const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
    if (savedTheme === "dark") document.documentElement.setAttribute("data-theme", "dark");

    if (DATA.cookbook) {
      if (DATA.cookbook.title) document.getElementById("cookbookTitle").textContent = DATA.cookbook.title;
      if (DATA.cookbook.compiled_at) {
        document.getElementById("compiledStamp").textContent = `Last compiled: ${DATA.cookbook.compiled_at.replace("T", " ")}`;
      }
    }

    // Primary Navigation
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => setView(tab.dataset.view));
    });
    document.getElementById("brandHome").addEventListener("click", () => setView("browse"));

    // Theme & Print
    document.getElementById("themeToggleBtn").addEventListener("click", toggleTheme);
    document.getElementById("cookThemeBtn").addEventListener("click", toggleTheme);
    document.getElementById("printBookBtn").addEventListener("click", () => window.print());

    // Search
    const searchInput = document.getElementById("searchInput");
    const clearSearchBtn = document.getElementById("clearSearchBtn");
    searchInput.addEventListener("input", () => {
      state.search = searchInput.value;
      clearSearchBtn.classList.toggle("hidden", !state.search);
      renderBrowse();
    });
    clearSearchBtn.addEventListener("click", () => {
      searchInput.value = "";
      state.search = "";
      clearSearchBtn.classList.add("hidden");
      renderBrowse();
    });

    // Keyboard shortcut '/' to search, Esc to close overlays
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
        e.preventDefault();
        if (state.view !== "browse") setView("browse");
        searchInput.focus();
      } else if (e.key === "Escape") {
        closeCookMode();
        toggleShopping(false);
        toggleAddModal(false);
      }
    });

    // Type toggle
    document.querySelectorAll("#typeToggle .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.itemType = btn.dataset.type;
        document.querySelectorAll("#typeToggle .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderBrowse();
      });
    });

    // Dropdowns
    document.getElementById("cuisineSelect").addEventListener("change", (e) => {
      state.cuisine = e.target.value;
      renderBrowse();
    });
    document.getElementById("categorySelect").addEventListener("change", (e) => {
      state.category = e.target.value;
      renderBrowse();
    });
    document.getElementById("timeSelect").addEventListener("change", (e) => {
      state.maxTime = e.target.value;
      renderBrowse();
    });
    document.getElementById("spiceSelect").addEventListener("change", (e) => {
      state.spice = e.target.value;
      renderBrowse();
    });
    document.getElementById("sortSelect").addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderBrowse();
    });
    document.getElementById("resetFiltersBtn").addEventListener("click", () => {
      state.search = "";
      state.dietary = "";
      state.itemType = "all";
      state.cuisine = "";
      state.category = "";
      state.maxTime = "";
      state.spice = "";
      state.tag = "";
      searchInput.value = "";
      clearSearchBtn.classList.add("hidden");
      document.getElementById("timeSelect").value = "";
      document.getElementById("spiceSelect").value = "";
      document.querySelectorAll("#typeToggle .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.type === "all"));
      populateFilterControls();
      renderBrowse();
    });

    // Index Subtabs
    document.querySelectorAll("#indexSubtabs .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.indexTab = btn.dataset.indextab;
        document.querySelectorAll("#indexSubtabs .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderIndex();
      });
    });

    // Cook Mode navigation
    document.getElementById("exitCookModeBtn").addEventListener("click", closeCookMode);
    document.getElementById("cookToggleIngBtn").addEventListener("click", () => {
      document.getElementById("cookIngSidebar").classList.toggle("open-mobile");
    });
    document.getElementById("cookPrevBtn").addEventListener("click", () => {
      const r = getAllRecipes().find((x) => x.id === state.activeRecipeId);
      if (r && state.cookStepIndex > 0) {
        state.cookStepIndex -= 1;
        renderCookMode(r);
      }
    });
    document.getElementById("cookNextBtn").addEventListener("click", () => {
      const r = getAllRecipes().find((x) => x.id === state.activeRecipeId);
      if (!r) return;
      const steps = getFlatSteps(r);
      if (state.cookStepIndex < steps.length - 1) {
        state.cookStepIndex += 1;
        renderCookMode(r);
      } else {
        closeCookMode();
        showToast("Bon appétit! Dish complete.");
      }
    });

    // Shopping Drawer
    document.getElementById("openShoppingBtn").addEventListener("click", () => toggleShopping(true));
    document.getElementById("closeShoppingBtn").addEventListener("click", () => toggleShopping(false));
    document.getElementById("shoppingBackdrop").addEventListener("click", () => toggleShopping(false));
    document.getElementById("clearShoppingBtn").addEventListener("click", () => {
      state.shoppingList = [];
      saveJson(STORAGE_KEYS.shopping, []);
      updateShoppingBadge();
      renderShoppingDrawer();
    });
    document.getElementById("copyShoppingBtn").addEventListener("click", () => {
      const text = state.shoppingList
        .filter((i) => !i.checked)
        .map((i) => `- [ ] ${i.text} (${i.recipeTitle})`)
        .join("\n");
      navigator.clipboard?.writeText(text || "Shopping list is empty");
      showToast("Shopping list copied to clipboard!");
    });

    // Add Recipe Modal
    document.getElementById("openAddModalBtn").addEventListener("click", () => toggleAddModal(true));
    document.getElementById("closeAddModalBtn").addEventListener("click", () => toggleAddModal(false));
    document.getElementById("addModalBackdrop").addEventListener("click", () => toggleAddModal(false));

    const form = document.getElementById("newRecipeForm");
    document.getElementById("sendRecipeWaBtn").addEventListener("click", () => {
      if (!form.reportValidity()) return;
      const { recipeObj, md } = formToRecipeAndMd(form);
      const msg = `New Family Recipe: ${recipeObj.title}\nSave as: recipes/${recipeObj.id}.md\n\n${md}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      showToast("Opening WhatsApp with your formatted recipe!");
    });

    document.getElementById("sendRecipeEmailBtn").addEventListener("click", () => {
      if (!form.reportValidity()) return;
      const { recipeObj, md } = formToRecipeAndMd(form);
      const subject = `New Family Recipe: ${recipeObj.title} (Nathani Family Recipes)`;
      const body = `Save as: recipes/${recipeObj.id}.md\n\n${md}`;
      window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      showToast("Opening email draft with your formatted recipe!");
    });

    document.getElementById("downloadMdBtn").addEventListener("click", () => {
      if (!form.reportValidity()) return;
      const { recipeObj, md } = formToRecipeAndMd(form);
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${recipeObj.id}.md`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Downloaded ${recipeObj.id}.md — save to recipes/ and run build.py`);
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const { recipeObj } = formToRecipeAndMd(form);
      const drafts = loadJson(STORAGE_KEYS.drafts, []);
      drafts.push(recipeObj);
      saveJson(STORAGE_KEYS.drafts, drafts);
      toggleAddModal(false);
      form.reset();
      populateFilterControls();
      setView("detail", recipeObj.id);
      showToast("Recipe preview added! Download the .md file to save permanently.");
    });

    populateFilterControls();
    updateShoppingBadge();
    renderBrowse();
  }

  function toggleTheme() {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (isDark) {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem(STORAGE_KEYS.theme, "light");
    } else {
      document.documentElement.setAttribute("data-theme", "dark");
      localStorage.setItem(STORAGE_KEYS.theme, "dark");
    }
  }

  function toggleShopping(open) {
    document.getElementById("shoppingDrawer").classList.toggle("hidden", !open);
    document.getElementById("shoppingBackdrop").classList.toggle("hidden", !open);
    if (open) renderShoppingDrawer();
  }

  function toggleAddModal(open) {
    document.getElementById("addModal").classList.toggle("hidden", !open);
    document.getElementById("addModalBackdrop").classList.toggle("hidden", !open);
    if (open) {
      const authorEl = document.getElementById("newRecipeAuthor");
      const saved = localStorage.getItem(STORAGE_KEYS.author) || "";
      if (authorEl && !authorEl.value && saved) authorEl.value = saved;
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
