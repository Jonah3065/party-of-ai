/** Pinch-zoom grid. Walls are cells. Tokens sit on top of open cells. */

import { clamp, el, uid } from "./util.js";
import { formatCoord, indexToLetters, keyOf } from "./grid.js";

const MONSTER = "#8d2f39";
const OBJECT = "#8a6a2f";

export function createMapView(viewport, world, hooks) {
  let scale = 1;
  let tx = 16;
  let ty = 16;
  const pointers = new Map();
  let pinch = null;
  let panning = null;
  let dragging = null;
  let painting = false;
  let lastKey = "";
  let mode = hooks.mode || "pan";

  function map() {
    return hooks.getMap();
  }

  function applyTransform() {
    world.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  }

  function render() {
    const data = map();
    if (!data) return;
    const grid = el("div", {
      class: "map-grid",
      style: `--cols:${data.cols}; --rows:${data.rows};`,
    });
    grid.append(el("div", { class: "gh corner" }));
    for (let x = 0; x < data.cols; x++) grid.append(el("div", { class: "gh col" }, indexToLetters(x)));
    const walls = new Set(data.walls);
    for (let y = 0; y < data.rows; y++) {
      grid.append(el("div", { class: "gh row" }, String(y + 1)));
      for (let x = 0; x < data.cols; x++) {
        const here = data.tokens.filter((token) => token.x === x && token.y === y);
        const cell = el("button", {
          class: `cell${walls.has(keyOf(x, y)) ? " wall" : ""}`,
          type: "button",
          dataset: { x: String(x), y: String(y) },
          "aria-label": formatCoord(x, y),
        });
        for (const token of here) {
          cell.append(el("span", {
            class: `token ${token.kind}`,
            dataset: { token: token.id },
            style: `--who:${token.color || (token.kind === "object" ? OBJECT : MONSTER)};`,
            title: token.name,
          }, tokenLabel(token)));
        }
        grid.append(cell);
      }
    }
    world.replaceChildren(grid);
    applyTransform();
  }

  function setMode(next) {
    mode = next;
    viewport.dataset.mode = next;
  }

  function zoomBy(factor) {
    const rect = viewport.getBoundingClientRect();
    zoomAt(rect.width / 2, rect.height / 2, scale * factor);
  }

  function zoomAt(px, py, nextScale) {
    const next = clamp(nextScale, 0.45, 2.8);
    const k = next / scale;
    tx = px - (px - tx) * k;
    ty = py - (py - ty) * k;
    scale = next;
    applyTransform();
  }

  function resetView() {
    scale = 1;
    tx = 16;
    ty = 16;
    applyTransform();
  }

  function paintAt(x, y) {
    const data = map();
    const key = keyOf(x, y);
    if (key === lastKey) return;
    lastKey = key;
    const walls = new Set(data.walls);
    if (mode === "wall") walls.add(key);
    else if (mode === "erase") {
      walls.delete(key);
      data.tokens = data.tokens.filter((token) => !(token.x === x && token.y === y && token.kind !== "player"));
    } else return;
    data.walls = [...walls];
    render();
    hooks.onChange?.();
  }

  function placeAt(x, y) {
    const data = map();
    if (data.walls.includes(keyOf(x, y))) return;
    if (data.tokens.some((token) => token.x === x && token.y === y)) return;
    const draft = hooks.draft?.() || { label: "Token", kind: "monster" };
    const name = (draft.label || "Token").trim().slice(0, 24) || "Token";
    data.tokens.push({
      id: uid("tok"),
      kind: draft.kind === "object" ? "object" : "monster",
      name,
      x,
      y,
      color: draft.kind === "object" ? OBJECT : MONSTER,
    });
    render();
    hooks.onChange?.();
  }

  function moveToken(id, x, y) {
    const data = map();
    if (data.walls.includes(keyOf(x, y))) return;
    const token = data.tokens.find((item) => item.id === id);
    if (!token) return;
    if (token.x === x && token.y === y) return;
    const occupied = data.tokens.some((item) => item.id !== id && item.x === x && item.y === y);
    if (occupied) return;
    token.x = x;
    token.y = y;
    render();
    hooks.onChange?.();
  }

  function cellFromPoint(clientX, clientY) {
    const node = document.elementFromPoint(clientX, clientY)?.closest?.("[data-x]");
    if (!node || !viewport.contains(node)) return null;
    return { x: Number(node.dataset.x), y: Number(node.dataset.y) };
  }

  function onDown(event) {
    if (event.button != null && event.button !== 0) return;
    viewport.setPointerCapture?.(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size >= 2) {
      pinch = takePinch();
      painting = false;
      panning = null;
      dragging = null;
      return;
    }
    const cell = event.target.closest?.("[data-x]");
    if (mode === "wall" || mode === "erase") {
      if (!cell) return;
      painting = true;
      lastKey = "";
      paintAt(Number(cell.dataset.x), Number(cell.dataset.y));
      return;
    }
    if (mode === "place") {
      if (!cell) return;
      placeAt(Number(cell.dataset.x), Number(cell.dataset.y));
      return;
    }
    const token = event.target.closest?.("[data-token]");
    if (token) {
      dragging = { id: token.dataset.token };
      return;
    }
    panning = { x: event.clientX, y: event.clientY, ox: tx, oy: ty };
  }

  function onMove(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size >= 2 && pinch) {
      const now = takePinch();
      const rect = viewport.getBoundingClientRect();
      const next = clamp(pinch.scale * (now.dist / pinch.dist), 0.45, 2.8);
      const k = next / pinch.scale;
      const originX = pinch.midX - rect.left;
      const originY = pinch.midY - rect.top;
      const localX = originX - pinch.tx;
      const localY = originY - pinch.ty;
      tx = (now.midX - rect.left) - localX * k;
      ty = (now.midY - rect.top) - localY * k;
      scale = next;
      applyTransform();
      return;
    }
    if (panning) {
      tx = panning.ox + (event.clientX - panning.x);
      ty = panning.oy + (event.clientY - panning.y);
      applyTransform();
      return;
    }
    if (dragging) {
      const cell = cellFromPoint(event.clientX, event.clientY);
      if (cell) moveToken(dragging.id, cell.x, cell.y);
      return;
    }
    if (painting) {
      const cell = cellFromPoint(event.clientX, event.clientY);
      if (cell) paintAt(cell.x, cell.y);
    }
  }

  function onUp(event) {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      painting = false;
      panning = null;
      dragging = null;
      lastKey = "";
    }
  }

  function takePinch() {
    const pts = [...pointers.values()];
    const a = pts[0];
    const b = pts[1] || pts[0];
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      scale,
      tx,
      ty,
    };
  }

  viewport.addEventListener("pointerdown", onDown);
  viewport.addEventListener("pointermove", onMove);
  viewport.addEventListener("pointerup", onUp);
  viewport.addEventListener("pointercancel", onUp);
  const blockTouch = (event) => event.preventDefault();
  viewport.addEventListener("touchmove", blockTouch, { passive: false });

  render();
  return {
    render,
    setMode,
    zoomBy,
    resetView,
    destroy() {
      viewport.removeEventListener("pointerdown", onDown);
      viewport.removeEventListener("pointermove", onMove);
      viewport.removeEventListener("pointerup", onUp);
      viewport.removeEventListener("pointercancel", onUp);
      viewport.removeEventListener("touchmove", blockTouch);
    },
  };
}

function tokenLabel(token) {
  if (token.kind === "player") return token.name.slice(0, 1).toUpperCase();
  return token.name.slice(0, 3);
}
