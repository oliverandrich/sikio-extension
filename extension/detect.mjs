// SPDX-License-Identifier: AGPL-3.0-or-later

// Detection from a page's address and its <link> elements alone. No request goes to Sikio.

const FEED_TYPES = new Set(["application/rss+xml", "application/atom+xml"]);
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const CHANNEL_ID = /^UC[\w-]{22}$/;
const VIDEO_ID = /^[\w-]{11}$/;
// A PeerTube video id is a UUID or its 22-character base58 short form.
const PEERTUBE_ID =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[1-9A-HJ-NP-Za-km-z]{22})$/i;
const APPLE_SHOW = /\/podcast\/(?:[^/]+\/)?id\d+\/?$/;
const NOTHING = { sources: [], item: null };

/**
 * Returns `{sources, item}` for a page. `links` holds the `rel`, `type` and `href` attributes of
 * the page's <link> elements. A source has a `kind` and a `feedUrl`, a `channelId` or a
 * `pageUrl`. `item` is `{kind, url}` for a video or episode address, otherwise null.
 */
export function detect(pageUrl, links) {
  const page = webAddress(pageUrl);
  if (!page) return NOTHING;

  const address = fromAddress(page);
  return { ...address, sources: uniqueSources([...linkedFeeds(page, links), ...address.sources]) };
}

/**
 * Returns `subscribed` when a source matches a subscription from `GET /api/v1/subscriptions`,
 * `available` for any other source or an item, and `none` for a page without either.
 */
export function state({ sources, item }, subscriptions) {
  const feeds = new Set(subscriptions.map((s) => feedKey(s.feed_url)));
  const channels = new Set(subscriptions.map((s) => s.channel_id).filter(Boolean));
  const known = (s) => (s.feedUrl && feeds.has(feedKey(s.feedUrl))) || channels.has(s.channelId);

  if (sources.some(known)) return "subscribed";
  return sources.length > 0 || item ? "available" : "none";
}

function linkedFeeds(page, links) {
  return links
    .filter((l) => relTokens(l.rel).includes("alternate") && FEED_TYPES.has(mimeType(l.type)))
    .map((l) => webAddress(l.href, page))
    .filter((url) => url && !url.pathname.includes("/feeds/video-comments"))
    .map(feedSource);
}

function feedSource(url) {
  const channelId = youtubeFeedChannel(url);
  return channelId
    ? { kind: "youtube", feedUrl: url.href, channelId }
    : { kind: "feed", feedUrl: url.href };
}

function youtubeFeedChannel(url) {
  const id = url.searchParams.get("channel_id");
  const feed = YOUTUBE_HOSTS.has(url.hostname) && url.pathname === "/feeds/videos.xml";
  return feed && CHANNEL_ID.test(id) ? id : null;
}

// The sources and the item a page's address alone reveals.
function fromAddress(page) {
  const [first, second, third] = page.pathname.split("/").filter(Boolean);
  const youtube = YOUTUBE_HOSTS.has(page.hostname);
  const found = (sources, item = null) => ({ sources, item });

  if (youtube && first === "channel" && CHANNEL_ID.test(second)) {
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${second}`;
    return found([{ kind: "youtube", feedUrl, channelId: second }]);
  }

  const video =
    (youtube &&
      ((first === "watch" && VIDEO_ID.test(page.searchParams.get("v"))) ||
        (["shorts", "live"].includes(first) && VIDEO_ID.test(second)))) ||
    (page.hostname === "youtu.be" && VIDEO_ID.test(first));
  if (video) return found([], { kind: "youtube", url: page.href });

  const peertube =
    (first === "w" && PEERTUBE_ID.test(second)) ||
    (first === "videos" && second === "watch" && PEERTUBE_ID.test(third));
  if (peertube) return found([], { kind: "peertube", url: page.href });

  // An Apple show link with `i` names one of its episodes.
  if (page.hostname === "podcasts.apple.com" && APPLE_SHOW.test(page.pathname)) {
    return page.searchParams.has("i")
      ? found([], { kind: "podcast", url: page.href })
      : found([{ kind: "apple", pageUrl: page.href }]);
  }

  return NOTHING;
}

function uniqueSources(sources) {
  const seen = new Set();
  return sources.filter((s) => {
    const key = s.channelId ?? s.feedUrl ?? s.pageUrl;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Only http and https addresses count. `javascript:`, `file:` and extension pages do not.
// An empty href would resolve to the base itself.
function webAddress(href, base) {
  const url = href ? URL.parse(href, base) : null;
  return url?.protocol === "http:" || url?.protocol === "https:" ? url : null;
}

// Sikio may store the https form of a linked http feed, or drop a trailing slash.
function feedKey(url) {
  const parsed = webAddress(url);
  return parsed ? parsed.host + parsed.pathname.replace(/\/$/, "") + parsed.search : url;
}

function relTokens(value) {
  return lower(value).split(/\s+/);
}

function mimeType(value) {
  return lower(value).split(";")[0].trim();
}

function lower(value) {
  return (value ?? "").trim().toLowerCase();
}
