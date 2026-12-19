// ---- Helpers & shared state ----
const root = document.documentElement;
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const DRAGGABLE = "[data-drag]";
const byId = (id) => document.getElementById(id);
const isBlueprint = () => root.classList.contains("bp");
const mainEl = document.querySelector("main");

// el -> position array (see indices below)
const positions = new WeakMap();
let selected; // selected [data-drag] element (spec box pins to it); null = none
let lastShown; // element currently shown in the spec box

// ---- Position model ----
// positions: el -> [x, y, rotate deg, scale %, color, font px, font weight]; applyPosition is the only writer of all of it
const X = 0;
const Y = 1;
const ROTATE = 2;
const SCALE = 3;
const COLOR = 4;
const FONT = 5;
const WEIGHT = 6;
const DEFAULT_POS = [0, 0, 0, 100, "", 0, 0];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Position array -> sparse object keyed by the saved single letters (x y r s c f w), defaults omitted
const serializePos = (pos) =>
  Object.fromEntries(
    [..."xyrscfw"]
      .map((key, index) => [key, pos[index]])
      .filter(([, value], index) => value !== DEFAULT_POS[index]),
  );

// Saved object (or old [x, y] array) -> validated position array
const normalize = (saved) => {
  if (Array.isArray(saved)) saved = { x: saved[0], y: saved[1] }; // old [x, y] layouts load too
  if (!saved || typeof saved != "object") return;
  const numberOrDefault = (value, index, min, max) =>
    Number.isFinite(value) ? clamp(value, min, max) : DEFAULT_POS[index];
  return [
    numberOrDefault(saved.x, X, -1e5, 1e5),
    numberOrDefault(saved.y, Y, -1e5, 1e5),
    numberOrDefault(saved.r, ROTATE, -360, 360),
    numberOrDefault(saved.s, SCALE, 10, 500),
    typeof saved.c == "string" && /^#[0-9a-f]{6}$/i.test(saved.c) ? saved.c : "",
    saved.f ? numberOrDefault(saved.f, FONT, 8, 200) : 0,
    saved.w && Number.isFinite(saved.w)
      ? clamp(Math.round(saved.w / 100) * 100, 100, 900)
      : 0,
  ];
};

const applyPosition = (el, pos) => {
  const [x, y, rotate = 0, scale = 100, color = "", fontSize = 0, fontWeight = 0] = pos;
  positions.set(el, [x, y, rotate, scale, color, fontSize, fontWeight]);
  el.style.transform = [
    x || y ? `translate(${x}px, ${y}px)` : "",
    rotate ? `rotate(${rotate}deg)` : "",
    scale != 100 ? `scale(${scale / 100})` : "",
  ]
    .filter(Boolean)
    .join(" ");
  el.style.setProperty(el.localName == "hr" ? "--line" : "color", color);
  el.style.fontSize = fontSize ? fontSize + "px" : "";
  el.style.fontWeight = fontWeight || "";
  if (el == selected) place();
};

// ---- Persistence ----
const store = (key, value) => {
  if (Object.keys(value).length) localStorage.setItem(key, JSON.stringify(value));
  else localStorage.removeItem(key);
};

const save = () => {
  try {
    // built-in elements: layout keyed by data-drag name
    const layout = {};
    document.querySelectorAll(DRAGGABLE + ":not(.added)").forEach((el) => {
      const pos = positions.get(el);
      const sparse = pos && serializePos(pos);
      if (sparse && Object.keys(sparse).length) layout[el.dataset.drag] = sparse;
    });
    store("layout", layout);

    // user-added elements: saved in full
    store(
      "added",
      [...document.querySelectorAll(".added:not(.gone)")].map((el) => {
        const pos = positions.get(el);
        const type = el.localName == "hr" ? "line" : "text";
        return {
          id: el.dataset.drag,
          type,
          text: type == "text" ? el.textContent.slice(0, 280) : undefined,
          ...serializePos(pos),
          x: pos[X],
          y: pos[Y],
        };
      }),
    );
  } catch {}
};

