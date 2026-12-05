import type { RssFeedItem } from "@oboapp/source-web-utils/rss";
import { decode } from "html-entities";

const POSTS_ORIGIN = "https://sredec-sofia.org";
const POSTS_TIMEOUT_MS = 30_000;

export interface ListingPage {
  items: RssFeedItem[];
  hasNext: boolean;
}

export type FetchPosts = (url: string, options: RequestInit) => Promise<Response>;

function parsePost(post: unknown): RssFeedItem | undefined {
  if (!post || typeof post !== "object"
    || !("link" in post) || typeof post.link !== "string"
    || !("date_gmt" in post) || typeof post.date_gmt !== "string"
    || !("title" in post)) {
    return undefined;
  }
  const { title: renderedTitle } = post;
  if (!renderedTitle || typeof renderedTitle !== "object"
    || !("rendered" in renderedTitle) || typeof renderedTitle.rendered !== "string") {
    return undefined;
  }
  const title = decode(renderedTitle.rendered).trim();
  const timestamp = Date.parse(`${post.date_gmt}Z`);
  if (!title || Number.isNaN(timestamp) || !URL.canParse(post.link)) {
    return undefined;
  }
  const url = new URL(post.link);
  if (url.origin !== POSTS_ORIGIN || url.username || url.password) {
    return undefined;
  }
  return { url: url.href, title, date: new Date(timestamp).toISOString() };
}

export async function readCategoryPosts(
  categoryId: number,
  page: number,
  fetchPosts: FetchPosts,
): Promise<ListingPage> {
  const url = new URL("/wp-json/wp/v2/posts", POSTS_ORIGIN);
  url.search = new URLSearchParams({
    "categories[terms]": String(categoryId),
    "categories[include_children]": "true",
    orderby: "date",
    order: "desc",
    per_page: "10",
    page: String(page),
    _fields: "link,title,date_gmt",
  }).toString();
  const response = await fetchPosts(url.href, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; oboapp-crawler/1.0)",
      Accept: "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(POSTS_TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Sredets posts API returned HTTP ${response.status} for ${url.href}`);
  }

  const pageCount = response.headers.get("X-WP-TotalPages");
  const posts: unknown = await response.json().catch((cause: unknown) => {
    throw new Error(`Invalid Sredets posts API JSON for ${url.href}`, { cause });
  });
  if (!Array.isArray(posts) || !pageCount || !/^\d+$/.test(pageCount)) {
    throw new Error(`Invalid Sredets posts API listing for ${url.href}`);
  }
  const hasNext = page < Number(pageCount);
  const items = posts.flatMap((post: unknown) => {
    const item = parsePost(post);
    return item ? [item] : [];
  });
  if (items.length === 0 && (posts.length > 0 || hasNext)) {
    throw new Error(`No dated Sredets notices found in ${url.href}`);
  }
  return { items, hasNext };
}
