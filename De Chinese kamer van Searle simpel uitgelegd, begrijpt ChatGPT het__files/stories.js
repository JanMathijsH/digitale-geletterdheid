/* ============================================================
   News Stories viewer (Instagram-style) - vanilla JS, no deps.
   Consumes the DOM produced by the PHP partial:
     .mp-stories[data-stories-id][data-stories-src] -> strip container; data-stories-src
       is the endpoint (api/stories.php) with the news of every bubble
       a.mp-story-bubble[data-cat-id][data-cat] -> bubble (also an <a href> fallback:
       the category landing page, or the first article for POPULAR)
   The news are NOT inline in the page: they are downloaded once, on the first
   tap/click on a bubble or in advance when the pointer/finger/focus reaches the
   strip. JSON shape: { "<catId>": {name,key,slug,url,items:[...]} }. If the download
   fails (or fetch is missing) the bubble just navigates to its href.
   Legacy markup still works: script.mp-stories-data[data-for="<id>"] with the same
   JSON inline (pages cached before the endpoint existed).
   Exposes window.MPStories = { open, close }.
   Class names are a hard contract with css/inc-stories.css: do not rename.
   ============================================================ */
(function () {
  'use strict';

  var SLIDE_MS = 5000;      // autoplay duration per news item
  var AD_MS = 8000;         // autoplay duration per ad slide (longer: give AdSense time)
  var SWIPE_X = 40;         // horizontal swipe threshold (px)
  var SWIPE_Y_CLOSE = 60;   // vertical swipe-down to close (px)
  var HOLD_MS = 150;        // pointerdown longer than this = hold/pause, shorter = tap
  var SEEN_KEY = 'mp_stories_seen';
  var LOAD_TIMEOUT_MS = 8000; // max wait for the news download before falling back to the bubble href

  // ---- AdSense config (from PHP: window.MP_STORIES_AD) ----------------------
  var AD = (function () {
    var g = (typeof window !== 'undefined' && window.MP_STORIES_AD) ? window.MP_STORIES_AD : {};
    return {
      client: g.client || '',
      slot: g.slot || '',
      every: (typeof g.every === 'number' && g.every > 0) ? g.every : 3
    };
  })();
  var adEnabled = !!(AD.client && AD.slot);

  // ---- Newsletter config (from PHP: window.MP_STORIES_NL) -------------------
  // A localized signup card shown between one category and the next.
  var NL = (function () {
    var g = (typeof window !== 'undefined' && window.MP_STORIES_NL) ? window.MP_STORIES_NL : {};
    return {
      url: g.url || '',
      lang: g.lang || 'it',
      badge: g.badge || '',
      title: g.title || 'Newsletter',
      desc: g.desc || '',
      placeholder: g.placeholder || 'Email',
      submit: g.submit || 'Subscribe',
      success: g.success || 'Subscribed!',
      already: g.already || 'Already subscribed.',
      error: g.error || 'Error, try again.',
      disclaimer: g.disclaimer || '',
      sitekey: g.sitekey || ''
    };
  })();
  var nlEnabled = !!NL.url;

  // Ordered list of catIds as rendered in the strip (first strip wins). Used to
  // chain to the next category when the current one runs out, wrapping to the
  // first bubble (POPULAR) at the end instead of closing the viewer.
  var catOrder = [];

  // i18n with English fallbacks.
  var I18N = (function () {
    var g = (typeof window !== 'undefined' && window.MP_STORIES_I18N) ? window.MP_STORIES_I18N : {};
    return {
      read: g.read || 'Read article',
      close: g.close || 'Close',
      title: g.title || 'Latest news',
      prev: g.prev || 'Previous',
      next: g.next || 'Next',
      ad: g.ad || 'Advertisement',
      share: g.share || 'Share',
      copied: g.copied || 'Link copied',
      follow: g.follow || 'Follow me on',
      toolBadge: g.toolBadge || 'Tool of the day',
      toolSub: g.toolSub || 'Free, right in your browser',
      toolCta: g.toolCta || 'Try it'
    };
  })();

  // ---- Social profiles (from PHP: window.MP_STORIES_SOCIAL) -----------------
  var SOCIAL = (function () {
    var a = (typeof window !== 'undefined' && window.MP_STORIES_SOCIAL) ? window.MP_STORIES_SOCIAL : [];
    return (Object.prototype.toString.call(a) === '[object Array]') ? a : [];
  })();
  // Inline brand SVGs (CSP-safe, no external assets).
  var SOCIAL_SVG = {
    x: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18.244 2H21.5l-7.5 8.57L22.5 22h-6.9l-5.4-7.06L3.9 22H.64l8.02-9.17L1.5 2h7.07l4.88 6.45L18.244 2Zm-1.21 18h1.81L7.05 3.9H5.11L17.034 20Z"/></svg>',
    linkedin: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.34V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.07 2.07 0 1 1 0-4.14 2.07 2.07 0 0 1 0 4.14ZM7.12 20.45H3.55V9h3.57v11.45ZM22.23 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.46c.98 0 1.77-.77 1.77-1.73V1.73C24 .77 23.21 0 22.23 0Z"/></svg>'
  };

  // ---- Tool-of-the-day pool (from PHP: window.MP_STORIES_TOOLS) -------------
  var TOOLS = (function () {
    var g = (typeof window !== 'undefined' && window.MP_STORIES_TOOLS) ? window.MP_STORIES_TOOLS : {};
    var items = (g.items && Object.prototype.toString.call(g.items) === '[object Array]') ? g.items : [];
    return { base: g.base || '', items: items };
  })();
  var toolsEnabled = !!(TOOLS.items && TOOLS.items.length);

  var reduceMotion = false;
  try {
    reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) { reduceMotion = false; }

  // ---- Registry of story instances: catId -> { category, bubble } ------------
  // Since the shared viewer is single, we merge all instances into one lookup.
  // A given catId maps to the FIRST bubble/data that declared it (page has at
  // most one strip per data-stories-id, and catIds are unique per strip).
  var registry = {};   // catId -> { data: {name,key,slug,url,items} | null until downloaded, bubble: <a> }

  // ---- Lazy download of the news (api/stories.php) ---------------------------
  // One request for the whole page: the payload holds every category. Shared by
  // the prefetch (pointer/focus/touch on the strip) and by the first tap.
  var dataSrc = '';       // endpoint URL, from data-stories-src of the first strip
  var dataState = 0;      // 0 idle, 1 loading, 2 ready
  var dataWaiters = [];   // callbacks(ok) waiting for the download

  function finishLoad(ok) {
    dataState = ok ? 2 : 0;           // on failure a later tap may retry
    var waiters = dataWaiters;
    dataWaiters = [];
    for (var i = 0; i < waiters.length; i++) {
      try { waiters[i](ok); } catch (e) { /* a waiter must not break the others */ }
    }
  }

  // Merge the downloaded payload into the registry (bubbles are the source of truth
  // for which categories exist; a bubble missing from the payload keeps data = null).
  function applyData(json) {
    if (!json || typeof json !== 'object') { return false; }
    for (var key in registry) {
      if (!registry.hasOwnProperty(key)) { continue; }
      var cat = json[key];
      if (cat && cat.items && cat.items.length) { registry[key].data = cat; }
    }
    return true;
  }

  function loadData(cb) {
    if (dataState === 2) { if (cb) { cb(true); } return; }
    if (cb) { dataWaiters.push(cb); }
    if (dataState === 1) { return; }
    if (!dataSrc || typeof window.fetch !== 'function') { finishLoad(false); return; }
    dataState = 1;
    var ctrl = (typeof window.AbortController === 'function') ? new window.AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, LOAD_TIMEOUT_MS) : null;
    // same-origin: the data is public and identical for everyone, but visitors behind the
    // Anubis gate (cloud ASNs) need its cookie, otherwise they get the challenge page instead
    // of JSON and the bubble falls back to the category landing instead of the viewer
    window.fetch(dataSrc, { credentials: 'same-origin', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) { throw new Error('HTTP ' + r.status); }
        return r.json();
      })
      .then(function (json) {
        if (timer) { clearTimeout(timer); }
        finishLoad(applyData(json));
      })
      .catch(function () {
        if (timer) { clearTimeout(timer); }
        finishLoad(false);
      });
  }

  // Start the download without waiting for a tap (no callback, errors ignored).
  function prefetchData() {
    if (dataState === 0 && dataSrc) { loadData(null); }
  }

  // Open a category, downloading the news first when needed. `bubble` (optional) is
  // the element that was activated: on failure the browser follows its href, which is
  // exactly what happens without JS. Deep links and the public API pass no bubble.
  function openCat(catId, itemIndex, bubble) {
    var key = String(catId);
    var entry = registry[key];
    if (entry && entry.data) { open(key, itemIndex); return; }
    if (!entry) { return; } // unknown category: no-op
    if (bubble) { bubble.setAttribute('aria-busy', 'true'); }
    loadData(function (ok) {
      if (bubble) { bubble.removeAttribute('aria-busy'); }
      var en = registry[key];
      if (ok && en && en.data) {
        if (!state.open) { open(key, itemIndex); }
      } else if (bubble) {
        var href = bubble.getAttribute('href');
        if (href) { window.location.href = href; }
      }
    });
  }

  // ---- localStorage seen-set helpers (guarded for private mode) -------------
  function loadSeen() {
    var set = {};
    try {
      var raw = window.localStorage.getItem(SEEN_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Object.prototype.toString.call(arr) === '[object Array]') {
          for (var i = 0; i < arr.length; i++) { set[String(arr[i])] = true; }
        }
      }
    } catch (e) { /* private mode / disabled: ignore */ }
    return set;
  }
  function saveSeen(set) {
    try {
      var arr = [];
      for (var k in set) { if (set.hasOwnProperty(k)) { arr.push(k); } }
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(arr));
    } catch (e) { /* ignore */ }
  }
  var seenSet = loadSeen();

  function markSeen(catId, bubble) {
    seenSet[String(catId)] = true;
    saveSeen(seenSet);
    if (bubble && bubble.classList) { bubble.classList.add('is-seen'); }
  }

  // ---- Small DOM helper ------------------------------------------------------
  function el(tag, cls, attrs) {
    var node = document.createElement(tag);
    if (cls) { node.className = cls; }
    if (attrs) {
      for (var k in attrs) {
        if (attrs.hasOwnProperty(k) && attrs[k] != null) {
          node.setAttribute(k, attrs[k]);
        }
      }
    }
    return node;
  }

  // ===========================================================================
  //  Shared viewer overlay (built once, appended to <body>)
  // ===========================================================================
  var V = null; // holds references to the viewer nodes

  function buildViewer() {
    if (V) { return V; }

    var viewer = el('div', 'mp-stories-viewer', {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': I18N.title,
      'aria-hidden': 'true'
    });

    var backdrop = el('div', 'mp-sv-backdrop');

    var stage = el('div', 'mp-sv-stage');

    var progress = el('div', 'mp-sv-progress');

    var slide = el('div', 'mp-sv-slide');
    var img = el('img', 'mp-sv-img', { alt: '', decoding: 'async' });
    var meta = el('div', 'mp-sv-meta');
    var cat = el('span', 'mp-sv-cat');
    var title = el('h3', 'mp-sv-title');
    var excerpt = el('p', 'mp-sv-excerpt');
    var date = el('span', 'mp-sv-date');
    var cta = el('a', 'mp-sv-cta', { href: '#', rel: 'bookmark' });
    cta.textContent = I18N.read;

    meta.appendChild(cat);
    meta.appendChild(title);
    meta.appendChild(excerpt);
    meta.appendChild(date);
    meta.appendChild(cta);
    slide.appendChild(img);
    slide.appendChild(meta);

    // Ad slot container (hidden unless the current entry is an ad).
    var adBox = el('div', 'mp-sv-ad', { 'aria-hidden': 'true' });
    var adLabel = el('span', 'mp-sv-ad-label');
    adLabel.textContent = I18N.ad;
    var adFrame = el('div', 'mp-sv-ad-frame');
    adBox.appendChild(adLabel);
    adBox.appendChild(adFrame);
    slide.appendChild(adBox);

    // Newsletter card container (hidden unless the current entry is newsletter).
    var nlBox = el('div', 'mp-sv-nl', { 'aria-hidden': 'true' });
    var nlBadge = el('span', 'mp-sv-nl-badge');
    nlBadge.textContent = NL.badge;
    var nlIcon = el('div', 'mp-sv-nl-icon');
    nlIcon.innerHTML = '&#9993;';
    var nlTitle = el('h3', 'mp-sv-nl-title');
    nlTitle.textContent = NL.title;
    var nlDesc = el('p', 'mp-sv-nl-desc');
    nlDesc.textContent = NL.desc;
    var nlForm = el('form', 'mp-sv-nl-form', { novalidate: 'novalidate' });
    var nlInput = el('input', 'mp-sv-nl-input', {
      type: 'email', placeholder: NL.placeholder, 'aria-label': NL.placeholder,
      autocomplete: 'email', required: 'required'
    });
    var nlBtn = el('button', 'mp-sv-nl-btn', { type: 'submit' });
    nlBtn.textContent = NL.submit;
    var nlHp = el('input', 'mp-sv-nl-hp', { type: 'text', name: '_hp', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    var nlMsg = el('div', 'mp-sv-nl-msg', { role: 'status', 'aria-live': 'polite' });
    nlForm.appendChild(nlInput);
    nlForm.appendChild(nlBtn);
    nlForm.appendChild(nlHp);
    if (NL.sitekey) {
      // Turnstile: il widget viene renderizzato all'apertura del viewer (open)
      nlForm.appendChild(el('div', 'mp-sv-nl-ts', { 'data-pp-ts': '', 'data-sitekey': NL.sitekey }));
    }
    if (NL.disclaimer) {
      // Informativa privacy/termini (HTML dalla chiave lang nl_disclaimer, lato server). Sta dentro
      // il form: sparisce con lui a iscrizione avvenuta (.is-done). Stile inline, il CSS e' a parte.
      var nlNote = el('p', 'mp-sv-nl-note', { style: 'margin:2px 0 0;font-size:11.5px;line-height:1.4;color:#5a5a5a;text-align:center' });
      nlNote.innerHTML = NL.disclaimer;
      var nlNoteLinks = nlNote.getElementsByTagName('a');
      for (var nk = 0; nk < nlNoteLinks.length; nk++) {
        nlNoteLinks[nk].setAttribute('style', 'color:#0077b3;text-decoration:underline');
        nlNoteLinks[nk].setAttribute('rel', 'noopener');
      }
      nlForm.appendChild(nlNote);
    }
    if (NL.badge) { nlBox.appendChild(nlBadge); }
    nlBox.appendChild(nlIcon);
    nlBox.appendChild(nlTitle);
    if (NL.desc) { nlBox.appendChild(nlDesc); }
    nlBox.appendChild(nlForm);
    nlBox.appendChild(nlMsg);
    // "Follow me" row inside the newsletter card.
    var nlSocial = el('div', 'mp-sv-nl-social');
    if (SOCIAL.length) {
      var nlFollow = el('span', 'mp-sv-nl-follow');
      nlFollow.textContent = I18N.follow;
      nlSocial.appendChild(nlFollow);
      var nlLinks = el('div', 'mp-sv-nl-links');
      for (var s = 0; s < SOCIAL.length; s++) {
        var so = SOCIAL[s];
        var a = el('a', 'mp-sv-nl-ico mp-sv-nl-ico-' + so.k, {
          href: so.url, target: '_blank', rel: 'noopener noreferrer',
          'aria-label': so.k
        });
        a.innerHTML = SOCIAL_SVG[so.k] || '';
        nlLinks.appendChild(a);
      }
      nlSocial.appendChild(nlLinks);
      nlBox.appendChild(nlSocial);
    }
    slide.appendChild(nlBox);

    // Tool-of-the-day container (hidden unless the current entry is a tool).
    var toolBox = el('div', 'mp-sv-tool', { 'aria-hidden': 'true' });
    var toolBadge = el('span', 'mp-sv-tool-badge');
    toolBadge.textContent = I18N.toolBadge;
    var toolEmoji = el('div', 'mp-sv-tool-emoji');
    var toolName = el('h3', 'mp-sv-tool-name');
    var toolSub = el('p', 'mp-sv-tool-sub');
    toolSub.textContent = I18N.toolSub;
    var toolCta = el('a', 'mp-sv-tool-cta', { href: '#', rel: 'noopener' });
    toolCta.textContent = I18N.toolCta;
    toolBox.appendChild(toolBadge);
    toolBox.appendChild(toolEmoji);
    toolBox.appendChild(toolName);
    toolBox.appendChild(toolSub);
    toolBox.appendChild(toolCta);
    slide.appendChild(toolBox);

    // Tap/navigation zones (transparent, below close/cta/arrows in z-index).
    var zonePrev = el('button', 'mp-sv-zone-prev', { type: 'button', 'aria-hidden': 'true', tabindex: '-1' });
    var zoneNext = el('button', 'mp-sv-zone-next', { type: 'button', 'aria-hidden': 'true', tabindex: '-1' });

    // Desktop arrows (real buttons, inside the stage so they are not clipped).
    var navPrev = el('button', 'mp-sv-nav-prev', { type: 'button', 'aria-label': I18N.prev });
    navPrev.innerHTML = '&#8249;';
    var navNext = el('button', 'mp-sv-nav-next', { type: 'button', 'aria-label': I18N.next });
    navNext.innerHTML = '&#8250;';

    var close = el('button', 'mp-sv-close', { type: 'button', 'aria-label': I18N.close });
    close.innerHTML = '&times;';

    // Share button (news slides only) + copy toast.
    var share = el('button', 'mp-sv-share', { type: 'button', 'aria-label': I18N.share });
    share.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81a3 3 0 1 0-3-3c0 .24.04.47.09.7L8.04 9.81A3 3 0 1 0 6 15a2.99 2.99 0 0 0 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65a2.92 2.92 0 1 0 2.92-2.92Z"/></svg>';

    var toast = el('div', 'mp-sv-toast', { role: 'status', 'aria-live': 'polite' });

    stage.appendChild(progress);
    stage.appendChild(slide);
    stage.appendChild(zonePrev);
    stage.appendChild(zoneNext);
    stage.appendChild(navPrev);
    stage.appendChild(navNext);
    stage.appendChild(close);
    stage.appendChild(share);
    stage.appendChild(toast);

    viewer.appendChild(backdrop);
    viewer.appendChild(stage);
    document.body.appendChild(viewer);

    V = {
      viewer: viewer, backdrop: backdrop, stage: stage, progress: progress,
      slide: slide, img: img, cat: cat, title: title, excerpt: excerpt,
      date: date, cta: cta, adBox: adBox, adFrame: adFrame,
      nlBox: nlBox, nlForm: nlForm, nlInput: nlInput, nlBtn: nlBtn,
      nlHp: nlHp, nlMsg: nlMsg, nlSocial: nlSocial,
      toolBox: toolBox, toolEmoji: toolEmoji, toolName: toolName, toolCta: toolCta,
      share: share, toast: toast,
      zonePrev: zonePrev, zoneNext: zoneNext,
      navPrev: navPrev, navNext: navNext, close: close
    };

    wireViewer();
    return V;
  }

  // ===========================================================================
  //  Runtime state
  // ===========================================================================
  var state = {
    open: false,
    catId: null,
    data: null,        // current category { name,key,slug,url,items }
    seq: [],           // playback sequence: news entries + injected ad entries
    index: 0,          // current sequence index
    bubble: null,      // bubble that opened the viewer (focus return target)
    timer: null,       // autoplay setTimeout id
    started: 0,        // timestamp autoplay segment started
    remaining: SLIDE_MS, // ms left for current item (for pause/resume)
    paused: false
  };

  function clearTimer() {
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
  }

  // Current fill element (bar for the active index).
  function currentFill() {
    var bars = V.progress.children;
    if (state.index >= 0 && state.index < bars.length) {
      return bars[state.index].firstChild; // .mp-sv-bar-fill
    }
    return null;
  }

  // Build one bar per sequence entry (news + ads); fill depends on position.
  function renderBars() {
    V.progress.innerHTML = '';
    var items = state.seq || [];
    for (var i = 0; i < items.length; i++) {
      var bar = el('div', 'mp-sv-bar');
      var fill = el('span', 'mp-sv-bar-fill');
      // Items before current = full; current + after = start empty (current animates).
      fill.style.width = (i < state.index) ? '100%' : '0%';
      bar.appendChild(fill);
      V.progress.appendChild(bar);
    }
  }

  // Build the playback sequence for a category: real news, with an ad entry
  // injected after every AD.every news (never as the trailing slide, so a
  // category never ends on an ad right before chaining to the next one).
  function buildSeq(items, inter) {
    var out = [];
    var news = 0;
    for (var i = 0; i < items.length; i++) {
      out.push({ ad: false, item: items[i] });
      news++;
      if (adEnabled && (news % AD.every === 0) && i < items.length - 1) {
        out.push({ ad: true });
      }
    }
    // Interstitial at the very end = shown between this category and the next.
    // Alternates newsletter <-> tool-of-the-day per category (inter), so it is
    // never the same promo twice in a row. Only when there is a "next".
    if (catOrder.length > 1) {
      if (inter === 'tool' && toolsEnabled) { out.push({ tool: true }); }
      else if (nlEnabled) { out.push({ nl: true }); }
      else if (toolsEnabled) { out.push({ tool: true }); }
    }
    return out;
  }

  // Pick a random tool from the pool (random on every render, per request).
  function pickTool() {
    if (!toolsEnabled) { return null; }
    var i = Math.floor(Math.random() * TOOLS.items.length);
    return TOOLS.items[i] || TOOLS.items[0];
  }

  function renderTool() {
    V.slide.classList.remove('is-ad', 'is-nl');
    V.nlBox.setAttribute('aria-hidden', 'true');
    V.adBox.setAttribute('aria-hidden', 'true');
    V.adFrame.innerHTML = '';
    if (V.share) { V.share.style.display = 'none'; }
    V.slide.classList.add('is-tool');
    V.slide.classList.add('is-active');
    V.toolBox.setAttribute('aria-hidden', 'false');
    var t = pickTool();
    if (!t) { V.slide.classList.remove('is-tool'); return; }
    V.toolEmoji.textContent = t.emoji || '🛠️';
    V.toolName.textContent = t.name || '';
    V.toolCta.setAttribute('href', (TOOLS.base || '') + '/tools/' + t.slug);
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
        return;
      }
    } catch (e) { /* fall through */ }
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'absolute';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (e) { /* ignore */ }
  }

  var toastTimer = null;
  function showToast(text) {
    if (!V.toast) { return; }
    V.toast.textContent = text || '';
    V.toast.classList.add('is-show');
    if (toastTimer) { clearTimeout(toastTimer); }
    toastTimer = setTimeout(function () { V.toast.classList.remove('is-show'); }, 1800);
  }

  // Share the current news slide: native share where available, else copy link.
  function shareCurrent() {
    var entry = (state.seq || [])[state.index];
    if (!entry || entry.ad || entry.nl || entry.tool || !entry.item) { return; }
    var item = entry.item;
    var url = item.url || location.href;
    if (navigator.share) {
      navigator.share({ title: item.title || document.title, url: url }).catch(function () {});
    } else {
      copyText(url);
      showToast(I18N.copied);
    }
  }

  // Interactive slides (newsletter form) must not auto-advance or pause/resume.
  function isInteractiveSlide() {
    var e = (state.seq || [])[state.index];
    return !!(e && e.nl);
  }

  function showNlMsg(text, ok) {
    if (!V.nlMsg) { return; }
    V.nlMsg.textContent = text || '';
    V.nlMsg.className = 'mp-sv-nl-msg ' + (ok ? 'is-ok' : 'is-err');
  }

  function submitNewsletter() {
    if (!nlEnabled) { return; }
    var email = (V.nlInput.value || '').trim();
    if (!email || (V.nlInput.validity && !V.nlInput.validity.valid) || email.indexOf('@') < 1) {
      try { V.nlInput.focus(); } catch (e) { /* ignore */ }
      return;
    }
    if (V.nlHp.value) { showNlMsg(NL.success, true); return; } // honeypot: pretend ok

    var restore = V.nlBtn.textContent;
    V.nlBtn.disabled = true;
    V.nlBtn.textContent = '...';

    var fd = new FormData();
    fd.append('email', email);
    fd.append('lang', NL.lang);
    fd.append('_hp', '');
    var tsEl = V.nlForm.querySelector('[data-pp-ts]');
    fd.append('cf-turnstile-response', window.ppTurnstile ? window.ppTurnstile.token(tsEl) : '');
    if (window.ppTurnstile) { window.ppTurnstile.reset(tsEl); }

    fetch(NL.url + '/newsletter-subscribe.php', { method: 'POST', body: fd })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && res.success) {
          showNlMsg(NL.success, true);
          V.nlInput.value = '';
          V.nlBox.classList.add('is-done');
          try { document.cookie = 'nl_subscribed=1; max-age=31536000; path=/; SameSite=Lax'; } catch (e) { /* ignore */ }
          // After subscribing, move on to the next category on its own.
          setTimeout(function () { if (state.open && isInteractiveSlide()) { next(); } }, 1600);
        } else if (res && res.message === 'already_subscribed') {
          showNlMsg(NL.already, false);
        } else {
          showNlMsg(NL.error, false);
        }
        V.nlBtn.disabled = false;
        V.nlBtn.textContent = restore;
      })
      .catch(function () {
        showNlMsg(NL.error, false);
        V.nlBtn.disabled = false;
        V.nlBtn.textContent = restore;
      });
  }

  // Render the newsletter card (interactive, no autoplay).
  function renderNewsletter() {
    V.slide.classList.remove('is-ad');
    V.slide.classList.remove('is-tool');
    V.toolBox.setAttribute('aria-hidden', 'true');
    V.adBox.setAttribute('aria-hidden', 'true');
    V.adFrame.innerHTML = '';
    if (V.share) { V.share.style.display = 'none'; }
    V.slide.classList.add('is-nl');
    V.slide.classList.add('is-active');
    V.nlBox.setAttribute('aria-hidden', 'false');
    V.nlBox.classList.remove('is-done');
    // Turnstile: rendering quando il box è visibile (in apertura lo slide può essere nascosto)
    if (window.ppTurnstile) { window.ppTurnstile.renderAll(); }
    V.nlBtn.disabled = false;
    V.nlBtn.textContent = NL.submit;
    showNlMsg('', true);
    V.nlMsg.className = 'mp-sv-nl-msg';
  }

  // Inject the AdSense loader once (skip if the site already loaded it).
  function ensureAdLoader() {
    if (!adEnabled) { return; }
    if (document.querySelector('script[src*="adsbygoogle.js"]')) { return; }
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(AD.client);
    s.crossOrigin = 'anonymous';
    s.setAttribute('data-mp-adsense', '1');
    (document.head || document.body).appendChild(s);
  }

  // Render an ad slide: fresh <ins> each time (a reused <ins> won't refill),
  // then request a fill. AdSense sizes itself; if it doesn't fill, autoplay
  // still advances after AD_MS.
  function renderAd() {
    // Make the slide visible BEFORE push(): AdSense reads the <ins> width at
    // push time, and a display:none slide reports width 0 ("availableWidth=0"),
    // which permanently fails the fill. is-active must be set first.
    V.slide.classList.remove('is-nl');
    V.slide.classList.remove('is-tool');
    V.nlBox.setAttribute('aria-hidden', 'true');
    V.toolBox.setAttribute('aria-hidden', 'true');
    if (V.share) { V.share.style.display = 'none'; }
    V.slide.classList.add('is-ad');
    V.slide.classList.add('is-active');
    V.adBox.setAttribute('aria-hidden', 'false');
    V.adFrame.innerHTML = '';
    if (!adEnabled) { return; }
    ensureAdLoader();
    var ins = document.createElement('ins');
    // La classe 'adsbygoogle' arriva solo prima del push, qui sotto: push({})
    // serve il primo <ins class="adsbygoogle"> non ancora riempito in ordine di
    // DOM, quindi un elemento marcato in anticipo puo' incassare la richiesta di
    // un altro slot della pagina.
    ins.className = 'pp-stories-ad-ins';
    ins.style.display = 'block';
    ins.style.width = '100%';
    ins.setAttribute('data-ad-client', AD.client);
    ins.setAttribute('data-ad-slot', AD.slot);
    // 'vertical' e non 'auto': la slide e' un 9:16 e con 'auto' AdSense sceglie
    // sulla larghezza, restituendo quasi sempre un rettangolo che lascia nera
    // buona parte della slide. L'unita' pp_stories_slide e' verticale in
    // AdSense, ma per le display adattabili decide questo attributo.
    ins.setAttribute('data-ad-format', 'vertical');
    ins.setAttribute('data-full-width-responsive', 'true');
    V.adFrame.appendChild(ins);
    // Defer the push one frame so layout settles and the <ins> has real width.
    requestAnimationFrame(function () {
      if (!state.open) { return; }
      // Marcatura e push insieme: un elemento marcato ma mai preso in carico
      // resterebbe candidato per sempre e ruberebbe la richiesta di un altro slot.
      try {
        ins.className += ' adsbygoogle';
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch (e) {
        ins.className = ins.className.replace(' adsbygoogle', '');
      }
      watchAdFill(ins);
    });
  }

  // Senza questo controllo la slide restava nera per tutti gli AD_MS anche
  // quando AdSense non aveva nulla da servire: il lettore guardava otto secondi
  // di schermo vuoto con la sola scritta "annuncio". Qui si osserva l'esito del
  // riempimento e, se non arriva, si passa avanti subito.
  // Il push e' asincrono e data-ad-status compare solo dopo la risposta, quindi
  // serve un controllo a intervalli: non esiste un evento a cui agganciarsi.
  function watchAdFill(ins) {
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      // Il lettore ha chiuso o si e' gia' spostato: niente da fare.
      if (!state.open || !ins.isConnected) { clearInterval(timer); return; }

      var status = ins.getAttribute('data-ad-status');
      if (status === 'filled' || ins.querySelector('iframe')) {
        clearInterval(timer);
        return; // annuncio presente: la slide resta il suo tempo pieno
      }
      // 'unfilled' e' la risposta esplicita di AdSense quando non ha inventory.
      // Il tetto di tentativi copre il caso in cui la risposta non arrivi affatto:
      // 2,4s di attesa contro gli 8s di una slide, cosi' lo stacco resta breve.
      if (status === 'unfilled' || tries >= 8) {
        clearInterval(timer);
        next();
      }
    }, 300);
  }

  // Render the slide content for a given index (no autoplay side effects).
  function renderSlide() {
    var entry = (state.seq || [])[state.index];
    if (!entry) { return; }

    if (entry.nl) { renderNewsletter(); return; }
    if (entry.tool) { renderTool(); return; }
    if (entry.ad) { renderAd(); return; }

    var item = entry.item;
    if (!item) { return; }

    V.slide.classList.remove('is-ad');
    V.slide.classList.remove('is-nl');
    V.slide.classList.remove('is-tool');
    V.nlBox.setAttribute('aria-hidden', 'true');
    V.toolBox.setAttribute('aria-hidden', 'true');
    V.adBox.setAttribute('aria-hidden', 'true');
    V.adFrame.innerHTML = '';
    if (V.share) { V.share.style.display = 'flex'; }   // share only on news slides

    V.img.src = item.image || '';
    V.img.alt = item.title || '';
    V.cat.textContent = state.data.name || '';
    V.cat.setAttribute('data-cat', state.data.key || '');
    V.title.textContent = item.title || '';
    V.excerpt.textContent = item.excerpt || '';
    V.date.textContent = item.date || '';
    V.cta.setAttribute('href', item.url || '#');
    V.cta.textContent = I18N.read;

    V.slide.classList.add('is-active');
  }

  // Autoplay duration for the current entry (ads linger longer).
  function currentDuration() {
    var entry = (state.seq || [])[state.index];
    return (entry && (entry.ad || entry.tool)) ? AD_MS : SLIDE_MS;
  }

  // Start (or restart) autoplay for the current item.
  function startAutoplay(durationMs) {
    clearTimer();

    if (isInteractiveSlide()) {
      // Newsletter card: hold the slide (no auto-advance, no bar animation).
      var f0 = currentFill();
      if (f0) { f0.style.transition = 'none'; f0.style.width = '0%'; }
      state.paused = false;
      return;
    }

    var fill = currentFill();

    if (reduceMotion) {
      // No auto-advance, no transition. Reflect position: current bar full.
      if (fill) { fill.style.transition = 'none'; fill.style.width = '100%'; }
      state.paused = false;
      return;
    }

    var dur = (typeof durationMs === 'number') ? durationMs : currentDuration();
    state.remaining = dur;
    state.started = Date.now();
    state.paused = false;

    if (fill) {
      // Reset to 0 with no transition, then animate to 100% over `dur`.
      fill.style.transition = 'none';
      fill.style.width = '0%';
      // Force reflow so the reset takes effect before the transition below.
      // eslint-disable-next-line no-unused-expressions
      fill.offsetWidth;
      requestAnimationFrame(function () {
        // Guard: the item may have changed before this frame ran.
        var f = currentFill();
        if (!f || state.paused || !state.open) { return; }
        f.style.transition = 'width ' + dur + 'ms linear';
        f.style.width = '100%';
      });
    }

    state.timer = setTimeout(function () {
      next();
    }, dur);
  }

  function pauseAutoplay() {
    if (reduceMotion || state.paused || !state.open || isInteractiveSlide()) { return; }
    state.paused = true;
    clearTimer();
    // Compute remaining time and freeze the bar at its current computed width.
    var elapsed = Date.now() - state.started;
    state.remaining = Math.max(0, state.remaining - elapsed);
    var fill = currentFill();
    if (fill) {
      var w = getComputedStyle(fill).width; // px value of current fill
      fill.style.transition = 'none';
      fill.style.width = w;
    }
  }

  function resumeAutoplay() {
    if (reduceMotion || !state.paused || !state.open || isInteractiveSlide()) { return; }
    state.paused = false;
    // Resume the fill from its frozen width to 100% over the remaining time.
    var fill = currentFill();
    var dur = state.remaining;
    state.started = Date.now();
    if (fill) {
      // eslint-disable-next-line no-unused-expressions
      fill.offsetWidth;
      requestAnimationFrame(function () {
        var f = currentFill();
        if (!f || state.paused || !state.open) { return; }
        f.style.transition = 'width ' + dur + 'ms linear';
        f.style.width = '100%';
      });
    }
    state.timer = setTimeout(function () { next(); }, dur);
  }

  // ===========================================================================
  //  Navigation
  // ===========================================================================
  // Next category to chain into when the current one ends. Advances in strip
  // order and wraps to the first bubble (POPULAR) at the end, so "next" past
  // the last story restarts from popular instead of closing.
  function nextCategoryId() {
    if (!catOrder.length) { return null; }
    var idx = catOrder.indexOf(state.catId);
    if (idx === -1) { return null; }
    var ni = idx + 1;
    if (ni >= catOrder.length) { ni = 0; } // wrap -> first bubble (popular)
    var cand = catOrder[ni];
    // Skip empties; stop if we loop all the way back to the current one.
    for (var guard = 0; guard < catOrder.length; guard++) {
      if (cand !== state.catId && registry[cand] && registry[cand].data &&
          registry[cand].data.items && registry[cand].data.items.length) {
        return cand;
      }
      ni = (ni + 1) % catOrder.length;
      cand = catOrder[ni];
    }
    return null;
  }

  // Load a category into the (already open) viewer without toggling the overlay.
  function loadCategory(catId, itemIndex) {
    var key = String(catId);
    var entry = registry[key];
    if (!entry || !entry.data || !entry.data.items || !entry.data.items.length) {
      close();
      return;
    }
    state.catId = key;
    state.data = entry.data;
    if (entry.bubble) { state.bubble = entry.bubble; }
    // Alternate the trailing interstitial: even category index -> newsletter,
    // odd -> tool-of-the-day (popular is index 0, so it ends with newsletter).
    var ci = catOrder.indexOf(key);
    var inter = (ci >= 0 && ci % 2 === 1) ? 'tool' : 'nl';
    state.seq = buildSeq(entry.data.items, inter);
    var idx = parseInt(itemIndex, 10);
    state.index = (!isNaN(idx) && idx > 0 && idx < state.seq.length) ? idx : 0;

    markSeen(key, entry.bubble);
    renderBars();
    renderSlide();
    startAutoplay();
  }

  function goTo(i) {
    var seq = state.seq || [];
    if (i < 0) {
      // At/before first: stay on first, restart its timer.
      state.index = 0;
      renderBars();
      renderSlide();
      startAutoplay();
      return;
    }
    if (i >= seq.length) {
      // Past last entry: chain to the next category (wrap to popular), or
      // close only if there is genuinely nothing else to show.
      var nc = nextCategoryId();
      if (nc) { loadCategory(nc, 0); return; }
      close();
      return;
    }
    state.index = i;
    renderBars();
    renderSlide();
    startAutoplay();
  }

  function next() { goTo(state.index + 1); }
  function prev() { goTo(state.index - 1); }

  // ===========================================================================
  //  Focus trap
  // ===========================================================================
  function focusable() {
    // Order matters for the trap cycle. Hidden controls (offsetParent null)
    // are filtered out, so nl inputs only join the cycle on the nl slide.
    return [V.close, V.share, V.nlInput, V.nlBtn, V.toolCta, V.cta, V.navPrev, V.navNext].filter(function (n) {
      return n && !n.disabled && n.offsetParent !== null;
    });
  }

  function trapFocus(e) {
    if (e.key !== 'Tab') { return; }
    var list = focusable();
    if (!list.length) { return; }
    var first = list[0];
    var last = list[list.length - 1];
    var active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || list.indexOf(active) === -1) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (active === last || list.indexOf(active) === -1) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  // ===========================================================================
  //  Zoom guard (iOS). An accidental double tap zoomed the page: the fixed
  //  viewer no longer matched the screen and taps/swipes stopped navigating.
  //  While the viewer is open:
  //   1. the second touchend of a quick double tap is cancelled, which is what
  //      stops Safari's double-tap zoom (touch-action alone did not);
  //   2. the viewport gets maximum-scale=1, honoured by in-app browsers
  //      (WKWebView) and by Safari's focus zoom on inputs; restored on close.
  // ===========================================================================
  var DOUBLE_TAP_MS = 350;
  var ZOOM_LOCKED = 'width=device-width, initial-scale=1, maximum-scale=1';
  var lastTouchEnd = 0;
  var viewportMeta = null;
  var viewportOrig = null;

  function lockZoom() {
    viewportMeta = viewportMeta || document.querySelector('meta[name="viewport"]');
    if (!viewportMeta || viewportOrig !== null) { return; }
    viewportOrig = viewportMeta.getAttribute('content') || '';
    viewportMeta.setAttribute('content', ZOOM_LOCKED);
  }

  function unlockZoom() {
    if (!viewportMeta || viewportOrig === null) { return; }
    viewportMeta.setAttribute('content', viewportOrig);
    viewportOrig = null;
  }

  function onDocTouchEnd(e) {
    if (!state.open) { return; }
    if (e.touches && e.touches.length) { return; } // a finger is still down: pinch, not a tap
    var now = Date.now();
    var isDoubleTap = now - lastTouchEnd < DOUBLE_TAP_MS;
    lastTouchEnd = now;
    if (!isDoubleTap) { return; }
    // Real controls keep their click: typing, links, close/share/submit buttons.
    var t = e.target;
    if (t && t.closest && t.closest('input, textarea, select, label, a[href], button:not(.mp-sv-zone-prev):not(.mp-sv-zone-next)')) {
      return;
    }
    e.preventDefault();
  }

  // ===========================================================================
  //  open / close
  // ===========================================================================
  function open(catId, itemIndex) {
    var key = String(catId);
    var entry = registry[key];
    if (!entry || !entry.data || !entry.data.items || !entry.data.items.length) {
      return; // unknown or empty category: no-op
    }
    buildViewer();
    setTimeout(function () { if (window.ppTurnstile) { window.ppTurnstile.renderAll(); } }, 0);

    state.open = true;
    state.bubble = entry.bubble || null;

    V.viewer.classList.add('is-open');
    V.viewer.setAttribute('aria-hidden', 'false');
    document.documentElement.style.overflow = 'hidden'; // lock background scroll
    lockZoom();

    document.addEventListener('keydown', onKeydown, false);

    // Preload the AdSense library as soon as the viewer opens: renderAd() used to
    // request it only once the ad slide was already on screen, so the first ad slide
    // spent its first seconds downloading the script instead of showing an ad.
    // Only the library is fetched here; the push() still happens when the slide is
    // visible and has a real width, as AdSense requires.
    ensureAdLoader();

    // Load the category (builds sequence, renders, starts autoplay).
    loadCategory(key, itemIndex);

    // Move focus to the close button.
    try { V.close.focus(); } catch (e) { /* ignore */ }
  }

  function close() {
    if (!state.open) { return; }
    clearTimer();
    state.open = false;
    state.paused = false;

    V.viewer.classList.remove('is-open');
    V.viewer.setAttribute('aria-hidden', 'true');
    V.slide.classList.remove('is-active');
    V.slide.classList.remove('is-ad');
    V.slide.classList.remove('is-nl');
    V.slide.classList.remove('is-tool');
    if (V.adFrame) { V.adFrame.innerHTML = ''; }        // stop/detach the ad
    if (V.nlBox) { V.nlBox.setAttribute('aria-hidden', 'true'); V.nlBox.classList.remove('is-done'); }
    if (V.nlMsg) { V.nlMsg.textContent = ''; V.nlMsg.className = 'mp-sv-nl-msg'; }
    if (V.toolBox) { V.toolBox.setAttribute('aria-hidden', 'true'); }
    if (V.toast) { V.toast.classList.remove('is-show'); }
    document.documentElement.style.overflow = '';
    unlockZoom();

    document.removeEventListener('keydown', onKeydown, false);

    // Return focus to the bubble that opened the viewer.
    var b = state.bubble;
    state.bubble = null;
    state.data = null;
    state.seq = [];
    state.catId = null;
    if (b && b.focus) { try { b.focus(); } catch (e) { /* ignore */ } }
  }

  function onKeydown(e) {
    if (!state.open) { return; }
    if (e.key === 'Escape' || e.keyCode === 27) { e.preventDefault(); close(); return; }
    if (e.key === 'ArrowLeft' || e.keyCode === 37) { e.preventDefault(); prev(); return; }
    if (e.key === 'ArrowRight' || e.keyCode === 39) { e.preventDefault(); next(); return; }
    if (e.key === 'Tab' || e.keyCode === 9) { trapFocus(e); return; }
  }

  // ===========================================================================
  //  Viewer event wiring (pointer/tap/hold, swipe, arrows, backdrop)
  // ===========================================================================
  function wireViewer() {
    // Backdrop click closes.
    V.backdrop.addEventListener('click', function () { close(); });

    // Close button.
    V.close.addEventListener('click', function (e) { e.preventDefault(); close(); });

    // Desktop arrows.
    V.navPrev.addEventListener('click', function (e) { e.preventDefault(); prev(); });
    V.navNext.addEventListener('click', function (e) { e.preventDefault(); next(); });

    // Tap zones (click fallback when pointer events unavailable / keyboard).
    // A tap also fires the pointerup/touchend handled below, then a synthetic
    // click on the same zone: without this guard every tap advanced TWO slides,
    // and releasing a hold-to-pause advanced one.
    var lastTapHandled = 0;
    function tapJustHandled() { return Date.now() - lastTapHandled < 700; }
    V.zonePrev.addEventListener('click', function (e) { e.preventDefault(); if (!tapJustHandled()) { prev(); } });
    V.zoneNext.addEventListener('click', function (e) { e.preventDefault(); if (!tapJustHandled()) { next(); } });

    // Double-tap zoom guard for the whole document while the viewer is open.
    document.addEventListener('touchend', onDocTouchEnd, { passive: false, capture: true });

    // CTA is a normal <a href>: let it navigate. Just stop the tap from being
    // swallowed by the zone/hold logic below.
    V.cta.addEventListener('click', function (e) { e.stopPropagation(); });
    V.cta.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

    // Newsletter card: submit the form on click/Enter. Only the FORM isolates
    // its taps from the swipe/tap-nav (so the input focuses and the button
    // submits); taps on the rest of the card and swipes still advance, so a
    // user can always skip without subscribing.
    V.nlForm.addEventListener('submit', function (e) { e.preventDefault(); submitNewsletter(); });
    ['pointerdown', 'pointerup', 'click', 'touchstart', 'touchend', 'mousedown'].forEach(function (ev) {
      V.nlForm.addEventListener(ev, function (e) { e.stopPropagation(); }, false);
    });
    // While typing, arrows/space must move the caret, not the story.
    V.nlInput.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === ' ' ||
          e.keyCode === 37 || e.keyCode === 39 || e.keyCode === 32) {
        e.stopPropagation();
      }
    });
    // Social links inside the newsletter card: isolate from tap-nav.
    if (V.nlSocial) {
      ['pointerdown', 'pointerup', 'click', 'touchstart', 'touchend', 'mousedown'].forEach(function (ev) {
        V.nlSocial.addEventListener(ev, function (e) { e.stopPropagation(); }, false);
      });
    }

    // Share button (news slides): native share / copy link.
    V.share.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); shareCurrent(); });
    V.share.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

    // Tool-of-the-day CTA is a normal link: let it navigate, block tap-nav.
    V.toolCta.addEventListener('click', function (e) { e.stopPropagation(); });
    V.toolCta.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

    // ---- Hold-to-pause + tap-to-navigate via pointer events ----------------
    var holdTimer = null;
    var didHold = false;
    var startX = 0, startY = 0, startTarget = null, pointerActive = false;

    function onPointerDown(e) {
      // Ignore interactive controls (close/cta/arrows handle themselves).
      if (e.target === V.close || e.target === V.cta ||
          e.target === V.navPrev || e.target === V.navNext ||
          e.target === V.share || e.target === V.toolCta ||
          V.close.contains(e.target) || V.cta.contains(e.target) ||
          V.navPrev.contains(e.target) || V.navNext.contains(e.target) ||
          V.share.contains(e.target) || V.toolCta.contains(e.target)) {
        return;
      }
      pointerActive = true;
      didHold = false;
      startX = e.clientX;
      startY = e.clientY;
      startTarget = e.target;
      if (holdTimer) { clearTimeout(holdTimer); }
      holdTimer = setTimeout(function () {
        didHold = true;
        pauseAutoplay();
      }, HOLD_MS);
    }

    function onPointerUp(e) {
      if (!pointerActive) { return; }
      pointerActive = false;
      lastTapHandled = Date.now();
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }

      var dx = e.clientX - startX;
      var dy = e.clientY - startY;
      var absX = Math.abs(dx);
      var absY = Math.abs(dy);

      // Swipe detection (takes priority over tap/hold). Navigation restarts
      // autoplay for the new item, so no explicit resume is needed here.
      if (absY > SWIPE_Y_CLOSE && absY > absX) {
        if (dy > 0) { close(); return; }        // swipe down closes
      }
      if (absX > SWIPE_X && absX > absY) {
        if (dx < 0) { next(); } else { prev(); }
        return;
      }

      if (didHold) {
        // Was a hold/pause (no significant move): resume playback, no navigation.
        resumeAutoplay();
        return;
      }

      // Short tap that did not move: navigate by the zone it landed in.
      if (startTarget === V.zonePrev) { prev(); return; }
      if (startTarget === V.zoneNext) { next(); return; }
      // Tap elsewhere on the stage (e.g. on meta/image): treat as next.
      if (absX <= SWIPE_X && absY <= SWIPE_X) { next(); }
    }

    function onPointerCancel() {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      if (didHold) { resumeAutoplay(); }
      pointerActive = false;
      didHold = false;
    }

    if (window.PointerEvent) {
      V.stage.addEventListener('pointerdown', onPointerDown, false);
      V.stage.addEventListener('pointerup', onPointerUp, false);
      V.stage.addEventListener('pointercancel', onPointerCancel, false);
    } else {
      // Fallback: touch events for swipe + tap on older browsers.
      var tStartX = 0, tStartY = 0, tTarget = null, tHold = null, tDidHold = false;
      V.stage.addEventListener('touchstart', function (e) {
        var t = e.touches[0];
        tStartX = t.clientX; tStartY = t.clientY; tTarget = e.target; tDidHold = false;
        if (tHold) { clearTimeout(tHold); }
        tHold = setTimeout(function () { tDidHold = true; pauseAutoplay(); }, HOLD_MS);
      }, { passive: true });
      V.stage.addEventListener('touchend', function (e) {
        lastTapHandled = Date.now();
        if (tHold) { clearTimeout(tHold); tHold = null; }
        var t = (e.changedTouches && e.changedTouches[0]) || null;
        if (!t) { if (tDidHold) { resumeAutoplay(); } return; }
        var dx = t.clientX - tStartX, dy = t.clientY - tStartY;
        var ax = Math.abs(dx), ay = Math.abs(dy);
        if (ay > SWIPE_Y_CLOSE && ay > ax) { if (dy > 0) { close(); return; } }
        if (ax > SWIPE_X && ax > ay) {
          if (tDidHold) { resumeAutoplay(); }
          if (dx < 0) { next(); } else { prev(); }
          return;
        }
        if (tDidHold) { resumeAutoplay(); return; }
        if (tTarget === V.zonePrev) { prev(); return; }
        if (tTarget === V.zoneNext) { next(); return; }
        if (ax <= SWIPE_X && ay <= SWIPE_X) { next(); }
      }, false);
      V.stage.addEventListener('touchcancel', function () {
        if (tHold) { clearTimeout(tHold); tHold = null; }
        if (tDidHold) { resumeAutoplay(); }
        tDidHold = false;
      }, false);
    }
  }

  // ===========================================================================
  //  Compact strip (article page): Instagram-web style prev/next arrows.
  //  Each arrow shows only while bubbles are hidden on its side; CSS keeps
  //  them off on touch screens, where the strip is swiped.
  // ===========================================================================
  var ARROW_SVG = {
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  function initArrows(strip) {
    var wrap = strip.parentNode;
    if (!wrap || !wrap.classList || !wrap.classList.contains('mp-stories-wrap--compact')) { return; }

    // Mouse-only helpers: keyboard users tab through the bubbles (the browser
    // scrolls the focused one into view), so the arrows stay out of focus order.
    function arrow(dir) {
      var btn = el('button', 'mp-stories-arrow mp-stories-arrow--' + dir, {
        type: 'button',
        tabindex: '-1',
        'aria-hidden': 'true'
      });
      btn.innerHTML = ARROW_SVG[dir];
      btn.addEventListener('click', function () {
        var dx = (dir === 'prev' ? -1 : 1) * Math.max(120, Math.round(strip.clientWidth * 0.8));
        if (typeof strip.scrollBy === 'function') {
          strip.scrollBy({ left: dx, behavior: reduceMotion ? 'auto' : 'smooth' });
        } else {
          strip.scrollLeft += dx;
        }
      }, false);
      wrap.appendChild(btn);
      return btn;
    }
    var prev = arrow('prev');
    var next = arrow('next');

    var pending = false;
    function update() {
      pending = false;
      var max = strip.scrollWidth - strip.clientWidth;
      prev.hidden = strip.scrollLeft <= 1;
      next.hidden = strip.scrollLeft >= max - 1;
    }
    // setTimeout, not requestAnimationFrame: rAF never fires in a background tab.
    function schedule() {
      if (pending) { return; }
      pending = true;
      setTimeout(update, 80);
    }
    strip.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, false);
    window.addEventListener('load', update, false);
    update();
  }

  // ===========================================================================
  //  Init: register the bubbles of each strip, wire click + prefetch, re-apply
  //  seen state. The news are downloaded lazily (see loadData); a legacy inline
  //  JSON blob, if the page still has one, is used directly.
  // ===========================================================================
  function initInstance(strip) {
    var id = strip.getAttribute('data-stories-id');
    if (!id) { return; }

    // Legacy markup: data inline in the page (no download needed).
    var data = null;
    var blob = document.querySelector('.mp-stories-data[data-for="' + id + '"]');
    if (blob) {
      try {
        data = JSON.parse(blob.textContent || blob.innerHTML || '{}');
      } catch (e) { data = null; }
      if (!data || typeof data !== 'object') { data = null; }
    }

    var src = strip.getAttribute('data-stories-src') || '';
    var lazy = !data;
    if (lazy && !src) { return; } // nothing to read the news from: bubbles stay plain links

    var bubbles = strip.querySelectorAll('.mp-story-bubble[data-cat-id]');
    if (!bubbles.length) { return; }

    if (lazy && !dataSrc) { dataSrc = src; }

    // Capture strip order once (first strip on the page wins), for chaining.
    // Lazy: every server-rendered bubble has news by construction.
    if (!catOrder.length) {
      for (var o = 0; o < bubbles.length; o++) {
        var ok = bubbles[o].getAttribute('data-cat-id');
        var oc = (ok && data) ? data[String(ok)] : null;
        if (ok && (lazy || (oc && oc.items && oc.items.length))) { catOrder.push(String(ok)); }
      }
    }

    for (var i = 0; i < bubbles.length; i++) {
      (function (bubble) {
        var catId = bubble.getAttribute('data-cat-id');
        if (!catId) { return; }
        var key = String(catId);
        var cat = lazy ? null : data[key];
        if (!lazy && (!cat || !cat.items || !cat.items.length)) { return; }

        // Register once (first strip that declares this catId wins).
        if (!registry[key]) {
          registry[key] = { data: cat, bubble: bubble };
        }

        // Re-apply persisted "seen" state.
        if (seenSet[key] && bubble.classList) { bubble.classList.add('is-seen'); }

        // Bubble is an <a href> no-JS fallback: intercept click/Enter. If the news
        // cannot be downloaded, openCat() sends the browser to the href.
        bubble.addEventListener('click', function (e) {
          e.preventDefault();
          openCat(key, 0, bubble);
        });
        bubble.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.keyCode === 13 ||
              e.key === ' ' || e.keyCode === 32) {
            e.preventDefault();
            openCat(key, 0, bubble);
          }
        });
      })(bubbles[i]);
    }

    // Prefetch on intent (mouse over the strip, keyboard focus, finger down): by the
    // time the tap lands the news are usually already there. Once per strip.
    if (lazy) {
      var armed = true;
      var onIntent = function () {
        if (!armed) { return; }
        armed = false;
        strip.removeEventListener('pointerenter', onIntent, false);
        strip.removeEventListener('focusin', onIntent, false);
        strip.removeEventListener('touchstart', onIntent, false);
        prefetchData();
      };
      strip.addEventListener('pointerenter', onIntent, false);
      strip.addEventListener('focusin', onIntent, false);
      strip.addEventListener('touchstart', onIntent, { passive: true });
    }
  }

  function init() {
    var strips = document.querySelectorAll('.mp-stories[data-stories-id]');
    if (!strips.length) { return; } // no strips: do nothing, no throw
    for (var i = 0; i < strips.length; i++) {
      initInstance(strips[i]);
      initArrows(strips[i]);
    }
    // Deep-link: ?story=<catId>&i=<index> auto-opens the viewer on that slide
    // (downloading the news first; on failure nothing happens, no redirect).
    try {
      var q = new URLSearchParams(location.search);
      var sc = q.get('story');
      if (sc && registry[sc]) {
        openCat(sc, parseInt(q.get('i'), 10) || 0, null);
      }
    } catch (e) { /* ignore */ }
  }

  // Public API for reuse / deep-linking.
  window.MPStories = { open: function (catId, itemIndex) { openCat(catId, itemIndex, null); }, close: close };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, false);
  } else {
    init();
  }
})();
