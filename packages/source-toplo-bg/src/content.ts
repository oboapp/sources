import type { SourceContent } from "@oboapp/source-sdk";
import type { ToploIncident } from "./parser.js";

const MINIMUM_DATE = Date.UTC(2025, 0, 1);
// Toplo labels its published local clock times with Z. UTC formatting preserves the clock shown on its site.
const displayDate = new Intl.DateTimeFormat("bg-BG", { dateStyle: "long", timeZone: "UTC" });
const displayTime = new Intl.DateTimeFormat("bg-BG", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

function incidentTypeLabel(type: number | undefined): string {
  switch (type) {
    case 0:
      return "Авария";
    case 1:
      return "Ремонт";
    default:
      return "Прекъсване";
  }
}

function formatDate(value: Date): string {
  return `${displayDate.format(value)}, ${displayTime.format(value)}`;
}

function providerDate(value: string | null): Date | undefined {
  if (!value) {
    return undefined;
  }
  const date = new Date(value);
  return date.getTime() >= MINIMUM_DATE ? date : undefined;
}

function incidentTitle(incident: ToploIncident): string {
  const area = incident.name.trim();
  const kind = incidentTypeLabel(incident.type);
  return area && area !== kind ? `${kind} в ${area}` : kind;
}

export function buildContent(incident: ToploIncident): SourceContent {
  const title = incidentTitle(incident);
  const start = providerDate(incident.fromDate);
  const end = providerDate(incident.untilDate);
  const timespanStart = start ?? new Date();
  const timespanEnd = end ?? timespanStart;
  const summary = [`${title}.`];
  const details = [];
  const markdownDates = [];
  if (start) {
    const startTime = formatDate(start);
    details.push(`Начало: ${startTime}`);
    markdownDates.push(`**Начало:** ${startTime}`);
  }
  if (end) {
    const endTime = formatDate(end);
    summary.push(`Очаквано възстановяване на ${endTime}.`);
    markdownDates.push(`**Очаквано възстановяване:** ${endTime}`);
  }
  const addresses = incident.addresses.replaceAll(/\r\n?/g, "\n").trim();
  const markdown = [`**${title}**`, markdownDates.join("  \n")];
  if (addresses) {
    details.push(addresses);
    markdown.push(addresses.replaceAll("\n", "  \n"));
  }
  return {
    title,
    message: [summary.join(" "), details.join("\n")].filter(Boolean).join("\n\n"),
    markdownText: markdown.filter(Boolean).join("\n\n"),
    datePublished: incident.fromDate,
    timespanStart: timespanStart.toISOString(),
    timespanEnd: timespanEnd.toISOString(),
    deepLinkUrl: "",
    geoJson: incident.geoJson,
    categories: ["heating"],
    isRelevant: true,
  };
}
