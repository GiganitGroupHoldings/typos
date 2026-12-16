/** Разворачивает прокручиваемые контейнеры разметки, не трогая поля ввода и горизонтальный скролл. */
export function expandWidgetScrollers(body: HTMLElement) {
  const win = body.ownerDocument.defaultView
  if (!win) return
  const nodes = body.querySelectorAll<HTMLElement>("*")
  // Сначала вложенные обёртки: внешняя высота может измениться вслед за ними.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]
    if (node.namespaceURI !== body.namespaceURI || node.matches("textarea, select, [contenteditable], [role=listbox]")) continue
    if (!node.clientHeight || node.scrollHeight - node.clientHeight < 2) continue
    const css = win.getComputedStyle(node)
    if (css.overflowY !== "auto" && css.overflowY !== "scroll") continue
    const set = (property: string, value: string) => {
      if (node.style.getPropertyValue(property) !== value || node.style.getPropertyPriority(property) !== "important")
        node.style.setProperty(property, value, "important")
    }
    set("block-size", "auto")
    set("max-block-size", "none")
    set("height", "auto")
    set("max-height", "none")
    // Убираем принудительную вертикальную полосу, не меняя overflow-x у широких таблиц.
    if (css.overflowY === "scroll") set("overflow-y", "auto")
  }
}

/** Код запускается в изолированном iframe: измеряет документ и по слоям собирает новый виджет. */
export function widgetRuntime(entrance: boolean): string {
  return `(function (entrance) {
  var root = document.documentElement;
  var expandScrollers = (${expandWidgetScrollers.toString()});
  root.dataset.theme = "light";
  var motion = entrance && !matchMedia("(prefers-reduced-motion: reduce)").matches && !!Element.prototype.animate;
  if (motion) root.setAttribute("data-typos-assembling", "");
  var style = document.createElement("style");
  style.textContent = [
    "html { background: transparent !important; color-scheme: light dark; }",
    "html, body { height: auto !important; min-height: 0 !important; max-height: none !important; overflow: hidden !important; }",
    "*, *::before, *::after { scrollbar-width: none !important; }",
    "*::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }",
    "body { display: flow-root; margin: 0; background: transparent !important; color: var(--typos-fg); font-family: var(--typos-font); }",
    "img, video, canvas, svg { max-width: 100%; }",
    "img, video { height: auto; }",
    "[data-typos-assembling] body { visibility: hidden !important; }",
    ":root { --typos-fg: #1f1e1d; --typos-muted: #6b6a64; --typos-border: rgb(31 30 29 / 0.1); --typos-card: #ffffff; --typos-accent: #a63d2a; --typos-font: system-ui, -apple-system, 'Segoe UI', sans-serif; }",
    "[data-theme='dark'] { --typos-fg: #f2f1ec; --typos-muted: #a6a39a; --typos-border: rgb(245 244 238 / 0.09); --typos-card: #2a2a28; }",
  ].join("\\n");
  (document.head || root).appendChild(style);
  var lastHeight = 0;
  var report = function () {
    var body = document.body;
    if (!body) return;
    expandScrollers(body);
    var rect = body.getBoundingClientRect();
    var bodyBottom = rect.top + scrollY + Math.max(body.scrollHeight, rect.height);
    var docBottom = root.scrollHeight > root.clientHeight ? root.scrollHeight : 0;
    var height = Math.ceil(Math.max(bodyBottom, docBottom));
    if (height !== lastHeight) {
      lastHeight = height;
      parent.postMessage({ type: "typos:widget-height", height: height }, "*");
    }
  };
  var stages = ["grid", "axis", "plot", "label", "control"];
  var assemble = function () {
    if (!root.hasAttribute("data-typos-assembling")) return;
    try {
      var explicit = "[data-typos-part]";
      var items = Array.from(document.querySelectorAll(explicit + ", svg line, svg path, svg polyline, svg polygon, svg circle, svg rect, svg text, canvas, button, input, select, summary, table tr, h1, h2, h3, [role=button]"));
      var stageCounts = [0, 0, 0, 0, 0];
      var body = document.body;
      if (!body) return;
      if (!items.length) {
        items = Array.from(body.children).filter(function (el) { return !el.matches("script, style, template"); });
        if (items.length === 1 && items[0].children.length > 1) items = Array.from(items[0].children);
      }
      items.filter(function (el) {
        return !el.closest("defs, clipPath, mask, symbol, marker, script, style, template") &&
          !el.parentElement.closest(explicit) && el.getClientRects().length;
      }).slice(0, 60).forEach(function (el) {
        var stage = stages.indexOf(el.getAttribute("data-typos-part"));
        if (stage < 0) {
          if (el.matches("line")) stage = 1;
          else if (el.matches("path, polyline, polygon, rect, circle, canvas")) stage = 2;
          else if (el.matches("button, input, select, summary, [role=button]")) stage = 4;
          else stage = 3;
        }
        var from = stage === 2 ? { opacity: 0.15, clipPath: "inset(0 100% 0 0)" } :
          stage < 2 ? { opacity: 0, clipPath: "inset(0 0 100% 0)" } : { opacity: 0, translate: "0 5px" };
        var to = stage < 3 ? { opacity: 1, clipPath: "inset(0)" } : { opacity: 1, translate: "0 0" };
        var animation = el.animate([from, to], {
          duration: stage === 2 ? 380 : 240,
          delay: stage * 75 + Math.min(stageCounts[stage]++ * 24, 120),
          easing: "cubic-bezier(.22, 1, .36, 1)",
          fill: "backwards"
        });
        el.addEventListener("focusin", function () { animation.cancel(); }, { once: true });
      });
    } finally {
      root.removeAttribute("data-typos-assembling");
    }
  };
  addEventListener("contextmenu", function (event) {
    event.preventDefault();
    parent.postMessage({ type: "typos:widget-edit", x: event.clientX, y: event.clientY }, "*");
  });
  addEventListener("message", function (event) {
    var data = event.data;
    if (event.source !== parent || !data) return;
    if (data.type === "theme") {
      root.dataset.theme = data.value === "dark" ? "dark" : "light";
      if (typeof data.accent === "string" && data.accent) root.style.setProperty("--typos-accent", data.accent);
      if (typeof data.font === "string" && data.font) root.style.setProperty("--typos-font", data.font);
    } else if (data.type === "typos:widget-reveal") {
      assemble();
    }
    report();
  });
  addEventListener("load", function () {
    report();
    if (document.body) {
      var frame = 0;
      var schedule = function () {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(report);
      };
      if (typeof ResizeObserver !== "undefined") new ResizeObserver(schedule).observe(document.body);
      new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      addEventListener("resize", schedule);
    }
    if (motion) setTimeout(assemble, 450);
  });
})(${entrance});`
}
