const SVG_NS = "http://www.w3.org/2000/svg";
const VIEW_W = 600;
const VIEW_H = 100;
const PAD = { top: 16, right: 16, bottom: 24, left: 48 };

function el(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, value);
  }
  return node;
}

function formatTime(ts) {
  const d = new Date(ts * 1000);
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/**
 * Creates a binary ON/OFF step chart (time on x, two fixed levels on y)
 * inside `container`. Returns { update(events) }.
 *
 * events: [{ ts: <epoch seconds>, command: "ON" | "OFF" }, ...] - any order,
 * the chart sorts oldest-first and extends the last known state to "now".
 */
export function createStateChart(container, { seriesVar }) {
  const wrapper = document.createElement("div");
  wrapper.className = "chart-wrapper";

  const svg = el("svg", {
    viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
    preserveAspectRatio: "none",
    class: "chart-svg state-chart-svg",
  });

  const gridGroup = el("g", { class: "chart-grid" });
  const stepPath = el("path", { class: "chart-line", style: `stroke: var(${seriesVar});` });
  const endDot = el("circle", { r: 5, class: "chart-end-dot", style: `fill: var(${seriesVar});` });
  const hoverDot = el("circle", { r: 5, class: "chart-hover-dot", style: `fill: var(${seriesVar});`, visibility: "hidden" });
  const crosshair = el("line", { class: "chart-crosshair", visibility: "hidden" });
  const hitArea = el("rect", {
    x: PAD.left,
    y: PAD.top,
    width: VIEW_W - PAD.left - PAD.right,
    height: VIEW_H - PAD.top - PAD.bottom,
    class: "chart-hit-area",
  });

  svg.append(gridGroup, stepPath, crosshair, endDot, hoverDot, hitArea);

  const tooltip = document.createElement("div");
  tooltip.className = "chart-tooltip";
  tooltip.hidden = true;

  wrapper.append(svg, tooltip);
  container.appendChild(wrapper);

  const yOn = PAD.top;
  const yOff = VIEW_H - PAD.bottom;

  function xFor(ts, minTs, maxTs) {
    const span = maxTs - minTs || 1;
    return PAD.left + ((ts - minTs) / span) * (VIEW_W - PAD.left - PAD.right);
  }

  function yFor(command) {
    return command === "ON" ? yOn : yOff;
  }

  function render(events) {
    gridGroup.replaceChildren();

    if (events.length === 0) {
      stepPath.setAttribute("d", "");
      endDot.setAttribute("visibility", "hidden");
      return;
    }

    const sorted = events.slice().sort((a, b) => a.ts - b.ts);
    const now = Math.floor(Date.now() / 1000);
    const minTs = sorted[0].ts;
    const maxTs = Math.max(now, sorted.at(-1).ts);

    for (const [label, y] of [["ON", yOn], ["OFF", yOff]]) {
      gridGroup.append(
        el("line", { x1: PAD.left, x2: VIEW_W - PAD.right, y1: y, y2: y, class: "chart-gridline" }),
        (() => {
          const tick = el("text", { x: PAD.left - 8, y: y + 4, class: "chart-tick-label", "text-anchor": "end" });
          tick.textContent = label;
          return tick;
        })()
      );
    }

    // Step path: hold each state as a horizontal segment until the next
    // change, then jump vertically - never a diagonal between states.
    const segments = [`M ${xFor(sorted[0].ts, minTs, maxTs)},${yFor(sorted[0].command)}`];
    for (let i = 1; i < sorted.length; i++) {
      const prevY = yFor(sorted[i - 1].command);
      const x = xFor(sorted[i].ts, minTs, maxTs);
      segments.push(`L ${x},${prevY}`, `L ${x},${yFor(sorted[i].command)}`);
    }
    const lastX = xFor(maxTs, minTs, maxTs);
    segments.push(`L ${lastX},${yFor(sorted.at(-1).command)}`);
    stepPath.setAttribute("d", segments.join(" "));

    endDot.setAttribute("cx", lastX);
    endDot.setAttribute("cy", yFor(sorted.at(-1).command));
    endDot.setAttribute("visibility", "visible");

    hitArea.onpointermove = (evt) => {
      const rect = svg.getBoundingClientRect();
      const pointerX = (evt.clientX - rect.left) * (VIEW_W / rect.width);
      let nearest = sorted[0];
      let nearestDist = Infinity;
      for (const e of sorted) {
        const dist = Math.abs(xFor(e.ts, minTs, maxTs) - pointerX);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = e;
        }
      }
      const nx = xFor(nearest.ts, minTs, maxTs);
      const ny = yFor(nearest.command);

      crosshair.setAttribute("x1", nx);
      crosshair.setAttribute("x2", nx);
      crosshair.setAttribute("y1", PAD.top);
      crosshair.setAttribute("y2", VIEW_H - PAD.bottom);
      crosshair.setAttribute("visibility", "visible");

      hoverDot.setAttribute("cx", nx);
      hoverDot.setAttribute("cy", ny);
      hoverDot.setAttribute("visibility", "visible");

      tooltip.hidden = false;
      tooltip.replaceChildren();
      const valueEl = document.createElement("div");
      valueEl.className = "chart-tooltip-value";
      valueEl.textContent = nearest.command;
      const timeEl = document.createElement("div");
      timeEl.className = "chart-tooltip-time";
      timeEl.textContent = formatTime(nearest.ts);
      tooltip.append(valueEl, timeEl);

      const wrapperRect = wrapper.getBoundingClientRect();
      const pxLeft = (nx / VIEW_W) * wrapperRect.width;
      tooltip.style.left = `${Math.min(Math.max(pxLeft, 40), wrapperRect.width - 40)}px`;
      tooltip.style.top = `${(ny / VIEW_H) * wrapperRect.height}px`;
    };

    hitArea.onpointerleave = () => {
      crosshair.setAttribute("visibility", "hidden");
      hoverDot.setAttribute("visibility", "hidden");
      tooltip.hidden = true;
    };
  }

  return {
    update(events) {
      render(events);
    },
  };
}
