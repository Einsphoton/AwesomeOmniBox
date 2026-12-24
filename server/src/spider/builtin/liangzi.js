// @name 量子资源
// @author Aurora
// @description 量子公开采集接口，支持电影、电视剧、搜索与 HLS 直链
// @version 1.0.1
// @indexs 1

const OmniBox = require("omnibox_sdk");
const runner = require("spider_runner");

const SITE_API = process.env.SITE_API?.trim();
const SITE_APIS = SITE_API ? [SITE_API] : [
    "https://lzzyapi.com/api.php/provide/vod/",
    "https://cj.lziapi.com/api.php/provide/vod/",
];

async function requestCatalog(params) {
    let lastError;
    for (const endpoint of SITE_APIS) {
        try {
            const url = new URL(endpoint);
            for (const [key, value] of Object.entries(params)) {
                url.searchParams.set(key, String(value));
            }
            const response = await OmniBox.request(url.toString(), { timeout: SITE_API ? 8000 : 6500 });
            if (response.statusCode !== 200) throw new Error(`HTTP ${response.statusCode}`);
            const data = JSON.parse(response.body);
            if (Number(data?.code) !== 1 || !Array.isArray(data.list)) {
                throw new Error("目录格式异常");
            }
            return data;
        } catch (error) {
            lastError = error;
            OmniBox.log("warn", `[量子资源] ${endpoint} 请求失败：${error.message}`);
        }
    }
    throw new Error(`量子资源采集接口暂时无法连接：${lastError.message}`);
}

function formatCard(item) {
    return {
        vod_id: String(item.vod_id),
        vod_name: item.vod_name,
        vod_pic: item.vod_pic,
        type_id: String(item.type_id),
        type_name: item.type_name,
        vod_remarks: item.vod_remarks,
        vod_year: item.vod_year,
        vod_area: item.vod_area,
        vod_douban_score: item.vod_douban_score,
    };
}

function formatPage(data) {
    return {
        page: Number(data.page),
        pagecount: Number(data.pagecount),
        total: Number(data.total),
        list: data.list.map(formatCard),
    };
}

async function home() {
    const data = await requestCatalog({ ac: "list", pg: 1 });
    const classes = (data.class || [])
        .filter((item) => [1, 2].includes(Number(item.type_pid)) && !/伦理|预告/.test(item.type_name))
        .sort((a, b) => Number(a.type_pid) - Number(b.type_pid))
        .map((item) => ({ type_id: String(item.type_id), type_name: item.type_name }));
    return { class: classes, list: data.list.map(formatCard) };
}

async function category({ categoryId, page = 1 }) {
    return formatPage(await requestCatalog({ ac: "detail", t: categoryId, pg: page }));
}

async function search({ keyword, page = 1 }) {
    if (!keyword?.trim()) return { page, pagecount: 0, total: 0, list: [] };
    return formatPage(await requestCatalog({ ac: "detail", wd: keyword.trim(), pg: page }));
}

function isMediaUrl(value) {
    try {
        const url = new URL(value);
        return ["http:", "https:"].includes(url.protocol) && /\.(?:m3u8|mp4)$/i.test(url.pathname);
    } catch {
        return false;
    }
}

function playSources(item) {
    const names = String(item.vod_play_from || "").split("$$$");
    return String(item.vod_play_url || "").split("$$$").map((group, index) => {
        const episodes = group.split("#").flatMap((entry) => {
            const separator = entry.indexOf("$");
            const name = separator < 0 ? "" : entry.slice(0, separator).trim();
            const playId = entry.slice(separator + 1).trim();
            return isMediaUrl(playId) ? [{ name: name || "正片", playId }] : [];
        });
        return { name: names[index] || `线路 ${index + 1}`, episodes };
    }).filter((source) => source.episodes.length);
}

async function detail({ videoId }) {
    const data = await requestCatalog({ ac: "detail", ids: videoId });
    return {
        list: data.list.map((item) => ({
            ...formatCard(item),
            vod_content: item.vod_content,
            vod_director: item.vod_director,
            vod_actor: item.vod_actor,
            vod_lang: item.vod_lang,
            vod_play_sources: playSources(item),
        })),
    };
}

function play({ playId }) {
    return { parse: 0, urls: isMediaUrl(playId) ? [{ name: "播放", url: playId }] : [] };
}

module.exports = { home, category, search, detail, play };
runner.run(module.exports);