// ---- Blueprint mode: drag elements anywhere, snapped to the 8px grid ----
const setBlueprintMode = (on) => {
  root.classList.add("bpt");
  setTimeout(() => root.classList.remove("bpt"), 300);
  root.classList.toggle("bp", on);
  byId("bp").setAttribute("aria-pressed", on);
  byId("menu").hidden = true;
  if (!on) select(null);
  setHero();
};
byId("bp").onclick = () => setBlueprintMode(!isBlueprint());

// ---- Selection ----
const select = (el) => {
  selected?.classList.remove("sel");
  selected = el;
  el?.classList.add("sel");
  if (el) showSpec(el);
  else {
    lastShown = null;
    byId("spec").textContent = "drag anything";
  }
  place();
};

// ---- Added elements (blueprint "+ add") ----
// absolutely positioned in <main>, moved by the same translate as everything else
const makeElement = (id, type, text, pos) => {
  const el = document.createElement(type == "line" ? "hr" : "p");
  el.className = "added";
  el.dataset.drag = id;
  if (type == "text") el.textContent = text;
  mainEl.append(el);
  applyPosition(el, pos);
  return el;
};

// restore added elements
try {
  JSON.parse(localStorage.getItem("added")).forEach((item) => {
    if (
      item?.type &&
      /^add-\w{1,12}$/.test(item.id) &&
      (item.type == "text" || item.type == "line") &&
      [item.x, item.y].every(Number.isFinite)
    ) {
      makeElement(
        item.id,
        item.type,
        String(item.text ?? "").slice(0, 280) || "new text",
        normalize(item),
      );
    }
  });
} catch {}

// restore saved positions of built-in elements
try {
  const layout = JSON.parse(localStorage.getItem("layout"));
  document
    .querySelectorAll(DRAGGABLE + ":not(.added, #spec, .bp-ui *)")
    .forEach((el) => {
      const pos = Object.hasOwn(layout, el.dataset.drag) && normalize(layout[el.dataset.drag]);
      if (pos) applyPosition(el, pos);
    });
} catch {}

byId("add").onclick = () => {
  const menu = byId("menu");
  const rect = byId("add").getBoundingClientRect();
  menu.hidden = !menu.hidden;
  menu.style.left = Math.min(rect.left, innerWidth - 90) + "px";
  menu.style.top = rect.bottom + 8 + "px";
};

byId("menu").onclick = (e) => {
  const type = e.target.dataset.t;
  if (!type) return;
  byId("menu").hidden = true;
  const mainRect = mainEl.getBoundingClientRect();
  const snap = (n) => Math.round(n / 8) * 8;
  select(
    makeElement("add-" + Date.now().toString(36), type, "new text", [
      snap(innerWidth / 2 - mainRect.left - (type == "line" ? 120 : 40)),
      snap(innerHeight / 2 - mainRect.top),
    ]),
  );
  save();
};

// double-click an added text to edit it in place
document.addEventListener("dblclick", (e) => {
  const el = isBlueprint() && e.target.closest("p.added");
  if (!el) return;
  try {
    el.contentEditable = "plaintext-only";
  } catch {
    el.contentEditable = "true";
  }
  el.focus();
  getSelection().selectAllChildren(el);
  el.onblur = () => {
    el.removeAttribute("contenteditable");
    el.textContent = el.textContent.trim().slice(0, 280) || "new text";
    save();
  };
});

// ---- Keep controls on screen ----
// keep the toggle and toolbar reachable
const keepControlsOnScreen = () => {
  const toggleRect = byId("bp").getBoundingClientRect();
  if (
    toggleRect.left < 0 ||
    toggleRect.top < 0 ||
    toggleRect.right > innerWidth ||
    toggleRect.bottom > innerHeight
  )
    applyPosition(byId("bp"), [0, 0]);

  const toolbar = byId("tb");
  const rect = toolbar.getBoundingClientRect();
  if (!rect.width) return; // hidden
  const dx = Math.max(0, -rect.left) + Math.min(0, innerWidth - rect.right);
  const dy = Math.max(0, -rect.top) + Math.min(0, innerHeight - rect.bottom);
  if (dx || dy) {
    const pos = [...(positions.get(toolbar) || DEFAULT_POS)];
    pos[X] += dx;
    pos[Y] += dy;
    applyPosition(toolbar, pos);
  }
};
keepControlsOnScreen();
addEventListener("resize", keepControlsOnScreen);

