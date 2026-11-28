import type {
  WeatherPageData,
  WarningCell,
  WarningLevel,
  WarningType,
} from "./types.js";
import { stripHtmlTags } from "./html.js";

// The same colors appear in NIMH's municipal cells and styleGrid.css legend.
const CELL_COLORS: Readonly<Record<string, WarningLevel>> = {
  "#00ff00": "green",
  "#ffff00": "yellow",
  "#ff8800": "orange",
  "#ff0000": "red",
};

/**
 * Column mapping for the weather warning table
 */
const COLUMN_TYPES: WarningType[] = [
  "high_temperature",
  "low_temperature",
  "wind",
  "rain",
  "snow_ice",
];

/**
 * Parse warning level from CSS class, image, or cell content
 * If explicit color indicators are not found but cell has content, assume yellow
 */
function indicatorLevel(value: string): WarningLevel | undefined {
  if (/\bred\b|червен|много опасно|_r\.|level4|danger4/iu.test(value)) {
    return "red";
  }
  if (/\b(?:orange|orng)\b|оранжев|_o\.|level3|danger3/iu.test(value)) {
    return "orange";
  }
  if (/\b(?:yellow|julto)\b|жълт|потенциално|_y\.|level2|danger2/iu.test(value)) {
    return "yellow";
  }
  if (/\bgreen\b|зелен/iu.test(value)) {
    return "green";
  }
  if (/опасно(?!\p{L})/iu.test(value)) {
    return "orange";
  }
  return undefined;
}

