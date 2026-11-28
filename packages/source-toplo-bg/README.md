# @oboapp/source-toplo-bg

Collects heating incidents from the HTML listing at `https://toplo.bg/accidents-and-maintenance`. The incident JSON is already embedded in the server response, so the package reads it with HTTP and parses the data without executing page JavaScript. Each discovery makes one request with a 30-second timeout and supports the SDK cancellation signal. The runtime requires Node.js 20.3 or later.

Pass `createSource` and the isolated `metadata` entrypoint to Obo's scheduled source runner. Create one instance per scan. `discoverItems` emits the exact historical synthetic identifiers, such as `https://toplo.bg/incidents/item-1`. `fetchItem` reads content from that instance's listing cache and makes no request to the synthetic URL. Discovery items have no payload, so large geometries remain available without exceeding the SDK's 256 KiB discovery payload limit. `close` clears the cache and cancels active requests.

Heating notifications start with the incident type and affected area, followed by the expected restoration time when Toplo supplies one. The Markdown detail shows the start, expected restoration and addresses. Type 0 displays as „Авария“, type 1 as „Ремонт“, and unfamiliar or missing types as „Прекъсване“. Toplo identifies the two known types in its [listing legend](https://toplo.bg/accidents-and-maintenance) and [map script](https://toplo.bg/Portal.ToploTheme/js/accidents/accidentsMap.js).

The alert uses the same clock as Toplo's listing. For example, the provider displays `2026-11-28T11:00:00Z` as `11:00`. This applies in both winter and summer and on hosts in any timezone. The stored ISO fields keep the provider timestamps.

The package preserves publication dates, heating categories, empty detail links, timespan fallback rules, and precomputed geometry. It fixes swapped Sofia coordinates, discards invalid Point, LineString and Polygon features, retains other valid features, and skips incidents whose features are all invalid. An empty FeatureCollection remains valid. The same Sofia bounds as the legacy validator are used to recognize swapped coordinates. Malformed incident blocks, invalid geometry and coordinate corrections emit warnings.

An optional `onListing` callback observes the same fetched HTML before content parsing. It receives `{ html, observedAt }`, where `observedAt` is an ISO timestamp recorded after the response body is read. Return `{ count }` with a nonnegative safe integer for the complete listing, including incidents without usable geometry. The callback can be synchronous or asynchronous. A failed callback fails discovery, and cancellation is checked again after it completes.

```typescript
const source = createSource(context, {
  async onListing({ html, observedAt }) {
    const count = await inspectCompleteListing(html, observedAt);
    return { count };
  },
});
```

The observer owns complete-listing validation before returning zero. A verified zero permits an empty discovery. Without an observer, or when it reports a positive count, a listing with no parsed incidents fails. A zero count that contradicts parsed incidents also fails. A positive count can exceed the geometry-filtered discovery count. Observation uses the existing response without another provider request. The package owns the request timeout and instance cache.

The text omits missing, invalid and pre-2025 dates. The stored timespan keeps its existing fallbacks. An invalid or pre-2025 start falls back to the current time, and a missing, invalid or pre-2025 end falls back to the start. The package retains the original `datePublished`. Obo controls content validation before storage.

The listing fixture comes from Obo's original Toplo contract. Tests cover Bulgarian alert text and Markdown, literal identifiers, geometry cleanup, large cached incidents, failure handling, cancellation, ESM/CommonJS entrypoints, listing observation and verified empty listings.

Obo owns deduplication, storage, scheduling, source ID and locality validation. Keep the existing `toplo-bg` job and emergent schedule when integrating. Publish this package through the reviewed release process in the repository's `RELEASING.md`, then install the exact npm version in a separate Obo integration PR. Roll back the integration by restoring the previous crawler entrypoint and redeploying; stored identifiers stay compatible.
