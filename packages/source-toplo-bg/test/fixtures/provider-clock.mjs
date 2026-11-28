import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { env } from "node:process";
import { URL } from "node:url";
import { createToploSource } from "../../dist/esm/toplo.js";

assert.equal(new Intl.DateTimeFormat().resolvedOptions().timeZone, env.TZ);
const listing = readFileSync(new URL("./legacy-listing.html", import.meta.url), "utf8");
for (const [timestamp, display] of [
  ["2026-11-28T11:00:00.000Z", "28 ноември 2026 г., 11:00"],
  ["2026-07-11T14:05:00.000Z", "11 юли 2026 г., 14:05"],
]) {
  const html = listing
    .replace("2026-10-04T08:00:00.000Z", timestamp)
    .replace('"UntilDate":null', `"UntilDate":"${timestamp}"`);
  const source = createToploSource({ fetch: async () => new globalThis.Response(html) });
  const [item] = (await source.discoverItems()).items;
  const content = await source.fetchItem(item);
  assert.ok(content.message.includes(`Очаквано възстановяване на ${display}.`));
  assert.ok(content.message.includes(`Начало: ${display}`));
  assert.ok(content.markdownText.includes(`**Очаквано възстановяване:** ${display}`));
  assert.ok(content.markdownText.includes(`**Начало:** ${display}`));
  assert.equal(content.datePublished, timestamp);
  assert.equal(content.timespanStart, timestamp);
  assert.equal(content.timespanEnd, timestamp);
  await source.close();
}