// ---- Reset ----
let resetTimer; // glide moved elements home, staggered in document order; .drag opts out so grabbing mid-reset is instant
byId("reset").onclick = () => {
  const moved = [...document.querySelectorAll(DRAGGABLE + ":not(.added)")].filter((el) => {
    const pos = positions.get(el);
    return pos && !pos.every((value, index) => value === DEFAULT_POS[index]);
  });
  root.classList.add("resetting");
  clearTimeout(resetTimer);
  moved.forEach((el, index) => {
    el.style.setProperty("--i", index);
    applyPosition(el, [0, 0]);
  });
  resetTimer = setTimeout(
    () => {
      root.classList.remove("resetting");
      moved.forEach((el) => el.style.removeProperty("--i"));
    },
    700 + moved.length * 50 + 50,
  );
  document.querySelectorAll(".added").forEach((el) => {
    el.classList.add("gone");
    setTimeout(() => el.remove(), 300);
  });
  Object.assign(heroTiming, HERO_DEFAULTS);
  try {
    localStorage.removeItem("hero");
  } catch {}
  setHero();
  place();
  save();
  if (lastShown?.classList.contains("added")) select(null);
  else if (lastShown) showSpec(lastShown);
};

// ---- Keyboard ----
addEventListener("keydown", (e) => {
  const target = e.target;
  if (target.localName == "input") {
    if (e.key == "Escape") {
      e.preventDefault();
      target.blur();
    }
    return;
  }
  // editing owns Esc/Enter even if focus slipped away
  const editing = target.isContentEditable
    ? target
    : document.querySelector(".added[contenteditable]");
  if (editing) {
    if (/^(Enter|Escape)$/.test(e.key)) {
      e.preventDefault();
      editing.blur();
      if (editing.isContentEditable) editing.onblur();
    }
    return;
  }
  if (e.key == "Escape") setBlueprintMode(false);
  else if (
    selected?.classList.contains("added") &&
    isBlueprint() &&
    /^(Delete|Backspace)$/.test(e.key)
  ) {
    selected.remove();
    select(null);
    save();
  }
});

// ---- Spec box & toolbar helpers ----
const specRow = (label, value) => {
  const row = document.createElement("div");
  const labelEl = document.createElement("span");
  labelEl.textContent = label + ": ";
  row.append(labelEl, value);
  return row;
};

// "rgb(r, g, b)" -> "#rrggbb"
const rgbToHex = (rgb) =>
  "#" +
  (rgb.match(/[\d.]+/g) || [])
    .slice(0, 3)
    .map((n) => Math.round(n).toString(16).padStart(2, "0"))
    .join("");

// ---- Selection handles & toolbar ----
// Figma-like handles on the selected element: rotate knob above, color/size/font toolbar docked top-right; all writes go through setField -> applyPosition
const setField = (index, value) => {
  const pos = [...(positions.get(selected) || DEFAULT_POS)];
  pos[index] = value;
  applyPosition(selected, pos);
  save();
  showSpec(selected);
};

// hoisted: called from applyPosition/select before this point
function place() {
  const active = isBlueprint() && selected;
  const rotateKnob = byId("rot");
  const toolbar = byId("tb");
  rotateKnob.hidden = toolbar.hidden = !active;
  if (!active) return;

  const rect = selected.getBoundingClientRect();
  const computed = getComputedStyle(selected);
  const isLine = selected.localName == "hr";
  const pos = positions.get(selected) || DEFAULT_POS;
  // toolbar values by position index; fall back to computed style when unset
  const values = {
    [SCALE]: pos[SCALE],
    [COLOR]: pos[COLOR] || rgbToHex(isLine ? computed.getPropertyValue("--line") : computed.color),
    [FONT]: pos[FONT] || Math.round(parseFloat(computed.fontSize)),
    [WEIGHT]: pos[WEIGHT] || parseInt(computed.fontWeight),
  };

  byId("tf").hidden = isLine;
  byId("th").hidden = selected.dataset.drag != "hero";
  byId("th")
    .querySelectorAll("[data-h]")
    .forEach((n) => {
      if (n.localName == "b") n.textContent = heroTiming[n.dataset.h] + "ms";
      else n.value = heroTiming[n.dataset.h];
    });
  toolbar.querySelectorAll("[data-j]").forEach((n) => {
    if (n.localName == "b") {
      const unit = n.dataset.j == SCALE ? "%" : n.dataset.j == FONT ? "px" : "";
      n.textContent = values[n.dataset.j] + unit;
    } else n.value = values[n.dataset.j];
  });

  const centerX = rect.left + rect.width / 2;
  rotateKnob.style.left = clamp(centerX - 10, 4, innerWidth - 24) + "px";
  rotateKnob.style.top = Math.max(4, rect.top - 32) + "px";
}

