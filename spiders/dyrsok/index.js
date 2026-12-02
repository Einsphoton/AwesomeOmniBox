// @name 电影人生
// @author omnibox-cast
// @description 适配 2026-12 新站（dyrsok.vip 镜像）：SHA1 人机校验、多线路剧集、直链/中转解析
// @version 2.0.0
// @builtin omnibox-cast

const OmniBox = require("omnibox_sdk");
const runner = require("spider_runner");
const crypto = require("node:crypto");

const BASE_URL = "https://dyrsok.vip";
const HOST_PARAM = "www.dyrsok.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36";
const REQUEST_TIMEOUT = 20000;
const MAX_REDIRECTS = 6;
const MAX_CHALLENGES = 2;
const CHALLENGE_LIMIT = 10000000;
const ORIGIN_DELAY_MS = 120;

const CLASSES = [
  { type_id: "dianying", type_name: "电影" },
  { type_id: "dianshiju", type_name: "电视剧" },
  { type_id: "dongman", type_name: "动漫" },
  { type_id: "zongyi", type_name: "综艺" },
  { type_id: "duanju", type_name: "短剧" },
];

/** 站点 Cookie（人机校验会下发 sion_id / host） */
const cookieJar = new Map();

async function log(level, message) {
  try {
    await OmniBox.log(level, `[电影人生] ${message}`);
  } catch {
    /* 日志失败不影响抓取 */
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)));
}

function stripTags(value) {
  return decodeHtml(String(value || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function attr(tag, name) {
  const match = String(tag || "").match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"));
  return match ? decodeHtml(match[1]) : "";
}

function absolute(value, base = `${BASE_URL}/`) {
  const text = decodeHtml(String(value || "").trim());
  if (!text) return "";
  try {
    return new URL(text, base).toString();
  } catch {
    return "";
  }
}

/** 只在电影人生域名上补 host 参数，避免污染第三方 m3u8 域名 */
function withHost(value) {
  try {
    const url = new URL(value, `${BASE_URL}/`);
    if (/(^|\.)dyrsok\.(vip|com|cc|org)$/i.test(url.hostname) && !url.searchParams.has("host")) {
      url.searchParams.set("host", HOST_PARAM);
    }
    return url.toString();
  } catch {
    return "";
  }
}

function cookieHeader() {
  return [...cookieJar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

function absorbCookies(headers) {
  if (!headers) return;
  const raw = headers["set-cookie"] || headers["Set-Cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const line of list) {
    const first = String(line || "").split(";")[0];
    const index = first.indexOf("=");
    if (index > 0) {
      const key = first.slice(0, index).trim();
      const value = first.slice(index + 1).trim();
      if (key) cookieJar.set(key, value);
    }
  }
}

function solveChallenge(html) {
  const match = String(html || "").match(
    /var\s+hash\s*=\s*'([0-9a-f]+)'[\s\S]*?var\s+target\s*=\s*'([0-9a-f]+)'/i,
  );
  if (!match) return null;
  const hash = match[1];
  const target = match[2].toLowerCase();
  for (let i = 0; i < CHALLENGE_LIMIT; i += 1) {
    if (crypto.createHash("sha1").update(hash + i).digest("hex") === target) return i;
  }
  return null;
}

async function requestOnce(url, options = {}) {
  const headers = {
    "User-Agent": UA,
    Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
    ...(options.headers || {}),
  };
  if (cookieJar.size) headers.Cookie = cookieHeader();
  const res = await OmniBox.request(url, {
    method: options.method || "GET",
    headers,
    body: options.body,
    timeout: options.timeout || REQUEST_TIMEOUT,
  });
  absorbCookies(res && res.headers);
  return res || {};
}

/**
 * 拉页面：自动跟随 302、自动解 SHA1 人机校验（attack_key），并维护 Cookie。
 */
async function fetchText(value, options = {}) {
  let current = absolute(withHost(value), options.base || `${BASE_URL}/`);
  if (!current) throw new Error("无效地址");
  let challenges = 0;

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const res = await requestOnce(current, options);
    const status = Number(res.statusCode || 0);
    const body = typeof res.body === "string" ? res.body : String(res.body || "");

    if (status >= 300 && status < 400) {
      const location = res.headers && (res.headers.location || res.headers.Location);
      if (!location) throw new Error(`HTTP ${status} 缺少 Location`);
      current = absolute(location, current);
      continue;
    }

    if ((status === 429 || /passChallenge|正在检测/.test(body)) && challenges < MAX_CHALLENGES) {
      const key = solveChallenge(body);
      if (key !== null) {
        challenges += 1;
        const next = new URL(current);
        next.searchParams.set("attack_key", String(key));
        await log("info", `人机校验通过 attack_key=${key}`);
        current = next.toString();
        continue;
      }
    }

    if (status !== 200) throw new Error(`HTTP ${status} @ ${current}`);
    return { body, url: current, headers: res.headers || {} };
  }

  throw new Error("跳转次数过多");
}

function parseCards(html) {
  const list = [];
  const seen = new Set();
  const re = /<a\b[^>]*\bdata-url\s*=\s*"([^"]+)"[^>]*>[\s\S]*?<\/a>/gi;
  let match;

  while ((match = re.exec(html))) {
    const tag = match[0];
    const href = decodeHtml(match[1]);
    if (!/^\/(movie|tv|duanju)\/[^/]+\/\d+\.html$/i.test(href)) continue;

    const title = (attr(tag, "title") || attr(tag, "aria-label") || "").trim();
    if (!title || seen.has(href)) continue;
    seen.add(href);

    const imgTag = (tag.match(/<img\b[^>]*>/i) || [""])[0];
    const rawPic = imgTag
      ? attr(imgTag, "data-src") || attr(imgTag, "data-original") || attr(imgTag, "src")
      : "";
    const pic = rawPic ? absolute(rawPic) : "";

    list.push({
      vod_id: href,
      vod_name: title,
      vod_pic: pic,
      type_name: "",
      vod_year: "",
      vod_remarks: "",
    });
  }

  return list;
}

function parseOrigins(html) {
  const start = String(html).indexOf('id="originTabs"');
  if (start < 0) return [];
  const end = String(html).indexOf('id="episodeContent"', start);
  const segment = String(html).slice(start, end > start ? end : start + 40000);
  const origins = [];
  const re = /data-origin\s*=\s*"([^"]+)"/g;
  let match;

  while ((match = re.exec(segment))) {
    const origin = decodeHtml(match[1]).trim();
    if (origin && !origin.includes("${") && !origins.includes(origin)) origins.push(origin);
  }

  return origins;
}

