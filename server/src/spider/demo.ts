/**
 * A ready-to-play demo spider. It is a *real* OmniBox-format script (same
 * require/runner contract as community scripts) and doubles as living
 * documentation for the script API.
 *
 * The media used here are public test streams from W3C, Mux, Apple and
 * Unified Streaming. They are intentionally labelled as samples.
 */
export const DEMO_SOURCE_ID = 'demo';

export const DEMO_SCRIPT_SOURCE = String.raw`
// @name 极光示例片源
// @author Aurora
// @description 内置示例源：开源电影与公开测试流，用来验证首页、分类、搜索、详情与播放链路
// @version 1.0.0
// @indexs 1
// @push 0
// @dependencies

const OmniBox = require("omnibox_sdk");
const runner = require("spider_runner");

const FILMS = [
  {
    id: "big-buck-bunny",
    name: "大雄兔",
    en: "Big Buck Bunny",
    year: "2008",
    type: "animation",
    genre: "动画 / 喜剧",
    score: "8.6",
    remarks: "开源 · HLS",
    poster: "/demo/posters/film1.jpg",
    backdrop: "/demo/backdrops/film1.jpg",
    desc: "一只温和的大兔子，在森林里被三只捣蛋的小动物惹怒后，展开了一场笨拙又可爱的反击。Blender 基金会开源动画代表作。",
    director: "Sacha Goedegebure",
    actors: "Blender Institute",
    area: "荷兰",
    lines: [
      { name: "HLS 高清", format: "hls", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
      { name: "MP4 预告", format: "mp4", url: "https://media.w3.org/2010/05/bunny/trailer.mp4" }
    ]
  },
  {
    id: "sintel",
    name: "辛特尔",
    en: "Sintel",
    year: "2010",
    type: "animation",
    genre: "动画 / 奇幻",
    score: "8.9",
    remarks: "开源 · 预告",
    poster: "/demo/posters/film2.jpg",
    backdrop: "/demo/backdrops/film2.jpg",
    desc: "少女辛特尔穿越雪山与废墟，寻找她抚养长大的小龙。一部关于离别与执念的开源奇幻短片。",
    director: "Colin Levy",
    actors: "Blender Institute",
    area: "荷兰",
    lines: [
      { name: "MP4 预告", format: "mp4", url: "https://media.w3.org/2010/05/sintel/trailer.mp4" }
    ]
  },
  {
    id: "tears-of-steel",
    name: "钢铁之泪",
    en: "Tears of Steel",
    year: "2012",
    type: "scifi",
    genre: "科幻 / 剧情",
    score: "8.2",
    remarks: "开源 · 科幻",
    poster: "/demo/posters/film3.jpg",
    backdrop: "/demo/backdrops/film3.jpg",
    desc: "未来的阿姆斯特丹，一群人试图用记忆与情感阻止机器人毁灭世界。Blender 开源真人合成短片。",
    director: "Ian Hubert",
    actors: "Derek de Lint, Sergio Hasselbaink",
    area: "荷兰",
    lines: [
      { name: "HLS 1080P", format: "hls", url: "https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8" }
    ]
  },
  {
    id: "elephants-dream",
    name: "大象之梦",
    en: "Elephants Dream",
    year: "2006",
    type: "scifi",
    genre: "动画 / 实验",
    score: "8.4",
    remarks: "开源 · 实验",
    poster: "/demo/posters/film4.jpg",
    backdrop: "/demo/backdrops/film4.jpg",
    desc: "两个男人在一座不断自我重组的机械世界里行走，现实与幻觉彼此侵蚀。历史上第一部完全用开源工具制作的动画电影。",
    director: "Bassam Kurdali",
    actors: "Blender Institute",
    area: "荷兰",
    lines: [
      { name: "MP4 正片", format: "mp4", url: "https://media.w3.org/2010/05/video/movie_300.mp4" }
    ]
  },
  {
    id: "bipbop",
    name: "BipBop",
    en: "Apple BipBop",
    year: "2016",
    type: "demo",
    genre: "技术演示",
    score: "—",
    remarks: "HLS · 多码率",
    poster: "/demo/posters/film5.jpg",
    backdrop: "/demo/backdrops/film1.jpg",
    desc: "Apple 官方 HLS 示例流，包含多码率自适应切片，适合验证播放器的清晰度切换与网络自适应。",
    director: "Apple",
    actors: "—",
    area: "美国",
    lines: [
      { name: "HLS 自适应", format: "hls", url: "https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8" }
    ]
  },
  {
    id: "pts-shift",
    name: "PTS Shift",
    en: "Mux PTS Shift",
    year: "2019",
    type: "demo",
    genre: "技术演示",
    score: "—",
    remarks: "HLS · 测试",
    poster: "/demo/posters/film6.jpg",
    backdrop: "/demo/backdrops/film2.jpg",
    desc: "用于测试时间戳偏移与分片连续性的公开 HLS 流，适合排查拖动、续播与音画同步。",
    director: "Mux",
    actors: "—",
    area: "美国",
    lines: [
      { name: "HLS 测试流", format: "hls", url: "https://test-streams.mux.dev/pts_shift/master.m3u8" }
    ]
  },
  {
    id: "aurora-shorts-1",
    name: "极光放映室",
    en: "Aurora Shorts I",
    year: "2024",
    type: "drama",
    genre: "短片 / 精选",
    score: "9.1",
    remarks: "策展 · 精选",
    poster: "/demo/posters/film7.jpg",
    backdrop: "/demo/backdrops/film3.jpg",
    desc: "极光放映室的第一辑策展：把开源电影、测试流与实验影像放进同一条时间线，测试聚合首页的排版与观感。",
    director: "Aurora Curators",
    actors: "—",
    area: "全球",
    lines: [
      { name: "MP4 片段", format: "mp4", url: "https://media.w3.org/2010/05/video/movie_300.mp4" },
      { name: "HLS 片段", format: "hls", url: "https://test-streams.mux.dev/pts_shift/master.m3u8" }
    ]
  },
  {
    id: "aurora-shorts-2",
    name: "极光放映室 II",
    en: "Aurora Shorts II",
    year: "2025",
    type: "drama",
    genre: "短片 / 精选",
    score: "9.0",
    remarks: "策展 · 精选",
    poster: "/demo/posters/film8.jpg",
    backdrop: "/demo/backdrops/film4.jpg",
    desc: "第二辑更偏向科幻与实验影像。用于验证多线路切换、剧集选择与播放进度记忆。",
    director: "Aurora Curators",
    actors: "—",
    area: "全球",
    lines: [
      { name: "HLS 主线路", format: "hls", url: "https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8" },
      { name: "MP4 备用", format: "mp4", url: "https://media.w3.org/2010/05/sintel/trailer.mp4" }
    ]
  }
];

const CLASS = [
  { type_id: "all", type_name: "全部" },
  { type_id: "animation", type_name: "动画" },
  { type_id: "scifi", type_name: "科幻" },
  { type_id: "drama", type_name: "剧情" },
  { type_id: "demo", type_name: "技术演示" }
];

const FILTERS = Object.fromEntries(CLASS.map(function (category) {
  const items = FILMS.filter(function (film) {
    return category.type_id === "all" || film.type === category.type_id;
  });
  return [category.type_id, [
    { key: "year", name: "年份", value: [...new Set(items.map(film => film.year))].sort().reverse().map(value => ({ name: value, value })) },
    { key: "area", name: "地区", value: [...new Set(items.flatMap(film => film.area.split(" / ")))].map(value => ({ name: value, value })) }
  ]];
}));

function toVod(film) {
  return {
    vod_id: film.id,
    vod_name: film.name,
    vod_pic: film.poster,
    type_id: film.type,
    type_name: film.genre.split(" / ")[0],
    vod_remarks: film.remarks,
    vod_year: film.year,
    vod_area: film.area,
    vod_douban_score: film.score,
    vod_subtitle: film.en
  };
}

function matchFilter(film, filters) {
  return (!filters.year || film.year === filters.year) && (!filters.area || film.area.split(" / ").includes(filters.area));
}

async function home() {
  await OmniBox.log("info", "[demo] home");
  return {
    class: CLASS,
    filters: FILTERS,
    list: FILMS.map(toVod),
    banner: FILMS.slice(0, 4).map(function (film) {
      return {
        title: film.name,
        subtitle: film.en + " · " + film.year,
        backgroundImage: film.backdrop,
        genre: film.genre,
        actors: film.actors,
        description: film.desc
      };
    })
  };
}

async function category(params) {
  const typeId = String(params.categoryId || "all");
  const page = Math.max(1, Number(params.page || 1));
  const filters = params.filters || {};
  let list = FILMS.filter(function (film) {
    return typeId === "all" || film.type === typeId;
  }).filter(function (film) {
    return matchFilter(film, filters);
  });
  const pageSize = 24;
  const start = (page - 1) * pageSize;
  return {
    page: page,
    pagecount: Math.max(1, Math.ceil(list.length / pageSize)),
    total: list.length,
    list: list.slice(start, start + pageSize).map(toVod)
  };
}

async function detail(params) {
  const film = FILMS.find(function (item) { return item.id === String(params.videoId); });
  if (!film) return { list: [] };
  return {
    list: [{
      vod_id: film.id,
      vod_name: film.name,
      vod_pic: film.poster,
      type_id: film.type,
      type_name: film.genre,
      vod_year: film.year,
      vod_remarks: film.remarks,
      vod_douban_score: film.score,
      vod_content: film.desc,
      vod_director: film.director,
      vod_actor: film.actors,
      vod_area: film.area,
      vod_play_sources: film.lines.map(function (line) {
        return {
          name: line.name,
          episodes: [{
            name: line.format === "hls" ? "正片 · HLS" : "正片 · MP4",
            playId: line.format + "|" + line.url
          }]
        };
      })
    }]
  };
}

async function search(params) {
  const keyword = String(params.keyword || "").trim().toLowerCase();
  if (!keyword) return { page: 1, pagecount: 0, total: 0, list: [] };
  const list = FILMS.filter(function (film) {
    return [film.name, film.en, film.genre, film.year].join(" ").toLowerCase().indexOf(keyword) >= 0;
  });
  return { page: 1, pagecount: 1, total: list.length, list: list.map(toVod) };
}

async function play(params) {
  const raw = String(params.playId || "");
  const split = raw.indexOf("|");
  const format = split > 0 ? raw.slice(0, split) : "hls";
  const url = split > 0 ? raw.slice(split + 1) : raw;
  if (!/^https?:\/\//.test(url)) {
    return { parse: 1, urls: [], url: "", header: {} };
  }
  await OmniBox.log("info", "[demo] play " + format + " " + url);
  return {
    parse: 0,
    flag: format,
    url: url,
    urls: [{ name: format.toUpperCase(), url: url }],
    header: {
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
      "Referer": "https://aurora.local/"
    }
  };
}

module.exports = { home: home, category: category, detail: detail, search: search, play: play };
runner.run(module.exports);
`;
