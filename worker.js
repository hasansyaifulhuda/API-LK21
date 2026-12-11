const CONFIG = {
  targetBaseUrl: "https://tv13.lk21official.cc",
  fallbackDomains: ["https://tv.lk21official.dev", "https://lk21.de"],
  seriesBaseUrl: "https://tv1.nontondrama.vip",
  // Daftarkan domain website UI / clone yang boleh mengakses API ini
  allowedOrigins: [
    "http://localhost:3000",
    "https://firescrapi.my.id",
    "https://shanz.web.id"
  ],
  // Kosongkan "" jika tidak pakai token tambahan
  bridgeToken: "",
};

const EDGE_CACHE_TTLS = {
  "/api/home": 20 * 60,
  "/api/catalog": 15 * 60,
  "/api/search": 10 * 60,
  "/api/detail": 10 * 60,
};

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
];

let uaIndex = 0;
let cachedMainOrigin = "";
let cachedSearchMeta = {
  searchApiUrl: "https://gudangvape.com/",
  thumbnailBaseUrl: "https://poster.assetsy.de/wp-content/uploads/",
  expiresAt: 0,
};

function nextUa(offset = 0) {
  return USER_AGENTS[(uaIndex++ + offset) % USER_AGENTS.length];
}

function hashId(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function decodeHtml(str) {
  if (!str) return "";
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html) {
  return decodeHtml(String(html || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function getAttr(tagHtml, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = String(tagHtml || "").match(re);
  return decodeHtml(m ? m[1] ?? m[2] ?? m[3] ?? "" : "");
}

function resolveAbs(base, raw) {
  if (!raw) return "";
  const val = raw.trim();
  if (!val || val.startsWith("data:") || val.startsWith("javascript:") || val.startsWith("#")) {
    return "";
  }
  try {
    return new URL(val, base).toString();
  } catch {
    return "";
  }
}

function buildStealthHeaders(targetUrl, referer, offset = 0, mode = "document") {
  const headers = {
    "user-agent": nextUa(offset),
    "accept-language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
  };
  if (mode === "document") {
    headers["accept"] = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
    headers["sec-fetch-dest"] = "iframe";
    headers["sec-fetch-mode"] = "navigate";
    headers["sec-fetch-site"] = referer ? "cross-site" : "none";
  } else {
    headers["accept"] = "application/json,text/plain,*/*";
    headers["sec-fetch-dest"] = "empty";
    headers["sec-fetch-mode"] = "cors";
    headers["sec-fetch-site"] = "same-origin";
  }
  if (referer) {
    headers["referer"] = referer;
    try {
      const refOrigin = new URL(referer).origin;
      const tgtOrigin = new URL(targetUrl).origin;
      if (mode === "cors" || refOrigin === tgtOrigin) headers["origin"] = refOrigin;
    } catch {}
  }
  return headers;
}

async function fetchAntiBlock(targetUrl, opts = {}) {
  const attempts = opts.attempts ?? 3;
  const timeoutMs = opts.timeoutMs ?? 12000;
  let lastRes = null;
  let lastErr = null;

  for (let i = 0; i < attempts; i++) {
    const baseHeaders = buildStealthHeaders(targetUrl, opts.referer, i, opts.mode || "document");
    try {
      const res = await fetch(targetUrl, {
        method: opts.method || "GET",
        body: opts.body,
        redirect: "follow",
        headers: { ...baseHeaders, ...(opts.headers || {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status !== 403 && res.status !== 429) return res;
      lastRes = res;
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastRes) return lastRes;
  throw lastErr || new Error(`Upstream failed: ${targetUrl}`);
}

function getRequestOrigin(request) {
  const origin = (request.headers.get("origin") || "").trim();
  if (origin && origin !== "null") return origin;
  const referer = (request.headers.get("referer") || "").trim();
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      return "";
    }
  }
  return "";
}

function isOriginAllowed(candidate, workerOrigin) {
  if (!candidate) return false;
  if (candidate === workerOrigin) return true;

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return false;
  }

  const normalizedCandidate = parsed.origin;
  const altLocalhost =
    parsed.hostname === "127.0.0.1"
      ? `${parsed.protocol}//localhost${parsed.port ? `:${parsed.port}` : ""}`
      : parsed.hostname === "localhost"
      ? `${parsed.protocol}//127.0.0.1${parsed.port ? `:${parsed.port}` : ""}`
      : "";

  for (const raw of CONFIG.allowedOrigins) {
    const pattern = String(raw || "").trim();
    if (!pattern) continue;
    if (pattern === "*" || pattern === normalizedCandidate || (altLocalhost && pattern === altLocalhost)) {
      return true;
    }

    const wild = pattern.match(/^(https?:\/\/)?\*\.(.+)$/i);
    if (wild) {
      const proto = wild[1] ? wild[1].replace("://", "").toLowerCase() : null;
      const suffix = wild[2].toLowerCase().replace(/\/.*$/, "");
      if (proto && parsed.protocol.replace(":", "").toLowerCase() !== proto) continue;
      const host = parsed.hostname.toLowerCase();
      if (host === suffix || host.endsWith(`.${suffix}`)) return true;
      continue;
    }

    try {
      const patternOrigin = new URL(pattern).origin;
      if (patternOrigin === normalizedCandidate || (altLocalhost && patternOrigin === altLocalhost)) {
        return true;
      }
    } catch {}
  }
  return false;
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Bridge-Token, X-Bridge-Key",
    "Access-Control-Expose-Headers": "X-Final-Url, X-Edge-Cache",
    Vary: "Origin",
  };
}

function jsonResp(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

async function withEdgeCache(request, ttlSeconds, cors, ctx, producer) {
  const edgeCache = typeof caches !== "undefined" && caches.default ? caches.default : null;
  const cacheReq = new Request(request.url, { method: "GET" });

  if (edgeCache && ttlSeconds > 0) {
    try {
      const hit = await edgeCache.match(cacheReq);
      if (hit) {
        const headers = new Headers(hit.headers);
        for (const [k, v] of Object.entries(cors)) headers.set(k, v);
        headers.set("X-Edge-Cache", "HIT");
        return new Response(hit.body, { status: hit.status, headers });
      }
    } catch {}
  }

  const data = await producer();
  const payload = JSON.stringify(data);

  if (edgeCache && ttlSeconds > 0) {
    const cacheResp = new Response(payload, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${ttlSeconds}`,
      },
    });
    const putPromise = edgeCache.put(cacheReq, cacheResp).catch(() => {});
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(putPromise);
    else await putPromise;
  }

  return new Response(payload, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${ttlSeconds}`,
      "X-Edge-Cache": "MISS",
      ...cors,
    },
  });
}

async function resolveMainOrigin() {
  if (cachedMainOrigin) return cachedMainOrigin;
  const candidates = [CONFIG.targetBaseUrl, ...CONFIG.fallbackDomains];
  for (const raw of candidates) {
    try {
      const origin = new URL(raw).origin;
      const res = await fetchAntiBlock(origin, { timeoutMs: 5000, attempts: 1 });
      if (res.ok) {
        cachedMainOrigin = new URL(res.url || origin).origin;
        return cachedMainOrigin;
      }
    } catch {}
  }
  return new URL(CONFIG.targetBaseUrl).origin;
}

async function getSearchMeta(mainOrigin) {
  if (cachedSearchMeta.expiresAt > Date.now()) return cachedSearchMeta;
  try {
    const res = await fetchAntiBlock(`${mainOrigin}/search`, { timeoutMs: 5000, attempts: 1 });
    if (res.ok) {
      const html = await res.text();
      const bodyTag = html.match(/<body\b[^>]*>/i)?.[0] || "";
      const searchApiUrl = getAttr(bodyTag, "data-search_url") || cachedSearchMeta.searchApiUrl;
      const thumbnailBaseUrl = getAttr(bodyTag, "data-thumbnail_url") || cachedSearchMeta.thumbnailBaseUrl;
      cachedSearchMeta = { searchApiUrl, thumbnailBaseUrl, expiresAt: Date.now() + 900000 };
    }
  } catch {}
  return cachedSearchMeta;
}

function parseArticleCard(artHtml, baseUrl, defaultGenre) {
  const linkTag = artHtml.match(/<a\b[^>]*href\s*=\s*["'][^"']+["'][^>]*>/i)?.[0] || "";
  const rawHref = getAttr(linkTag, "href");
  const targetUrl = resolveAbs(baseUrl, rawHref);
  if (!targetUrl) return null;

  try {
    const u = new URL(targetUrl);
    if (
      u.pathname === "/" ||
      /^\/(genre|country|year|director|actor|tag|page|search|contact|dmca|privacy|sitemap)/i.test(u.pathname)
    ) {
      return null;
    }
  } catch {
    return null;
  }

  const imgTag = artHtml.match(/<img\b[^>]*>/i)?.[0] || "";
  const sourceTags = artHtml.match(/<source\b[^>]*>/gi) || [];
  const lastSource = sourceTags[sourceTags.length - 1] || "";
  const srcset = getAttr(lastSource, "data-srcset") || getAttr(lastSource, "srcset");
  const imgSrc = getAttr(imgTag, "src");
  const posterRaw =
    getAttr(imgTag, "data-original") ||
    getAttr(imgTag, "data-src") ||
    getAttr(imgTag, "data-lazy-src") ||
    (imgSrc && !imgSrc.startsWith("data:") ? imgSrc : "") ||
    srcset.split(",")[0]?.trim().split(/\s+/)[0] ||
    "";
  const poster = resolveAbs(baseUrl, posterRaw);
  if (!poster) return null;

  const h3Match = artHtml.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i);
  const titleAttr = getAttr(imgTag, "alt").replace(/\s*\(\d{4}\)\s*$/, "").trim();
  const title = (h3Match ? stripTags(h3Match[1]) : "") || titleAttr;
  if (!title) return null;

  const yearMatch = artHtml.match(/<span[^>]*class=["'][^"']*\byear\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  const year = yearMatch ? stripTags(yearMatch[1]) : "";

  const ratingValMatch =
    artHtml.match(/itemprop=["']ratingValue["'][^>]*>([\s\S]*?)<\/span>/i) ||
    artHtml.match(/<span[^>]*class=["'][^"']*\brating\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  const ratingNum = ratingValMatch ? stripTags(ratingValMatch[1]).match(/\d+(?:\.\d+)?/) : null;

  const epMatch = artHtml.match(/<span[^>]*class=["'][^"']*\bepisode\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  const epText = epMatch ? stripTags(epMatch[1]).replace(/\s+/g, "") : "";

  const labelMatch = artHtml.match(/<span[^>]*class=["'][^"']*\b(?:label|quality)\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  const labelText = labelMatch ? stripTags(labelMatch[1]) : "";

  const durMatch = artHtml.match(/<span[^>]*class=["'][^"']*\bduration\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  const duration = durMatch ? stripTags(durMatch[1]) : "";

  const genreTag = artHtml.match(/<meta\b[^>]*itemprop=["']genre["'][^>]*>/i)?.[0] || "";
  const genre = getAttr(genreTag, "content") || defaultGenre;
  const quality = labelText || epText || "HD";
  const isSeries =
    Boolean(epText) || /nontondrama|series|drakor/i.test(rawHref + baseUrl) || /^S\.\d+/i.test(duration);

  return {
    id: hashId(targetUrl),
    title,
    poster,
    rating: ratingNum ? ratingNum[0] : "",
    quality,
    year,
    genre,
    duration: duration || undefined,
    targetUrl,
    isSeries,
  };
}

function extractArticles(html, baseUrl, defaultGenre) {
  const items = [];
  const seen = new Set();
  const blocks = html.match(/<article\b[\s\S]*?<\/article>/gi) || [];
  for (const block of blocks) {
    const item = parseArticleCard(block, baseUrl, defaultGenre);
    if (item && !seen.has(item.targetUrl)) {
      seen.add(item.targetUrl);
      items.push(item);
    }
  }
  return items;
}

async function handleHome() {
  const mainOrigin = await resolveMainOrigin();
  const res = await fetchAntiBlock(mainOrigin, { referer: `${mainOrigin}/`, timeoutMs: 14000 });
  if (!res.ok) throw new Error(`Target homepage HTTP ${res.status}`);
  const html = await res.text();

  const categories = [];
  const seenTitles = new Set();
  const widgetChunks = html.split(/<div\b[^>]*class=["'][^"']*\bwidget\b[^"']*["'][^>]*>/i).slice(1);

  for (const chunk of widgetChunks) {
    const headMatch = chunk.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i);
    const title = headMatch ? stripTags(headMatch[1]) : "";
    if (!title || seenTitles.has(title)) continue;
    const items = extractArticles(chunk, mainOrigin, title);
    if (items.length > 0) {
      seenTitles.add(title);
      categories.push({ title, items });
    }
  }

  const firstSection = html.match(/<section\b[\s\S]*?<\/section>/i)?.[0] || "";
  const spotlight = extractArticles(firstSection, mainOrigin, "Pilihan Unggulan");
  if (spotlight.length > 1) {
    categories.unshift({ title: "Pilihan Unggulan", items: spotlight });
  }

  const heroPool = categories
    .flatMap((c) => c.items)
    .filter((i) => /hd|bluray|webdl|eps/i.test(i.quality) && Number.parseFloat(i.rating || "0") >= 7.0)
    .slice(0, 16);

  return {
    targetUrl: mainOrigin,
    scrapedAt: new Date().toISOString(),
    heroFeatured: spotlight[0] || heroPool[0] || categories[0]?.items[0] || null,
    heroPool,
    categories,
  };
}

async function handleSearch(query, page) {
  const mainOrigin = await resolveMainOrigin();
  const seriesOrigin = new URL(CONFIG.seriesBaseUrl).origin;
  const meta = await getSearchMeta(mainOrigin);

  const apiUrl = `${meta.searchApiUrl.replace(/\/+$/, "")}/search.php?s=${encodeURIComponent(query)}&page=${page}`;
  const results = [];
  let totalPages = 1;

  try {
    const res = await fetchAntiBlock(apiUrl, { referer: `${mainOrigin}/`, mode: "cors", timeoutMs: 10000 });
    if (res.ok) {
      const json = await res.json();
      totalPages = Number(json.totalPages || json.total_pages || 1) || 1;
      for (const row of json.data || []) {
        if (!row.slug || !row.title) continue;
        const isSeries = row.type === "series" || Boolean(row.episode) || Boolean(row.season);
        const domain = isSeries ? seriesOrigin : mainOrigin;
        const targetUrl = `${domain}/${String(row.slug).replace(/^\/+/, "")}`;
        const poster = row.poster ? resolveAbs(meta.thumbnailBaseUrl, row.poster) : "";
        if (!poster) continue;

        results.push({
          id: hashId(targetUrl),
          title: String(row.title).replace(/\s*-\s*Series$/i, "").replace(/\s*\(\d{4}\)\s*$/, "").trim(),
          poster,
          rating: row.rating ? String(row.rating) : "",
          quality: row.quality ? String(row.quality) : row.episode ? `EPS${row.episode}` : "HD",
          year: row.year ? String(row.year) : "",
          genre: isSeries ? "Series" : "Film",
          duration: row.season ? `S.${row.season}` : row.runtime || undefined,
          targetUrl,
          isSeries,
        });
      }
    }
  } catch {}

  if (results.length === 0) {
    const [mRes, sRes] = await Promise.all([
      fetchAntiBlock(`${mainOrigin}/search/?s=${encodeURIComponent(query)}`, { referer: `${mainOrigin}/`, timeoutMs: 8000 }).catch(() => null),
      fetchAntiBlock(`${seriesOrigin}/search/?s=${encodeURIComponent(query)}`, { referer: `${seriesOrigin}/`, timeoutMs: 8000 }).catch(() => null),
    ]);
    const seen = new Set();
    for (const [resp, base, g] of [
      [mRes, mainOrigin, "Film"],
      [sRes, seriesOrigin, "Series"],
    ]) {
      if (resp && resp.ok) {
        for (const item of extractArticles(await resp.text(), base, g)) {
          if (!seen.has(item.targetUrl)) {
            seen.add(item.targetUrl);
            results.push(item);
          }
        }
      }
    }
  }

  return { query, page, totalPages, hasNextPage: page < totalPages, results };
}

async function handleCatalog(rawPath, page) {
  const mainOrigin = await resolveMainOrigin();
  const seriesOrigin = new URL(CONFIG.seriesBaseUrl).origin;

  let cleanPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  if (/^\/(?:genre\/)?anime$/i.test(cleanPath)) cleanPath = "/genre/animation";
  if (/^\/country\/korea$/i.test(cleanPath)) cleanPath = "/country/south-korea";
  if (/^\/terpopuler$/i.test(cleanPath)) cleanPath = "/populer";
  if (/^\/rating-tertinggi$/i.test(cleanPath)) cleanPath = "/rating";

  const isSeriesRoute = /^\/(nontondrama|series)/i.test(cleanPath);
  const origin = isSeriesRoute ? seriesOrigin : mainOrigin;
  const effectivePath = isSeriesRoute ? "/latest" : cleanPath;
  const pagedPath = page > 1 ? `${effectivePath.replace(/\/+$/, "")}/page/${page}` : effectivePath;
  const targetUrl = `${origin}${pagedPath}`;

  const res = await fetchAntiBlock(targetUrl, { referer: `${origin}/`, timeoutMs: 12000 });
  if (!res.ok) throw new Error(`Catalog HTTP ${res.status}`);

  const html = await res.text();
  const defaultGenre = isSeriesRoute ? "Series" : cleanPath.replace(/^\/+|\/+$/g, "").split("/").pop() || "Film";
  const items = extractArticles(html, res.url || targetUrl, defaultGenre);

  const pagBlock = html.match(/<ul\b[^>]*class=["'][^"']*pagination[^"']*["'][^>]*>[\s\S]*?<\/ul>/i)?.[0] || "";
  const hasNextPage =
    /rel=["']next["']/i.test(html) ||
    new RegExp(`>(?:\\s*(?:Next|»|${page + 1})\\s*)<`, "i").test(pagBlock);

  return { path: cleanPath, page, hasNextPage, items };
}

function detectHtmlRedirect(html, currentUrl) {
  const metaTag = html.match(/<meta\b[^>]*http-equiv=["']refresh["'][^>]*>/i)?.[0] || "";
  const metaContent = getAttr(metaTag, "content");
  const metaMatch = metaContent.match(/url\s*=\s*['"]?([^'";\s]+)/i);
  if (metaMatch?.[1]) {
    const next = resolveAbs(currentUrl, metaMatch[1]);
    if (next && next !== currentUrl) return next;
  }

  const titleText = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").toLowerCase();
  const h1Text = stripTags(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "").toLowerCase();
  const openNowTag = html.match(/<a\b[^>]*id=["']openNow["'][^>]*>/i)?.[0] || "";

  if (titleText.includes("mengalihkan") || h1Text.includes("dialihkan") || openNowTag) {
    if (openNowTag) {
      const next = resolveAbs(currentUrl, getAttr(openNowTag, "href"));
      if (next && next !== currentUrl) return next;
    }
    const bodyTag = html.match(/<body\b[^>]*>/i)?.[0] || "";
    const pagePath = getAttr(bodyTag, "data-page").replace(/^\/+/, "");
    const domainsMatch = html.match(/domains\s*=\s*\[\s*['"]([^'"]+)['"]/i);
    if (domainsMatch?.[1] && pagePath) return `https://${domainsMatch[1]}/${pagePath}`;

    const locMatch = html.match(/(?:window\.)?location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
    if (locMatch?.[1]) return locMatch[1];
  }
  return null;
}

async function fetchFollowingRedirects(startUrl) {
  let currentUrl = startUrl;
  const visited = new Set();
  for (let hop = 0; hop < 5; hop++) {
    if (visited.has(currentUrl)) break;
    visited.add(currentUrl);
    const res = await fetchAntiBlock(currentUrl, { referer: `${new URL(currentUrl).origin}/`, timeoutMs: 12000 });
    const html = await res.text();
    const finalUrl = res.url || currentUrl;
    const next = detectHtmlRedirect(html, finalUrl);
    if (next && !visited.has(next)) {
      currentUrl = next;
      continue;
    }
    return { html, finalUrl };
  }
  throw new Error("Redirect loop exceeded max hops");
}

async function unwrapVideonode(embedUrl) {
  try {
    const parsed = new URL(embedUrl);
    if (!parsed.hostname.includes("videonode")) return embedUrl;
    const parts = parsed.pathname.split("/").filter(Boolean);
    const idx = parts.findIndex((p) => p.startsWith("iframe"));
    if (idx === -1 || parts.length < idx + 3) return embedUrl;
    const res = await fetchAntiBlock(`${parsed.origin}/api.php`, {
      method: "POST",
      referer: embedUrl,
      mode: "cors",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `host=${encodeURIComponent(parts[idx + 1])}&id=${encodeURIComponent(parts[idx + 2])}`,
      timeoutMs: 5000,
      attempts: 2,
    });
    if (!res.ok) return embedUrl;
    const json = await res.json();
    return json.embedUrl || embedUrl;
  } catch {
    return embedUrl;
  }
}

async function validateServer(srv) {
  try {
    const unwrappedUrl = await unwrapVideonode(srv.url);
    const parsed = new URL(unwrappedUrl);
    const host = parsed.hostname.toLowerCase();

    if (host.includes("playcdn")) {
      const slug = parsed.pathname.split("/").filter(Boolean).pop() || "";
      if (!slug) return { ...srv, resolvedUrl: unwrappedUrl, mode: "bridge-hls", valid: false, reason: "Missing slug" };
      const vr = await fetchAntiBlock(`${parsed.origin}/verify/${encodeURIComponent(slug)}`, {
        referer: unwrappedUrl,
        mode: "cors",
        timeoutMs: 4500,
        attempts: 2,
      });
      if (!vr.ok) return { ...srv, resolvedUrl: unwrappedUrl, mode: "bridge-hls", valid: false, reason: `HTTP ${vr.status}` };
      const vj = await vr.json();
      const ok = vj.status === "success" && Boolean(vj.fileUrl);
      return { ...srv, resolvedUrl: unwrappedUrl, mode: "bridge-hls", valid: ok, reason: ok ? undefined : "Empty stream" };
    }

    if (host.includes("mfw09")) {
      return { ...srv, resolvedUrl: unwrappedUrl, mode: "bridge-embed", valid: false, reason: "CAST blocked (embedding restricted / PoW gate)" };
    }

    const upstream = await fetchAntiBlock(unwrappedUrl, {
      referer: `${new URL(CONFIG.targetBaseUrl).origin}/`,
      timeoutMs: 4500,
      attempts: 2,
    });
    if (upstream.status >= 400) {
      return { ...srv, resolvedUrl: unwrappedUrl, mode: "bridge-embed", valid: false, reason: `HTTP ${upstream.status}` };
    }

    const xfo = upstream.headers.get("x-frame-options");
    const csp = upstream.headers.get("content-security-policy") || "";
    const blocked = Boolean(xfo) || /frame-ancestors/i.test(csp);
    const body = await upstream.text();
    if (/embedding blocked|embedding from this domain is not allowed|video not found/i.test(body)) {
      return { ...srv, resolvedUrl: unwrappedUrl, mode: "direct-iframe", valid: false, reason: "Blocked or missing video" };
    }

    return { ...srv, resolvedUrl: unwrappedUrl, mode: blocked ? "bridge-embed" : "direct-iframe", valid: true };
  } catch (err) {
    return { ...srv, resolvedUrl: srv.url, mode: "bridge-embed", valid: false, reason: err.message || "Probe error" };
  }
}

function extractServersAndIframe(html, baseUrl) {
  const list = [];
  const seen = new Set();
  const anchorTags = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
  for (const tag of anchorTags) {
    if (!/\b(?:data-url|data-iframe|data-player|target=["']iframe["'])/i.test(tag)) continue;
    const raw = getAttr(tag, "data-url") || getAttr(tag, "data-iframe") || getAttr(tag, "data-player") || getAttr(tag, "href");
    const url = resolveAbs(baseUrl, raw);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    list.push({ label: stripTags(tag) || `Server ${list.length + 1}`, url });
  }

  let iframeSrc = "";
  const iframeTags = html.match(/<iframe\b[^>]*>/gi) || [];
  for (const tag of iframeTags) {
    if (iframeSrc) break;
    const url = resolveAbs(baseUrl, getAttr(tag, "src") || getAttr(tag, "data-src"));
    if (url && !/youtube\.com|youtu\.be|disqus|facebook|twitter|doubleclick/i.test(url)) {
      iframeSrc = url;
    }
  }
  if (!iframeSrc && list.length > 0) iframeSrc = list[0].url;
  return { list, iframeSrc };
}

async function handleDetail(targetUrl) {
  const { html, finalUrl } = await fetchFollowingRedirects(targetUrl);

  const ogTitle = getAttr(html.match(/<meta\b[^>]*property=["']og:title["'][^>]*>/i)?.[0] || "", "content");
  const h1Text = stripTags(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "");
  const titleTag = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  const title = h1Text || ogTitle || titleTag || finalUrl;

  const ogImg = getAttr(html.match(/<meta\b[^>]*property=["']og:image["'][^>]*>/i)?.[0] || "", "content");
  const fallbackImgTag = html.match(/<img\b[^>]*class=["'][^"']*poster[^"']*["'][^>]*>/i)?.[0] || html.match(/<picture\b[\s\S]*?<img\b[^>]*>/i)?.[0] || "";
  const poster = resolveAbs(
    finalUrl,
    ogImg || getAttr(fallbackImgTag, "data-src") || getAttr(fallbackImgTag, "src")
  );

  const synMatch = html.match(/<div[^>]*class=["'][^"']*\bsynopsis\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  const metaDesc = getAttr(html.match(/<meta\b[^>]*name=["']description["'][^>]*>/i)?.[0] || "", "content");
  const synopsis = (synMatch ? stripTags(synMatch[1]) : "") || metaDesc || "";

  const metaSet = new Set();
  const tagMatches = html.match(/<a\b[^>]*rel=["']tag["'][^>]*>[\s\S]*?<\/a>/gi) || [];
  for (const t of tagMatches) {
    const txt = stripTags(t);
    if (txt && txt.length < 80) metaSet.add(txt);
  }

  const episodes = [];
  const seenEp = new Set();
  const seasonJson = html.match(/<script\b[^>]*id=["']season-data["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  if (seasonJson) {
    try {
      const parsed = JSON.parse(seasonJson);
      for (const list of Object.values(parsed)) {
        if (!Array.isArray(list)) continue;
        for (const ep of list) {
          if (!ep.slug) continue;
          const epUrl = resolveAbs(finalUrl, `/${String(ep.slug).replace(/^\/+/, "")}`);
          if (!epUrl || seenEp.has(epUrl)) continue;
          seenEp.add(epUrl);
          episodes.push({
            label: `S${ep.s ?? 1} E${ep.episode_no ?? episodes.length + 1}`,
            title: ep.title || `Episode ${ep.episode_no ?? episodes.length + 1}`,
            url: epUrl,
            season: ep.s,
            episode: ep.episode_no,
          });
        }
      }
    } catch {}
  }

  let { list: rawServers, iframeSrc } = extractServersAndIframe(html, finalUrl);
  let serverSourceUrl = finalUrl;
  if (!iframeSrc && episodes.length > 0) {
    const ep1 = await fetchFollowingRedirects(episodes[0].url);
    serverSourceUrl = ep1.finalUrl;
    const epData = extractServersAndIframe(ep1.html, serverSourceUrl);
    rawServers = epData.list;
    iframeSrc = epData.iframeSrc;
  }

  const checked = await Promise.all(rawServers.map(validateServer));
  const priority = (s) => (s.mode === "bridge-hls" || /p2p/i.test(s.label) ? 0 : /hydrax|abyss/i.test(s.label + s.resolvedUrl) ? 1 : 2);
  const validServers = checked.filter((s) => s.valid).sort((a, b) => priority(a) - priority(b));
  const removedServers = checked.filter((s) => !s.valid);
  const related = extractArticles(html, finalUrl, "Terkait").filter((i) => i.targetUrl !== finalUrl).slice(0, 15);

  return {
    url: targetUrl,
    finalUrl: serverSourceUrl,
    title,
    poster,
    synopsis,
    meta: Array.from(metaSet).slice(0, 12),
    iframeSrc: validServers[0]?.url || iframeSrc,
    validServers,
    removedServers,
    episodes: episodes.slice(0, 100),
    related,
  };
}

function buildHlsPlayerHtml(streamProxyUrl, title, poster) {
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)}</title>
<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;font-family:system-ui,sans-serif;}video{width:100%;height:100%;object-fit:contain;background:#000;outline:none;}video::cue{background:rgba(0,0,0,0.75);color:#fff;font-size:1.05rem;}#status{position:absolute;top:12px;left:12px;background:rgba(20,20,20,.88);color:#fff;font-size:12px;padding:6px 10px;border-radius:6px;z-index:10;pointer-events:none;}</style>
<script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js" onerror="var s=document.createElement('script');s.src='https://playcdn.de/js/hls-0.14.17.js';document.head.appendChild(s);"></script>
</head>
<body>
<div id="status">Memuat stream...</div>
<video id="player" controls autoplay playsinline crossorigin="anonymous" ${poster ? `poster="${esc(poster)}"` : ""}></video>
<script>
  (function boot(){
    var video=document.getElementById("player"),statusEl=document.getElementById("status"),src=${JSON.stringify(streamProxyUrl)},subBlobUrl=null;
    window.addEventListener("message",function(ev){
      if(!ev.data||ev.data.type!=="cineva-subtitle")return;
      Array.prototype.slice.call(video.querySelectorAll("track")).forEach(function(t){t.remove();});
      if(subBlobUrl){try{URL.revokeObjectURL(subBlobUrl);}catch(e){} subBlobUrl=null;}
      if(!ev.data.vttText)return;
      subBlobUrl=URL.createObjectURL(new Blob([ev.data.vttText],{type:"text/vtt"}));
      var track=document.createElement("track");
      track.kind="subtitles";
      track.label=ev.data.label||"Lokal";
      track.srclang="id";
      track.default=true;
      track.src=subBlobUrl;
      video.appendChild(track);
      if(video.textTracks&&video.textTracks[0])video.textTracks[0].mode="showing";
    });
    function start(){
      if(window.Hls&&Hls.isSupported()){
        var hls=new Hls({maxBufferLength:30,enableWorker:true});
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED,function(){
          if(statusEl)statusEl.style.display="none";
          video.play().catch(function(){});
        });
        hls.on(Hls.Events.ERROR,function(_,data){
          if(!data||!data.fatal)return;
          if(data.type===Hls.ErrorTypes.NETWORK_ERROR){hls.startLoad();}
          else if(data.type===Hls.ErrorTypes.MEDIA_ERROR){hls.recoverMediaError();}
          else if(statusEl){statusEl.style.display="block";statusEl.textContent="Stream error: coba muat ulang atau ganti server.";}
        });
      }else if(video.canPlayType("application/vnd.apple.mpegurl")){
        video.src=src;
        if(statusEl)statusEl.style.display="none";
      }else{
        setTimeout(start,200);
      }
    }
    start();
  })();
</script>
</body>
</html>`;
}

async function handleEmbed(embedUrl, workerOrigin, tokenParam) {
  const unwrapped = await unwrapVideonode(embedUrl);
  const parsed = new URL(unwrapped);

  if (parsed.hostname.includes("playcdn")) {
    const slug = parsed.pathname.split("/").filter(Boolean).pop() || "";
    if (slug) {
      const vr = await fetchAntiBlock(`${parsed.origin}/verify/${encodeURIComponent(slug)}`, {
        referer: unwrapped,
        mode: "cors",
        timeoutMs: 10000,
      });
      if (vr.ok) {
        const vj = await vr.json();
        if (vj.fileUrl) {
          const streamProxy = `${workerOrigin}/api/stream?url=${encodeURIComponent(vj.fileUrl)}&ref=${encodeURIComponent(`${parsed.origin}/`)}${tokenParam}`;
          return new Response(buildHlsPlayerHtml(streamProxy, vj.title || "Player", vj.poster || ""), {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }
      }
    }
  }

  if (parsed.hostname.includes("abyss")) {
    return Response.redirect(unwrapped, 302);
  }

  if (parsed.hostname.includes("mfw09")) {
    return new Response(
      `<!doctype html><html><body style="background:#141414;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center;max-width:420px;padding:24px"><p>Server CAST membatasi embed domain &amp; memerlukan verifikasi manusia.</p><a href="${unwrapped.replace(/"/g, "&quot;")}" target="_blank" rel="noopener noreferrer" style="color:#E50914;font-weight:bold">Buka Direct Player ↗</a></div></body></html>`,
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }

  const upstream = await fetchAntiBlock(unwrapped, {
    referer: `${new URL(CONFIG.targetBaseUrl).origin}/`,
    timeoutMs: 12000,
  });
  let html = await upstream.text();
  const baseDir = unwrapped.endsWith("/") ? unwrapped : `${parsed.origin}${parsed.pathname.replace(/[^/]*$/, "")}`;
  html = html
    .replace(/<a\b[^>]*id=["']uyeouyeo["'][^>]*>[\s\S]*?<\/a>/gi, "")
    .replace(/<script\b[^>]*>[\s\S]*?(?:yellowishgather|popads|popcash|exoclick|challenge-platform)[\s\S]*?<\/script>/gi, "")
    .replace(/<head\b[^>]*>/i, (m) => `${m}<base href="${baseDir}"><script>window.devtoolIsOpening=function(){};</script>`);

  return new Response(html, {
    status: upstream.status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

async function handleStream(targetUrl, ref, workerOrigin, tokenParam) {
  const referer = ref || "https://playcdn.de/";
  const upstream = await fetchAntiBlock(targetUrl, { referer, timeoutMs: 20000 });
  const ct = (upstream.headers.get("content-type") || "application/octet-stream").toLowerCase();

  if (ct.includes("mpegurl") || /\.m3u8(\?|$)/i.test(targetUrl)) {
    const text = await upstream.text();
    const refParam = `&ref=${encodeURIComponent(referer)}`;
    const rewritten = text
      .split(/\r?\n/)
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) return line;
        const abs = resolveAbs(upstream.url || targetUrl, trimmed);
        return abs ? `${workerOrigin}/api/stream?url=${encodeURIComponent(abs)}${refParam}${tokenParam}` : line;
      })
      .join("\n");
    return new Response(rewritten, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/vnd.apple.mpegurl",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  const outCt = /\.pict(\?|$)/i.test(targetUrl) || ct.includes("image/x-pict") ? "video/mp2t" : ct;
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type": outCt,
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const workerOrigin = url.origin;
    const reqOrigin = getRequestOrigin(request);
    const allowed = isOriginAllowed(reqOrigin, workerOrigin);
    const cors = corsHeaders(allowed ? reqOrigin : "");

    if (request.method === "OPTIONS") {
      return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    }

    if (url.pathname === "/favicon.ico") {
      return new Response(null, { status: 204 });
    }

    if (url.pathname === "/" || url.pathname === "/health") {
      return jsonResp(
        {
          ok: true,
          service: "single-file-api-bridge",
          version: "1.1.0",
          targetBaseUrl: CONFIG.targetBaseUrl,
          seriesBaseUrl: CONFIG.seriesBaseUrl,
          edgeCacheTtlSeconds: EDGE_CACHE_TTLS,
          endpoints: [
            "GET /health",
            "GET /api/home",
            "GET /api/search?q=<query>&page=<num>",
            "GET /api/catalog?path=<path>&page=<num>",
            "GET /api/detail?url=<encoded_target_url>",
            "GET /api/embed?url=<encoded_embed_url>",
            "GET /api/stream?url=<encoded_m3u8_url>",
          ],
        },
        200,
        cors
      );
    }

    if (url.pathname.startsWith("/api/")) {
      const isMediaRoute = url.pathname === "/api/embed" || url.pathname === "/api/stream";
      if (!allowed && !(isMediaRoute && !reqOrigin)) {
        return jsonResp({ error: "Forbidden: Origin/Referer is not in CONFIG.allowedOrigins" }, 403, cors);
      }
      const requiredToken = String((env && env.BRIDGE_TOKEN) || CONFIG.bridgeToken || "").trim();
      if (requiredToken) {
        const provided = (
          request.headers.get("x-bridge-token") ||
          request.headers.get("x-bridge-key") ||
          url.searchParams.get("token") ||
          url.searchParams.get("key") ||
          ""
        ).trim();
        if (provided !== requiredToken) {
          return jsonResp({ error: "Unauthorized: invalid bridge token" }, 401, cors);
        }
      }
    }

    const tokenVal = (url.searchParams.get("token") || url.searchParams.get("key") || "").trim();
    const tokenParam = tokenVal ? `&token=${encodeURIComponent(tokenVal)}` : "";

    try {
      if (url.pathname === "/api/home") {
        return await withEdgeCache(request, EDGE_CACHE_TTLS["/api/home"], cors, ctx, handleHome);
      }

      if (url.pathname === "/api/search") {
        const q = (url.searchParams.get("q") || "").trim();
        const page = Math.max(1, Number(url.searchParams.get("page") || "1") || 1);
        if (!q) return jsonResp({ error: "Missing q parameter" }, 400, cors);
        return await withEdgeCache(request, EDGE_CACHE_TTLS["/api/search"], cors, ctx, () =>
          handleSearch(q, page)
        );
      }

      if (url.pathname === "/api/catalog") {
        const pathParam = (url.searchParams.get("path") || "/latest").trim();
        const page = Math.max(1, Number(url.searchParams.get("page") || "1") || 1);
        return await withEdgeCache(request, EDGE_CACHE_TTLS["/api/catalog"], cors, ctx, () =>
          handleCatalog(pathParam, page)
        );
      }

      if (url.pathname === "/api/detail") {
        const targetUrl = (url.searchParams.get("url") || "").trim();
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
          return jsonResp({ error: "Invalid url parameter" }, 400, cors);
        }
        return await withEdgeCache(request, EDGE_CACHE_TTLS["/api/detail"], cors, ctx, () =>
          handleDetail(targetUrl)
        );
      }

      if (url.pathname === "/api/embed") {
        const embedUrl = (url.searchParams.get("url") || "").trim();
        if (!embedUrl || !/^https?:\/\//i.test(embedUrl)) {
          return jsonResp({ error: "Invalid url parameter" }, 400, cors);
        }
        return await handleEmbed(embedUrl, workerOrigin, tokenParam);
      }

      if (url.pathname === "/api/stream") {
        const streamUrl = (url.searchParams.get("url") || "").trim();
        const ref = (url.searchParams.get("ref") || "").trim();
        if (!streamUrl || !/^https?:\/\//i.test(streamUrl)) {
          return jsonResp({ error: "Invalid url parameter" }, 400, cors);
        }
        return await handleStream(streamUrl, ref, workerOrigin, tokenParam);
      }

      return jsonResp({ error: "Endpoint not found" }, 404, cors);
    } catch (err) {
      return jsonResp({ error: err?.message || "Internal worker error" }, 502, cors);
    }
  },
};
