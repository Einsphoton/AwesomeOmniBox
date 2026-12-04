/**
 * OmniBox Cast —— 注入到 OmniBox 网页里的投屏层。
 *
 * 只做三件事：
 *   1. 在播放器右上角放一个「投屏」按钮；
 *   2. 猜出当前正在播放的真实地址（hls.js 走 MSE，video.src 是 blob:，所以要从网络请求里抓）；
 *   3. 把地址交给 7024 的投屏服务：能直连就让电视自己去源站下载，
 *      直连不了才由服务端中转，并在遥控面板里如实显示当前链路。
 *
 * 不依赖 OmniBox 的任何内部变量，只依赖播放器的 DOM 结构，上游升级挂掉的概率很低。
 */
(function () {
  'use strict';

  if (window.__omniboxCastLoaded) return;
  window.__omniboxCastLoaded = true;

  // 老 WebView（Android 7 的 Chromium 51）没有 Promise.prototype.finally
  if (!Promise.prototype.finally) {
    Promise.prototype.finally = function (callback) {
      var P = this.constructor;
      return this.then(
        function (value) {
          return P.resolve(callback()).then(function () {
            return value;
          });
        },
        function (reason) {
          return P.resolve(callback()).then(function () {
            throw reason;
          });
        }
      );
    };
  }

  var BOOT = window.OMNIBOX_CAST || {};
  var DEFAULT_PORT = BOOT.port || 7024;
  var STORE_KEY = 'omnibox.cast.settings.v1';
  var ICONS = {
    cast:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><path d="M2 12a9 9 0 0 1 9 9"/><path d="M2 16a5 5 0 0 1 5 5"/><circle cx="2.2" cy="19.8" r="1.1" fill="currentColor" stroke="none"/></svg>',
    refresh:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    close:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    tv:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
    play:
      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    pause:
      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    stop:
      '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg>',
    volume:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>',
  };

  var TRANSPORT_LABEL = {
    PLAYING: '正在播放',
    PAUSED_PLAYBACK: '已暂停',
    PAUSED_RECORDING: '已暂停',
    STOPPED: '已停止',
    TRANSITIONING: '缓冲中',
    NO_MEDIA_PRESENT: '未加载媒体',
    UNKNOWN: '未知状态',
  };

  // 电视拿到的到底是源站地址还是投屏服务地址，界面上要说清楚
  var MODE_LABEL = {
    source: '直连源站',
    relay: '服务端中转',
    remux: '兼容转封装',
  };

  var MODE_HINT = {
    source: '电视直接从片源下载，不经过投屏服务',
    relay: '电视从投屏服务取流，源站有防盗链时才会用到',
    remux: '服务端把 HLS 转成 MPEG-TS，给不认 m3u8 的老电视',
  };

  var DIRECT_NOTE_TEXT =
    '源站允许匿名访问时，电视直接去源站拉流，不经过投屏服务；' +
    '遇到防盗链、或电视播不了这个格式，会自动改走中转。';

  // ---------------------------------------------------------------- 设置

  function loadSettings() {
    var defaults = { bridge: '', autoPause: true, compat: true, direct: true };
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaults;
      return Object.assign(defaults, JSON.parse(raw) || {});
    } catch (e) {
      return defaults;
    }
  }

  var settings = loadSettings();

  function saveSettings() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(settings));
    } catch (e) {
      /* 隐私模式就算了 */
    }
  }

  function bridgeBase() {
    if (settings.bridge) return String(settings.bridge).replace(/\/+$/, '');
    if (BOOT.base) return String(BOOT.base).replace(/\/+$/, '');
    return location.protocol + '//' + location.hostname + ':' + DEFAULT_PORT;
  }

  function cssUrl() {
    return bridgeBase() + '/cast.css';
  }

  function bridgePortText() {
    try {
      return new URL(bridgeBase()).port || DEFAULT_PORT;
    } catch (e) {
      return String(DEFAULT_PORT);
    }
  }

  function isPrivateIp(ip) {
    return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(String(ip || ''));
  }

  function lanBaseFromIp(ip) {
    try {
      var u = new URL(bridgeBase());
      return u.protocol + '//' + ip + ':' + (u.port || DEFAULT_PORT);
    } catch (e) {
      return 'http://' + ip + ':' + DEFAULT_PORT;
    }
  }

  /**
   * 用 localhost 打开网页时，服务端只能看到 127.0.0.1，不知道局域网网段。
   * 用 WebRTC host candidate 探测本机局域网 IP，带给 /api/devices 做 TCP 扫描兜底。
   */
  function detectLanIp(callback) {
    var finished = false;
    function finish(ip) {
      if (finished) return;
      finished = true;
      callback(ip || '');
    }
    try {
      var Ctor = window.RTCPeerConnection || window.webkitRTCPeerConnection;
      if (!Ctor) return finish('');
      var pc = new Ctor({ iceServers: [] });
      pc.createDataChannel('obx-lan');
      pc.onicecandidate = function (event) {
        if (!event || !event.candidate) return;
        var match = String(event.candidate.candidate || '').match(/(\d{1,3}(?:\.\d{1,3}){3})/);
        if (match && isPrivateIp(match[1]) && match[1] !== '127.0.0.1') {
          try { pc.close(); } catch (e) {}
          finish(match[1]);
        }
      };
      var offer = pc.createOffer();
      if (offer && offer.then) {
        offer.then(function (desc) { return pc.setLocalDescription(desc); }).catch(function () {});
      }
      setTimeout(function () {
        try { pc.close(); } catch (e) {}
        finish('');
      }, 1800);
    } catch (e) {
      finish('');
    }
  }

  function setupLanBase() {
    var host = '';
    try {
      host = new URL(bridgeBase()).hostname;
    } catch (e) {}
    if (isPrivateIp(host)) {
      state.lanBase = lanBaseFromIp(host);
      return;
    }
    detectLanIp(function (ip) {
      if (ip) state.lanBase = lanBaseFromIp(ip);
    });
  }

  // ---------------------------------------------------------------- 播放地址嗅探

  var mediaProbe = {
    playlist: null, // { url, headers, at }
    file: null,
    playStartedAt: 0,
  };

  function normalizeUrl(url) {
    try {
      return new URL(String(url), location.href).href;
    } catch (e) {
      return '';
    }
  }

  function decodeBase64Text(value) {
    try {
      var text = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
      while (text.length % 4) text += '=';
      var binary = atob(text);
      if (typeof TextDecoder === 'undefined') return decodeURIComponent(escape(binary));
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new TextDecoder('utf-8').decode(bytes);
    } catch (e) {
      return '';
    }
  }

  /**
   * OmniBox 播放器经常会走 /api/spider-source/proxy-play?url=<真实地址>&headers=<base64>。
   * 投屏时把真实地址和请求头取出来，避免电视去访问需要登录态的 OmniBox 代理。
   */
  function unwrapProxy(raw) {
    try {
      var u = new URL(String(raw), location.href);
      if (u.pathname !== '/api/spider-source/proxy-play') return null;
      var real = u.searchParams.get('url');
      if (!real) return null;
      var headers = {};
      var encoded = u.searchParams.get('headers');
      if (encoded) {
        try {
          var parsed = JSON.parse(decodeBase64Text(encoded) || '{}');
          Object.keys(parsed || {}).forEach(function (key) {
            var k = String(key).toLowerCase();
            if (k === 'referer' || k === 'origin' || k === 'user-agent' || k === 'cookie') {
              var v = String(parsed[key] || '').slice(0, 1024);
              if (v) headers[k] = v;
            }
          });
        } catch (e) {
          /* headers 解析失败就只取 url */
        }
      }
      var abs = normalizeUrl(real);
      return abs ? { url: abs, headers: headers } : null;
    } catch (e) {
      return null;
    }
  }

  function isPlaylistUrl(url) {
    return /\.m3u8?($|\?|#)/i.test(url);
  }

  function isFileUrl(url) {
    return /\.(mp4|m4v|webm|mkv|flv|mov)($|\?|#)/i.test(url);
  }

  function pickRelevantHeaders(raw) {
    var out = {};
    if (!raw) return out;
    var entries = [];
    try {
      if (typeof raw.forEach === 'function' && !Array.isArray(raw)) raw.forEach(function (v, k) { entries.push([k, v]); });
      else if (Array.isArray(raw)) raw.forEach(function (pair) { if (pair && pair.length >= 2) entries.push([pair[0], pair[1]]); });
      else Object.keys(raw).forEach(function (k) { entries.push([k, raw[k]]); });
    } catch (e) {
      return out;
    }
    entries.forEach(function (pair) {
      var key = String(pair[0] || '').toLowerCase();
      if (key === 'referer' || key === 'origin' || key === 'user-agent') {
        var value = String(pair[1] || '').slice(0, 1024);
        if (value) out[key] = value;
      }
    });
    return out;
  }

  function recordMedia(url, headers) {
    var unwrapped = unwrapProxy(url);
    if (unwrapped) {
      url = unwrapped.url;
      headers = unwrapped.headers;
    }
    var abs = normalizeUrl(url);
    if (!abs) return;
    if (isPlaylistUrl(abs)) {
      mediaProbe.playlist = { url: abs, headers: pickRelevantHeaders(headers), at: Date.now() };
    } else if (isFileUrl(abs)) {
      mediaProbe.file = { url: abs, headers: pickRelevantHeaders(headers), at: Date.now() };
    }
  }

  function installProbes() {
    if (!window.XMLHttpRequest || XMLHttpRequest.prototype.__obxPatched) return;
    var proto = XMLHttpRequest.prototype;
    var rawOpen = proto.open;
    var rawSend = proto.send;
    var rawSetHeader = proto.setRequestHeader;

    proto.open = function (method, url) {
      try {
        this.__obxUrl = normalizeUrl(url);
        this.__obxHeaders = {};
      } catch (e) {}
      return rawOpen.apply(this, arguments);
    };
    proto.setRequestHeader = function (key, value) {
      try {
        if (this.__obxHeaders) this.__obxHeaders[key] = value;
      } catch (e) {}
      return rawSetHeader.apply(this, arguments);
    };
    proto.send = function () {
      try {
        if (this.__obxUrl && (isPlaylistUrl(this.__obxUrl) || isFileUrl(this.__obxUrl))) {
          recordMedia(this.__obxUrl, this.__obxHeaders);
        }
      } catch (e) {}
      return rawSend.apply(this, arguments);
    };
    proto.__obxPatched = true;

    if (window.fetch) {
      var rawFetch = window.fetch;
      window.fetch = function (input, init) {
        try {
          var url = typeof input === 'string' ? input : input && input.url;
          if (url) recordMedia(url, init && init.headers);
        } catch (e) {}
        return rawFetch.apply(this, arguments);
      };
    }
  }

  function pickVideo() {
    var player = document.querySelector('.art-video-player');
    var video = player && player.querySelector('video');
    if (video) return video;
    var all = document.querySelectorAll('video');
    for (var i = 0; i < all.length; i += 1) {
      if (!all[i].paused && all[i].readyState > 0) return all[i];
    }
    return all[0] || null;
  }

  function fromPerformance() {
    try {
      var entries = performance.getEntriesByType('resource');
      for (var i = entries.length - 1; i >= 0; i -= 1) {
        var name = entries[i].name || '';
        var unwrapped = unwrapProxy(name);
        if (unwrapped) name = unwrapped.url;
        if (isPlaylistUrl(name) && !/blob:/i.test(name)) return name;
      }
    } catch (e) {}
    return '';
  }

  /** 猜当前视频的真实地址：优先媒体元素直链，其次抓包，最后兜底 performance */
  function currentSource() {
    var video = pickVideo();
    if (video) {
      var src = video.currentSrc || video.src || '';
      var unwrapped = unwrapProxy(src);
      if (unwrapped) {
        return {
          url: unwrapped.url,
          headers: unwrapped.headers,
          kind: isPlaylistUrl(unwrapped.url) ? 'hls' : 'file',
          reason: 'element-proxy',
        };
      }
      if (/^https?:\/\//i.test(src)) {
        return { url: src, headers: {}, kind: isPlaylistUrl(src) ? 'hls' : 'file', reason: 'element' };
      }
    }
    var now = Date.now();
    var fresh = 90 * 60 * 1000;
    if (mediaProbe.playlist && now - mediaProbe.playlist.at < fresh) {
      return {
        url: mediaProbe.playlist.url,
        headers: mediaProbe.playlist.headers,
        kind: 'hls',
        reason: 'probe',
      };
    }
    if (mediaProbe.file && now - mediaProbe.file.at < fresh) {
      return { url: mediaProbe.file.url, headers: mediaProbe.file.headers, kind: 'file', reason: 'probe' };
    }
    var perf = fromPerformance();
    if (perf) return { url: perf, headers: {}, kind: 'hls', reason: 'performance' };
    return null;
  }

  // ---------------------------------------------------------------- 与投屏服务通信

  function api(path, options) {
    options = options || {};
    // Android 7 的 WebView 没有 AbortController；没有时降级为「不取消，只等超时」
    var hasAbort = typeof AbortController === 'function';
    var controller = hasAbort ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (controller) controller.abort();
    }, options.timeout || 8000);
    var init = {
      method: options.method || 'GET',
      cache: 'no-store',
    };
    if (controller) init.signal = controller.signal;
    if (options.body) {
      init.headers = { 'content-type': 'application/json' };
      init.body = JSON.stringify(options.body);
    }
    return fetch(bridgeBase() + path, init)
      .then(function (res) {
        return res
          .json()
          .catch(function () {
            return {};
          })
          .then(function (data) {
            if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
            return data;
          });
      })
      .catch(function (err) {
        if (err && err.name === 'AbortError') throw new Error('投屏服务响应超时');
        if (err && err.message && err.message !== 'Failed to fetch') throw err;
        throw new Error('连不上投屏服务，请确认容器已启动、' + bridgePortText() + ' 端口已映射');
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  // ---------------------------------------------------------------- 界面

  var ui = {
    host: null,
    shadow: null,
    root: null,
    fab: null,
    panel: null,
    toast: null,
    devicesList: null,
    hintEl: null,
    emptyEl: null,
    manualBox: null,
    manualInput: null,
    manualBtn: null,
    viewList: null,
    viewNow: null,
    nowName: null,
    nowState: null,
    nowDot: null,
    modeRow: null,
    modeBadge: null,
    modeText: null,
    switchBtn: null,
    rangeTime: null,
    timeNow: null,
    timeTotal: null,
    btnPlay: null,
    volWrap: null,
    volRange: null,
    compatInput: null,
    autoPauseInput: null,
    directInput: null,
    directNote: null,
    bridgeInput: null,
    refreshBtn: null,
  };

  var state = {
    open: false,
    lanBase: '',
    devices: [],
    session: null,
    health: null,
    busyDeviceId: '',
    loadingDevices: false,
    polling: null,
    pollingBusy: false,
    dragging: false,
    localPaused: false,
    localWasPlaying: false,
  };

  function el(tag, className, html) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (html !== undefined) node.innerHTML = html;
    return node;
  }

  function toast(message, isError, ms) {
    if (!ui.toast) return;
    ui.toast.textContent = message;
    ui.toast.classList.toggle('is-error', Boolean(isError));
    ui.toast.classList.add('is-show');
    clearTimeout(toast.__timer);
    toast.__timer = setTimeout(
      function () {
        ui.toast.classList.remove('is-show');
      },
      ms || (isError ? 4200 : 2400)
    );
  }

  function pad2(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function formatTime(seconds) {
    var total = Math.max(0, Math.floor(Number(seconds) || 0));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var mm = pad2(m);
    var ss = pad2(s);
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  function buildUi() {
    var style = document.createElement('style');
    style.textContent = fallbackCss();
    ui.shadow.appendChild(style);
    loadCss(style);

    ui.root = el('div', 'obx-root');

    ui.fab = el(
      'button',
      'obx-fab',
      ICONS.cast + '<span class="obx-fab-text">投屏</span>'
    );
    ui.fab.type = 'button';
    ui.fab.title = '投屏到电视 / 投影仪';
    function onFabTrigger(event) {
      event.stopPropagation();
      event.preventDefault();
      togglePanel();
      // 触摸/遥控器点击后不保留焦点框，电视端按 MENU 打开面板即可
      if (ui.fab.blur) ui.fab.blur();
    }
    ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach(function (type, index) {
      // click 只挂一次，pointer 类事件用来挡住播放器的点按手势
      if (type === 'click') ui.fab.addEventListener('click', onFabTrigger, false);
      else ui.fab.addEventListener(type, function (event) { event.stopPropagation(); }, false);
    });
    ui.root.appendChild(ui.fab);

    ui.panel = el(
      'div',
      'obx-panel',
      '<div class="obx-head">' +
        '<span class="obx-title">投屏到电视 / 投影仪</span>' +
        '<button class="obx-iconbtn obx-refresh" type="button" title="重新搜索设备"></button>' +
        '<button class="obx-iconbtn obx-close" type="button" title="关闭"></button>' +
        '</div>' +
        '<div class="obx-body"></div>'
    );
    ui.refreshBtn = ui.panel.querySelector('.obx-refresh');
    ui.refreshBtn.innerHTML = ICONS.refresh;
    var closeBtn = ui.panel.querySelector('.obx-close');
    closeBtn.innerHTML = ICONS.close;

    var body = ui.panel.querySelector('.obx-body');

    // ---- 设备列表视图
    ui.viewList = el('div', 'obx-view-list');
    ui.hintEl = el('div', 'obx-hint', '正在搜索局域网内的电视和投影仪…');
    ui.devicesList = el('ul', 'obx-devices');
    ui.emptyEl = el(
      'div',
      'obx-empty',
      '没有找到支持 DLNA 的设备。<br />请确认电视和手机/电脑在同一个局域网，' +
        '并打开了电视的「多屏互动 / DLNA / 投屏」开关。'
    );
    ui.emptyEl.style.display = 'none';
    ui.viewList.appendChild(ui.hintEl);
    ui.viewList.appendChild(ui.devicesList);
    ui.viewList.appendChild(ui.emptyEl);

    // 搜不到时的手动兜底：填投影仪 IP / IP:端口 / 描述地址
    ui.manualBox = el('div', 'obx-manual');
    var manualLabel = el('div', 'obx-manual-label', '搜不到？手动填投影仪 IP 或描述地址');
    var manualRow = el('div', 'obx-manual-row');
    ui.manualInput = el('input', 'obx-input');
    ui.manualInput.type = 'text';
    ui.manualInput.autocomplete = 'off';
    ui.manualInput.placeholder = '如 192.168.31.148';
    ui.manualBtn = el('button', 'obx-manual-btn', '添加');
    ui.manualBtn.type = 'button';
    manualRow.appendChild(ui.manualInput);
    manualRow.appendChild(ui.manualBtn);
    ui.manualBox.appendChild(manualLabel);
    ui.manualBox.appendChild(manualRow);
    ui.viewList.appendChild(ui.manualBox);

    // ---- 投屏中视图
    ui.viewNow = el('div', 'obx-view-now');
    ui.viewNow.style.display = 'none';

    var now = el('div', 'obx-now');
    var nowTop = el('div', 'obx-now-top');
    ui.nowDot = el('span', 'obx-dot');
    ui.nowName = el('span', 'obx-now-name', '');
    ui.nowState = el('span', 'obx-state', '');
    nowTop.appendChild(ui.nowDot);
    nowTop.appendChild(ui.nowName);
    nowTop.appendChild(ui.nowState);

    var progress = el('div', 'obx-progress');
    ui.timeNow = el('span', '', '00:00');
    ui.rangeTime = el('input', 'obx-range');
    ui.rangeTime.type = 'range';
    ui.rangeTime.min = '0';
    ui.rangeTime.max = '0';
    ui.rangeTime.value = '0';
    ui.rangeTime.step = '1';
    ui.timeTotal = el('span', '', '00:00');
    progress.appendChild(ui.timeNow);
    progress.appendChild(ui.rangeTime);
    progress.appendChild(ui.timeTotal);

    var controls = el('div', 'obx-controls');
    ui.btnPlay = el('button', 'obx-ctrl', ICONS.pause);
    ui.btnPlay.type = 'button';
    ui.btnPlay.title = '暂停 / 继续';
    var btnStop = el('button', 'obx-ctrl is-danger', ICONS.stop);
    btnStop.type = 'button';
    btnStop.title = '停止投屏';

    ui.volWrap = el('div', 'obx-vol', ICONS.volume);
    ui.volRange = el('input', 'obx-range');
    ui.volRange.type = 'range';
    ui.volRange.min = '0';
    ui.volRange.max = '100';
    ui.volRange.value = '50';
    ui.volWrap.appendChild(ui.volRange);

    controls.appendChild(ui.btnPlay);
    controls.appendChild(btnStop);
    controls.appendChild(ui.volWrap);

    // 链路说明：直连源站 / 服务端中转 / 兼容转封装
    ui.modeRow = el('div', 'obx-mode-row');
    ui.modeBadge = el('span', 'obx-mode', '');
    ui.modeText = el('span', 'obx-mode-text', '');
    ui.switchBtn = el('button', 'obx-link', '改用中转');
    ui.switchBtn.type = 'button';
    ui.switchBtn.title = '电视直连源站不顺畅时，改由投屏服务转发';
    ui.switchBtn.style.display = 'none';
    ui.modeRow.appendChild(ui.modeBadge);
    ui.modeRow.appendChild(ui.modeText);
    ui.modeRow.appendChild(ui.switchBtn);

    now.appendChild(nowTop);
    now.appendChild(ui.modeRow);
    now.appendChild(progress);
    now.appendChild(controls);

    // ---- 设置
    var settingsBox = el('div', 'obx-settings');
    ui.autoPauseInput = el('input');
    ui.autoPauseInput.type = 'checkbox';
    ui.autoPauseInput.checked = Boolean(settings.autoPause);
    var autoPauseLabel = el('label', 'obx-check');
    autoPauseLabel.appendChild(ui.autoPauseInput);
    autoPauseLabel.appendChild(document.createTextNode('投屏后暂停本机播放'));

    ui.directInput = el('input');
    ui.directInput.type = 'checkbox';
    ui.directInput.checked = settings.direct !== false;
    var directLabel = el('label', 'obx-check');
    directLabel.appendChild(ui.directInput);
    directLabel.appendChild(document.createTextNode('优先直连源站（电视自己下载，速度最快）'));
    ui.directNote = el('div', 'obx-note', DIRECT_NOTE_TEXT);

    ui.compatInput = el('input');
    ui.compatInput.type = 'checkbox';
    ui.compatInput.checked = Boolean(settings.compat);
    var compatLabel = el('label', 'obx-check');
    compatLabel.appendChild(ui.compatInput);
    compatLabel.appendChild(document.createTextNode('兼容模式（HLS 转封装，老电视必需）'));
    ui.compatNote = el('div', 'obx-note', '');
    ui.compatNote.style.display = 'none';

    var bridgeRow = el('div', 'obx-field');
    ui.bridgeInput = el('input', 'obx-input');
    ui.bridgeInput.type = 'text';
    ui.bridgeInput.placeholder = '投屏服务地址，如 http://192.168.1.10:7024';
    ui.bridgeInput.value = settings.bridge || '';
    bridgeRow.appendChild(document.createTextNode('服务'));
    bridgeRow.appendChild(ui.bridgeInput);

    settingsBox.appendChild(autoPauseLabel);
    settingsBox.appendChild(directLabel);
    settingsBox.appendChild(ui.directNote);
    settingsBox.appendChild(compatLabel);
    settingsBox.appendChild(ui.compatNote);
    settingsBox.appendChild(bridgeRow);

    ui.viewNow.appendChild(now);
    ui.viewNow.appendChild(settingsBox);

    body.appendChild(ui.viewList);
    body.appendChild(ui.viewNow);

    ui.toast = el('div', 'obx-toast');

    ui.root.appendChild(ui.panel);
    ui.root.appendChild(ui.toast);
    ui.shadow.appendChild(ui.root);

    bindUiEvents(body, closeBtn, btnStop);
  }

  function bindUiEvents(body, closeBtn, btnStop) {
    // 面板内的点击/按键不要冒泡到播放器，否则会触发暂停、快进等热键。
    // 注意必须用冒泡阶段：捕获阶段 stopPropagation 会把事件挡在面板之外，
    // 面板里的按钮就再也收不到点击了。
    ['click', 'dblclick', 'pointerdown', 'mousedown', 'touchstart', 'keydown'].forEach(function (type) {
      ui.panel.addEventListener(
        type,
        function (event) {
          event.stopPropagation();
        },
        false
      );
    });

    closeBtn.addEventListener('click', function () {
      closePanel();
    });
    ui.refreshBtn.addEventListener('click', function () {
      refreshDevices(true);
    });

    function addManualDevice() {
      var address = ui.manualInput.value.trim();
      if (!address) {
        ui.manualInput.focus();
        return;
      }
      ui.manualBtn.disabled = true;
      ui.manualBtn.textContent = '添加中';
      api('/api/devices/add', { method: 'POST', body: { address: address }, timeout: 30000 })
        .then(function (data) {
          var added = data.devices || [];
          if (!added.length) throw new Error('没有找到可投屏的 DLNA 设备');
          added.forEach(function (device) {
            var exists = state.devices.some(function (item) {
              return item.id === device.id;
            });
            if (!exists) state.devices.push(device);
          });
          renderDevices();
          ui.hintEl.textContent = '点击设备即可开始投屏（共 ' + state.devices.length + ' 台）';
          ui.emptyEl.style.display = 'none';
          ui.manualInput.value = '';
          toast('已添加「' + (added[0].name || '设备') + '」');
        })
        .catch(function (err) {
          toast(err.message, true);
        })
        .finally(function () {
          ui.manualBtn.disabled = false;
          ui.manualBtn.textContent = '添加';
        });
    }

    ui.manualBtn.addEventListener('click', addManualDevice);
    ui.manualInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        addManualDevice();
      }
    });

    ui.btnPlay.addEventListener('click', function () {
      var transport = state.session && state.session.transport;
      control(transport === 'PLAYING' ? 'pause' : 'play');
    });
    ui.switchBtn.addEventListener('click', function () {
      ui.switchBtn.disabled = true;
      api('/api/control', { method: 'POST', body: { action: 'fallback' }, timeout: 15000 })
        .then(function (data) {
          if (data.session) {
            state.session = data.session;
            showNowView(state.session);
          }
          toast('已改用服务端中转');
        })
        .catch(function (err) {
          toast(err.message, true);
        })
        .finally(function () {
          ui.switchBtn.disabled = false;
        });
    });
    btnStop.addEventListener('click', function () {
      stopCast();
    });

    ui.rangeTime.addEventListener('input', function () {
      state.dragging = true;
      ui.timeNow.textContent = formatTime(ui.rangeTime.value);
    });
    ui.rangeTime.addEventListener('change', function () {
      state.dragging = false;
      control('seek', Number(ui.rangeTime.value));
    });

    var volTimer = null;
    ui.volRange.addEventListener('input', function () {
      clearTimeout(volTimer);
      var value = Number(ui.volRange.value);
      volTimer = setTimeout(function () {
        control('volume', value);
      }, 220);
    });

    ui.autoPauseInput.addEventListener('change', function () {
      settings.autoPause = ui.autoPauseInput.checked;
      saveSettings();
    });
    ui.directInput.addEventListener('change', function () {
      settings.direct = ui.directInput.checked;
      saveSettings();
    });
    ui.compatInput.addEventListener('change', function () {
      settings.compat = ui.compatInput.checked;
      saveSettings();
    });
    ui.bridgeInput.addEventListener('change', function () {
      settings.bridge = ui.bridgeInput.value.trim();
      saveSettings();
      state.lanBase = '';
      setupLanBase();
      if (state.open) refreshDevices(true);
    });

    document.addEventListener(
      'keydown',
      function (event) {
        if (event.key === 'Escape' && state.open) {
          event.stopPropagation();
          closePanel();
        }
      },
      true
    );

    document.addEventListener('fullscreenchange', function () {
      if (!state.open) return;
      var fs = document.fullscreenElement;
      if (fs && ui.host && !fs.contains(ui.host)) closePanel();
    });
  }

  function fallbackCss() {
    return (
      '.obx-root{position:absolute;top:0;right:0;bottom:0;left:0;z-index:2147483000;pointer-events:none;' +
      'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#fff}' +
      '.obx-fab{position:absolute;top:12px;right:12px;display:inline-flex;align-items:center;gap:6px;height:34px;' +
      'padding:0 12px;border:1px solid rgba(255,255,255,.2);border-radius:999px;background:rgba(16,18,22,.75);' +
      'color:#fff;font-size:13px;cursor:pointer;pointer-events:auto}' +
      '.obx-fab svg{width:17px;height:17px}.obx-panel{display:none;position:absolute;top:54px;right:12px;width:320px;' +
      'max-height:70vh;overflow:auto;border-radius:14px;background:rgba(18,20,26,.96);border:1px solid rgba(255,255,255,.14);' +
      'pointer-events:auto;padding:0}.obx-panel.is-open{display:block}.obx-head{display:flex;align-items:center;gap:8px;' +
      'padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.08)}.obx-title{flex:1;font-size:14px;font-weight:600}' +
      '.obx-iconbtn{width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:rgba(255,255,255,.7);' +
      'cursor:pointer}.obx-iconbtn svg{width:16px;height:16px}.obx-body{padding:10px 12px 12px}' +
      '.obx-device{display:flex;gap:10px;align-items:center;width:100%;padding:10px;border-radius:10px;' +
      'border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.04);color:#fff;cursor:pointer;margin-bottom:6px}' +
      '.obx-device-name{font-weight:600;font-size:13.5px}.obx-device-sub{font-size:11.5px;opacity:.55}' +
      '.obx-now{padding:10px 12px;border-radius:12px;background:rgba(96,200,255,.12);border:1px solid rgba(96,200,255,.3)}' +
      '.obx-progress{display:flex;align-items:center;gap:8px;margin:8px 0;font-size:11.5px;opacity:.7}' +
      '.obx-range{flex:1}.obx-controls{display:flex;gap:6px;align-items:center}.obx-ctrl{width:34px;height:34px;' +
      'border:0;border-radius:9px;background:rgba(255,255,255,.1);color:#fff;cursor:pointer}' +
      '.obx-manual{margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,.08)}' + '.obx-manual-label{margin-bottom:6px;font-size:11px;opacity:.55}' + '.obx-manual-row{display:flex;gap:6px}.obx-manual-btn{height:28px;padding:0 10px;border:0;border-radius:7px;background:rgba(96,200,255,.2);color:#8fd8ff;font-size:12px;cursor:pointer}' + '.obx-toast{position:absolute;top:54px;right:12px;max-width:300px;padding:9px 12px;border-radius:10px;' +
      'background:rgba(30,32,38,.96);font-size:12.5px;opacity:0;transition:opacity .2s}.obx-toast.is-show{opacity:1}'
    );
  }

  function loadCss(styleNode) {
    fetch(cssUrl(), { cache: 'force-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('css ' + res.status);
        return res.text();
      })
      .then(function (text) {
        if (text && text.indexOf('obx-fab') !== -1) styleNode.textContent = text;
      })
      .catch(function () {
        /* 用兜底样式 */
      });
  }

  // ---------------------------------------------------------------- 视图切换

  function renderDevices() {
    ui.devicesList.innerHTML = '';
    if (!state.devices.length) {
      ui.emptyEl.style.display = 'block';
      ui.devicesList.style.display = 'none';
      return;
    }
    ui.emptyEl.style.display = 'none';
    ui.devicesList.style.display = '';
    state.devices.forEach(function (device) {
      var li = el('li');
      var btn = el('button', 'obx-device');
      btn.type = 'button';
      btn.setAttribute('data-device-id', device.id);
      if (state.busyDeviceId === device.id) {
        btn.disabled = true;
        btn.textContent = '正在投屏…';
      }
      var icon = el('span', 'obx-device-icon', ICONS.tv);
      var main = el('span', 'obx-device-main');
      var name = el('span', 'obx-device-name');
      name.textContent = device.name || '未命名设备';
      var sub = el('span', 'obx-device-sub');
      sub.textContent = [device.manufacturer, device.model].filter(Boolean).join(' · ') || 'DLNA 设备';
      main.appendChild(name);
      main.appendChild(sub);
      var badge = el('span', 'obx-badge', 'DLNA');
      btn.appendChild(icon);
      btn.appendChild(main);
      btn.appendChild(badge);
      btn.addEventListener('click', function () {
        castTo(device);
      });
      li.appendChild(btn);
      ui.devicesList.appendChild(li);
    });
  }

  function showListView() {
    ui.viewList.style.display = '';
    ui.viewNow.style.display = 'none';
    ui.fab.classList.remove('is-active');
    ui.fab.querySelector('.obx-fab-text').textContent = '投屏';
  }

  function showNowView(session) {
    ui.viewList.style.display = 'none';
    ui.viewNow.style.display = '';
    ui.fab.classList.add('is-active');
    ui.fab.querySelector('.obx-fab-text').textContent = '投屏中';
    if (!session) return;

    ui.nowName.textContent = session.deviceName || '投屏设备';
    ui.nowState.textContent = TRANSPORT_LABEL[session.transport] || session.transport || '';
    ui.nowDot.classList.toggle('is-offline', session.online === false);
    ui.btnPlay.innerHTML = session.transport === 'PLAYING' ? ICONS.pause : ICONS.play;

    // 链路：直连时电视直接吃源站带宽；中转/转封装是服务端在转发
    var mode = session.mode || 'relay';
    ui.modeBadge.className = 'obx-mode is-' + mode;
    ui.modeBadge.textContent = MODE_LABEL[mode] || mode;
    var note = '';
    if (session.fallback && session.fallback.reason) note = session.fallback.reason;
    else note = MODE_HINT[mode] || '';
    ui.modeText.textContent = note;
    ui.modeText.title = note;
    ui.switchBtn.style.display = mode === 'source' ? '' : 'none';

    var duration = Number(session.duration) || 0;
    var position = Number(session.position) || 0;
    ui.rangeTime.max = String(duration || 0);
    ui.rangeTime.disabled = !session.seekable || !duration;
    if (!state.dragging) {
      ui.rangeTime.value = String(Math.min(position, duration || position));
      ui.timeNow.textContent = formatTime(position);
    }
    ui.timeTotal.textContent = duration ? formatTime(duration) : '--:--';
    ui.rangeTime.title = session.seekable ? '' : '兼容模式下不支持拖动进度';

    if (session.volume === null || session.volume === undefined) {
      ui.volWrap.style.display = 'none';
    } else {
      ui.volWrap.style.display = '';
      if (document.activeElement !== ui.volRange) ui.volRange.value = String(session.volume);
    }
  }

  // ---------------------------------------------------------------- 行为

  function openPanel() {
    if (!ui.panel) return;
    state.open = true;
    ui.panel.classList.add('is-open');
    ui.fab.setAttribute('aria-expanded', 'true');
    if (state.session) {
      showNowView(state.session);
      startPolling();
    } else {
      showListView();
      refreshDevices(false);
    }
    refreshHealth();

    // 页面刷新后前端状态会清空，但服务端会话还在；拉一次把遥控界面接回来
    api('/api/session', { timeout: 5000 })
      .then(function (data) {
        if (!state.open || state.busyDeviceId) return;
        if (!data.session) {
          // 服务端会话已经没了（电视上停止、通知栏停止、App 重启），别展示陈旧状态
          if (state.session) {
            state.session = null;
            stopPolling();
            showListView();
            refreshDevices(false);
          }
          return;
        }
        state.session = data.session;
        showNowView(state.session);
        startPolling();
      })
      .catch(function () {
        /* 没有会话或服务暂时不可达时保持设备列表 */
      });
  }

  function closePanel() {
    state.open = false;
    if (ui.panel) ui.panel.classList.remove('is-open');
  }

  function togglePanel() {
    if (state.open) closePanel();
    else openPanel();
  }

  function refreshHealth() {
    api('/health', { timeout: 4000 })
      .then(function (health) {
        state.health = health;
        var canRemux = Boolean(health.capabilities && health.capabilities.remux);
        var serverAllowsDirect = !(health.defaults && health.defaults.preferDirect === false);
        ui.directInput.disabled = !serverAllowsDirect;
        ui.directNote.textContent = serverAllowsDirect
          ? DIRECT_NOTE_TEXT
          : '服务端已关闭直连（CAST_PREFER_DIRECT=0），所有投屏都会走中转';
        ui.compatInput.disabled = !canRemux;
        ui.compatInput.parentElement.title = '';
        ui.compatNote.textContent = canRemux
          ? ''
          : '当前镜像没有 ffmpeg，投 HLS 源时只能直连，老电视可能播不了';
        ui.compatNote.style.display = canRemux ? 'none' : '';
        if (!canRemux && settings.compat) {
          ui.compatInput.checked = false;
        }
      })
      .catch(function (err) {
        state.health = null;
        ui.hintEl.innerHTML =
          '<strong>连不上投屏服务。</strong>请确认：容器已启动；宿主机映射了 ' +
          bridgePortText() +
          ' 端口；手机/电脑与容器在同一网段。';
        toast(err.message, true);
      });
  }

  function refreshDevices(force) {
    if (state.loadingDevices) return;
    state.loadingDevices = true;
    ui.refreshBtn.classList.add('is-spinning');
    ui.refreshBtn.disabled = true;
    ui.hintEl.textContent = '正在搜索局域网内的电视和投影仪…';
    var query = force ? '?refresh=1' : '';
    if (state.lanBase) query += (query ? '&' : '?') + 'lanBase=' + encodeURIComponent(state.lanBase);
    api('/api/devices' + query, { timeout: 28000 })
      .then(function (data) {
        state.devices = data.devices || [];
        renderDevices();
        if (!state.devices.length) {
          ui.hintEl.textContent =
            '附近没有搜到可投屏的设备。电视比手机号段更容易被搜到，也可以试试重启电视的投屏开关。';
        } else {
          ui.hintEl.textContent = '点击设备即可开始投屏（共 ' + state.devices.length + ' 台）';
        }
      })
      .catch(function (err) {
        ui.hintEl.textContent = '';
        toast(err.message, true);
      })
      .finally(function () {
        state.loadingDevices = false;
        ui.refreshBtn.classList.remove('is-spinning');
        ui.refreshBtn.disabled = false;
      });
  }

  function localPause() {
    var video = pickVideo();
    if (!video) return;
    if (!video.paused) {
      state.localWasPlaying = true;
      state.localPaused = true;
      video.pause();
    }
  }

  function localResume() {
    // 停止投屏后把本机播放还回去：只要之前是我们在播的状态就恢复
    if (!state.localPaused) return;
    state.localPaused = false;
    var video = pickVideo();
    if (video && state.localWasPlaying) {
      video.play().catch(function () {});
    }
    state.localWasPlaying = false;
  }

  function castTo(device) {
    var source = currentSource();
    if (!source) {
      toast('没识别到正在播放的视频地址，先播放几秒再点投屏', true);
      return;
    }
    var canRemux = Boolean(state.health && state.health.capabilities && state.health.capabilities.remux);
    var allowRemux = Boolean(settings.compat && canRemux);
    var serverAllowsDirect = !(state.health && state.health.defaults && state.health.defaults.preferDirect === false);
    var preferDirect = settings.direct !== false && serverAllowsDirect;

    state.busyDeviceId = device.id;
    renderDevices();
    ui.hintEl.textContent = '正在连接「' + device.name + '」…';

    api('/api/cast', {
      method: 'POST',
      timeout: 20000,
      body: {
        deviceId: device.id,
        url: source.url,
        headers: source.headers,
        title: document.title || 'OmniBox',
        // 统一交给服务端决策：能直连就直连，不行才中转/转封装
        mode: 'auto',
        preferDirect: preferDirect,
        allowRemux: allowRemux,
      },
    })
      .then(function (data) {
        state.session = data.session;
        state.busyDeviceId = '';
        if (settings.autoPause) localPause();
        showNowView(state.session);
        startPolling();
        var mode = data.session && data.session.mode;
        if (data.session && data.session.fallback && data.session.fallback.reason) {
          toast(data.session.fallback.reason, true, 5200);
        } else if (mode === 'source') {
          toast('已直连投屏到「' + device.name + '」，电视自己下载');
        } else if (mode === 'remux') {
          toast('已投屏到「' + device.name + '」（兼容转封装）');
        } else {
          toast('已投屏到「' + device.name + '」（服务端中转）');
        }
      })
      .catch(function (err) {
        state.busyDeviceId = '';
        renderDevices();
        ui.hintEl.textContent = '';
        toast(err.message, true);
      });
  }

  function stopCast() {
    api('/api/stop', { method: 'POST', timeout: 8000 })
      .catch(function () {})
      .finally(function () {
        state.session = null;
        stopPolling();
        localResume();
        showListView();
        ui.devicesList.style.display = '';
        ui.emptyEl.style.display = 'none';
        ui.hintEl.textContent = '已停止投屏';
        if (state.open) refreshDevices(false);
      });
  }

  function control(action, value) {
    if (!state.session) return;
    var body = { action: action };
    if (value !== undefined) body.value = value;
    api('/api/control', { method: 'POST', body: body, timeout: 8000 })
      .then(function (data) {
        if (data.session) {
          state.session = data.session;
          showNowView(state.session);
        }
        if (action === 'stop') stopCast();
      })
      .catch(function (err) {
        toast(err.message, true);
      });
  }

  function startPolling() {
    if (state.polling) return;
    state.polling = setInterval(function () {
      // 上一次还没回来就跳过这一轮，慢电视 / 慢网络下不叠请求
      if (!state.open || state.pollingBusy) return;
      state.pollingBusy = true;
      api('/api/session', { timeout: 6000 })
        .then(function (data) {
          if (!data.session) {
            state.session = null;
            stopPolling();
            showListView();
            refreshDevices(false);
            return;
          }
          var previousMode = state.session && state.session.mode;
          state.session = data.session;
          if (state.open) showNowView(state.session);
          // 服务端自动从直连退到中转时，别让用户以为还是直连
          if (
            previousMode === 'source' &&
            state.session.mode !== 'source' &&
            state.session.fallback &&
            state.session.fallback.reason
          ) {
            toast(state.session.fallback.reason, true, 5200);
          }
        })
        .catch(function () {
          /* 网络抖动不打断 */
        })
        .finally(function () {
          state.pollingBusy = false;
        });
    }, 2000);
  }

  function stopPolling() {
    if (state.polling) {
      clearInterval(state.polling);
      state.polling = null;
    }
  }

  // ---------------------------------------------------------------- 挂载

  function mountInto(container) {
    if (!container) return;
    if (ui.host && ui.host.parentElement === container) return;

    if (ui.host && ui.host.parentElement) ui.host.parentElement.removeChild(ui.host);

    var host = document.createElement('div');
    host.className = 'obx-cast-host';
    host.style.cssText = 'position:absolute;top:0;right:0;bottom:0;left:0;z-index:2147483000;pointer-events:none;';
    // 有 Shadow DOM 就隔离样式；没有（极老内核）就退化成普通节点，样式会外泄但不影响功能
    var shadowRoot = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

    ui.host = host;
    ui.shadow = shadowRoot;
    buildUi();

    // 容器必须有定位上下文，ArtPlayer 自带 relative，兜底补一个
    var computed = window.getComputedStyle(container);
    if (computed.position === 'static') container.style.position = 'relative';
    container.appendChild(host);
  }

  function findPlayerContainer() {
    var player = document.querySelector('.art-video-player');
    if (player) return player;
    var video = document.querySelector('video');
    if (video && video.parentElement) return video.parentElement;
    return null;
  }

  function ensureMounted() {
    var container = findPlayerContainer();
    if (!container) return;
    if (ui.host && ui.host.parentElement === container) return;
    mountInto(container);
  }

  function watchDom() {
    var scheduled = false;
    var observer = new MutationObserver(function () {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(function () {
        scheduled = false;
        ensureMounted();
      });
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function init() {
    setupLanBase();
    installProbes();
    document.addEventListener(
      'play',
      function () {
        mediaProbe.playStartedAt = Date.now();
        // 注入得晚（或 hls.js 早就拉过主列表）时，从 performance 里补一次快照
        var perf = fromPerformance();
        if (perf) recordMedia(perf, {});
      },
      true
    );
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        ensureMounted();
        watchDom();
      });
    } else {
      ensureMounted();
      watchDom();
    }

    // 给调试和自动化测试留个口子
    window.omniboxCast = {
      version: BOOT.version || '1.0.0',
      open: openPanel,
      close: closePanel,
      toggle: togglePanel,
      refresh: function () {
        return refreshDevices(true);
      },
      source: currentSource,
      devices: function () {
        return state.devices.slice();
      },
      cast: castTo,
      state: state,
      bridge: bridgeBase,
    };
  }

  init();
})();
