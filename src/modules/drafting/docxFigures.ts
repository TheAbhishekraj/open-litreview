import type { OrganicAnalyticsSnapshot } from "../analytics/organicStats";

export interface RenderedFigure {
  data: Uint8Array;
  width: number;
  height: number;
}

/**
 * Renders the deterministic PRISMA 2020 flow diagram as a 2x DPI PNG (Uint8Array)
 * suitable for embedding inside a Word (.docx) document via `ImageRun`.
 */
export async function renderPrismaFlowPng(snapshot: OrganicAnalyticsSnapshot): Promise<RenderedFigure | null> {
  const flow = snapshot.stats.prisma;
  const w = 960;
  const h = 480;
  const mainRows: Array<[string, string]> = [
    ["Records identified from databases", String(flow.identifiedFromDatabases)],
    ["Records after deduplication", flow.recordsAfterDeduplication === null ? "N/A" : String(flow.recordsAfterDeduplication)],
    ["Records screened (title & abstract)", String(flow.recordsScreened)],
    ["Reports sought for retrieval", String(flow.reportsSought)],
    ["Reports assessed for eligibility", String(flow.reportsAssessed)],
    ["Studies included in review", String(flow.studiesIncluded)],
  ];
  const excludedRows: Array<[number, string, string]> = [
    [1, "Duplicates removed", String(flow.duplicatesRemoved)],
    [2, "Records excluded (Stage A)", String(flow.recordsExcludedAtTitleAbstract)],
    [3, "Reports not retrieved", flow.reportsNotRetrieved === null ? "Not recorded" : String(flow.reportsNotRetrieved)],
    [4, "Reports excluded (Stage B full text)", String(flow.reportsExcludedAtFullText)],
  ];

  const mainSvg = mainRows.map(([label, value], i) => {
    const y = 46 + i * 68;
    const isLast = i === mainRows.length - 1;
    const fill = isLast ? "#DCFCE7" : "#F8FAFC";
    const stroke = isLast ? "#15803D" : "#475569";
    return `
      <rect x="40" y="${y}" width="400" height="44" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
      <text x="54" y="${y + 27}" font-family="Calibri, Arial, sans-serif" font-size="14" fill="#0F172A">${esc(label)}</text>
      <text x="426" y="${y + 27}" text-anchor="end" font-family="Calibri, Arial, sans-serif" font-size="15" font-weight="700" fill="#0F172A">n = ${esc(value)}</text>
      ${i < mainRows.length - 1 ? `<line x1="240" y1="${y + 44}" x2="240" y2="${y + 66}" stroke="#475569" stroke-width="1.5" marker-end="url(#arr)"/>` : ""}
    `;
  }).join("");

  const exclSvg = excludedRows.map(([row, label, value]) => {
    const y = 46 + row * 68 + 2;
    return `
      <line x1="440" y1="${y + 20}" x2="498" y2="${y + 20}" stroke="#475569" stroke-width="1.5" marker-end="url(#arr)"/>
      <rect x="502" y="${y}" width="418" height="40" rx="5" fill="#FFF7ED" stroke="#C2410C" stroke-width="1.2"/>
      <text x="516" y="${y + 25}" font-family="Calibri, Arial, sans-serif" font-size="13.5" fill="#7C2D12">${esc(label)}</text>
      <text x="906" y="${y + 25}" text-anchor="end" font-family="Calibri, Arial, sans-serif" font-size="14" font-weight="700" fill="#7C2D12">n = ${esc(value)}</text>
    `;
  }).join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs><marker id="arr" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#475569"/></marker></defs>
    <rect width="${w}" height="${h}" fill="#FFFFFF"/>
    <text x="240" y="28" text-anchor="middle" font-family="Calibri, Arial, sans-serif" font-size="13" font-weight="700" fill="#334155">RECORDS THROUGH REVIEW</text>
    <text x="711" y="28" text-anchor="middle" font-family="Calibri, Arial, sans-serif" font-size="13" font-weight="700" fill="#334155">REMOVED / EXCLUDED</text>
    ${mainSvg}
    ${exclSvg}
    <text x="40" y="466" font-family="Calibri, Arial, sans-serif" font-size="11" fill="#64748B">Source: OpenLitReview deterministic IndexedDB census (PRISMA 2020).</text>
  </svg>`;

  return svgToPngBytes(svg, w, h, 2, 580);
}

/**
 * Renders the annual publication distribution bar chart as a 2x DPI PNG (Uint8Array).
 */
export async function renderAnnualTrendPng(snapshot: OrganicAnalyticsSnapshot): Promise<RenderedFigure | null> {
  const rows = snapshot.stats.annualPublications;
  if (!rows.length) return null;

  const w = 900;
  const h = 380;
  const padL = 62;
  const padR = 28;
  const padT = 36;
  const padB = 56;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxCount = Math.max(1, ...rows.map((r) => r.count));
  const stepX = plotW / rows.length;
  const barW = Math.max(4, Math.min(36, stepX * 0.68));
  const tickStep = Math.max(1, Math.ceil(maxCount / 4));

  const gridLines: string[] = [];
  for (let v = 0; v <= maxCount + tickStep - 1; v += tickStep) {
    if (v > Math.ceil(maxCount / tickStep) * tickStep) break;
    const y = padT + plotH - (v / (Math.ceil(maxCount / tickStep) * tickStep)) * plotH;
    gridLines.push(`
      <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#E2E8F0" stroke-width="1"/>
      <text x="${padL - 10}" y="${y + 4}" text-anchor="end" font-family="Calibri, Arial, sans-serif" font-size="12" fill="#475569">${v}</text>
    `);
  }
  const yMaxScale = Math.ceil(maxCount / tickStep) * tickStep;

  const labelInterval = rows.length > 16 ? Math.ceil(rows.length / 10) : 1;
  const bars = rows.map((row, idx) => {
    const bh = (row.count / yMaxScale) * plotH;
    const cx = padL + idx * stepX + stepX / 2;
    const x = cx - barW / 2;
    const y = padT + plotH - bh;
    const showLabel = idx % labelInterval === 0 || idx === rows.length - 1;
    return `
      <rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="2" fill="#4F46E5"/>
      ${row.count > 0 && rows.length <= 20 ? `<text x="${cx}" y="${Math.max(padT + 10, y - 5)}" text-anchor="middle" font-family="Calibri, Arial, sans-serif" font-size="11" fill="#1E293B">${row.count}</text>` : ""}
      ${showLabel ? `<text x="${cx}" y="${padT + plotH + 22}" text-anchor="middle" font-family="Calibri, Arial, sans-serif" font-size="11" fill="#334155">${row.year}</text>` : ""}
    `;
  }).join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="#FFFFFF"/>
    <text x="${padL}" y="22" font-family="Calibri, Arial, sans-serif" font-size="14" font-weight="700" fill="#0F172A">Annual Distribution of Included Studies (${rows[0].year}–${rows[rows.length - 1].year})</text>
    ${gridLines.join("")}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#64748B" stroke-width="1.2"/>
    <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#64748B" stroke-width="1.2"/>
    ${bars}
    <text x="${padL + plotW / 2}" y="${h - 12}" text-anchor="middle" font-family="Calibri, Arial, sans-serif" font-size="12" fill="#475569">Publication Year</text>
    <text x="18" y="${padT + plotH / 2}" transform="rotate(-90 18 ${padT + plotH / 2})" text-anchor="middle" font-family="Calibri, Arial, sans-serif" font-size="12" fill="#475569">Included Studies (n)</text>
  </svg>`;

  return svgToPngBytes(svg, w, h, 2, 580);
}

async function svgToPngBytes(
  svgMarkup: string,
  srcW: number,
  srcH: number,
  scale: number,
  displayWidthPx: number,
): Promise<RenderedFigure | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("SVG render failed"));
      element.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = srcW * scale;
    canvas.height = srcH * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, srcW, srcH);

    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!pngBlob) return null;
    const buffer = await pngBlob.arrayBuffer();
    const displayHeightPx = Math.round((srcH / srcW) * displayWidthPx);
    return {
      data: new Uint8Array(buffer),
      width: displayWidthPx,
      height: displayHeightPx,
    };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
