// SPDX-License-Identifier: AGPL-3.0-or-later

// Detection from a page's address and its <link> elements alone. No request goes to Sikio.

const FEED_TYPES = new Set(["application/rss+xml", "application/atom+xml"]);
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const DJANGOTV_HOSTS = new Set(["djangotv.com", "www.djangotv.com"]);
const CHANNEL_ID = /^UC[\w-]{22}$/;
const VIDEO_ID = /^[\w-]{11}$/;
// A PeerTube video id is a UUID or its 22-character base58 short form.
const PEERTUBE_ID =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[1-9A-HJ-NP-Za-km-z]{22})$/i;
const DJANGOTV_VIDEO = /^\/videos\/[^/]+\/\d{4}\/[^/]+\/?$/;
const PYVIDEO_HOSTS = new Set(["pyvideo.org", "www.pyvideo.org"]);
// A video lies below its event. The other folders hold lists and texts.
const PYVIDEO_VIDEO = /^\/(?!(?:events|speaker|pages)\/)[^/]+\/[^/]+\.html$/;
const CCC_HOST = "media.ccc.de";
// A conference has one feed per format. Sikio reads the MP4 one for each of the video formats.
const CCC_VIDEO_FEED = /^\/c\/([^/]+)\/podcast\/(?:mp4|webm|av1)[^/]*\.xml$/;
const APPLE_SHOW = /\/podcast\/(?:[^/]+\/)?id\d+\/?$/;

/**
 * Returns the path that names a YouTube channel, such as `/@name` for `/@name/videos`, or null
 * for any other page. YouTube ignores the case of a handle.
 */
export function youtubeChannelPath(pageUrl: string): string | null {
  const page = webAddress(pageUrl);
  if (!page || !YOUTUBE_HOSTS.has(page.hostname)) return null;
  const [first = "", second] = page.pathname.split("/").filter(Boolean);
  if (first.startsWith("@")) return `/${first.toLowerCase()}`;
  return second && ["channel", "c", "user"].includes(first) ? `/${first}/${second}` : null;
}

const channelFeedUrl = (id: string) => `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`;

/** Returns the feed links that YouTube's page `html` of a channel names. */
export function youtubeFeedLinks(html: string): PageLink[] {
  const id = html.match(/\/feeds\/videos\.xml\?channel_id=([\w-]+)/)?.[1];
  if (!id || !CHANNEL_ID.test(id)) return [];
  return [{ rel: "alternate", type: "application/rss+xml", href: channelFeedUrl(id) }];
}

/** The attributes of a page's <link> element. */
export interface PageLink {
  rel: string | null;
  type: string | null;
  href: string;
}

export type Source =
  | { kind: "feed"; feedUrl: string }
  | { kind: "youtube"; feedUrl: string; channelId: string }
  | { kind: "djangotv"; feedUrl: string }
  | { kind: "ccc"; feedUrl: string }
  | { kind: "apple"; pageUrl: string };

export interface Item {
  kind: "youtube" | "peertube" | "podcast" | "djangotv" | "pyvideo" | "ccc";
  url: string;
}

export interface Detected {
  sources: Source[];
  item: Item | null;
}

const NOTHING: Detected = { sources: [], item: null };

/**
 * Returns `{sources, item}` for a page. `links` holds the `rel`, `type` and `href` attributes of
 * the page's <link> elements. A source has a `kind` and a `feedUrl`, a `channelId` or a
 * `pageUrl`. `item` is `{kind, url}` for a video or episode address, otherwise null.
 */
export function detect(pageUrl: string | undefined, links: PageLink[]): Detected {
  const page = webAddress(pageUrl);
  if (!page) return NOTHING;

  const address = fromAddress(page);
  return { ...address, sources: uniqueSources([...linkedFeeds(page, links), ...address.sources]) };
}

const cccSource = (conference: string): Source => ({
  kind: "ccc",
  feedUrl: `https://${CCC_HOST}/c/${conference}/podcast/mp4-hq.xml`,
});

