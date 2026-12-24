// @name 人人影视PRO
// @author 梦
// @description 页面解析：首页/分类/播放页已接入；播放页直接解析 Artplayer 的 m3u8 地址与剧集列表
// @dependencies cheerio
// @version 1.1.2
// @downloadURL https://gh-proxy.org/https://github.com/Silent1566/OmniBox-Spider/raw/refs/heads/main/影视/采集/人人影视PRO.js

const OmniBox = require("omnibox_sdk");
const runner = require("spider_runner");
const cheerio = require("cheerio");

const BASE_URL = "https://www.renren.pro";
const SITE_ORIGINS = [BASE_URL, "https://renren.pro"];
const CATALOG_CACHE_KEY = "renren-pro:catalog:first-page:v1";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36";

const CLASS_LIST = [
  { type_id: "all", type_name: "影视库" }
];

module.exports = { home, category, detail, search, play };
runner.run(module.exports);

function getBodyText(res) {
  const body = res && typeof res === "object" && "body" in res ? res.body : res;
  if (Buffer.isBuffer(body) || body instanceof Uint8Array) return body.toString();
  return String(body || "");
}

function absUrl(url, base = BASE_URL) {
  const value = String(url || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  try {
    return new URL(value, /^https?:\/\//i.test(base) ? base : `${BASE_URL}/`).toString();
  } catch {
    if (value.startsWith("/")) return `${BASE_URL}${value}`;
    return `${BASE_URL}/${value.replace(/^\/+/, "")}`;
  }
}

function stripHtml(text) {
  return String(text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function dedupeBy(list, keyFn) {
  const seen = new Set();
  const out = [];
  for (const item of list || []) {
    const key = keyFn(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

async function requestPage(path, parse) {
  const target = new URL(path, BASE_URL);
  const origins = SITE_ORIGINS.includes(target.origin)
    ? [target.origin, ...SITE_ORIGINS.filter((origin) => origin !== target.origin)]
    : [target.origin];
  let lastError;
  for (const origin of origins) {
    const url = new URL(target.pathname + target.search, origin);
    try {
      const res = await OmniBox.request(url.toString(), {
        headers: { "User-Agent": UA, Referer: `${origin}/` },
        timeout: 7500
      });
      if (res.statusCode !== 200) throw new Error(`HTTP ${res.statusCode}`);
      return await parse(getBodyText(res), res.url || url.toString());
    } catch (error) {
      lastError = error;
      OmniBox.log("warn", `[人人影视PRO] ${url.origin}${url.pathname}：${error.message}`);
    }
  }
  throw new Error(`人人影视PRO暂时无法加载：${lastError.message}`);
}

function parseVodCards($, pageUrl) {
  const list = [];
  $(".module-item, .module-search-item").each((_, el) => {
    const card = $(el);
    const titleLink = card.find(".module-item-title[href], h3 a[href]").first();
    const link = titleLink.length ? titleLink : card.find("a[href*='/play/']").first();
    const href = link.attr("href");
    if (!href) return;
    const url = new URL(href, pageUrl);
    if (!url.pathname.startsWith("/play/")) return;

    const img = card.find("img").first();
    const title = stripHtml(img.attr("alt") || link.attr("title") || link.text());
    if (!title) return;
    const pic = img.attr("data-src") || img.attr("data-original") || img.attr("src");
    const remarks = stripHtml(card.find(".video-serial, .module-item-text").first().text());
    list.push({
      vod_id: url.pathname.slice(1) + url.search,
      vod_name: title,
      vod_pic: absUrl(pic, pageUrl),
      vod_remarks: remarks
    });
  });
  return dedupeBy(list, (item) => item.vod_id);
}

async function loadCatalog(page) {
  const cached = page === 1 ? await OmniBox.getCache(CATALOG_CACHE_KEY) : null;
  if (cached && Date.now() - cached.fetchedAt < 60000) return cached.result;

  try {
    const result = await requestPage(page > 1 ? `/list/all?page=${page}` : "/list/all", (html, pageUrl) => {
      const $ = cheerio.load(html);
      const list = parseVodCards($, pageUrl);
      if (!list.length) throw new Error("影视库未返回影片");
      const nextHref = $("#page .page-next").attr("href");
      const nextPage = nextHref ? Number(new URL(nextHref, pageUrl).searchParams.get("page")) : 0;
      return { page, pagecount: Math.max(page, nextPage || 0), total: list.length, list };
    });
    if (page === 1) {
      await OmniBox.setCache(CATALOG_CACHE_KEY, { fetchedAt: Date.now(), result }, 86400).catch(() => {});
    }
    return result;
  } catch (error) {
    if (cached && cached.result.list.length) return cached.result;
    throw error;
  }
}

function parseEpisodeLinks(html, pageUrl) {
  const $ = cheerio.load(html, { decodeEntities: false });
  const list = [];
  $(".module-blocklist a[href^='/play/']").each((_, el) => {
    const $a = $(el);
    const href = $a.attr("href") || "";
    const name = stripHtml($a.text()) || stripHtml($a.attr("title") || "");
    if (!href || !name) return;
    list.push({ name, playId: absUrl(href, pageUrl) });
  });
  return dedupeBy(list, (item) => item.playId);
}

function extractPlayUrl(html) {
  const raw = String(html || "");
  const hit = raw.match(/url:\s*"([^"]+\.m3u8[^"]*)"/i) || raw.match(/url":"([^"]+\.m3u8[^"]*)"/i);
  if (!hit) return "";
  return String(hit[1] || "").replace(/\\\//g, "/").trim();
}

async function home() {
  const { list } = await loadCatalog(1);
  return { class: CLASS_LIST, list: list.slice(0, 40) };
}

async function category(params) {
  const page = Math.max(1, Number(params?.page || 1) || 1);
  return loadCatalog(page);
}

async function detail(params) {
  const videoId = String(params?.videoId || "").trim();
  if (!videoId) return { list: [] };

  const detailUrl = absUrl(videoId);
  return requestPage(detailUrl, async (html, pageUrl) => {
    const $ = cheerio.load(html);
    const pageTitle = stripHtml($("title").first().text());
    const vodName = stripHtml($(".title-link").first().text()) || pageTitle.replace(/\s*-\s*第\d+集.*$/, "").replace(/\s*-\s*免费在线观看.*$/, "").trim();
    const episodes = parseEpisodeLinks(html, pageUrl);
    if (!episodes.length && extractPlayUrl(html)) episodes.push({ name: "正片", playId: pageUrl });
    if (!vodName || !episodes.length) throw new Error("播放页未返回剧集");

    const poster = $(".video-cover img, .module-item-pic img").first();
    let vodPic = absUrl(poster.attr("data-src") || poster.attr("src"), pageUrl);
    const url = new URL(detailUrl);
    const id = url.pathname.slice(1) + url.search;
    if (!vodPic) {
      const cached = await OmniBox.getCache(CATALOG_CACHE_KEY);
      vodPic = cached?.result.list.find((item) => item.vod_id === id)?.vod_pic || "";
    }
    const [typeName, vodLang, vodArea] = $(".video-info-aux .tag-link")
      .map((_, el) => stripHtml($(el).text())).get().filter(Boolean);
    const sideTitle = stripHtml($(".title-info").first().text());
    const metaDesc = stripHtml($("meta[name='description']").attr("content") || "");
    const episode = pageTitle.match(/第\d+集/)?.[0];
    return {
      list: [{
        vod_id: id,
        vod_name: vodName,
        vod_pic: vodPic,
        type_name: typeName || "",
        vod_area: vodArea || "",
        vod_year: html.match(/20\d{2}/)?.[0] || "",
        vod_subtitle: vodLang || "",
        vod_content: [sideTitle, metaDesc].filter(Boolean).join("\n"),
        vod_remarks: [typeName, vodLang, vodArea, episode].filter(Boolean).join(" · "),
        vod_play_sources: [{ name: "在线播放", episodes }]
      }]
    };
  });
}

async function search(params) {
  const keyword = String(params?.keyword || params?.wd || "").trim();
  const page = Math.max(1, Number(params?.page || 1) || 1);
  if (!keyword) return { page, pagecount: 0, total: 0, list: [] };

  return requestPage(`/search?wd=${encodeURIComponent(keyword)}`, (html, pageUrl) => {
    const $ = cheerio.load(html);
    const list = parseVodCards($, pageUrl);
    if (!list.length && $(".search-stat .mac_total").first().text().trim() !== "0") {
      throw new Error("搜索页格式异常");
    }
    return { page, pagecount: 1, total: list.length, list };
  });
}

async function play(params) {
  const playId = String(params?.playId || "").trim();
  if (!playId) return { urls: [], parse: 0, header: {} };

  return requestPage(playId, (html, pageUrl) => {
    const playUrl = extractPlayUrl(html);
    const header = { "User-Agent": UA, Referer: pageUrl };
    if (/^https?:\/\//i.test(playUrl)) {
      return { urls: [{ name: "默认线路", url: playUrl }], parse: 0, header };
    }
    if (!cheerio.load(html)(".artplayer-app, .module-blocklist").length) throw new Error("播放页格式异常");
    return { urls: [{ name: "播放页", url: pageUrl }], parse: 1, header };
  });
}