function parseEpisodes(html, fallbackOrigin = "") {
  const episodes = [];
  const seen = new Set();
  const re = /<a\b[^>]*class\s*=\s*"[^"]*(?:episode-button|list-item)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = re.exec(html))) {
    const tag = match[0];
    const href = attr(tag, "href");
    if (!href) continue;
    // 只收剧集链接（带 p=），避免把“相关推荐”卡片当成剧集
    if (!/[?&]p=\d+/.test(href)) continue;
    const page = absolute(href);
    if (!page || seen.has(page)) continue;
    seen.add(page);

    const button = match[1].match(/<button\b[^>]*>([\s\S]*?)<\/button>/i);
    let name = attr(tag, "data-title") || (button ? stripTags(button[1]) : "");
    name = String(name || "").replace(/\s+/g, " ").trim();
    if (!name) name = `第${episodes.length + 1}集`;

    episodes.push({
      name,
      origin: attr(tag, "data-origin") || fallbackOrigin,
      page,
    });
  }

  return episodes;
}

function readFilters(params) {
  const filters = {};
  if (params.filters && typeof params.filters === "object") Object.assign(filters, params.filters);
  if (params.extend) {
    try {
      Object.assign(filters, JSON.parse(Buffer.from(String(params.extend), "base64").toString("utf8")));
    } catch {
      /* 忽略非法 extend */
    }
  }
  return filters;
}

function detectPageCount(html, page) {
  const pages = [];
  const re = /[?&]page=(\d+)/g;
  let match;
  // 分页链接里是 &amp;page=1，先解码再匹配
  while ((match = re.exec(decodeHtml(String(html))))) pages.push(Number(match[1]));
  const max = pages.length ? Math.max(...pages) : -1;
  return max >= 0 ? Math.max(page, max + 1) : page;
}

