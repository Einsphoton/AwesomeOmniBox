/**
 * 电视遥控器指针（Android TV 专用，由 App 注入）。
 *
 * 为什么不用 WebView 自带的焦点导航：OmniBox 的页面和投屏面板大量使用 div / Shadow DOM，
 * 原生方向键只会滚动页面，根本够不到「投屏」按钮。这里用方向键移动一个虚拟指针，
 * OK 键在指针位置派发鼠标事件，任何网页都能点，不依赖页面的可聚焦性。
 */
(function () {
  'use strict';
  if (window.__obxTvNavLoaded) return;
  window.__obxTvNavLoaded = true;

  var STEP = 26;
  var IDLE_MS = 6000;
  var x = 0;
  var y = 0;
  var idleTimer = null;

  var style = document.createElement('style');
  style.textContent =
    '#obx-tv-cursor{position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;' +
    'z-index:2147483647;pointer-events:none;border:2px solid rgba(255,255,255,.95);border-radius:50%;' +
    'box-shadow:0 0 0 2px rgba(0,0,0,.55),0 0 18px rgba(82,199,255,.55);opacity:0;' +
    'transition:opacity .16s ease;will-change:transform}' +
    '#obx-tv-cursor.is-on{opacity:1}' +
    '#obx-tv-cursor .dot{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;' +
    'border-radius:50%;background:#52c7ff;box-shadow:0 0 10px #52c7ff}' +
    'body[data-obx-tv="1"] *:focus{outline:3px solid #52c7ff !important;outline-offset:2px !important}' +
    'body[data-obx-tv="1"] input:focus,body[data-obx-tv="1"] textarea:focus{outline-offset:1px !important}';
  (document.head || document.documentElement).appendChild(style);

  var cursor = document.createElement('div');
  cursor.id = 'obx-tv-cursor';
  cursor.innerHTML = '<span class="dot"></span>';

  function ensure() {
    if (cursor.parentNode) return;
    (document.body || document.documentElement).appendChild(cursor);
    x = Math.round(window.innerWidth * 0.5);
    y = Math.round(window.innerHeight * 0.5);
    render();
    document.documentElement.setAttribute('data-obx-tv', '1');
    document.body.setAttribute('data-obx-tv', '1');
  }

  function render() {
    cursor.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
  }

  function show() {
    ensure();
    cursor.classList.add('is-on');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      cursor.classList.remove('is-on');
    }, IDLE_MS);
  }

  function deepElement(px, py) {
    var node = document.elementFromPoint(px, py);
    var guard = 0;
    while (node && node.shadowRoot && guard < 6) {
      var inner = node.shadowRoot.elementFromPoint(px, py);
      if (!inner || inner === node) break;
      node = inner;
      guard += 1;
    }
    return node;
  }

  function hover() {
    var node = deepElement(x, y);
    if (!node) return;
    try {
      node.dispatchEvent(new MouseEvent('mousemove', {
        bubbles: true, cancelable: false, composed: true, view: window,
        clientX: x, clientY: y
      }));
    } catch (e) {
      /* 老内核不支持 MouseEvent 构造器，忽略 hover */
    }
  }

  function clickAt() {
    var node = deepElement(x, y);
    if (!node) return;
    var opts = {
      bubbles: true, cancelable: true, composed: true, view: window,
      clientX: x, clientY: y, button: 0, buttons: 1
    };
    try {
      node.dispatchEvent(new MouseEvent('mousedown', opts));
      node.dispatchEvent(new MouseEvent('mouseup', opts));
      node.dispatchEvent(new MouseEvent('click', opts));
    } catch (e) {
      try { node.click(); } catch (e2) {}
    }
    var tag = (node.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      try { node.focus(); } catch (e) {}
      requestKeyboard();
    } else if (node.blur) {
      try { node.blur(); } catch (e) {}
    }
  }

  function requestKeyboard() {
    try {
      if (window.OmniBoxNative && window.OmniBoxNative.openKeyboard) {
        window.OmniBoxNative.openKeyboard();
      }
    } catch (e) {
      /* 没有原生桥接时忽略 */
    }
  }

  function onKey(event) {
    var code = event.keyCode;
    var handled = true;
    if (code === 19 || code === 38) {
      y -= STEP;
    } else if (code === 20 || code === 40) {
      y += STEP;
    } else if (code === 21 || code === 37) {
      x -= STEP;
    } else if (code === 22 || code === 39) {
      x += STEP;
    } else if (code === 13 || code === 23 || code === 66) {
      clickAt();
    } else if (code === 27) {
      // Esc 交给页面自己的投屏面板处理
      return;
    } else {
      handled = false;
    }
    if (!handled) return;

    var margin = 46;
    if (code === 38 || code === 40) {
      if (y < margin) window.scrollBy(0, -70);
      else if (y > window.innerHeight - margin) window.scrollBy(0, 70);
    } else if (code === 37 || code === 39) {
      if (x < margin) window.scrollBy(-70, 0);
      else if (x > window.innerWidth - margin) window.scrollBy(70, 0);
    }

    x = Math.max(4, Math.min(window.innerWidth - 4, x));
    y = Math.max(4, Math.min(window.innerHeight - 4, y));
    render();
    show();
    if (code !== 13 && code !== 23 && code !== 66) hover();

    event.preventDefault();
    event.stopPropagation();
  }

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', function () {
    x = Math.max(4, Math.min(window.innerWidth - 4, x));
    y = Math.max(4, Math.min(window.innerHeight - 4, y));
    render();
  });
  document.addEventListener('DOMContentLoaded', ensure);
  setTimeout(ensure, 300);
})();
