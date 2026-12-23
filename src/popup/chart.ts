// A tiny skip-rate sparkline drawn as SVG. No chart library: it keeps the
// extension small, and Manifest V3 doesn't allow loading code from a CDN.

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Draws skip rates (0 to 1) as a line, with a dashed reference line at the
 * song's earlier skip rate so you can see how far it climbed.
 */
export function skipRateChart(
  rates: readonly number[],
  baseline: number,
  width = 120,
  height = 34,
): SVGSVGElement {
  const pad = 3;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.classList.add("chart");

  const y = (rate: number) => pad + (1 - rate) * (height - 2 * pad);
  const x = (i: number) => (rates.length <= 1 ? width / 2 : pad + (i * (width - 2 * pad)) / (rates.length - 1));

  const title = document.createElementNS(SVG_NS, "title");
  title.textContent = `Skip rate per 5 plays, oldest to newest: ${rates.map((r) => `${Math.round(r * 100)}%`).join(", ")}`;
  svg.append(title);

  const reference = document.createElementNS(SVG_NS, "line");
  reference.setAttribute("x1", String(pad));
  reference.setAttribute("x2", String(width - pad));
  reference.setAttribute("y1", String(y(baseline)));
  reference.setAttribute("y2", String(y(baseline)));
  reference.setAttribute("stroke", "#9a9aa5");
  reference.setAttribute("stroke-width", "1");
  reference.setAttribute("stroke-dasharray", "3 3");
  svg.append(reference);

  const points = rates.map((rate, i) => `${x(i).toFixed(1)},${y(rate).toFixed(1)}`);
  const line = document.createElementNS(SVG_NS, "polyline");
  line.setAttribute("points", points.join(" "));
  line.setAttribute("fill", "none");
  line.setAttribute("stroke", "#e8833a");
  line.setAttribute("stroke-width", "2");
  line.setAttribute("stroke-linejoin", "round");
  line.setAttribute("stroke-linecap", "round");
  svg.append(line);

  const last = rates[rates.length - 1];
  if (last !== undefined) {
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("cx", x(rates.length - 1).toFixed(1));
    dot.setAttribute("cy", y(last).toFixed(1));
    dot.setAttribute("r", "2.5");
    dot.setAttribute("fill", "#e8833a");
    svg.append(dot);
  }

  return svg;
}