byId("tb").oninput = (e) => {
  const input = e.target;
  if (input.dataset.h) return setHeroValue(input.dataset.h, +input.value);
  setField(+input.dataset.j, input.type == "color" ? input.value : +input.value);
};

// double-click a value to reset it
byId("tb").ondblclick = (e) => {
  const isValue = e.target.localName == "b";
  const heroKey = isValue && e.target.dataset.h;
  if (heroKey) return setHeroValue(heroKey, HERO_DEFAULTS[heroKey]);
  const fieldIndex = isValue && e.target.dataset.j;
  if (fieldIndex) setField(+fieldIndex, DEFAULT_POS[fieldIndex]);
};

// rotate knob: drag around the element's center (shift snaps to 15deg)
byId("rot").onpointerdown = (e) => {
  const knob = byId("rot");
  const rect = selected.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const angleTo = (pointer) =>
    (Math.atan2(pointer.clientY - centerY, pointer.clientX - centerX) * 180) / Math.PI;
  const startAngle = angleTo(e);
  const startRotation = (positions.get(selected) || DEFAULT_POS)[ROTATE];
  knob.setPointerCapture(e.pointerId);
  knob.onpointermove = (move) => {
    const rotation = startRotation + angleTo(move) - startAngle;
    setField(
      ROTATE,
      (move.shiftKey ? Math.round(rotation / 15) * 15 : Math.round(rotation)) % 360,
    );
  };
  knob.onlostpointercapture = () => (knob.onpointermove = null);
};

addEventListener("scroll", place, { passive: true });
addEventListener("resize", place);

// ---- Spec box (hover / selection readout) ----
// [font or height, color, transform] strings for an element
const readStyles = (el) => {
  const computed = getComputedStyle(el);
  const isLine = el.localName == "hr";
  return [
    isLine
      ? "1px"
      : `${computed.fontWeight} ${computed.fontSize}/${computed.lineHeight} ${computed.fontFamily.split(",")[0].replace(/"/g, "")}`,
    isLine ? computed.getPropertyValue("--line").trim() : computed.color,
    el.style.transform || "translate(0px, 0px)",
  ];
};

const showSpec = (el) => {
  if (el.id === "spec") return;
  lastShown = el;
  const isLine = el.localName == "hr";
  const styles = readStyles(el);
  const rows = [isLine ? "height" : "font", "color", "transform"].map((label, index) =>
    specRow(label, styles[index]),
  );
  byId("spec").replaceChildren(
    el.localName + (el.classList[0] ? "." + el.classList[0] : "") + " {",
    ...rows,
  );
};

// hover/drag readout never steals a pinned selection
const showSpecIfFree = (el) => {
  if (!selected || el == selected) showSpec(el);
};

document.addEventListener("pointerover", (e) => {
  const el = isBlueprint() && e.target.closest(DRAGGABLE);
  if (el && !selected && !document.querySelector(".drag")) showSpec(el);
});

// ---- Dragging ----
document.addEventListener("pointerdown", (e) => {
  if (!isBlueprint()) return;
  const el = e.target.closest(DRAGGABLE) || null;
  if (!e.target.closest("#spec, .bp-ui") && selected != el) select(el); // empty space deselects
  if (!el) return;
  if (e.target.closest("input, [contenteditable]")) return; // typing, not dragging

  const startPos = positions.get(el) || DEFAULT_POS;
  const [startX, startY] = startPos;
  const snap = (n) => Math.round(n / 8) * 8;
  let moved = false;

  const onMove = (m) => {
    // only start moving after 4px of travel; a smaller press stays a click
    if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) <= 4) return;
    moved = true;
    el.classList.add("drag");
    applyPosition(el, [
      snap(startX + m.clientX - e.clientX),
      snap(startY + m.clientY - e.clientY),
      ...startPos.slice(ROTATE),
    ]);
    showSpecIfFree(el);
  };

  el.setPointerCapture(e.pointerId);
  el.addEventListener("pointermove", onMove);
  el.addEventListener(
    "lostpointercapture",
    () => {
      el.removeEventListener("pointermove", onMove);
      el.classList.remove("drag");
      save();
      keepControlsOnScreen();
      if (!moved) return;
      // swallow the click that follows a real drag
      const swallowClick = (c) => {
        c.preventDefault();
        c.stopPropagation();
      };
      addEventListener("click", swallowClick, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", swallowClick, true), 50);
    },
    { once: true },
  );
});