function explicitColor(tag: string): WarningLevel | undefined {
  const color = /(?:background-color\s*:\s*|\sbgcolor\s*=\s*["']?)(#[\da-f]{6})\b/i.exec(tag)?.[1];
  return color ? CELL_COLORS[color.toLowerCase()] : undefined;
}

function parseWarningLevel(cellHtml: string, cellText: string, notes: string[]): WarningLevel {
  const cellTag = cellHtml.slice(0, cellHtml.indexOf(">"));
  const markup = cellHtml.match(/<[^>]+>/g)?.join(" ") ?? "";
  const marked = explicitColor(cellTag) ?? indicatorLevel(markup);
  if (marked) {
    return marked;
  }
  if (notes.length === 0) {
    return "green";
  }
  const prose = notes.join(" ");
  const proseLevel = indicatorLevel(prose);
  if (proseLevel) {
    return proseLevel;
  }
  if (mentionsNoDanger(cellText) && !/температур|жег|студ|слана|вятър|ветров|порив|валеж|дъжд|сняг|сне[гж]|поледиц|заледяв/iu.test(prose)) {
    return "green";
  }
  return "yellow";
}

/**
 * Extract notes from a warning cell
 * Preserve the provider's semicolon-separated note order for historical hashes.
 */
function parseNotes(cellText: string): string[] {
  if (!cellText.trim()) {
    return [];
  }

  // Split by semicolons and filter empty entries
  return cellText
    .split(";")
    .map((note) => {
      const text = note.trim();
      if (!mentionsNoDanger(text)) {
        return text;
      }
      return text.split(STATEMENT_BREAK).filter((sentence) => !mentionsNoDanger(sentence)).join(" ");
    })
    .filter((note) => note.length > 0);
}

function extractRecommendationText(html: string): string {
  const lowerHtml = html.toLowerCase();
  const markers = ["издадена на:", "<table"];
  let endIndex = html.length;

  for (const marker of markers) {
    const markerIndex = lowerHtml.indexOf(marker);
    if (markerIndex !== -1 && markerIndex < endIndex) {
      endIndex = markerIndex;
    }
  }

  const section = html.slice(0, endIndex);
  const text = stripHtmlTags(section, " ").trim();
  if (!mentionsNoDanger(text)) {
    return text;
  }
  // Keep paragraphs and table rows distinct even when the author omits punctuation.
  return section.split(/<br\b[^>]*>|<\/(?:p|div|li|tr|td)>/iu)
    .map((block) => stripHtmlTags(block, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function hasActiveRegionalHeader(beforeDate: string): boolean {
  const table = beforeDate.slice(beforeDate.toLowerCase().lastIndexOf("<table"));
  if (!/^<table\b[^>]*\bid\s*=\s*["']myTable1["']/iu.test(table) || /<\/table>/iu.test(table)) {
    return false;
  }
  for (const match of table.matchAll(/(<tr\b[^>]*>)\s*<th\b[^>]*>([\s\S]*?)<\/th>/giu)) {
    if (stripHtmlTags(match[2]!).trim().toLowerCase() === "софия") {
      const level = explicitColor(match[1]!);
      return level !== undefined && level !== "green";
    }
  }
  return false;
}

/**
 * Parse the weather warning page HTML
 *
 * Expected structure:
 * - Forecast date in header
 * - Recommendation text after "прогноза за:"
 * - Table with columns: Община | Висока температура | Ниска температура | Вятър | Дъжд | Сняг и/или поледица
 */
export function parseWeatherPage(
  html: string,
  warn: (message: string) => void = (message) => {
    globalThis.console.warn(message);
  },
): WeatherPageData | null {
  // Extract forecast date (format: прогноза за: DD.MM.YYYY or similar)
  const forecastDateRegex =
    /прогноза за[:\s]+(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})/i;
  const forecastDateMatch = forecastDateRegex.exec(html);
  if (!forecastDateMatch) {
    warn("Could not find forecast date in NIMH HTML");
    return null;
  }

  const [, day, month, year] = forecastDateMatch;
  const forecastDate = `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
  const afterDate = html.slice(forecastDateMatch.index + forecastDateMatch[0].length);
  const nextForecast = forecastDateRegex.exec(afterDate);
  const forecastHtml = afterDate.slice(0, nextForecast?.index);

  // Extract issued date (format: издадена на: YYYY-MM-DD HH:MM:SS)
  const issuedRegex =
    /издадена на[:\s]+(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/i;
  const issuedMatch = issuedRegex.exec(forecastHtml);
  const issuedAt = issuedMatch
    ? `${issuedMatch[1]}-${issuedMatch[2]}-${issuedMatch[3]}T${issuedMatch[4]}:${issuedMatch[5]}:${issuedMatch[6]}`
    : new Date().toISOString();

  const sofiaWarnings = parseSofiaRow(forecastHtml);
  const regionalText = extractRecommendationText(forecastHtml);
  let recommendation = regionalText;
  if (mentionsNoDanger(regionalText)) {
    const remaining = withoutBlanketAllClear(regionalText);
    const confirmed = sofiaWarnings.length > 0 ||
      (hasAffirmativeRegionalHazard(remaining) && hasActiveRegionalHeader(html.slice(0, forecastDateMatch.index)));
    recommendation = confirmed ? remaining : "";
  }

  return {
    forecastDate,
    issuedAt,
    recommendation,
    sofiaWarnings,
  };
}

/**
 * Parse the Sofia municipality row from the warning table
 */
function parseSofiaRow(html: string): WarningCell[] {
  for (const [row] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const cells = row.match(/<td\b[^>]*>[\s\S]*?<\/td>/gi);
    if (!cells?.[0] || stripHtmlTags(cells[0]).trim().toLowerCase() !== "столична") {
      continue;
    }

    const warnings: WarningCell[] = [];
    for (let i = 1; i < cells.length && i <= COLUMN_TYPES.length; i++) {
      const cellHtml = cells[i]!;
      const cellText = stripHtmlTags(cellHtml, " ").trim();
      const notes = parseNotes(cellText);
      const level = parseWarningLevel(cellHtml, cellText, notes);
      if (level !== "green") {
        warnings.push({
          type: COLUMN_TYPES[i - 1]!,
          level,
          notes,
        });
      }
    }
    return warnings;
  }
  return [];
}

/**
 * Phrases that indicate no danger
 * (keep lowercased for case-insensitive comparisons)
 */
const NO_DANGER_PHRASES = [
  "няма опасност",
  "без опасност",
  "не се очаква опасност",
  "без опасни явления",
  "не се очакват опасни явления",
];
const STATEMENT_BREAK = /\n+|(?<=[.!?;])\s+/u;

function mentionsNoDanger(text: string): boolean {
  const lower = text.toLowerCase();
  return NO_DANGER_PHRASES.some((phrase) => lower.includes(phrase));
}

// NIMH reports these four hazards only at regional level.
function hasAffirmativeRegionalHazard(text: string): boolean {
  return text.split(STATEMENT_BREAK).some((sentence) => {
    return !mentionsNoDanger(sentence) && /мъгл|гръмотевиц|гръмотевич|вълнение|вятър над морето/iu.test(sentence);
  });
}

function withoutBlanketAllClear(text: string): string {
  const sentences = text.split(STATEMENT_BREAK);
  const remaining = sentences.filter((sentence) => {
    const normalized = sentence.toLowerCase().trim().replace(/[.!?;]+$/u, "").trim()
      .replace(/^за софия\s+/u, "").replace(/\s+от опасно време$/u, "");
    return !NO_DANGER_PHRASES.includes(normalized);
  });
  return remaining.length === sentences.length ? text : remaining.join(" ");
}

/**
 * Check if the parsed data contains any actual warnings
 */
export function hasActiveWarnings(data: WeatherPageData): boolean {
  // Has any non-green warnings (green is always ignored)
  if (data.sofiaWarnings.some((w) => w.level !== "green")) {
    return true;
  }

  // Check recommendation text - only counts if it's not a "no danger" message
  if (mentionsNoDanger(data.recommendation)) {
    return hasAffirmativeRegionalHazard(data.recommendation);
  }
  return /\p{L}/u.test(data.recommendation);
}
