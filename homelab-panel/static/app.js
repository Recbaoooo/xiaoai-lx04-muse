/* Strict ES5 for Chrome 61 WebView on XiaoAI LX04 */
(function () {
  var currentView = "main"; // main | voice | details
  var currentDisplayMode = "desk"; // desk | living | custom
  var currentCustomFull = false;
  var currentCustomHasBg = false;
  var currentCustomTone = "light";
  var currentBottomBarItems = ["ask", "mihome", "preset", "night", "details"];
  var lastCustomLayoutSig = "";
  var lastBarSig = "";
  var currentThemeEff = "";
  var currentThemeMode = "auto";
  var auraMoodPref = "auto"; // auto | aurora | porcelain | nebula | dusk
  var auraSurfPref = "pure"; // pure | veil (default: pure borderless)
  var auraFontPref = "thin"; // thin | geo | mono (default: thin Outfit 200)
  var AURA_STORE_KEY = "lx04_aura_prefs_v1";
  var currentMascotState = "idle";
  var currentMascotName = "Muse";
  var currentMascotIdleUrl = "/media/mascot/idle";
  var currentMascotIdleNightUrl = "/media/mascot/idle_night";
  var currentMascotHasNightIdle = false;
  var currentMascotVideos = { orb: false, working: false, done: false, orb_night: false, working_night: false, done_night: false };
  var currentCity = "";
  var currentVideoSrc = "";
  var ambientTimer = null;
  var pollTimer = null;
  var pollInFlight = false;
  var ambientIntervalMs = 60000;
  var nightBrightness = 0.14;
  var lastAudioSeq = -1;
  var lastStopSeq = -1;
  var lastCmdSeq = -1;
  var voiceReadingLocked = false;
  var voiceUserScrolled = false;
  var voiceTouchScrolling = false;
  var voiceTouchScrollTimer = null;
  var voiceLastReplyText = "";
  var replayInFlight = false;
  var replayStatusTimer = null;
  var lastGlobalTouchEndTs = 0;
  var suppressTapUntilTs = 0;
  var voiceFontSizes = [18, 20, 23];
  var voiceFontLabels = ["字号 小", "字号 A", "字号 大"];
  var voiceFontIdx = 1;

  var ICONS = {
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="#F59E0B" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4.5" fill="#F59E0B" fill-opacity="0.22"></circle><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"></path></svg>',
    partly: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.5" cy="9" r="3.8" stroke="#F59E0B" fill="#F59E0B" fill-opacity="0.22"></circle><path d="M9 18h8.5a3.5 3.5 0 0 0 .5-6.95A4.5 4.5 0 0 0 9.6 10.6 3.5 3.5 0 0 0 9 18z" stroke="#94A3B8" fill="#94A3B8" fill-opacity="0.20"></path></svg>',
    cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="#94A3B8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 18h9.5a4 4 0 0 0 .6-7.95A5 5 0 0 0 8.3 9.2 3.8 3.8 0 0 0 7.5 18z" fill="#94A3B8" fill-opacity="0.18"></path></svg>',
    fog: '<svg viewBox="0 0 24 24" fill="none" stroke="#94A3B8" stroke-width="1.8" stroke-linecap="round"><line x1="4" y1="9" x2="20" y2="9"></line><line x1="6" y1="13" x2="18" y2="13"></line><line x1="4" y1="17" x2="20" y2="17"></line></svg>',
    rain: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 14h9.5a3.5 3.5 0 0 0 .5-6.95A4.5 4.5 0 0 0 8.6 6.6 3.2 3.2 0 0 0 7 14z" stroke="#94A3B8" fill="#94A3B8" fill-opacity="0.16"></path><line x1="8.5" y1="17" x2="7.5" y2="20.5" stroke="#38BDF8"></line><line x1="12.5" y1="17" x2="11.5" y2="20.5" stroke="#38BDF8"></line><line x1="16.5" y1="17" x2="15.5" y2="20.5" stroke="#38BDF8"></line></svg>',
    snow: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 14h9.5a3.5 3.5 0 0 0 .5-6.95A4.5 4.5 0 0 0 8.6 6.6 3.2 3.2 0 0 0 7 14z" stroke="#94A3B8" fill="#94A3B8" fill-opacity="0.16"></path><circle cx="8.5" cy="18" r="1.2" fill="#60A5FA"></circle><circle cx="12.5" cy="20" r="1.2" fill="#60A5FA"></circle><circle cx="16.5" cy="18" r="1.2" fill="#60A5FA"></circle></svg>',
    storm: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 13.5h9.5a3.5 3.5 0 0 0 .5-6.95A4.5 4.5 0 0 0 8.6 6.2 3.2 3.2 0 0 0 7 13.5z" stroke="#94A3B8" fill="#94A3B8" fill-opacity="0.18"></path><polygon points="13,13.5 9.5,18 12.2,18 11,22 15.5,16.5 12.8,16.5" fill="#FBBF24"></polygon></svg>'
  };

  var UI_ICONS = {
    mic: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="11" rx="3"></rect><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0M12 17v4M8.5 21h7"></path></svg>',
    stop: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2.5"></rect></svg>',
    lock: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V7.5a4 4 0 0 1 8 0V11"></path></svg>',
    unlock: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V7.5a4 4 0 0 1 7.6-1.5"></path></svg>',
    sun: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></svg>',
    moon: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5 6.5 6.5 0 0 0 20.5 14.5z"></path></svg>'
  };

  function loadAuraPrefs() {
    try {
      if (!window.localStorage) return;
      var raw = window.localStorage.getItem(AURA_STORE_KEY);
      if (!raw) return;
      var p = JSON.parse(raw);
      if (p.mood === "auto" || p.mood === "aurora" || p.mood === "porcelain" || p.mood === "nebula" || p.mood === "dusk") {
        auraMoodPref = p.mood;
      }
      if (p.surf === "pure" || p.surf === "veil") {
        auraSurfPref = p.surf;
      }
      if (p.font === "thin" || p.font === "geo" || p.font === "mono") {
        auraFontPref = p.font;
      }
    } catch (e) {}
  }

  function saveAuraPrefs() {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(AURA_STORE_KEY, JSON.stringify({
          mood: auraMoodPref,
          surf: auraSurfPref,
          font: auraFontPref
        }));
      }
    } catch (e) {}
  }

  function effectiveMood() {
    if (auraMoodPref === "auto") {
      return (currentThemeEff === "dark") ? "aurora" : "porcelain";
    }
    return auraMoodPref;
  }

  function syncAuraButtons() {
    var i, btns, val;
    btns = document.querySelectorAll("[data-aura-mood]");
    for (i = 0; i < btns.length; i++) {
      val = btns[i].getAttribute("data-aura-mood");
      btns[i].className = "ctrl-btn cc-sm" + (val === auraMoodPref ? " active" : "");
    }
    btns = document.querySelectorAll("[data-aura-surf]");
    for (i = 0; i < btns.length; i++) {
      val = btns[i].getAttribute("data-aura-surf");
      btns[i].className = "ctrl-btn cc-sm" + (val === auraSurfPref ? " active" : "");
    }
    btns = document.querySelectorAll("[data-aura-font]");
    for (i = 0; i < btns.length; i++) {
      val = btns[i].getAttribute("data-aura-font");
      btns[i].className = "ctrl-btn cc-sm" + (val === auraFontPref ? " active" : "");
    }
  }

  function setClockNodes(node, timeStr) {
    if (!node) return;
    var s = String(timeStr || "--:--");
    var parts = s.split(":");
    if (parts.length === 2) {
      node.innerHTML = '<span class="clk-h">' + escapeHtml(parts[0]) + '</span><span class="clk-sep">:</span><span class="clk-m">' + escapeHtml(parts[1]) + '</span>';
    } else {
      setText(node, s);
    }
  }

  function updateTempRangeDot(dotEl, temp, low, high) {
    if (!dotEl) return;
    var t = parseFloat(temp);
    var lo = parseFloat(low);
    var hi = parseFloat(high);
    if (isNaN(t) || isNaN(lo) || isNaN(hi) || hi <= lo) {
      dotEl.style.left = "50%";
      return;
    }
    var pct = ((t - lo) / (hi - lo)) * 100;
    if (pct < 6) pct = 6;
    if (pct > 94) pct = 94;
    dotEl.style.left = pct.toFixed(1) + "%";
  }

  function setBargeButton(iconKey, labelText) {
    var icEl = el("btn-voice-barge-ic");
    var lblEl = el("btn-voice-barge-lbl");
    if (icEl && UI_ICONS[iconKey]) icEl.innerHTML = UI_ICONS[iconKey];
    if (lblEl) setText(lblEl, labelText);
  }

  function setReplayLabel(text) {
    var lblEl = el("btn-voice-replay-lbl");
    if (lblEl) setText(lblEl, text);
  }

  var ALL_VID_IDS = ["main-vid", "living-vid", "custom-vid", "voice-vid"];
  var ALL_IMG_IDS = ["main-img", "living-img", "custom-img", "voice-img"];

  function setVoiceLocked(on) {
    voiceReadingLocked = !!on;
    var lockBtn = el("btn-voice-lock");
    var lockIc = el("btn-voice-lock-ic");
    var lockLbl = el("btn-voice-lock-lbl");
    var hint = el("voice-foot-hint");
    if (lockBtn) {
      if (lockIc) lockIc.innerHTML = voiceReadingLocked ? UI_ICONS.lock : UI_ICONS.unlock;
      setText(lockLbl || lockBtn, voiceReadingLocked ? "已锁定阅读" : "自动返回");
      lockBtn.className = "voice-mini-chip" + (voiceReadingLocked ? " is-active" : "");
    }
    if (hint) {
      setText(hint, voiceReadingLocked ? "已暂停自动返回 · 读完点返回桌面" : "上下滑动阅读自动锁定");
    }
  }

  function updateVoiceScrollFade() {
    var rEl = el("voice-reply");
    var fadeEl = el("voice-scroll-fade");
    if (!rEl || !fadeEl) return;
    var hasMore = (rEl.scrollHeight - rEl.clientHeight - rEl.scrollTop) > 10;
    fadeEl.style.opacity = hasMore ? "1" : "0";
  }

  function setVoiceReplyIfChanged(nextText, allowAutoScroll) {
    var rEl = el("voice-reply");
    if (!rEl) return;
    var s = (nextText === null || nextText === undefined) ? "" : String(nextText);
    if (s === voiceLastReplyText) {
      return;
    }
    var grew = s.length > voiceLastReplyText.length && voiceLastReplyText.length > 0;
    voiceLastReplyText = s;
    setText(rEl, s);
    if (allowAutoScroll && grew && !voiceUserScrolled) {
      rEl.scrollTop = rEl.scrollHeight;
    }
    updateVoiceScrollFade();
  }

  function updateAudioSourceChip(src) {
    var chip = el("voice-audio-chip");
    if (!chip) return;
    var cls = "voice-mini-chip";
    if (src === "realtime") {
      setText(chip, "实时原声");
      cls += " is-active";
    } else if (src === "muse_tts") {
      setText(chip, "Muse 原声");
      cls += " is-active";
    } else if (src === "edge_tts") {
      setText(chip, "语音播报");
      cls += " is-active";
    } else {
      setText(chip, "待机就绪");
    }
    chip.className = cls;
  }

  function el(id) {
    return document.getElementById(id);
  }

  function setText(node, val) {
    if (node) {
      node.textContent = (val === null || val === undefined) ? "" : String(val);
    }
  }

  function xhrJson(method, url, body, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.timeout = 8000;
    if (body) {
      xhr.setRequestHeader("Content-Type", "application/json");
    }
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4) {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            cb(null, JSON.parse(xhr.responseText));
          } catch (e) {
            cb(e, null);
          }
        } else {
          cb(new Error("HTTP " + xhr.status), null);
        }
      }
    };
    xhr.ontimeout = function () {
      cb(new Error("timeout"), null);
    };
    xhr.onerror = function () {
      cb(new Error("network"), null);
    };
    xhr.send(body ? JSON.stringify(body) : null);
  }

  function bindFastTap(node, handler, opts) {
    if (!node || node._lx04TapBound) return;
    node._lx04TapBound = true;
    var cooldownMs = (opts && opts.cooldownMs) ? opts.cooldownMs : 280;
    var pad = (opts && opts.pad !== undefined) ? opts.pad : 14;
    var touchActive = false;
    var touchId = null;
    var startX = 0;
    var startY = 0;
    var canceled = false;
    var lastFireTs = 0;

    function setPressed(on) {
      var cls = node.className || "";
      if (on) {
        if (cls.indexOf("is-pressed") === -1) {
          node.className = cls + " is-pressed";
        }
      } else {
        if (cls.indexOf("is-pressed") !== -1) {
          node.className = cls.replace(/\s*is-pressed/g, "");
        }
      }
    }

    function isInsidePadded(x, y) {
      if (!node.getBoundingClientRect) return true;
      var r = node.getBoundingClientRect();
      return x >= (r.left - pad) && x <= (r.right + pad) && y >= (r.top - pad) && y <= (r.bottom + pad);
    }

    function findTouch(list, id) {
      if (!list) return null;
      var i;
      for (i = 0; i < list.length; i++) {
        if (list[i].identifier === id) return list[i];
      }
      return null;
    }

    function fireNow() {
      var now = Date.now();
      if (now < suppressTapUntilTs) return;
      if ((now - lastFireTs) < cooldownMs) return;
      lastFireTs = now;
      handler.call(node);
    }

    node.addEventListener("touchstart", function (e) {
      if (!e.touches || e.touches.length !== 1) {
        touchActive = false;
        touchId = null;
        canceled = true;
        setPressed(false);
        return;
      }
      if (Date.now() < suppressTapUntilTs) {
        touchActive = false;
        touchId = null;
        canceled = true;
        return;
      }
      var t = e.touches[0];
      touchId = t.identifier;
      startX = t.clientX;
      startY = t.clientY;
      touchActive = true;
      canceled = false;
      setPressed(true);
    }, false);

    node.addEventListener("touchmove", function (e) {
      if (!touchActive) return;
      var t = findTouch(e.touches, touchId);
      if (!t) return;
      var dx = Math.abs(t.clientX - startX);
      var dy = Math.abs(t.clientY - startY);
      if (dx > 48 || dy > 48 || !isInsidePadded(t.clientX, t.clientY)) {
        canceled = true;
        setPressed(false);
      }
    }, false);

    node.addEventListener("touchend", function (e) {
      if (!touchActive) return;
      var t = findTouch(e.changedTouches, touchId);
      if (!t) return;
      touchActive = false;
      touchId = null;
      setPressed(false);
      lastGlobalTouchEndTs = Date.now();
      if (!canceled && isInsidePadded(t.clientX, t.clientY)) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        fireNow();
      }
    }, false);

    node.addEventListener("touchcancel", function () {
      touchActive = false;
      touchId = null;
      canceled = true;
      setPressed(false);
    }, false);

    node.onclick = function (e) {
      var now = Date.now();
      if ((now - lastGlobalTouchEndTs) < 550 || now < suppressTapUntilTs) {
        return;
      }
      if (e && e.stopPropagation) e.stopPropagation();
      fireNow();
    };
  }

  function applyBodyClasses() {
    var extra = "";
    if (currentDisplayMode === "custom") {
      if (currentCustomFull) extra += " custom-full";
      if (currentCustomHasBg) {
        extra += " has-custom-bg bg-tone-" + currentCustomTone;
      }
    }
    var effMood = effectiveMood();
    document.body.className =
      "theme-" + (currentThemeEff || "light") +
      " mood-" + effMood +
      " surf-" + auraSurfPref +
      " font-" + auraFontPref +
      " state-" + (currentMascotState || "idle") +
      " view-" + currentView +
      " mode-" + (currentDisplayMode || "desk") +
      extra;
    syncAuraButtons();
  }

  var BAR_ICONS = {
    ask: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"></rect><path d="M5 10v1a7 7 0 0 0 14 0v-1"></path><line x1="12" y1="18" x2="12" y2="22"></line><line x1="8" y1="22" x2="16" y2="22"></line></svg>',
    mihome: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"></path><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"></path><path d="M9 21v-6h6v6"></path></svg>',
    preset: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect></svg>',
    mode: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="18" x2="12" y2="21"></line></svg>',
    night: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>',
    details: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>',
    voice_live: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path></svg>',
    settings: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.66.08 1.24.51 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>',
    clock: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 15"></polyline></svg>',
    briefing: '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5z"></path><line x1="8" y1="9" x2="16" y2="9"></line><line x1="8" y1="13" x2="16" y2="13"></line><line x1="8" y1="17" x2="12" y2="17"></line></svg>'
  };

  function getBarLabel(id) {
    if (id === "ask") return (currentView === "voice") ? "回主屏" : ("问" + currentMascotName);
    if (id === "mihome") return "米家";
    if (id === "preset") return "换主题";
    if (id === "mode") return (currentDisplayMode === "desk") ? "客厅" : ((currentDisplayMode === "living") ? "自定" : "桌搭");
    if (id === "night") return (currentThemeEff === "dark") ? "日间" : "夜间";
    if (id === "details") return (currentView === "details") ? "返回" : "详情";
    if (id === "voice_live") return "对话";
    if (id === "settings") return "设置";
    if (id === "clock") return "时钟";
    if (id === "briefing") return "晨报";
    return id;
  }

  function handleBarAction(id) {
    if (id === "ask") {
      if (currentView === "voice") {
        setVoiceLocked(false);
        voiceUserScrolled = false;
        if (currentMascotState === "speaking" || currentMascotState === "thinking" || currentMascotState === "listening") {
          xhrJson("POST", "/api/audio/stop", {}, poll);
        }
        setView("main");
      } else {
        setView("voice");
      }
    } else if (id === "mihome") {
      openMiHome();
    } else if (id === "preset") {
      xhrJson("POST", "/api/display", { mode: "next_preset" }, function () { poll(); });
    } else if (id === "mode") {
      xhrJson("POST", "/api/display", { mode: "toggle" }, function () { poll(); });
    } else if (id === "night") {
      xhrJson("POST", "/api/theme", { mode: "toggle" }, function () { poll(); });
    } else if (id === "details") {
      setView(currentView === "details" ? "main" : "details");
    } else if (id === "voice_live") {
      voiceUserScrolled = false;
      setVoiceLocked(false);
      setView("voice");
      setText(el("voice-prompt"), "“手动实时语音对话”");
      setText(el("voice-head-title"), currentMascotName + "正在聆听…");
      setVoiceReplyIfChanged("请说话，我在认真听。", false);
      xhrJson("POST", "/api/voice/trigger", {}, function (err, res) {
        if (err || !res || !res.ok) {
          setText(el("voice-head-title"), currentMascotName + "暂不可用");
          setVoiceReplyIfChanged("语音桥暂未在线，请稍后再试。", false);
          return;
        }
        poll();
      });
    } else if (id === "settings") {
      openSettings();
    } else if (id === "clock") {
      openClock();
    } else if (id === "briefing") {
      voiceUserScrolled = false;
      setVoiceLocked(false);
      setView("voice");
      setText(el("voice-head-title"), "正在加载简报…");
      setText(el("voice-prompt"), "“晨报 / 晚报点播”");
      setVoiceReplyIfChanged("正在读取已缓存简报…", false);
      xhrJson("POST", "/api/briefing/play", { slot: "latest" }, function (err, res) {
        if (err || !res || !res.ok) {
          setText(el("voice-head-title"), "暂无已缓存简报");
          setVoiceReplyIfChanged("还没有收到晨报或晚报推送。\n\n请先让 Muse 调用 lx04.briefing 缓存简报，或在管理后台手动测试写入。", false);
          return;
        }
        poll();
      });
    }
  }

  function renderBottomBar() {
    var bar = el("bottom-bar");
    if (!bar) return;
    var items = (currentDisplayMode === "custom" && currentView === "main" && currentBottomBarItems && currentBottomBarItems.length >= 2)
      ? currentBottomBarItems
      : ["ask", "mihome", "mode", "night", "details"];
    var sig = items.join(",") + "|" + currentView + "|" + currentDisplayMode + "|" + currentThemeEff + "|" + currentMascotName;
    if (sig === lastBarSig) return;
    lastBarSig = sig;
    var html = "";
    var i;
    for (i = 0; i < items.length; i++) {
      var id = items[i];
      var isPrimary = (id === "ask" || id === "voice_live");
      var cls = "btn" + (isPrimary ? " btn-primary" : "");
      html += '<button class="' + cls + '" type="button" data-bar-id="' + id + '">';
      html += (BAR_ICONS[id] || "");
      html += '<span>' + escapeHtml(getBarLabel(id)) + '</span>';
      html += '</button>';
    }
    bar.innerHTML = html;
    var btns = bar.querySelectorAll("[data-bar-id]");
    for (i = 0; i < btns.length; i++) {
      (function (btn) {
        var actId = btn.getAttribute("data-bar-id");
        bindFastTap(btn, function () { handleBarAction(actId); });
      })(btns[i]);
    }
  }

  function setView(view) {
    if (view !== currentView) {
      suppressTapUntilTs = Date.now() + 340;
    }
    currentView = view;
    applyBodyClasses();
    renderBottomBar();
    syncMascotMedia(currentMascotState, false);
  }

  function applyDisplayMode(mode) {
    if (mode !== "living" && mode !== "desk" && mode !== "custom") {
      mode = "desk";
    }
    var changed = (currentDisplayMode !== mode);
    currentDisplayMode = mode;
    var bmDesk = el("btn-mode-desk");
    var bmLiv = el("btn-mode-living");
    var bmCus = el("btn-mode-custom");
    if (bmDesk) bmDesk.className = (mode === "desk") ? "ctrl-btn active" : "ctrl-btn";
    if (bmLiv) bmLiv.className = (mode === "living") ? "ctrl-btn active" : "ctrl-btn";
    if (bmCus) bmCus.className = (mode === "custom") ? "ctrl-btn active" : "ctrl-btn";
    renderBottomBar();
    if (changed) {
      applyBodyClasses();
      syncMascotMedia(currentMascotState, false);
    }
  }

  function applyTheme(mode, effective) {
    currentThemeMode = mode;
    if (currentThemeEff !== effective) {
      currentThemeEff = effective;
      var tLabel = (effective === "dark") ? "日间" : "夜间";
      var lTheme = el("l-btn-theme");
      if (lTheme) {
        lTheme.innerHTML = (effective === "dark") ? UI_ICONS.sun : UI_ICONS.moon;
        lTheme.setAttribute("aria-label", tLabel);
      }
      applyBodyClasses();
      renderBottomBar();
      applyMascotImages(activeIdleUrl(), currentMascotName);
      syncMascotMedia(currentMascotState, false);
      if (window.LX04Bridge && window.LX04Bridge.setBrightness) {
        try {
          window.LX04Bridge.setBrightness(effective === "dark" ? nightBrightness : -1.0);
        } catch (e) {}
      }
    }
    var ids = { auto: "btn-theme-auto", light: "btn-theme-light", dark: "btn-theme-dark" };
    for (var k in ids) {
      if (ids.hasOwnProperty(k)) {
        var b = el(ids[k]);
        if (b) {
          b.className = (k === mode) ? "ctrl-btn active" : "ctrl-btn";
        }
      }
    }
  }

  function getActiveTargets() {
    if (currentView === "voice") {
      return { img: el("voice-img"), vid: el("voice-vid") };
    }
    if (currentDisplayMode === "living" && currentView === "main") {
      return { img: el("living-img"), vid: el("living-vid") };
    }
    if (currentDisplayMode === "custom" && currentView === "main") {
      return { img: el("custom-img"), vid: el("custom-vid") };
    }
    return { img: el("main-img"), vid: el("main-vid") };
  }

  function pauseAllVideosExcept(keepId) {
    for (var i = 0; i < ALL_VID_IDS.length; i++) {
      var id = ALL_VID_IDS[i];
      if (id !== keepId) {
        var v = el(id);
        if (v) {
          try { v.pause(); } catch (e) {}
          v.style.display = "none";
        }
      }
    }
    for (var j = 0; j < ALL_IMG_IDS.length; j++) {
      var im = el(ALL_IMG_IDS[j]);
      if (im) im.style.display = "block";
    }
  }

  function stopAllVideos() {
    pauseAllVideosExcept("");
    currentVideoSrc = "";
  }

  function playVideo(vid, img, src, loopFlag) {
    if (currentVideoSrc === src && vid.style.display === "block" && !vid.paused) {
      return;
    }
    pauseAllVideosExcept(vid.id);
    if (img) {
      img.style.display = "block";
    }
    vid.loop = !!loopFlag;
    if (vid.getAttribute("src") !== src) {
      vid.setAttribute("src", src);
      vid.load();
    } else {
      try { vid.currentTime = 0; } catch (e) {}
    }
    currentVideoSrc = src;
    vid.style.display = "block";
    var p;
    try {
      p = vid.play();
      if (p && p.catch) {
        p.catch(function () {
          if (currentVideoSrc === src) {
            vid.style.display = "none";
            currentVideoSrc = "";
          }
        });
      }
    } catch (e) {
      vid.style.display = "none";
      currentVideoSrc = "";
    }
  }

  function activeIdleUrl() {
    if (currentThemeEff === "dark" && currentMascotHasNightIdle && currentMascotIdleNightUrl) {
      return currentMascotIdleNightUrl;
    }
    return currentMascotIdleUrl;
  }

  function activeVideoSlot(baseSlot) {
    var nightKey = baseSlot + "_night";
    if (currentThemeEff === "dark" && currentMascotVideos && currentMascotVideos[nightKey]) {
      return nightKey;
    }
    return baseSlot;
  }

  function syncMascotMedia(state, ambientOnce) {
    var t = getActiveTargets();
    if (!t.vid || !t.img) {
      stopAllVideos();
      return;
    }
    var orbSlot = activeVideoSlot("orb");
    var workSlot = activeVideoSlot("working");
    var doneSlot = activeVideoSlot("done");
    var hasOrb = !!(currentMascotVideos && currentMascotVideos[orbSlot]);
    var hasWork = !!(currentMascotVideos && currentMascotVideos[workSlot]);
    var hasDone = !!(currentMascotVideos && currentMascotVideos[doneSlot]);
    if ((state === "listening" || state === "speaking") && hasOrb) {
      playVideo(t.vid, t.img, "/media/mascot/video/" + orbSlot, true);
    } else if (state === "thinking" && hasWork) {
      playVideo(t.vid, t.img, "/media/mascot/video/" + workSlot, true);
    } else if (state === "done" && hasDone) {
      playVideo(t.vid, t.img, "/media/mascot/video/" + doneSlot, false);
    } else if (ambientOnce && currentView === "main" && hasOrb) {
      playVideo(t.vid, t.img, "/media/mascot/video/" + orbSlot, false);
    } else {
      stopAllVideos();
    }
  }

  function applyMascotImages(url, name) {
    var i;
    for (i = 0; i < ALL_IMG_IDS.length; i++) {
      var img = el(ALL_IMG_IDS[i]);
      if (img) {
        if (url && img.getAttribute("src") !== url) {
          img.setAttribute("src", url);
        }
        if (name && img.getAttribute("alt") !== name) {
          img.setAttribute("alt", name);
        }
      }
    }
  }

  function attachVideoEnded(id) {
    var v = el(id);
    if (!v) return;
    v.addEventListener("ended", function () {
      if (currentMascotState === "idle") {
        stopAllVideos();
      }
    });
    v.addEventListener("error", function () {
      v.style.display = "none";
      if (currentVideoSrc && v.getAttribute("src") === currentVideoSrc) {
        currentVideoSrc = "";
      }
    });
  }
  for (var vi = 0; vi < ALL_VID_IDS.length; vi++) {
    attachVideoEnded(ALL_VID_IDS[vi]);
  }

  function scheduleAmbient() {
    if (ambientTimer) {
      clearInterval(ambientTimer);
    }
    ambientTimer = setInterval(function () {
      if (currentMascotState === "idle" && currentView === "main") {
        syncMascotMedia("idle", true);
      }
    }, ambientIntervalMs);
  }

  function stateLabel(st, online, shortMode) {
    var nm = currentMascotName || "Muse";
    if (!online) return nm + "离线";
    if (st === "listening") return shortMode ? "聆听中…" : (nm + " · 聆听中");
    if (st === "thinking") return shortMode ? "思考中…" : (nm + " · 思考中");
    if (st === "speaking") return shortMode ? "回答中" : (nm + " · 播报中");
    if (st === "done") return shortMode ? "已完成" : (nm + " · 完成");
    return shortMode ? (nm + "在线") : (nm + "在线 · 待机中");
  }

  function compactDate(dateStr) {
    // "12月26日" -> "12/26"
    var s = String(dateStr || "").replace("月", "/").replace("日", "");
    return s;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function calcGridRect(w, showBar) {
    var COLS = 12;
    var ROWS = 6;
    var PAD_X = 16;
    var PAD_Y = 14;
    var GAP = 10;
    var canvasH = showBar ? 414 : 480;
    var cellW = (800 - 2 * PAD_X - (COLS - 1) * GAP) / COLS;
    var cellH = (canvasH - 2 * PAD_Y - (ROWS - 1) * GAP) / ROWS;
    return {
      left: Math.round(PAD_X + w.x * (cellW + GAP)),
      top: Math.round(PAD_Y + w.y * (cellH + GAP)),
      width: Math.round(w.w * cellW + (w.w - 1) * GAP),
      height: Math.round(w.h * cellH + (w.h - 1) * GAP)
    };
  }

  function clampNum(v, lo, hi) {
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }

  var BG_GRADIENTS = {
    aurora: "linear-gradient(135deg, #0b132b 0%, #1c2541 48%, #0f4c5c 100%)",
    sunset: "linear-gradient(135deg, #2b1055 0%, #753a88 50%, #cc2b5e 100%)",
    ocean: "linear-gradient(135deg, #071952 0%, #0b666a 55%, #1d4ed8 100%)",
    forest: "linear-gradient(135deg, #0b241c 0%, #14532d 55%, #0f766e 100%)",
    lavender: "linear-gradient(135deg, #1e1b4b 0%, #4c1d95 55%, #312e81 100%)",
    warm_paper: "linear-gradient(135deg, #fdf6ec 0%, #f5ebe0 55%, #e8eef7 100%)"
  };

  function resolveBgTone(bg) {
    if (!bg || bg.type === "theme") {
      return (currentThemeEff === "dark") ? "light" : "dark";
    }
    if (bg.text_tone === "light" || bg.text_tone === "dark") {
      return bg.text_tone;
    }
    if (bg.type === "solid") {
      var hex = String(bg.color || "#0F172A").replace("#", "");
      if (hex.length === 6) {
        var rr = parseInt(hex.substr(0, 2), 16);
        var gg = parseInt(hex.substr(2, 2), 16);
        var bb = parseInt(hex.substr(4, 2), 16);
        var lum = (0.299 * rr + 0.587 * gg + 0.114 * bb) / 255;
        return lum > 0.62 ? "dark" : "light";
      }
      return "light";
    }
    if (bg.type === "gradient") {
      return (bg.gradient === "warm_paper") ? "dark" : "light";
    }
    return "light";
  }

  function buildCustomLayout(layout) {
    var root = el("view-custom");
    if (!root || !layout) return;
    var sig = JSON.stringify(layout);
    var showBar = layout.show_bottom_bar !== false;
    var newFull = !showBar;
    if (newFull !== currentCustomFull) {
      currentCustomFull = newFull;
      applyBodyClasses();
    }
    if (sig === lastCustomLayoutSig) {
      applyBodyClasses();
      renderBottomBar();
      return;
    }
    stopAllVideos();
    lastCustomLayoutSig = sig;
    var bg = layout.background || { type: "theme", color: "#0F172A", gradient: "aurora", image: "", dim: 0.25, card_opacity: 0.82, text_tone: "auto" };
    var hasCustomBg = (bg.type && bg.type !== "theme");
    var tone = resolveBgTone(bg);
    currentCustomHasBg = hasCustomBg;
    currentCustomTone = tone;
    if (layout.bottom_bar_items && layout.bottom_bar_items.length >= 2) {
      currentBottomBarItems = layout.bottom_bar_items;
    } else {
      currentBottomBarItems = ["ask", "mihome", "preset", "night", "details"];
    }
    applyBodyClasses();
    renderBottomBar();
    var bgLayer = el("screen-bg-layer");
    var bgDim = el("screen-bg-dim");
    if (bgLayer && bgDim) {
      if (hasCustomBg) {
        if (bg.type === "solid") {
          bgLayer.style.background = bg.color || "#0F172A";
          bgLayer.style.backgroundImage = "none";
        } else if (bg.type === "gradient") {
          bgLayer.style.background = BG_GRADIENTS[bg.gradient] || BG_GRADIENTS.aurora;
        } else if (bg.type === "image" && bg.image) {
          bgLayer.style.background = "#0A0E17";
          bgLayer.style.backgroundImage = "url('" + bg.image + "')";
        } else {
          bgLayer.style.background = BG_GRADIENTS.aurora;
        }
        var dimVal = (typeof bg.dim === "number") ? clampNum(bg.dim, 0, 0.75) : 0.25;
        bgDim.style.background = (dimVal > 0 && bg.type !== "solid") ? ("rgba(0,0,0," + dimVal.toFixed(2) + ")") : "transparent";
      } else {
        bgLayer.style.background = "none";
        bgLayer.style.backgroundImage = "none";
        bgDim.style.background = "transparent";
      }
    }
    if (hasCustomBg) {
      root.className = "custom-area cw-bg-custom cw-tone-" + tone;
    } else {
      root.className = "custom-area";
    }
    var cardAlpha = (typeof bg.card_opacity === "number") ? clampNum(bg.card_opacity, 0.35, 1.0) : 0.82;
    var cardBgStyle = "";
    if (hasCustomBg && auraSurfPref === "veil") {
      if (tone === "light") {
        cardBgStyle = "background:rgba(10,16,28," + Math.min(0.62, cardAlpha * 0.68).toFixed(2) + ");border:0;";
      } else {
        cardBgStyle = "background:rgba(255,255,255," + Math.min(0.72, cardAlpha * 0.72).toFixed(2) + ");border:0;";
      }
    } else if (hasCustomBg && auraSurfPref === "pure") {
      cardBgStyle = "background:transparent;border:0;";
    }

    var widgets = layout.widgets || [];
    var html = "";
    var i;
    for (i = 0; i < widgets.length; i++) {
      var w = widgets[i];
      var r = calcGridRect(w, showBar);
      var fs = (typeof w.font_scale === "number" && w.font_scale > 0) ? w.font_scale : 1.0;
      var stylePos = "left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px;";
      var styleCard = stylePos + cardBgStyle;
      var t = w.type;
      var id = w.id || ("cw_" + i);

      if (t === "clock") {
        var stacked = (r.width < 290 && r.height >= 96);
        var showMeta = (r.width >= 200 || stacked);
        var clockSz = stacked
          ? Math.round(clampNum(Math.min(r.width * 0.30, r.height * 0.42), 28, 112) * fs)
          : Math.round(clampNum(Math.min(r.height * 0.68, r.width * (showMeta ? 0.185 : 0.24)), 30, 128) * fs);
        var weekSz = Math.round(clampNum(clockSz * 0.27, 13, 26));
        var subSz = Math.round(clampNum(clockSz * 0.19, 11, 19));
        var showSub = (r.height >= 64);
        html += '<div class="cw-card cw-card-plain" style="' + stylePos + '">';
        html += '<div class="' + (stacked ? 'cw-clock-stack' : 'cw-clock-wrap') + '">';
        html += '<div class="cw-clock-time" data-cw="clock-time" style="font-size:' + clockSz + 'px">--:--</div>';
        if (showMeta) {
          html += '<div class="cw-clock-meta">';
          html += '<div class="cw-clock-week" data-cw="clock-week" style="font-size:' + weekSz + 'px">星期--</div>';
          if (showSub) {
            html += '<div class="cw-clock-sub" data-cw="clock-sub" style="font-size:' + subSz + 'px">--</div>';
          }
          html += '</div>';
        }
        html += '</div></div>';
      } else if (t === "time_only") {
        var timeSz = Math.round(clampNum(Math.min(r.height * 0.84, r.width * 0.295), 24, 164) * fs);
        html += '<div class="cw-card cw-card-plain" style="' + stylePos + '">';
        html += '<div class="cw-time-only-wrap"><div class="cw-clock-time" data-cw="clock-time" style="font-size:' + timeSz + 'px">--:--</div></div>';
        html += '</div>';
      } else if (t === "date_only") {
        var isSingleDate = (r.height < 86 && r.width >= 300);
        if (isSingleDate) {
          var dLineSz = Math.round(clampNum(Math.min(r.height * 0.44, r.width * 0.052), 13, 26) * fs);
          html += '<div class="cw-card cw-card-plain" style="' + stylePos + '">';
          html += '<div class="cw-date-only-wrap"><div class="cw-date-line" data-cw="date-line" data-cw-w="' + r.width + '" style="font-size:' + dLineSz + 'px">加载日期…</div></div>';
          html += '</div>';
        } else {
          var dMainSz = Math.round(clampNum(Math.min(r.height * 0.30, r.width * 0.095), 15, 32) * fs);
          var dSubSz = Math.round(clampNum(dMainSz * 0.72, 12, 22));
          html += '<div class="cw-card cw-card-plain" style="' + stylePos + '">';
          html += '<div class="cw-date-only-wrap">';
          html += '<div class="cw-date-main" data-cw="date-main" style="font-size:' + dMainSz + 'px">--月--日</div>';
          if (r.height >= 64) {
            html += '<div class="cw-clock-sub" data-cw="clock-sub" style="font-size:' + dSubSz + 'px">--</div>';
          }
          html += '</div></div>';
        }
      } else if (t === "weather") {
        var isWideSingle = (r.height < 92 && r.width >= 360);
        var isCompactSq = (r.width < 240 && r.height >= 92);
        if (isWideSingle) {
          var wiSz = Math.round(clampNum(r.height * 0.62 * fs, 24, Math.min(48, Math.round(r.height * 0.74))));
          var wtSz = Math.round(clampNum(r.height * 0.50 * fs, 20, Math.min(38, Math.round(r.height * 0.60))));
          var wcSz = Math.round(clampNum(wtSz * 0.56, 13, 21));
          var wmSz = Math.round(clampNum(wtSz * 0.46, 12, 17));
          html += '<div class="cw-card" style="' + styleCard + ';padding:6px 14px">';
          html += '<div class="cw-w-wide-row">';
          html += '<div class="cw-w-wide-left">';
          html += '<div class="cw-w-icon" data-cw="w-icon" style="width:' + wiSz + 'px;height:' + wiSz + 'px;margin-right:8px"></div>';
          html += '<div class="cw-w-temp" data-cw="w-temp" style="font-size:' + wtSz + 'px;margin-right:8px">--°</div>';
          html += '<span class="cw-w-cond" data-cw="w-cond" style="font-size:' + wcSz + 'px;margin-right:8px">--</span>';
          html += '<span class="cw-w-hl" data-cw="w-hl" style="font-size:' + wmSz + 'px;margin-right:8px">--/--</span>';
          html += '<span class="cw-w-aqi aqi-good" data-cw="w-aqi" style="font-size:' + Math.max(11, wmSz - 1) + 'px">优</span>';
          html += '</div>';
          if (r.width >= 420) {
            html += '<div class="cw-w-wide-meta" data-cw="w-wide-detail" data-cw-w="' + r.width + '" style="font-size:' + wmSz + 'px">--</div>';
          }
          html += '</div></div>';
        } else if (isCompactSq) {
          var ciSz = Math.round(clampNum(r.height * 0.34 * fs, 28, 48));
          var ctSz = Math.round(clampNum(r.height * 0.28 * fs, 24, 42));
          var cmSz = Math.round(clampNum(13.5 * fs, 12, 17));
          html += '<div class="cw-card" style="' + styleCard + ';padding:8px 10px">';
          html += '<div class="cw-w-compact">';
          html += '<div class="cw-w-compact-top">';
          html += '<div class="cw-w-icon" data-cw="w-icon" style="width:' + ciSz + 'px;height:' + ciSz + 'px;margin-right:6px"></div>';
          html += '<div class="cw-w-temp" data-cw="w-temp" style="font-size:' + ctSz + 'px;margin-right:0">--°</div>';
          html += '</div>';
          html += '<div class="cw-w-compact-bot" style="font-size:' + cmSz + 'px">';
          html += '<span data-cw="w-cond">--</span> · <span data-cw="w-hl">--/--</span>';
          html += '</div></div></div>';
        } else {
          var iconSz = Math.round(clampNum(Math.min(r.height * 0.56, r.width * 0.16), 28, 66) * fs);
          var tempSz = Math.round(clampNum(Math.min(r.height * 0.44, r.width * 0.13), 22, 62) * fs);
          var condSz = Math.round(clampNum(tempSz * 0.42, 13, 24));
          var metaSz = Math.round(clampNum(tempSz * 0.34, 11, 18));
          var showRange = (r.height >= 108 && r.width >= 260);
          var showDetail = (r.height >= 92 && r.width >= 280);
          var showAqi = (r.width >= 240);
          html += '<div class="cw-card" style="' + styleCard + '">';
          html += '<div class="cw-weather-row">';
          html += '<div class="cw-w-icon" data-cw="w-icon" style="width:' + iconSz + 'px;height:' + iconSz + 'px"></div>';
          html += '<div class="cw-w-temp" data-cw="w-temp" style="font-size:' + tempSz + 'px">--°</div>';
          html += '<div class="cw-w-right">';
          html += '<div class="cw-w-top">';
          html += '<span class="cw-w-cond" data-cw="w-cond" style="font-size:' + condSz + 'px">--</span>';
          if (r.width >= 300 && !showRange) {
            html += '<span class="cw-w-hl" data-cw="w-hl" style="font-size:' + metaSz + 'px">--/--</span>';
          }
          if (showAqi) {
            html += '<span class="cw-w-aqi aqi-good" data-cw="w-aqi" style="font-size:' + Math.max(11, metaSz - 1) + 'px">优</span>';
          }
          html += '</div>';
          if (showDetail) {
            html += '<div class="cw-w-detail" data-cw="w-detail" data-cw-w="' + r.width + '" style="font-size:' + metaSz + 'px">加载天气数据…</div>';
          }
          html += '</div></div>';
          if (showRange) {
            html += '<div class="cw-w-range-row"><span class="cw-w-range-val" data-cw="w-low">--°</span><div class="temp-range-track"><div class="temp-range-fill"></div><div class="temp-range-dot" data-cw="w-range-dot" style="left:50%"></div></div><span class="cw-w-range-val" data-cw="w-high">--°</span></div>';
          }
          html += '</div>';
        }
      } else if (t === "mascot") {
        var isHorizMascot = (r.height < 116 && r.width >= 220);
        if (isHorizMascot) {
          var hSz = Math.round(clampNum(r.height - 18, 48, 86));
          html += '<div class="cw-card cw-card-plain" style="' + stylePos + '"><div class="cw-mascot-horiz">';
          html += '<div class="cw-mascot-stage" id="custom-stage" style="width:' + hSz + 'px;height:' + hSz + 'px">';
          html += '<img class="mascot-media mascot-img" id="custom-img" src="' + escapeHtml(currentMascotIdleUrl) + '" alt="' + escapeHtml(currentMascotName) + '">';
          html += '<video class="mascot-media mascot-vid" id="custom-vid" muted="muted" playsinline="playsinline" disableRemotePlayback="disableRemotePlayback" preload="auto"></video>';
          html += '</div>';
          html += '<div class="cw-mascot-horiz-meta"><div class="cw-mascot-horiz-title"><span class="dot dot-green" data-cw="m-dot"></span><span data-cw="m-text">' + escapeHtml(currentMascotName) + '在线</span></div>';
          html += '<div class="cw-mascot-horiz-sub" data-cw="m-remind">喊「你好缪斯 / Hey Muse」</div></div>';
          html += '</div></div>';
        } else {
          var showRemind = (r.height >= 220 && r.width >= 210);
          var reserveH = showRemind ? 72 : ((r.height >= 160) ? 44 : 18);
          var stageSz = Math.round(clampNum(Math.min(r.width - 24, r.height - reserveH), 72, 250));
          var pillSz = Math.round(clampNum(14 * fs, 12, 19));
          var remSz = Math.round(clampNum(12.5 * fs, 11, 16));
          html += '<div class="cw-card cw-card-plain cw-card-mascot" style="' + stylePos + '">';
          html += '<div class="halo-stage" style="width:' + (stageSz + 22) + 'px;height:' + (stageSz + 22) + 'px"><div class="halo-bloom"></div>';
          html += '<div class="cw-mascot-stage" id="custom-stage" style="width:' + stageSz + 'px;height:' + stageSz + 'px">';
          html += '<img class="mascot-media mascot-img" id="custom-img" src="' + escapeHtml(currentMascotIdleUrl) + '" alt="' + escapeHtml(currentMascotName) + '">';
          html += '<video class="mascot-media mascot-vid" id="custom-vid" muted="muted" playsinline="playsinline" disableRemotePlayback="disableRemotePlayback" preload="auto"></video>';
          html += '</div></div>';
          if (r.height >= 160) {
            html += '<div class="cw-mascot-pill" style="font-size:' + pillSz + 'px"><span class="dot dot-green" data-cw="m-dot"></span><span data-cw="m-text">' + escapeHtml(currentMascotName) + '在线</span></div>';
          }
          if (showRemind) {
            html += '<div class="cw-mascot-remind" data-cw="m-remind" style="font-size:' + remSz + 'px">喊「你好缪斯 / Hey Muse」</div>';
          }
          html += '</div>';
        }
      } else if (t === "network") {
        var nTitleSz = Math.round(clampNum(15 * fs, 12, 20));
        var nCoef = (r.width < 220) ? 0.076 : 0.088;
        var nRateSz = Math.round(clampNum(Math.min(r.width * nCoef, r.height * 0.22), 13, 30) * fs);
        var nSubSz = Math.round(clampNum(13 * fs, 11, 16));
        html += '<div class="cw-card" style="' + styleCard + '">';
        html += '<div class="cw-head"><div class="cw-head-left" style="font-size:' + nTitleSz + 'px"><span class="dot dot-green" data-cw="n-dot"></span><span>网络</span></div>';
        html += '<span class="cw-badge" data-cw="n-lat" style="font-size:' + Math.max(11, nTitleSz - 2) + 'px">--ms</span></div>';
        html += '<div class="cw-net-rates" style="font-size:' + nRateSz + 'px">';
        html += '<span class="cw-net-item"><span class="cw-net-arrow">↓</span><span data-cw="n-down">0</span><span class="cw-net-unit" data-cw="n-down-u">K</span></span>';
        html += '<span class="cw-net-item"><span class="cw-net-arrow">↑</span><span data-cw="n-up">0</span><span class="cw-net-unit" data-cw="n-up-u">K</span></span>';
        html += '</div>';
        if (r.height >= 96) {
          html += '<div class="cw-sub" data-cw="n-sub" style="font-size:' + nSubSz + 'px">正在连接软路由…</div>';
        }
        html += '</div>';
      } else if (t === "homelab") {
        var lTitleSz = Math.round(clampNum(15 * fs, 12, 20));
        var lRowSz = Math.round(clampNum(13.5 * fs, 11, 18));
        html += '<div class="cw-card" style="' + styleCard + '">';
        html += '<div class="cw-head"><div class="cw-head-left" style="font-size:' + lTitleSz + 'px"><span class="dot dot-teal"></span><span>Homelab</span></div></div>';
        html += '<div class="cw-bar-item"><div class="cw-bar-row" style="font-size:' + lRowSz + 'px"><span>CPU</span><span data-cw="h-cpu-v">0%</span></div>';
        html += '<div class="cw-bar-track"><div class="cw-bar-fill cw-bar-cpu" data-cw="h-cpu-b" style="width:0%"></div></div></div>';
        html += '<div class="cw-bar-item"><div class="cw-bar-row" style="font-size:' + lRowSz + 'px"><span>内存</span><span data-cw="h-mem-v">0%</span></div>';
        html += '<div class="cw-bar-track"><div class="cw-bar-fill cw-bar-mem" data-cw="h-mem-b" style="width:0%"></div></div></div>';
        html += '</div>';
      } else if (t === "services") {
        var svcCompact = (r.height <= 130);
        var sTitleSz = Math.round(clampNum((svcCompact ? 13 : 15) * fs, 11, 20));
        var sItemSz = Math.round(clampNum((svcCompact ? 12.5 : 14) * fs, 11, 18));
        var svcColsCls = (r.width >= 300) ? "cw-svc-grid cw-svc-cols-3" : "cw-svc-grid";
        if (svcCompact) svcColsCls += " cw-svc-compact";
        var sPad = svcCompact ? ";padding:8px 10px" : "";
        html += '<div class="cw-card" style="' + styleCard + sPad + '">';
        html += '<div class="cw-head" style="margin-bottom:' + (svcCompact ? '4px' : '6px') + '"><div class="cw-head-left" style="font-size:' + sTitleSz + 'px"><span class="dot dot-teal"></span><span>核心服务</span></div></div>';
        html += '<div class="' + svcColsCls + '" data-cw="s-list" style="font-size:' + sItemSz + 'px"></div>';
        html += '</div>';
      } else if (t === "mini_bar") {
        var miniSz = Math.round(clampNum(15 * fs, 12, 20));
        html += '<div class="cw-card" style="' + styleCard + ';padding:6px 12px">';
        html += '<div class="cw-mini-row" style="font-size:' + miniSz + 'px"><span class="dot dot-green" data-cw="mini-dot"></span><span data-cw="mini-text">--ms · ↓0K ↑0K · CPU 0%</span></div>';
        html += '</div>';
      } else if (t === "quick_actions") {
        var qBtns = (w.buttons && w.buttons.length) ? w.buttons : ["ask", "mihome", "preset", "night", "details"];
        var isCol = (r.height > r.width * 1.15);
        var isGrid = (!isCol && r.height >= 120 && qBtns.length >= 4 && r.width < 420);
        var isGrid3 = (isGrid && qBtns.length === 5);
        var qCls = isCol ? "cw-actions-col" : (isGrid ? ("cw-actions-grid" + (isGrid3 ? " cw-actions-grid-3" : "")) : "cw-actions-row");
        var perW = isCol ? r.width : (isGrid ? (r.width / 2) : (r.width / qBtns.length));
        var iconOnly = (!isCol && perW < 64);
        var showIcon = (iconOnly || perW >= 82);
        var actSz = Math.round(clampNum((isCol ? 15 : (perW < 76 ? 12.5 : 14)) * fs, 12, 18));
        html += '<div class="cw-card cw-card-plain cw-card-actions" style="' + stylePos + '">';
        html += '<div class="' + qCls + '" style="font-size:' + actSz + 'px">';
        var qi;
        for (qi = 0; qi < qBtns.length; qi++) {
          var bid = qBtns[qi];
          var isPri = (bid === "ask" || bid === "voice_live");
          var bCls = 'cw-act-btn' + (isPri ? ' cw-act-primary' : '') + (iconOnly ? ' cw-act-icon-only' : '');
          html += '<button class="' + bCls + '" type="button" data-cw-bar-act="' + escapeHtml(bid) + '" aria-label="' + escapeHtml(getBarLabel(bid)) + '">';
          if (showIcon) {
            html += (BAR_ICONS[bid] || "");
          }
          if (!iconOnly) {
            html += '<span data-cw="bar-lbl-' + escapeHtml(bid) + '">' + escapeHtml(getBarLabel(bid)) + '</span>';
          }
          html += '</button>';
        }
        html += '</div></div>';
      } else if (t === "note") {
        var noteSz = Math.round(clampNum(Math.min(r.height * 0.34, r.width * 0.085, 28), 12, 32) * fs);
        var hasText = (w.text && String(w.text).replace(/\s+/g, "").length > 0);
        var txt = escapeHtml(hasText ? w.text : "喊「嘿缪斯 / Hey Muse」");
        var noteAttr = hasText ? "" : ' data-cw="m-remind"';
        html += '<div class="cw-card" id="' + escapeHtml(id) + '" style="' + styleCard + ';padding:6px 10px">';
        html += '<div class="cw-note-text"' + noteAttr + ' style="font-size:' + noteSz + 'px;line-height:1.25">' + txt + '</div>';
        html += '</div>';
      }
    }
    root.innerHTML = html;

    var cVid = el("custom-vid");
    if (cVid) {
      attachVideoEnded("custom-vid");
    }
    var cStage = el("custom-stage");
    if (cStage) {
      bindFastTap(cStage, function () { setView("voice"); });
    }
    var actBtns = root.querySelectorAll("[data-cw-bar-act]");
    for (var bi = 0; bi < actBtns.length; bi++) {
      (function (btn) {
        var actId = btn.getAttribute("data-cw-bar-act");
        bindFastTap(btn, function () { handleBarAction(actId); });
      })(actBtns[bi]);
    }
    if (currentDisplayMode === "custom") {
      syncMascotMedia(currentMascotState, false);
    }
  }

  function setAllCw(key, fn) {
    var root = el("view-custom");
    if (!root) return;
    var nodes = root.querySelectorAll('[data-cw="' + key + '"]');
    for (var i = 0; i < nodes.length; i++) {
      fn(nodes[i]);
    }
  }

  function updateCustomWidgets(d) {
    var w = d.weather || {};
    var n = d.network || {};
    var h = d.homelab || {};
    var m = d.muse || {};
    var iconSvg = ICONS[w.icon] || ICONS.sun;
    var tempStr = (w.temp !== undefined ? w.temp : "--") + "°";
    var hlStr = (w.high || "--") + "°/" + (w.low || "--") + "°";
    var aqiTone = w.aqi_tone || "good";
    var aqiShort = (w.aqi_label || "空气--") + (w.aqi ? (" " + w.aqi) : "");
    var pText = String(w.precip_text || "--").replace("今日", "");
    var subText = (d.lunar ? (d.lunar + " · ") : "") + d.city;
    var latTxt = (n.latency_ms !== null && n.latency_ms !== undefined) ? (n.latency_ms + "ms") : "离线";
    var dUnit = (n.down_unit || "K/s").replace("/s", "");
    var uUnit = (n.up_unit || "K/s").replace("/s", "");
    var netDotCls = "dot " + (n.online ? "dot-green" : "dot-red");
    var mDotCls = "dot " + (m.online ? "dot-green" : "dot-red");
    var lblShort = stateLabel(currentMascotState, m.online, true);
    var svcs = h.services || {};
    var svcHtml = "";
    for (var sName in svcs) {
      if (svcs.hasOwnProperty(sName)) {
        svcHtml += '<div class="cw-svc-item"><span class="dot ' + (svcs[sName] ? "dot-green" : "dot-red") + '"></span><span>' + escapeHtml(sName) + '</span></div>';
      }
    }

    setAllCw("clock-time", function (node) { setClockNodes(node, d.time); });
    setAllCw("clock-week", function (node) { setText(node, d.weekday + " " + compactDate(d.date)); });
    setAllCw("clock-sub", function (node) { setText(node, subText); });
    setAllCw("date-main", function (node) { setText(node, d.date + " " + d.weekday); });
    setAllCw("date-line", function (node) {
      var ww = parseInt(node.getAttribute("data-cw-w") || "0", 10);
      var tail = (ww > 0 && ww < 340) ? (d.lunar || d.city || "") : subText;
      setText(node, d.date + " " + d.weekday + (tail ? (" · " + tail) : ""));
    });

    setAllCw("w-icon", function (node) { node.innerHTML = iconSvg; });
    setAllCw("w-temp", function (node) { setText(node, tempStr); });
    setAllCw("w-cond", function (node) { setText(node, w.condition || "--"); });
    setAllCw("w-hl", function (node) { setText(node, hlStr); });
    setAllCw("w-low", function (node) { setText(node, (w.low !== undefined ? w.low : "--") + "°"); });
    setAllCw("w-high", function (node) { setText(node, (w.high !== undefined ? w.high : "--") + "°"); });
    setAllCw("w-range-dot", function (node) { updateTempRangeDot(node, w.temp, w.low, w.high); });
    setAllCw("w-aqi", function (node) {
      setText(node, aqiShort);
      node.className = "cw-w-aqi aqi-" + aqiTone;
    });
    setAllCw("w-detail", function (node) {
      var ww = parseInt(node.getAttribute("data-cw-w") || "0", 10);
      var prefix = (ww >= 420 && d.city) ? (d.city + " · ") : "";
      setText(node, prefix + pText + " · 湿 " + (w.humidity || "--") + " · " + (w.wind || "--"));
    });
    setAllCw("w-wide-detail", function (node) {
      var ww = parseInt(node.getAttribute("data-cw-w") || "0", 10);
      var parts = [];
      if (ww >= 660 && d.city) {
        parts.push(d.city);
      }
      if (ww >= 540) {
        parts.push(pText);
      }
      parts.push("湿 " + (w.humidity || "--"));
      parts.push(w.wind || "--");
      setText(node, parts.join(" · "));
    });

    setAllCw("n-dot", function (node) { node.className = netDotCls; });
    setAllCw("n-lat", function (node) { setText(node, latTxt); });
    setAllCw("n-down", function (node) { setText(node, n.down_val || "0"); });
    setAllCw("n-down-u", function (node) { setText(node, dUnit); });
    setAllCw("n-up", function (node) { setText(node, n.up_val || "0"); });
    setAllCw("n-up-u", function (node) { setText(node, uUnit); });
    setAllCw("n-sub", function (node) {
      setText(node, n.router_ok ? (n.devices + " 台在线 · 路由正常") : (n.online ? "网络正常" : "网络离线"));
    });

    setAllCw("h-cpu-v", function (node) { setText(node, (h.cpu_pct || 0) + "%"); });
    setAllCw("h-cpu-b", function (node) { node.style.width = Math.min(100, Math.max(2, h.cpu_pct || 0)) + "%"; });
    setAllCw("h-mem-v", function (node) { setText(node, (h.mem_pct || 0) + "%"); });
    setAllCw("h-mem-b", function (node) { node.style.width = Math.min(100, Math.max(2, h.mem_pct || 0)) + "%"; });

    setAllCw("s-list", function (node) { node.innerHTML = svcHtml; });

    setAllCw("mini-dot", function (node) { node.className = netDotCls; });
    setAllCw("mini-text", function (node) {
      setText(node, latTxt + " · ↓" + (n.down_val || "0") + dUnit + " ↑" + (n.up_val || "0") + uUnit + " · CPU " + (h.cpu_pct || 0) + "% · 内存 " + (h.mem_pct || 0) + "%");
    });

    setAllCw("m-dot", function (node) { node.className = mDotCls; });
    setAllCw("m-text", function (node) { setText(node, lblShort); });
    setAllCw("m-remind", function (node) { setText(node, m.reminder || "喊「你好缪斯 / Hey Muse」"); });

    setAllCw("bar-lbl-night", function (node) { setText(node, getBarLabel("night")); });
    setAllCw("bar-lbl-ask", function (node) { setText(node, getBarLabel("ask")); });
    setAllCw("bar-lbl-details", function (node) { setText(node, getBarLabel("details")); });
    setAllCw("bar-lbl-mode", function (node) { setText(node, getBarLabel("mode")); });
  }

  function renderDashboard(d) {
    if (d.config_summary) {
      if (typeof d.config_summary.night_brightness === "number") {
        nightBrightness = d.config_summary.night_brightness;
      }
      var newAmb = (d.config_summary.ambient_interval_sec || 60) * 1000;
      if (newAmb !== ambientIntervalMs && newAmb >= 15000) {
        ambientIntervalMs = newAmb;
        scheduleAmbient();
      }
    }

    // Muse identity & media sync first so labels & images stay current
    var m0 = d.muse || {};
    var nextName = String(m0.name || "Muse");
    if (nextName !== currentMascotName) {
      currentMascotName = nextName;
      document.title = "LX04 · " + currentMascotName;
      if (el("l-btn-voice")) el("l-btn-voice").innerHTML = UI_ICONS.mic + '<span>' + escapeHtml(currentMascotName) + '</span>';
      if (window.LX04Bridge && window.LX04Bridge.syncMascotName) {
        try { window.LX04Bridge.syncMascotName(currentMascotName); } catch (e) {}
      }
      renderBottomBar();
    }
    if (m0.media) {
      if (m0.media.idle_url && m0.media.idle_url !== currentMascotIdleUrl) {
        currentMascotIdleUrl = m0.media.idle_url;
      }
      currentMascotHasNightIdle = !!m0.media.has_night_idle;
      if (m0.media.idle_night_url && m0.media.idle_night_url !== currentMascotIdleNightUrl) {
        currentMascotIdleNightUrl = m0.media.idle_night_url;
      }
      if (m0.media.videos) {
        currentMascotVideos = m0.media.videos;
      }
    }
    applyMascotImages(activeIdleUrl(), currentMascotName);

    // Clock & Date (Desk + Living)
    if (d.city && d.city !== currentCity) {
      currentCity = d.city;
    }
    setClockNodes(el("clock-time"), d.time);
    setClockNodes(el("living-clock"), d.time);
    setText(el("clock-week"), d.weekday + " " + compactDate(d.date));
    var subText = (d.lunar ? (d.lunar + " · ") : "") + d.city;
    setText(el("clock-sub"), subText);
    setText(el("living-eyebrow"), d.date + " " + d.weekday + " · " + subText);

    applyDisplayMode(d.display_mode || "desk");
    applyTheme(d.theme.mode, d.theme.effective);
    if (d.aura) {
      var aMood = d.aura.mood;
      var aSurf = d.aura.surf;
      var aFont = d.aura.font;
      var auraChanged = false;
      var surfChanged = false;
      if ((aMood === "auto" || aMood === "aurora" || aMood === "porcelain" || aMood === "nebula" || aMood === "dusk") && aMood !== auraMoodPref) {
        auraMoodPref = aMood;
        auraChanged = true;
      }
      if ((aSurf === "pure" || aSurf === "veil") && aSurf !== auraSurfPref) {
        auraSurfPref = aSurf;
        auraChanged = true;
        surfChanged = true;
      }
      if ((aFont === "thin" || aFont === "geo" || aFont === "mono") && aFont !== auraFontPref) {
        auraFontPref = aFont;
        auraChanged = true;
      }
      if (auraChanged) {
        saveAuraPrefs();
        if (surfChanged) {
          lastCustomLayoutSig = "";
        }
        applyBodyClasses();
      }
    }
    if (d.active_layout) {
      buildCustomLayout(d.active_layout);
    }

    // Weather (Desk + Living)
    var w = d.weather || {};
    var iconSvg = ICONS[w.icon] || ICONS.sun;
    var tempStr = (w.temp !== undefined ? w.temp : "--") + "°";
    var hlStr = (w.high || "--") + "° / " + (w.low || "--") + "°";
    var aqiTone = w.aqi_tone || "good";
    var aqiShort = (w.aqi_label || "空气--") + (w.aqi ? (" " + w.aqi) : "");

    el("weather-icon").innerHTML = iconSvg;
    el("living-w-icon").innerHTML = iconSvg;
    setText(el("weather-temp"), tempStr);
    setText(el("living-w-temp"), tempStr);
    setText(el("weather-cond"), w.condition || "--");
    setText(el("living-w-cond"), w.condition || "--");
    setText(el("weather-hl"), hlStr);
    setText(el("living-w-hl"), hlStr);
    setText(el("weather-low"), (w.low !== undefined ? w.low : "--") + "°");
    setText(el("weather-high"), (w.high !== undefined ? w.high : "--") + "°");
    updateTempRangeDot(el("weather-range-dot"), w.temp, w.low, w.high);

    var aqiEl = el("weather-aqi");
    setText(aqiEl, aqiShort);
    aqiEl.className = "aqi-badge aqi-" + aqiTone;

    var lAqiEl = el("living-aqi");
    setText(lAqiEl, aqiShort);
    lAqiEl.className = "living-aqi aqi-" + aqiTone;

    var pText = String(w.precip_text || "--").replace("今日", "");
    setText(el("weather-detail"), pText + " · 湿 " + (w.humidity || "--") + " · " + (w.wind || "--"));

    // Network (Desk + Living corner strip)
    var n = d.network || {};
    var h = d.homelab || {};
    var netDotCls = "dot " + (n.online ? "dot-green" : "dot-red");
    el("net-dot").className = netDotCls;
    el("living-net-dot").className = netDotCls;
    var latTxt = (n.latency_ms !== null && n.latency_ms !== undefined) ? (n.latency_ms + "ms") : "离线";
    setText(el("net-latency"), latTxt);
    setText(el("net-down"), n.down_val || "0");
    setText(el("net-down-unit"), n.down_unit || "K/s");
    setText(el("net-up"), n.up_val || "0");
    setText(el("net-up-unit"), n.up_unit || "K/s");
    setText(el("net-sub"), n.router_ok
      ? (n.devices + " 台设备在线 · 路由正常")
      : (n.online ? "网络正常 · 路由监控未配置" : "网络离线"));

    var dUnit = (n.down_unit || "K/s").replace("/s", "");
    var uUnit = (n.up_unit || "K/s").replace("/s", "");
    setText(el("living-net-text"),
      latTxt + " · ↓" + (n.down_val || "0") + dUnit +
      " ↑" + (n.up_val || "0") + uUnit +
      " · CPU " + (h.cpu_pct || 0) + "% · 内存 " + (h.mem_pct || 0) + "%");

    // Homelab bars
    setText(el("lab-cpu-val"), h.cpu_pct + "%");
    el("lab-cpu-bar").style.width = Math.min(100, Math.max(2, h.cpu_pct)) + "%";
    setText(el("lab-mem-val"), h.mem_pct + "%");
    el("lab-mem-bar").style.width = Math.min(100, Math.max(2, h.mem_pct)) + "%";

    // Details
    var svcs = h.services || {};
    var svcHtml = "";
    var svcTotal = 0;
    var svcOk = 0;
    for (var sName in svcs) {
      if (svcs.hasOwnProperty(sName)) {
        svcTotal += 1;
        if (svcs[sName]) svcOk += 1;
        svcHtml += '<div class="svc-item"><span class="dot ' + (svcs[sName] ? "dot-green" : "dot-red") + '"></span><span>' + escapeHtml(sName) + '</span></div>';
      }
    }
    if (el("lab-svc-summary")) {
      setText(el("lab-svc-summary"), svcTotal > 0 ? (svcOk + "/" + svcTotal + " 健康") : "待机");
    }
    if (el("details-sec-text")) {
      var sec = d.security || {};
      var secTxt = (sec.musegadget_restricted && sec.gadget_token_enabled)
        ? "受限安全 · 仅 lx04.*"
        : (sec.voice_ws_token_enabled ? "已启用令牌保护" : "可信局域网模式");
      setText(el("details-sec-text"), secTxt);
    }
    el("svc-list").innerHTML = svcHtml;
    setText(el("lab-mem-detail"), "Homelab 内存：" + (h.mem_used || "--") + " / " + (h.mem_total || "--"));
    var vb = d.voice_bridge || {};
    var vbText = "未连接";
    if (vb.connected) {
      if (vb.state === "calling") {
        vbText = "通话中 (RMS " + Math.round(vb.raw_rms || 0) + ")";
      } else if (vb.wake_enabled) {
        vbText = (vb.kws_ready ? "监听中" : "加载中") + " (RMS " + Math.round(vb.raw_rms || 0) + ")";
      } else {
        vbText = "已连接 · 唤醒已暂停";
      }
    }
    setText(el("voice-bridge-detail"), "实时语音：" + vbText);
    if (el("rt-detail-title")) {
      setText(el("rt-detail-title"), n.router_label || "路由器");
    }
    setText(el("rt-wan"), "WAN IP：" + (n.wan_ip || "--"));
    setText(el("rt-uptime"), "在线时长：" + (n.wan_uptime || "--"));
    setText(el("rt-load"), "负载：" + (n.router_load || "--") + " · 内存 " + (n.router_mem_pct || 0) + "%");
    setText(el("rt-dev"), "活跃设备：" + (n.devices || 0) + " 台");

    // Muse state
    var m = d.muse || {};
    var prevSt = currentMascotState;
    currentMascotState = m.state || "idle";
    if (currentDisplayMode === "custom" && d.active_layout) {
      updateCustomWidgets(d);
    }
    var lbl = stateLabel(currentMascotState, m.online, false);
    var lblShort = stateLabel(currentMascotState, m.online, true);
    var mDotCls = "dot " + (m.online ? "dot-green" : "dot-red");
    el("muse-dot").className = mDotCls;
    el("living-muse-dot").className = mDotCls;
    setText(el("muse-status-text"), lbl);
    setText(el("living-muse-text"), lblShort);
    if (el("voice-state-dot")) {
      el("voice-state-dot").className = "dot " + (currentMascotState === "thinking" ? "dot-amber" : (m.online ? "dot-green" : "dot-red"));
    }
    setText(el("voice-state-text"), lblShort);
    setText(el("muse-remind"), m.reminder || "喊「你好缪斯 / Hey Muse」");

    var isNewTurn = (currentMascotState === "listening" || currentMascotState === "thinking") && (prevSt === "idle" || prevSt === "done");
    if (isNewTurn) {
      voiceUserScrolled = false;
      setVoiceLocked(false);
      if (el("voice-reply")) {
        el("voice-reply").scrollTop = 0;
      }
    }

    if (m.prompt) {
      setText(el("voice-prompt"), "“" + m.prompt + "”");
    }
    if (currentMascotState === "thinking") {
      setText(el("voice-head-title"), currentMascotName + "正在思考…");
      setVoiceReplyIfChanged("正在连接你的 Meta Muse，稍等几秒…", false);
      setBargeButton("stop", "取消本次唤醒");
    } else if (currentMascotState === "speaking") {
      setText(el("voice-head-title"), currentMascotName + "正在回答");
      setVoiceReplyIfChanged(m.reply || "", true);
      setBargeButton("mic", "打断继续说");
    } else if (currentMascotState === "listening") {
      setText(el("voice-head-title"), currentMascotName + "正在聆听…");
      setVoiceReplyIfChanged("请说话，我在认真听。\n\n你可以直接提问，或点击左下角随时返回桌面。", false);
      setBargeButton("stop", "结束聆听");
    } else {
      setText(el("voice-head-title"), m.reply ? (currentMascotName + "回复") : ("想问" + currentMascotName + "什么？"));
      setVoiceReplyIfChanged(m.reply || (currentMascotName + "已就绪。"), false);
      setBargeButton("mic", "立即对话");
    }
    updateAudioSourceChip(m.audio_source || "");

    // Auto-show voice overlay during active turn; respect reading lock on auto-return
    if ((currentMascotState === "listening" || currentMascotState === "thinking" || currentMascotState === "speaking") && currentView === "main") {
      setView("voice");
    } else if (currentMascotState === "idle" && prevSt !== "idle" && currentView === "voice" && !m.busy && !voiceReadingLocked) {
      setView("main");
    } else {
      applyBodyClasses();
      if (prevSt !== currentMascotState) {
        syncMascotMedia(currentMascotState, false);
      }
    }

    // Audio playback sync (legacy TTS reply & thinking chime)
    var a = d.audio || {};
    if (lastAudioSeq === -1) {
      lastAudioSeq = a.seq || 0;
      lastStopSeq = a.stop_seq || 0;
    } else {
      if ((a.stop_seq || 0) < lastStopSeq) {
        lastStopSeq = a.stop_seq || 0;
      }
      if ((a.seq || 0) < lastAudioSeq) {
        lastAudioSeq = a.seq || 0;
      }
      if ((a.stop_seq || 0) > lastStopSeq) {
        lastStopSeq = a.stop_seq;
        if (window.LX04Bridge && window.LX04Bridge.stopAudio) {
          try { window.LX04Bridge.stopAudio(); } catch (e) {}
        }
      }
      if ((a.seq || 0) > lastAudioSeq && a.url) {
        lastAudioSeq = a.seq;
        var fullUrl = window.location.origin + a.url;
        if (window.LX04Bridge && window.LX04Bridge.playAudioUrl) {
          try { window.LX04Bridge.playAudioUrl(fullUrl, !!a.notify_end); } catch (e) {}
        }
      }
    }

    // Remote actions from /admin
    var cmd = d.cmd || {};
    if (lastCmdSeq === -1) {
      lastCmdSeq = cmd.seq || 0;
    } else if ((cmd.seq || 0) < lastCmdSeq) {
      lastCmdSeq = cmd.seq || 0;
    } else if ((cmd.seq || 0) > lastCmdSeq && cmd.action) {
      lastCmdSeq = cmd.seq;
      if (cmd.action === "open_clock" && window.LX04Bridge && window.LX04Bridge.openClock) {
        try { window.LX04Bridge.openClock(); } catch (e) {}
      } else if (cmd.action === "reload" && window.LX04Bridge && window.LX04Bridge.reload) {
        try { window.LX04Bridge.reload(); } catch (e) {}
      }
    }
  }

  window.onLX04AudioEnded = function () {
    xhrJson("POST", "/api/audio/ended", {}, function () {
      poll();
    });
  };

  window.onLX04Back = function () {
    if (currentView !== "main") {
      setView("main");
    }
  };

  function poll() {
    if (pollInFlight) return;
    pollInFlight = true;
    xhrJson("GET", "/api/dashboard?client=lx04", null, function (err, data) {
      pollInFlight = false;
      if (!err && data) {
        renderDashboard(data);
      }
    });
  }

  function openMiHome() {
    if (window.LX04Bridge && window.LX04Bridge.openMiHome) {
      try { window.LX04Bridge.openMiHome(); } catch (e) {}
    }
  }
  function openSettings() {
    if (window.LX04Bridge && window.LX04Bridge.openSettings) {
      try { window.LX04Bridge.openSettings(); } catch (e) {}
    }
  }
  function openClock() {
    if (window.LX04Bridge && window.LX04Bridge.openClock) {
      try { window.LX04Bridge.openClock(); } catch (e) {}
    }
  }
  function openStockHome() {
    if (window.LX04Bridge && window.LX04Bridge.openStockHome) {
      try { window.LX04Bridge.openStockHome(); } catch (e) {}
    }
  }

  bindFastTap(el("btn-sys-mihome"), openMiHome);
  bindFastTap(el("btn-sys-settings"), openSettings);
  bindFastTap(el("btn-sys-clock"), openClock);
  bindFastTap(el("btn-sys-stock"), openStockHome);

  // Living room quick pills & mascot tap
  bindFastTap(el("l-btn-desk"), function () {
    xhrJson("POST", "/api/display", { mode: "desk" }, function () { poll(); });
  });
  bindFastTap(el("l-btn-voice"), function () { setView("voice"); });
  bindFastTap(el("l-btn-theme"), function () {
    xhrJson("POST", "/api/theme", { mode: "toggle" }, function () { poll(); });
  });
  bindFastTap(el("living-stage"), function () { setView("voice"); });
  bindFastTap(el("main-stage"), function () { setView("voice"); });

  // Mode & Theme buttons in Details
  bindFastTap(el("btn-mode-desk"), function () { xhrJson("POST", "/api/display", { mode: "desk" }, poll); });
  bindFastTap(el("btn-mode-living"), function () { xhrJson("POST", "/api/display", { mode: "living" }, poll); });
  bindFastTap(el("btn-mode-custom"), function () { xhrJson("POST", "/api/display", { mode: "custom" }, poll); });
  bindFastTap(el("btn-theme-auto"), function () { xhrJson("POST", "/api/theme", { mode: "auto" }, poll); });
  bindFastTap(el("btn-theme-light"), function () { xhrJson("POST", "/api/theme", { mode: "light" }, poll); });
  bindFastTap(el("btn-theme-dark"), function () { xhrJson("POST", "/api/theme", { mode: "dark" }, poll); });

  // Control center back & Aura on-device customization buttons
  bindFastTap(el("btn-details-home"), function () { setView("main"); });
  var auraMoodBtns = document.querySelectorAll("[data-aura-mood]");
  for (var ami = 0; ami < auraMoodBtns.length; ami++) {
    (function (btn) {
      bindFastTap(btn, function () {
        auraMoodPref = btn.getAttribute("data-aura-mood") || "auto";
        saveAuraPrefs();
        applyBodyClasses();
        xhrJson("POST", "/api/display", { aura_mood: auraMoodPref }, poll);
      });
    })(auraMoodBtns[ami]);
  }
  var auraSurfBtns = document.querySelectorAll("[data-aura-surf]");
  for (var asi = 0; asi < auraSurfBtns.length; asi++) {
    (function (btn) {
      bindFastTap(btn, function () {
        auraSurfPref = btn.getAttribute("data-aura-surf") || "pure";
        saveAuraPrefs();
        lastCustomLayoutSig = "";
        applyBodyClasses();
        xhrJson("POST", "/api/display", { aura_surf: auraSurfPref }, poll);
      });
    })(auraSurfBtns[asi]);
  }
  var auraFontBtns = document.querySelectorAll("[data-aura-font]");
  for (var afi = 0; afi < auraFontBtns.length; afi++) {
    (function (btn) {
      bindFastTap(btn, function () {
        auraFontPref = btn.getAttribute("data-aura-font") || "thin";
        saveAuraPrefs();
        applyBodyClasses();
        xhrJson("POST", "/api/display", { aura_font: auraFontPref }, poll);
      });
    })(auraFontBtns[afi]);
  }

  // Mascot animation preview buttons in Details
  var previewBtns = document.querySelectorAll("[data-preview]");
  for (var i = 0; i < previewBtns.length; i++) {
    (function (btn) {
      bindFastTap(btn, function () {
        var st = btn.getAttribute("data-preview");
        xhrJson("POST", "/api/state", { state: st, ttl: (st === "idle" ? 0 : 12) }, function () {
          setView("main");
          poll();
        });
      });
    })(previewBtns[i]);
  }

  // Voice overlay buttons & touch scroll auto-lock
  var voiceReplyNode = el("voice-reply");
  if (voiceReplyNode) {
    voiceReplyNode.addEventListener("touchstart", function () {
      voiceTouchScrolling = true;
      if (voiceTouchScrollTimer) {
        clearTimeout(voiceTouchScrollTimer);
        voiceTouchScrollTimer = null;
      }
    }, false);
    voiceReplyNode.addEventListener("touchend", function () {
      if (voiceTouchScrollTimer) clearTimeout(voiceTouchScrollTimer);
      voiceTouchScrollTimer = setTimeout(function () {
        voiceTouchScrolling = false;
        voiceTouchScrollTimer = null;
      }, 350);
    }, false);
    voiceReplyNode.addEventListener("touchcancel", function () {
      voiceTouchScrolling = false;
      if (voiceTouchScrollTimer) {
        clearTimeout(voiceTouchScrollTimer);
        voiceTouchScrollTimer = null;
      }
    }, false);
    voiceReplyNode.addEventListener("scroll", function () {
      if (voiceTouchScrolling && voiceReplyNode.scrollTop > 12) {
        voiceUserScrolled = true;
        if (!voiceReadingLocked) {
          setVoiceLocked(true);
        }
      }
      updateVoiceScrollFade();
    }, false);
  }

  var bargeBtn = el("btn-voice-barge");
  if (bargeBtn) {
    bindFastTap(bargeBtn, function () {
      if (currentMascotState === "speaking") {
        voiceUserScrolled = false;
        xhrJson("POST", "/api/voice/barge_in", {}, function () { poll(); });
      } else if (currentMascotState === "listening" || currentMascotState === "thinking") {
        xhrJson("POST", "/api/audio/stop", {}, function () {
          setVoiceLocked(false);
          setView("main");
          poll();
        });
      } else {
        voiceUserScrolled = false;
        setVoiceLocked(false);
        setText(el("voice-prompt"), "“手动实时语音对话”");
        setText(el("voice-head-title"), currentMascotName + "正在聆听…");
        setVoiceReplyIfChanged("请说话，我在认真听。", false);
        xhrJson("POST", "/api/voice/trigger", {}, function () { poll(); });
      }
    });
  }

  var homeBtn = el("btn-voice-home");
  if (homeBtn) {
    bindFastTap(homeBtn, function () {
      setVoiceLocked(false);
      voiceUserScrolled = false;
      if (currentMascotState === "speaking" || currentMascotState === "listening" || currentMascotState === "thinking") {
        xhrJson("POST", "/api/audio/stop", {}, function () {});
      }
      setView("main");
    });
  }

  var lockToggleBtn = el("btn-voice-lock");
  if (lockToggleBtn) {
    bindFastTap(lockToggleBtn, function () {
      setVoiceLocked(!voiceReadingLocked);
    });
  }

  var fontToggleBtn = el("btn-voice-font");
  if (fontToggleBtn && voiceReplyNode) {
    bindFastTap(fontToggleBtn, function () {
      voiceFontIdx = (voiceFontIdx + 1) % voiceFontSizes.length;
      voiceReplyNode.style.fontSize = voiceFontSizes[voiceFontIdx] + "px";
      setText(el("btn-voice-font-lbl") || fontToggleBtn, voiceFontLabels[voiceFontIdx]);
      updateVoiceScrollFade();
    });
  }

  var replayBtn = el("btn-voice-replay");
  if (replayBtn) {
    bindFastTap(replayBtn, function () {
      if (replayInFlight) return;
      replayInFlight = true;
      if (replayStatusTimer) {
        clearTimeout(replayStatusTimer);
        replayStatusTimer = null;
      }
      setReplayLabel("合成中…");
      xhrJson("POST", "/api/voice/replay", {}, function (err, res) {
        replayInFlight = false;
        if (err || !res || !res.ok) {
          setReplayLabel("无可重播");
          replayStatusTimer = setTimeout(function () {
            setReplayLabel("重播");
            replayStatusTimer = null;
          }, 1500);
          return;
        }
        setReplayLabel("重播");
        poll();
      });
    }, { cooldownMs: 400 });
  }

  function fitViewport() {
    var vw = window.innerWidth || document.documentElement.clientWidth || 800;
    var vh = window.innerHeight || document.documentElement.clientHeight || 480;
    var scr = el("screen");
    if (!scr) return;
    if (Math.abs(vw - 800) <= 6 && Math.abs(vh - 480) <= 6) {
      scr.style.webkitTransform = "none";
      scr.style.transform = "none";
      return;
    }
    var sx = vw / 800;
    var sy = vh / 480;
    var s = Math.min(sx, sy);
    if (Math.abs(sx - sy) > 0.05) {
      scr.style.webkitTransform = "scale(" + s.toFixed(5) + ")";
      scr.style.transform = "scale(" + s.toFixed(5) + ")";
    } else {
      scr.style.webkitTransform = "scale(" + sx.toFixed(5) + ", " + sy.toFixed(5) + ")";
      scr.style.transform = "scale(" + sx.toFixed(5) + ", " + sy.toFixed(5) + ")";
    }
  }
  window.addEventListener("resize", fitViewport);
  loadAuraPrefs();
  applyBodyClasses();
  fitViewport();
  renderBottomBar();

  function schedulePoll() {
    if (pollTimer) {
      clearTimeout(pollTimer);
    }
    var ms = (currentMascotState && currentMascotState !== "idle") ? 500 : 1200;
    pollTimer = setTimeout(function () {
      poll();
      schedulePoll();
    }, ms);
  }

  poll();
  schedulePoll();
  scheduleAmbient();
})();