// ---- Theme toggle (click anywhere outside blueprint mode) ----
document.addEventListener("click", (e) => {
  if (isBlueprint()) {
    if (!e.target.closest("input")) e.preventDefault(); // a blocked click would also block the color picker
    return;
  }
  if (e.target.closest("a, button")) return;

  const current = root.dataset.theme || (darkQuery.matches ? "dark" : "light");
  const flipTheme = () => (root.dataset.theme = current === "dark" ? "light" : "dark");
  if (
    !document.startViewTransition ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    flipTheme();
    return;
  }

  // circular reveal from the click point
  const x = e.clientX;
  const y = e.clientY;
  const radius = Math.hypot(
    Math.max(x, innerWidth - x),
    Math.max(y, innerHeight - y),
  );
  document.startViewTransition(flipTheme).ready.then(() =>
    root.animate(
      {
        clipPath: [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${radius}px at ${x}px ${y}px)`,
        ],
      },
      {
        duration: 500,
        easing: "cubic-bezier(.4,0,.2,1)",
        pseudoElement: "::view-transition-new(root)",
      },
    ),
  );
});

// ---- Hero word cycle ----
// --cycle ms between words, --swap ms transition (both editable in the toolbar)
const HERO_RANGES = { cycle: [300, 10000, 100], swap: [0, 3000, 50] }; // [min, max, step]
const HERO_DEFAULTS = { cycle: 2000, swap: 350 };
const heroTiming = { ...HERO_DEFAULTS };
const clampHero = (key, value) =>
  Math.min(HERO_RANGES[key][1], Math.max(HERO_RANGES[key][0], Math.round(value)));

try {
  const savedHero = JSON.parse(localStorage.getItem("hero"));
  for (const key in HERO_RANGES) {
    if (Number.isFinite(savedHero[key])) heroTiming[key] = clampHero(key, savedHero[key]);
  }
} catch {}

const words = ["apps", "browsers", "tiny tools", "games", "things"];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
let wordIndex = 0;
let cycleTimer;
let previewTimer;

const showNextWord = () => {
  const els = document.querySelectorAll("h1 em");
  els.forEach((el) => el.classList.add("out"));
  setTimeout(() => {
    wordIndex++;
    els.forEach((el) => {
      el.textContent = words[wordIndex % words.length];
      el.classList.remove("out");
    });
  }, heroTiming.swap);
};

// the one place the cycle starts/stops: holds still in blueprint mode; an edit there previews one change (debounced)
const setHero = (edit) => {
  root.style.setProperty("--swap", heroTiming.swap + "ms");
  clearInterval(cycleTimer);
  clearTimeout(previewTimer);
  if (reducedMotion) return;
  if (!isBlueprint()) cycleTimer = setInterval(showNextWord, heroTiming.cycle);
  else if (edit) previewTimer = setTimeout(showNextWord, 400);
};
setHero();

const setHeroValue = (key, value) => {
  heroTiming[key] = clampHero(key, value);
  try {
    localStorage.setItem("hero", JSON.stringify(heroTiming));
  } catch {}
  setHero(true);
  place();
};

// toolbar sliders for the hero timings
for (const key in HERO_RANGES) {
  const [min, max, step] = HERO_RANGES[key];
  const label = document.createElement("label");
  const slider = Object.assign(document.createElement("input"), {
    type: "range",
    min,
    max,
    step,
  });
  const valueEl = document.createElement("b");
  slider.dataset.h = valueEl.dataset.h = key;
  label.append(key + " ", slider, valueEl);
  byId("th").append(label);
}
