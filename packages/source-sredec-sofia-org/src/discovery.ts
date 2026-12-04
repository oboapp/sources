import {
  fetchFeedXml,
  parseRssFeedItems,
  RssFeedHttpError,
  type RssFeedItem,
} from "@oboapp/source-web-utils/rss";
import { readCategoryPosts, type FetchPosts, type ListingPage } from "./category-posts.js";

const CATEGORIES = [
  { slug: "публикации/полезна-информация", id: 87 },
  { slug: "новини", id: 1 },
  { slug: "публикации/saobshtenia", id: 84 },
  { slug: "публикации/инвестиционни-намерения", id: 81 },
  { slug: "обществениобсъждания", id: 89 },
].map(({ slug, id }) => ({ feedUrl: `https://sredec-sofia.org/category/${slug}/feed/`, id }));

export const FEED_URLS = CATEGORIES.map(({ feedUrl }) => feedUrl);

const MAX_PAGES_PER_LISTING = 100;
const REQUEST_DELAY_MS = 2000;
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export interface DiscoveryDependencies {
  fetchFeed: typeof fetchFeedXml;
  fetchPosts: FetchPosts;
  delay: (milliseconds: number) => Promise<void>;
  now: () => Date;
}

const defaults: DiscoveryDependencies = {
  fetchFeed: fetchFeedXml,
  fetchPosts: (...args) => fetch(...args),
  delay: (milliseconds) => new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  }),
  now: () => new Date(),
};

export function extractFeedItems(xml: string): RssFeedItem[] {
  return parseRssFeedItems(xml, { hostname: "sredec-sofia.org" });
}

async function readFeedPage(
  feedUrl: string,
  page: number,
  readFeed: typeof fetchFeedXml,
): Promise<ListingPage | undefined> {
  const url = new URL(feedUrl);
  if (page > 1) {
    url.searchParams.set("paged", String(page));
  }
  try {
    const items = extractFeedItems(await readFeed(url.href));
    return { items, hasNext: items.length > 0 };
  } catch (error) {
    if (error instanceof RssFeedHttpError) {
      if (page === 1 && error.status === 415) {
        return undefined;
      }
      if (page > 1 && error.status === 404) {
        return { items: [], hasNext: false };
      }
    }
    throw error;
  }
}

async function discoverCategory(
  { feedUrl, id }: (typeof CATEGORIES)[number],
  cutoff: number,
  dependencies: DiscoveryDependencies,
): Promise<RssFeedItem[]> {
  let usePostsApi = false;
  async function readPage(page: number): Promise<ListingPage> {
    await dependencies.delay(REQUEST_DELAY_MS);
    if (!usePostsApi) {
      const feedPage = await readFeedPage(feedUrl, page, dependencies.fetchFeed);
      if (feedPage) {
        return feedPage;
      }
      usePostsApi = true;
      await dependencies.delay(REQUEST_DELAY_MS);
    }
    return readCategoryPosts(id, page, dependencies.fetchPosts);
  }

  const found = new Map<string, RssFeedItem>();
  for (let page = 1; page <= MAX_PAGES_PER_LISTING; page++) {
    const { items, hasNext } = await readPage(page);
    const recent = items.filter((item) => Date.parse(item.date) > cutoff);
    const newItems = recent.filter((item) => !found.has(item.url));
    for (const item of newItems) {
      found.set(item.url, item);
    }
    if (items.length > 0 && recent.length === items.length && newItems.length === 0) {
      throw new Error(`Sredets pagination repeated a page for ${feedUrl}`);
    }
    if (!hasNext || recent.length < items.length) {
      return [...found.values()];
    }
  }
  throw new Error(`Sredets pagination exceeded ${MAX_PAGES_PER_LISTING} pages for ${feedUrl}`);
}

/** Read the complete listing before returning candidates to the platform. */
export async function discoverRecentItems(
  overrides: Partial<DiscoveryDependencies> = {},
): Promise<RssFeedItem[]> {
  const dependencies = { ...defaults, ...overrides };
  const midnight = new Date(dependencies.now());
  midnight.setUTCHours(0, 0, 0, 0);
  const cutoff = midnight.getTime() - MAX_AGE_MS;
  const found = new Map<string, RssFeedItem>();
  for (const category of CATEGORIES) {
    const items = await discoverCategory(category, cutoff, dependencies);
    for (const item of items) {
      if (!found.has(item.url)) {
        found.set(item.url, item);
      }
    }
  }
  return [...found.values()];
}