// Sikio refuses DjangoTV's feeds of the whole site, which mix all channels. Those of media.ccc.de
// mix all conferences.
function linkedFeeds(page: URL, links: PageLink[]): Source[] {
  // media.ccc.de swaps pages in place, and `links` may still be those of the page before. Only its
  // folders and talks need them; the address names a conference.
  if (page.hostname === CCC_HOST && !/^\/[bv]\//.test(page.pathname)) return [];

  return links
    .filter((l) => relTokens(l.rel).includes("alternate") && FEED_TYPES.has(mimeType(l.type)))
    .map((l) => webAddress(l.href, page))
    .filter((url): url is URL => url !== null && !url.pathname.includes("/feeds/video-comments"))
    .filter((url) => !DJANGOTV_HOSTS.has(url.hostname) || url.pathname.endsWith("/feed/"))
    .filter((url) => url.hostname !== CCC_HOST || url.pathname.startsWith("/c/"))
    // A conference's own page also links its audio feeds. Another site may link one on purpose.
    .filter((url) => page.hostname !== CCC_HOST || CCC_VIDEO_FEED.test(url.pathname))
    .map(feedSource);
}

function feedSource(url: URL): Source {
  // Its items look like a blog's, so the address marks the feed.
  if (DJANGOTV_HOSTS.has(url.hostname)) return { kind: "djangotv", feedUrl: url.href };
  const conference = url.hostname === CCC_HOST && url.pathname.match(CCC_VIDEO_FEED)?.[1];
  if (conference) return cccSource(conference);
  const channelId = youtubeFeedChannel(url);
  return channelId
    ? { kind: "youtube", feedUrl: url.href, channelId }
    : { kind: "feed", feedUrl: url.href };
}

function youtubeFeedChannel(url: URL): string | null {
  const id = url.searchParams.get("channel_id");
  const feed = YOUTUBE_HOSTS.has(url.hostname) && url.pathname === "/feeds/videos.xml";
  return feed && id !== null && CHANNEL_ID.test(id) ? id : null;
}

// The sources and the item a page's address alone reveals.
function fromAddress(page: URL): Detected {
  const [first, second, third] = page.pathname.split("/").filter(Boolean);
  const youtube = YOUTUBE_HOSTS.has(page.hostname);
  const found = (sources: Source[], item: Item | null = null): Detected => ({ sources, item });

  if (youtube && first === "channel" && second && CHANNEL_ID.test(second)) {
    return found([{ kind: "youtube", feedUrl: channelFeedUrl(second), channelId: second }]);
  }

  const video =
    (youtube &&
      ((first === "watch" && VIDEO_ID.test(page.searchParams.get("v") ?? "")) ||
        ((first === "shorts" || first === "live") && VIDEO_ID.test(second ?? "")))) ||
    (page.hostname === "youtu.be" && VIDEO_ID.test(first ?? ""));
  if (video) return found([], { kind: "youtube", url: page.href });

  const peertube =
    (first === "w" && PEERTUBE_ID.test(second ?? "")) ||
    (first === "videos" && second === "watch" && PEERTUBE_ID.test(third ?? ""));
  if (peertube) return found([], { kind: "peertube", url: page.href });

  if (DJANGOTV_HOSTS.has(page.hostname) && DJANGOTV_VIDEO.test(page.pathname)) {
    return found([], { kind: "djangotv", url: page.href });
  }

  if (PYVIDEO_HOSTS.has(page.hostname) && PYVIDEO_VIDEO.test(page.pathname)) {
    return found([], { kind: "pyvideo", url: page.href });
  }

  // A conference without talks links no feed of its own.
  if (page.hostname === CCC_HOST && second) {
    if (first === "c") return found([cccSource(second)]);
    if (first === "v") return found([], { kind: "ccc", url: page.href });
  }

  // An Apple show link with `i` names one of its episodes.
  if (page.hostname === "podcasts.apple.com" && APPLE_SHOW.test(page.pathname)) {
    return page.searchParams.has("i")
      ? found([], { kind: "podcast", url: page.href })
      : found([{ kind: "apple", pageUrl: page.href }]);
  }

  return NOTHING;
}

function uniqueSources(sources: Source[]): Source[] {
  const seen = new Set<string>();
  return sources.filter((s) => {
    const key = s.kind === "youtube" ? s.channelId : s.kind === "apple" ? s.pageUrl : s.feedUrl;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Only http and https addresses count. `javascript:`, `file:` and extension pages do not.
// An empty href would resolve to the base itself.
function webAddress(href: string | null | undefined, base?: URL): URL | null {
  const url = href ? URL.parse(href, base) : null;
  return url?.protocol === "http:" || url?.protocol === "https:" ? url : null;
}

function relTokens(value: string | null): string[] {
  return lower(value).split(/\s+/);
}

function mimeType(value: string | null): string {
  return (lower(value).split(";")[0] ?? "").trim();
}

function lower(value: string | null): string {
  return (value ?? "").trim().toLowerCase();
}