async function home() {
  try {
    const page = await fetchText(`${BASE_URL}/`);
    const list = parseCards(page.body).slice(0, 24);
    await log("info", `首页推荐 ${list.length} 条`);
    return { class: CLASSES, filters: {}, list };
  } catch (error) {
    await log("error", `首页失败: ${error.message}`);
    return { class: CLASSES, filters: {}, list: [] };
  }
}

async function category(params = {}) {
  try {
    const categoryId = String(params.categoryId || params.type_id || "dianying");
    const page = Math.max(1, Number(params.page) || 1);
    const filters = readFilters(params);
    const url = new URL(`${BASE_URL}/${categoryId}.html`);
    url.searchParams.set("host", HOST_PARAM);
    url.searchParams.set("page", String(page - 1));
    if (filters.class) url.searchParams.set("class", filters.class);
    if (filters.sort_field) url.searchParams.set("sort_field", filters.sort_field);

    const res = await fetchText(url.toString());
    const list = parseCards(res.body);
    const pageCount = detectPageCount(res.body, page);
    await log("info", `分类 ${categoryId} 第 ${page} 页 ${list.length} 条`);
    return { page, pagecount: pageCount, total: pageCount * 24, list };
  } catch (error) {
    await log("error", `分类失败: ${error.message}`);
    return { page: 1, pagecount: 0, total: 0, list: [] };
  }
}

