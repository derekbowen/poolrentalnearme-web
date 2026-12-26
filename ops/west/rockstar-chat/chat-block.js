
/* prnm-rockstar-chat v1: Rockstar Texting chat bubble. Source: ops/west/rockstar-chat/.
   Same button and window as Rockstar's embed script, but built here, so no third-party
   JavaScript runs on pages that handle sign-in and payment. Rockstar gets the page path
   only (never the query string, which can hold reset tokens), and only once a visitor
   opens the chat. Kill switch: set ON to false. */
(function () {
  "use strict";
  var ON = true;
  var ORIGIN = "https://rockstartexting.app";
  var SRC = ORIGIN + "/chat/k6xaRqCyR3QVy2v9jQ";
  var BLOCKED = /^\/(l\/new|l\/draft|order|sale|reset-password|recover-password|verify-email|confirm|account|preview|host\/preview|wizard)(\/|$)|\/checkout(\/|$)/;
  if (!ON || window.__prnmRockstar) return;
  if (!/^(www\.)?poolrentalnearme\.com$/.test(location.hostname) || window.top !== window.self) return;
  window.__prnmRockstar = 1;
  var btn, box = null, open = false;

  function show(v) {
    open = v;
    if (v && !box) {
      box = document.createElement("iframe");
      box.id = "prnm-chat-box";
      box.title = "Chat";
      box.allow = "clipboard-write";
      box.referrerPolicy = "origin";
      box.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox");
      box.src = SRC + "?host=" + encodeURIComponent(location.hostname) +
        "&page=" + encodeURIComponent((location.origin + location.pathname).slice(0, 900));
      document.body.appendChild(box);
    }
    if (box) box.style.display = v ? "block" : "none";
    btn.setAttribute("aria-expanded", v ? "true" : "false");
  }
  function sync() {
    var blocked = BLOCKED.test(location.pathname);
    if (blocked && open) show(false);
    btn.style.display = blocked ? "none" : "";
  }
  function build() {
    var st = document.createElement("style");
    /* Bottom-left: the host box (#prnm-cta) and the search map use bottom-right.
       z-index 50 sits above the phone bottom bars (30/40) and below menus and pop-ups (60+). */
    st.textContent =
      "#prnm-chat-btn{position:fixed;left:20px;bottom:20px;z-index:50;display:flex;align-items:center;gap:8px;margin:0;padding:14px 18px;border:0;border-radius:999px;background:#007BAA;color:#fff;font:600 15px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.2);cursor:pointer}" +
      "#prnm-chat-btn svg{width:20px;height:20px;flex:none}" +
      "#prnm-chat-btn:focus-visible{outline:3px solid #ffd54d;outline-offset:2px}" +
      "#prnm-chat-box{position:fixed;left:20px;bottom:80px;z-index:2147483001;width:380px;height:600px;max-height:calc(100vh - 100px);border:0;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);background:#fff;display:none}" +
      "@media(max-width:1023px){#prnm-chat-btn{left:12px;bottom:92px;width:48px;height:48px;padding:0;justify-content:center}#prnm-chat-btn span{display:none}#prnm-chat-box{bottom:150px;max-height:calc(100vh - 170px)}}" +
      "@media(max-width:480px){#prnm-chat-box{left:0;top:0;right:0;bottom:0;width:100%;height:100%;max-height:none;border-radius:0}}" +
      "@media print{#prnm-chat-btn,#prnm-chat-box{display:none!important}}";
    document.head.appendChild(st);
    btn = document.createElement("button");
    btn.id = "prnm-chat-btn";
    btn.type = "button";
    btn.setAttribute("aria-label", "Chat");
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span>Chat</span>';
    btn.addEventListener("click", function () { show(!open); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && open) { show(false); btn.focus(); } });
    window.addEventListener("message", function (e) {
      if (box && e.origin === ORIGIN && e.source === box.contentWindow && e.data && e.data.type === "rst-chat-close") { show(false); btn.focus(); }
    });
    document.body.appendChild(btn);
    sync();
    /* Pages change without a reload, so re-check the path. */
    var last = location.pathname;
    setInterval(function () { if (location.pathname !== last) { last = location.pathname; sync(); } }, 300);
  }
  if (document.readyState === "complete") setTimeout(build, 800);
  else window.addEventListener("load", function () { setTimeout(build, 800); });
})();
