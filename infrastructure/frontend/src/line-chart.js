const SVG_NS = "http://www.w3.org/2000/svg";
const VIEW_W = 600;
const VIEW_H = 200;
const PAD = { top: 16, right: 16, bottom: 24, left: 48 };

function el(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, value);
  }
  return node;
}

// "Nice numbers" tick step so axis labels round to clean values.
function niceStep(roughStep) {
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep || 1)));
  const residual = roughStep / magnitude;
  let niceResidual;
  if (residual <= 1) niceResidual = 1;
  else if (residual <= 2) niceResidual = 2;
  else if (residual <= 5) niceResidual = 5;
  else niceResidual = 10;
  return niceResidual * magnitude;
}

function computeTicks(min, max, targetCount = 4) {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const step = niceStep((max - min) / targetCount) || 1;
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = niceMin; v <= niceMax + step / 2; v += step) {
    ticks.push(Math.round(v * 1000) / 1000);
  }
  return { ticks, min: niceMin, max: niceMax };
}

function formatTime(ts) {
  const d = new Date(ts * 1000);
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/**
 * Creates a single-series line chart (time on x, one measure on y) inside
 * `container`. Returns { update(points), setLoading(bool) }.
 *
 * points: [{ ts: <epoch seconds>, value: <number> }, ...] - any order, the
 * chart sorts by ts itself.
 */
export function createLineChart(container, { seriesVar, unit, valueFormatter }) {
  const format = valueFormatter || ((v) => String(v));

  const wrapper = document.createElement("div");
  wrapper.className = "chart-wrapper";

  const svg = el("svg", {
    viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
    preserveAspectRatio: "none",
    class: "chart-svg",
  });

  const gridGroup = el("g", { class: "chart-grid" });
  const areaPath = el("path", { class: "chart-area", style: `fill: var(${seriesVar}); opacity: 0.1;` });
  const linePath = el("path", { class: "chart-line", style: `stroke: var(${seriesVar});` });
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

  svg.append(gridGroup, areaPath, linePath, endDot, crosshair, hoverDot, hitArea);

  const tooltip = document.createElement("div");
  tooltip.className = "chart-tooltip";
  tooltip.hidden = true;

  wrapper.append(svg, tooltip);
  container.appendChild(wrapper);

  let lastPoints = [];

  function xFor(ts, minTs, maxTs) {
    const span = maxTs - minTs || 1;
    return PAD.left + ((ts - minTs) / span) * (VIEW_W - PAD.left - PAD.right);
  }

  function yFor(value, min, max) {
    const span = max - min || 1;
    return VIEW_H - PAD.bottom - ((value - min) / span) * (VIEW_H - PAD.top - PAD.bottom);
  }

  function render(points) {
    gridGroup.replaceChildren();

    if (points.length === 0) {
      areaPath.setAttribute("d", "");
      linePath.setAttribute("d", "");
      endDot.setAttribute("visibility", "hidden");
      return;
    }

    const tsValues = points.map((p) => p.ts);
    const values = points.map((p) => p.value);
    const minTs = Math.min(...tsValues);
    const maxTs = Math.max(...tsValues);
    const { ticks, min: yMin, max: yMax } = computeTicks(Math.min(...values), Math.max(...values));

    for (const tick of ticks) {
      const y = yFor(tick, yMin, yMax);
      gridGroup.append(
        el("line", {
          x1: PAD.left,
          x2: VIEW_W - PAD.right,
          y1: y,
          y2: y,
          class: "chart-gridline",
        }),
        (() => {
          const label = el("text", {
            x: PAD.left - 8,
            y: y + 4,
            class: "chart-tick-label",
            "text-anchor": "end",
          });
          label.textContent = format(tick);
          return label;
        })()
      );
    }

    const linePoints = points
      .slice()
      .sort((a, b) => a.ts - b.ts)
      .map((p) => `${xFor(p.ts, minTs, maxTs)},${yFor(p.value, yMin, yMax)}`);

    linePath.setAttribute("d", `M ${linePoints.join(" L ")}`);

    const baseline = VIEW_H - PAD.bottom;
    areaPath.setAttribute(
      "d",
      `M ${PAD.left},${baseline} L ${linePoints.join(" L ")} L ${VIEW_W - PAD.right},${baseline} Z`
    );

    const last = points.slice().sort((a, b) => a.ts - b.ts).at(-1);
    endDot.setAttribute("cx", xFor(last.ts, minTs, maxTs));
    endDot.setAttribute("cy", yFor(last.value, yMin, yMax));
    endDot.setAttribute("visibility", "visible");

    hitArea.onpointermove = (evt) => {
      const rect = svg.getBoundingClientRect();
      const scaleX = VIEW_W / rect.width;
      const pointerX = (evt.clientX - rect.left) * scaleX;
      const sorted = points.slice().sort((a, b) => a.ts - b.ts);
      let nearest = sorted[0];
      let nearestDist = Infinity;
      for (const p of sorted) {
        const dist = Math.abs(xFor(p.ts, minTs, maxTs) - pointerX);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = p;
        }
      }
      const nx = xFor(nearest.ts, minTs, maxTs);
      const ny = yFor(nearest.value, yMin, yMax);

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
      valueEl.textContent = `${format(nearest.value)}${unit ? " " + unit : ""}`;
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
    update(points) {
      lastPoints = points;
      render(lastPoints);
    },
    setLoading(isLoading) {
      wrapper.classList.toggle("is-loading", isLoading);
    },
  };
}