async function detail(params = {}) {
  try {
    const rawId = String(params.videoId || params.id || params.vod_id || "").trim();
    if (!rawId) return { list: [] };

    const detailUrl = /^https?:\/\//i.test(rawId) ? rawId : absolute(rawId);
    const main = await fetchText(detailUrl);
    const html = main.body;

    const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const pageTitle = (html.match(/<title>([^<]*)/i) || [])[1] || "";
    const vodName =
      stripTags(titleMatch ? titleMatch[1] : "") || pageTitle.split("-")[0].trim() || "电影人生";

    const ogImage =
      html.match(/<meta\s+[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ||
      html.match(/<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
    const vodPic = ogImage ? absolute(ogImage[1], main.url) : "";

    const ogDesc =
      html.match(/<meta\s+[^>]*property=["']og:description["'][^>]*content=["']([^"']*)["']/i) ||
      html.match(/<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i);
    const vodContent = ogDesc ? decodeHtml(ogDesc[1]) : "";

    const origins = parseOrigins(html);
    const defaultOrigin = origins[0] || "";
    const sources = [];

    for (const origin of origins.length ? origins : [""]) {
      try {
        let pageHtml = html;
        if (origin && origin !== defaultOrigin) {
          const originUrl = new URL(main.url);
          originUrl.searchParams.set("origin", origin);
          const originPage = await fetchText(originUrl.toString());
          pageHtml = originPage.body;
          await sleep(ORIGIN_DELAY_MS);
        }

        const episodes = parseEpisodes(pageHtml, origin);
        if (!episodes.length) continue;

        sources.push({
          name: origin || "默认线路",
          episodes: episodes.map((episode, index) => ({
            name: episode.name || `第${index + 1}集`,
            playId: JSON.stringify({
              title: episode.name || `第${index + 1}集`,
              origin: origin || "",
              page: episode.page,
              vodName,
              pic: vodPic,
            }),
          })),
        });
      } catch (error) {
        await log("warn", `线路 ${origin || "默认"} 解析失败: ${error.message}`);
      }
    }

    await log("info", `详情「${vodName}」线路 ${sources.length} 条`);
    return {
      list: [
        {
          vod_id: rawId,
          vod_name: vodName,
          vod_pic: vodPic,
          vod_content: vodContent,
          vod_year: "",
          type_name: "",
          vod_remarks: "",
          vod_play_sources: sources,
        },
      ],
    };
  } catch (error) {
    await log("error", `详情失败: ${error.message}`);
    return { list: [] };
  }
}

async function search(params = {}) {
  try {
    const keyword = String(params.keyword || params.wd || "").trim();
    const page = Math.max(1, Number(params.page) || 1);
    if (!keyword) return { page: 1, pagecount: 0, total: 0, list: [] };

    const url = new URL(`${BASE_URL}/s.html`);
    url.searchParams.set("name", keyword);
    url.searchParams.set("host", HOST_PARAM);
    url.searchParams.set("page", String(page - 1));

    const res = await fetchText(url.toString());
    const list = parseCards(res.body);
    const pageCount = detectPageCount(res.body, page);
    await log("info", `搜索「${keyword}」第 ${page} 页 ${list.length} 条`);
    return { page, pagecount: pageCount, total: pageCount * 24, list };
  } catch (error) {
    await log("error", `搜索失败: ${error.message}`);
    return { page: 1, pagecount: 0, total: 0, list: [] };
  }
}

function parseJsonString(raw) {
  const text = String(raw || "").replace(/\\'/g, "'");
  return JSON.parse(JSON.parse(`"${text}"`));
}

async function resolvePlayable(url, header) {
  if (/\.(m3u8|mp4|m4v|flv|mkv)(\?|$)/i.test(url) && !/\/api\/m3u8/i.test(url)) {
    return { parse: 0, url, header };
  }

  let current = url;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const res = await requestOnce(current, { headers: header });
    const status = Number(res.statusCode || 0);

    if (status >= 300 && status < 400) {
      const location = res.headers && (res.headers.location || res.headers.Location);
      if (!location) return null;
      current = absolute(location, current);
      continue;
    }
    if (status !== 200) throw new Error(`HTTP ${status}`);

    const contentType = String(
      (res.headers && (res.headers["content-type"] || res.headers["Content-Type"])) || "",
    );
    const body = typeof res.body === "string" ? res.body : String(res.body || "");

    if (/mpegurl|m3u8/i.test(contentType) || /^#EXTM3U/i.test(body.trimStart())) {
      return { parse: 0, url: current, header };
    }

    if (/application\/json/i.test(contentType)) {
      try {
        const json = JSON.parse(body);
        const next = json.url || json.playUrl || (json.data && json.data.url);
        if (next) return resolvePlayable(absolute(next, current), header);
      } catch {
        /* 不是 JSON 直链 */
      }
    }

    // 播放页 HTML：交给播放器嗅探
    return { parse: 1, url: current, header };
  }

  return null;
}

async function play(params = {}) {
  const empty = { parse: 1, url: "", urls: [], header: {}, headers: {} };
  try {
    let meta = {};
    const raw = params.playId || params.play_id || "";
    if (typeof raw === "string") {
      try {
        meta = JSON.parse(raw);
      } catch {
        meta = { page: raw.split("|||")[0] };
      }
    } else if (raw && typeof raw === "object") {
      meta = raw;
    }
    if (!meta.page) return empty;

    const pageUrl = withHost(absolute(meta.page));
    const page = await fetchText(pageUrl);
    const header = { Referer: page.url, "User-Agent": UA };
    const candidates = [];

    const aa = page.body.match(/aa:\s*JSON\.parse\('([\s\S]*?)'\)/i);
    if (aa) {
      try {
        const parsed = parseJsonString(aa[1]);
        if (parsed && parsed.url) candidates.push(parsed.url);
      } catch (error) {
        await log("warn", `解析 aa 失败: ${error.message}`);
      }
    }

    const covers = page.body.match(/window\.playcovers\s*=\s*JSON\.parse\("([\s\S]*?)"\)/i);
    if (covers) {
      try {
        const parsed = parseJsonString(covers[1]);
        if (Array.isArray(parsed)) {
          for (const item of parsed) if (item && item.url) candidates.push(item.url);
        }
      } catch (error) {
        await log("warn", `解析 playcovers 失败: ${error.message}`);
      }
    }

    for (const candidate of candidates) {
      const target = absolute(candidate, page.url);
      if (!target) continue;
      try {
        const resolved = await resolvePlayable(target, header);
        if (resolved && resolved.url) {
          return {
            parse: resolved.parse,
            url: resolved.url,
            urls: [{ name: meta.title || "播放", url: resolved.url }],
            header: resolved.header,
            headers: resolved.header,
          };
        }
      } catch (error) {
        await log("warn", `播放地址解析失败: ${error.message}`);
      }
    }

    await log("warn", "未解析到直链，交给播放器嗅探");
    return {
      parse: 1,
      url: page.url,
      urls: [{ name: meta.title || "播放页", url: page.url }],
      header,
      headers: header,
    };
  } catch (error) {
    await log("error", `播放失败: ${error.message}`);
    return empty;
  }
}

module.exports = { home, category, detail, search, play };
runner.run(module.exports);
