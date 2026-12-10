/* TOP 2090 — Rundown operacional (V3)
   Offline-first. Nada aqui depende de rede para funcionar. */
(function () {
  "use strict";

  var CFG = window.TOP000_CONFIG || {};
  var LS = "top1833:"; // keep earlier saved team and completed cues
  var D = null;
  var translations = window.RUNDOWN_I18N;
  var lang = get("language", "en");
  if (!Object.hasOwn(translations, lang)) lang = "en";
  var theme = get("theme", "dark");
  var myDept = get("myDept", "all");
  var onlyMine = get("onlyMine", "0") === "1";
  var done = JSON.parse(get("done", "{}"));
  var delay = parseInt(get("delay", "0"), 10) || 0;
  var delayMeta = null;
  try { delayMeta = JSON.parse(get("delayMeta", "null")); } catch (e) { delayMeta = null; }
  var state = { day: "all", block: "all", secs: [], q: "" };
  var nowTimer = null;

  function get(k, d) { try { var v = localStorage.getItem(LS + k); return v === null ? d : v; } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem(LS + k, v); } catch (e) {} }
  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function t(k) { return translations[lang][k] || translations.en[k] || (D && D.ui.en[k]) || k; }
  function cueText(cue, field) { return cue[lang]?.[field] ?? cue.en[field]; }
  function activityTitle(cue) { return cueText(cue, "activity"); }
  function sectionName(key) { return (translations[lang].types || {})[key] || D.sections[key].en; }
  function deptName(c) { return D.depts[c] ? ((translations[lang].teams || {})[c] || D.depts[c].en) : c; }

  /* ---------- tempo ---------- */
  function eventNowAbs() {
    var now = new Date();
    // Compare calendar times without applying daylight-saving offsets to the schedule.
    var cur = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(),
      now.getHours(), now.getMinutes());
    var b = D.event.dayDates["1"].split("-");
    return Math.round((cur - Date.UTC(+b[0], +b[1] - 1, +b[2], 0, 0)) / 60000);
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function shift(hhmm, mins) {
    if (!mins) return hhmm;
    var p = hhmm.split(":"), v = (+p[0] * 60 + +p[1] + mins) % 1440;
    if (v < 0) v += 1440;
    return pad(Math.floor(v / 60)) + ":" + pad(v % 60);
  }
  function fmtDur(m) {
    var h = Math.floor(m / 60), mm = m % 60;
    if (h && mm) return h + "h " + pad(mm) + "m";
    return h ? h + "h" : mm + "m";
  }
  function fmtGap(m) {
    m = Math.abs(m);
    if (m < 60) return m + " " + t("min");
    return Math.floor(m / 60) + "h " + pad(m % 60) + "m";
  }

  /* ---------- boot ---------- */
  fetch("data/rundown.json?v=11", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (j) { D = j; init(); })
    .catch(function (e) {
      document.documentElement.lang = lang;
      console.error(e);
      $("#boot").textContent = t("load_error");
    });

  function init() {
    document.body.dataset.theme = theme;
    $("#nightBtn").setAttribute("aria-pressed", theme === "night");
    document.querySelector('meta[name="theme-color"]').setAttribute("content", theme === "night" ? "#11151a" : "#f7f8fa");
    buildStatic();
    render();
    renderDelayBar();
    wire();
    startNow();
    syncPull();
    setTimeout(function () { $("#boot").classList.add("gone"); }, 200);
    setTimeout(function () { var b = $("#boot"); if (b) b.remove(); }, 850);
  }

  function buildStatic() {
    document.documentElement.lang = lang;
    $$("[data-language]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.language === lang));
    });
    document.title = t("app_title");
    document.querySelector('meta[name="description"]').content = t("app_description");
    $$("[data-i18n]").forEach(function (element) {
      element.textContent = t(element.dataset.i18n);
    });
    $$("[data-i18n-label]").forEach(function (element) {
      element.setAttribute("aria-label", t(element.dataset.i18nLabel));
    });
    ["#nightBtn", "#setBtn"].forEach(function (selector) {
      var button = $(selector);
      button.title = button.getAttribute("aria-label");
    });
    $("#q").placeholder = t("search");
    $("#sheetTitle").textContent = t("settings");
    $("#lblMyDept").textContent = t("mydept");
    $("#lblDelay").textContent = t("delay");
    $("#clearDone").textContent = t("clear_done");
    var dates = Object.values(D.event.dayDates);
    var range = new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" });
    var start = new Date(dates[0]);
    var end = new Date(dates[dates.length - 1]);
    var eventDates = D.event.dates.en;
    if (lang !== "en") {
      eventDates = range.formatRange ? range.formatRange(start, end) : range.format(start) + " – " + range.format(end);
    }
    $("#sidebarDate").textContent = eventDates;
    $("#footTxt").textContent = D.event.location + " · " + eventDates + " · " + t("device_time");
    renderDelayControls();

    var dr = $("#dayRow");
    dr.innerHTML = ["all"].concat(Object.keys(D.days)).map(function (day) {
      var allDays = day === "all";
      return '<button type="button" class="chip day" data-day="' + day + '" aria-pressed="' +
        String(state.day === day) + '" aria-label="' + esc(allDays ? t("all_days") : dayLabel(day)) +
        '">' + (allDays ? "ALL" : "D" + day) + "</button>";
    }).join("");

    var sr = $("#secRow");
    sr.innerHTML = Object.keys(D.sections).map(function (k) {
      return '<button class="chip sec" data-sec="' + esc(k) + '" aria-pressed="' +
        String(state.secs.indexOf(k) >= 0) + '">' + esc(sectionName(k)) + "</button>";
    }).join("");

    var opts = '<option value="all">' + esc(t("all_depts")) + "</option>";
    Object.keys(D.depts).sort(function (a, b) {
      return deptName(a).localeCompare(deptName(b), lang); }).forEach(function (k) {
      opts += '<option value="' + k + '">' + esc(deptName(k)) + "</option>";
    });
    $("#deptSel").innerHTML = opts;
    $("#myDept").innerHTML = opts;
    $("#deptSel").value = myDept;
    $("#myDept").value = myDept;
    $("#modeAll").textContent = t("all_cues");
    $("#modeMine").textContent = t("only_mine");

    fillBlocks();

    $("#verTxt").textContent = t("data_version") + ": " + D.event.version +
      " · rev " + D.event.revision + " · " + D.cues.length + " " + t("cues");
  }

  function dayLabel(day) { return lang === "en" ? D.days[day].en.label : t("day") + " " + day; }

  function dayDate(day) {
    if (lang === "en") return D.days[day].en.date;
    return new Intl.DateTimeFormat(lang, { dateStyle: "full", timeZone: "UTC" })
      .format(new Date(D.event.dayDates[day]));
  }

  function fillBlocks() {
    var seen = [], sel = $("#blockSel"), cur = state.block;
    D.cues.forEach(function (c) {
      if (state.day !== "all" && String(c.day) !== state.day) return;
      if (!seen.some(function (entry) { return entry.en.block === c.en.block; })) seen.push(c);
    });
    sel.innerHTML = '<option value="all">' + esc(t("all_moments")) + "</option>" +
      seen.map(function (c) { return '<option value="' + esc(c.en.block) + '">' + esc(cueText(c, "block")) + "</option>"; }).join("");
    sel.value = seen.some(function (c) { return c.en.block === cur; }) ? cur : "all";
    state.block = sel.value;
  }

  /* ---------- filtros ---------- */
  function mine(c) { return myDept !== "all" && c.depts.indexOf(myDept) >= 0; }

  function match(c) {
    if (state.day !== "all" && String(c.day) !== state.day) return false;
    if (onlyMine && myDept !== "all" && !mine(c)) return false;
    if (state.block !== "all" && c.en.block !== state.block) return false;
    if (state.secs.length && state.secs.indexOf(c.section) < 0) return false;
    if (state.q) {
      var fields = ["activity", "lead", "direction", "outcome", "block", "flag"];
      var hay = fields.flatMap(function (field) { return [cueText(c, field), c.en[field]]; })
        .concat(sectionName(c.section), c.en.section, c.ref, Object.values(c.tasks),
          Object.values(cueText(c, "tasks") || {})).join(" ").toLowerCase();
      if (hay.indexOf(state.q) < 0) return false;
    }
    return true;
  }

  function render() {
    var rows = D.cues.filter(match);
    var html = "", curDay = null, curBlock = null;
    rows.forEach(function (c) {
      if (c.day !== curDay) {
        curDay = c.day; curBlock = null;
        html += '<div class="dayhd"><b>' + esc(dayLabel(c.day)) + "</b><span>" +
          esc(dayDate(c.day)) + "</span></div>";
      }
      if (c.en.block !== curBlock) {
        curBlock = c.en.block;
        var bl = rows.filter(function (x) { return x.day === c.day && x.en.block === curBlock; });
        html += '<div class="blkhd"><h2>' + esc(cueText(c, "block")) + "</h2><em>" +
          esc(shift(bl[0].start, delay)) + " – " +
          esc(shift(bl[bl.length - 1].end, delay)) + "</em></div>";
      }
      html += cueHTML(c);
    });
    $("#list").innerHTML = html;
    $("#empty").hidden = rows.length > 0;
    $("#empty").textContent = t("empty");

    renderProgress();
    var mineN = rows.filter(mine).length;
    $("#count").innerHTML = "<b>" + rows.length + "</b> " + esc(t("shown")) +
      (myDept !== "all" ? ' · <b class="hl">' + mineN + "</b> " + esc(t("mine_count")) : "");

    var cs = $("#csBanner");
    if (myDept !== "all") {
      cs.hidden = false;
      $("#csTitle").textContent = deptName(myDept);
      $("#csSub").textContent = mineN + " " + t("cues") + " · " +
        (onlyMine ? t("only_mine") : t("all_cues"));
    } else cs.hidden = true;

    $("#modeRow").hidden = (myDept === "all");
    $("#modeAll").setAttribute("aria-pressed", String(!onlyMine));
    $("#modeMine").setAttribute("aria-pressed", String(onlyMine));
    paintNow();
  }

  function cueHTML(c) {
    var isMine = mine(c);
    var localizedTasks = cueText(c, "tasks") || c.tasks;
    var flagText = cueText(c, "flag");
    var tags = c.depts.map(function (d) {
      return '<span class="tag team-tag' + (d === myDept ? ' own' : '') +
        '" style="background:' + D.depts[d].color + '">' + esc(deptName(d)) + '</span>';
    }).join('');
    var job = isMine ? '<div class="job"><b>' + esc(t('your_job')).toUpperCase() +
      '</b>' + esc(localizedTasks[myDept] || t('no_task')) + '</div>' : '';
    var dl = '<dl>';
    ["lead", "direction", "outcome"].forEach(function (field) {
      var text = cueText(c, field);
      if (text) dl += '<div><dt>' + esc(t(field)) + '</dt><dd>' + esc(text) + '</dd></div>';
    });
    dl += '</dl>';
    var tasks = Object.keys(c.tasks).map(function (k) {
      return '<div class="trow' + (k === myDept ? ' own' : '') + '"><span class="tag" style="background:' +
        D.depts[k].color + '">' + esc(deptName(k)) + '</span><p>' + esc(localizedTasks[k]) + '</p></div>';
    }).join('');
    var teamBlock = tasks ? '<div class="teams"><b>' + esc(t('team_tasks')).toUpperCase() +
      '</b><div class="teams-grid">' + tasks + '</div></div>' : '';
    var flag = flagText ? '<div class="flag"><b>' + esc(t('check')) + '</b>' + esc(flagText) + '</div>' : '';
    return '<article class="cue' + (isMine ? ' is-mine' : '') + '" data-ref="' + esc(c.ref) +
      '" data-abs="' + c.absStart + '" data-absend="' + c.absEnd + '">' +
      '<div class="cue-hd">' +
      '<div class="tcol"><span class="t1">' + esc(shift(c.start, delay)) + '</span><span class="t2">' +
      esc(shift(c.end, delay)) + ' · ' + esc(fmtDur(c.durMin)) + '</span></div>' +
      '<div class="mid"><div class="cue-kicker"><span>' + esc(t('cue').toUpperCase()) + ' ' + esc(c.ref) + '</span><i></i><span>' +
      esc(fmtDur(c.durMin)) + '</span><span class="cue-now">' + esc(t("in_progress")) + '</span></div><h3 class="act">' + esc(activityTitle(c)) + '</h3>' +
      '<div class="meta"><span class="tag secTag" style="background:' + c.sectionColor + '">' +
      esc(sectionName(c.section)) + '</span>' + tags + '</div>' + job + '</div>' +
      '<div class="cue-actions"><button class="tick" aria-label="' + esc(t('done')) + '" aria-pressed="' +
      'false"><span aria-hidden="true">✓</span></button><button type="button" class="cue-chevron" aria-expanded="false" aria-label="' + esc(t("cue_details")) + ' ' + esc(c.ref) + '">⌄</button></div></div>' +
      '<div class="cue-bd">' + dl + teamBlock + flag + '</div></article>';
  }

  function renderProgress() {
    var marked = 0;
    var nextIndex = 0;
    D.cues.forEach(function (cue, index) {
      if (done[cue.ref]) {
        marked++;
        nextIndex = index + 1;
      }
    });
    var nextCue = D.cues[nextIndex];
    $$(".cue").forEach(function (element) {
      var completed = !!done[element.dataset.ref];
      var next = !!nextCue && element.dataset.ref === nextCue.ref;
      element.classList.toggle("is-done", completed);
      element.classList.toggle("is-next", next);
      element.querySelector(".tick").setAttribute("aria-pressed", String(completed));
      if (next) element.setAttribute("aria-current", "step");
      else element.removeAttribute("aria-current");
    });
    var pct = Math.round(marked * 100 / (D.cues.length || 1));
    $("#progressText").textContent = pct + "% " + t("complete");
    $("#progressFill").style.width = pct + "%";
  }

  /* ---------- agora ---------- */
  function startNow() { paintNow(); if (nowTimer) clearInterval(nowTimer); nowTimer = setInterval(paintNow, 20000); }

  function paintNow() {
    var abs = eventNowAbs(), bar = $("#nowbar");
    var adj = abs - delay;
    var all = D.cues;
    var first = all[0];
    var last = all.reduce(function (a, b) { return b.absEnd > a.absEnd ? b : a; });

    $$(".cue").forEach(function (el) {
      var s = +el.dataset.abs, e = +el.dataset.absend;
      var active = adj >= s && adj < e;
      el.classList.toggle("is-now", active);
      el.classList.toggle("is-past", adj >= e);
    });

    var label;
    if (adj < first.absStart) {
      label = t("not_started") + " · " + t("starts_in") + " " + fmtGap(first.absStart - adj);
    } else if (adj >= last.absEnd) {
      label = t("finished");
    } else {
      var cur = all.filter(function (c) { return adj >= c.absStart && adj < c.absEnd; });
      // em cues simultâneos, o da minha equipe ganha
      var pick = cur.filter(mine)[0] || cur[0];
      if (pick) {
        label = pick.ref + " · " + activityTitle(pick) + " — " +
          t("ends_in") + " " + fmtGap(pick.absEnd - adj);
      } else {
        var nx = all.filter(function (c) { return c.absStart > adj; })
          .sort(function (a, b) { return a.absStart - b.absStart; })[0];
        label = nx ? (t("next") + ": " + nx.ref + " · " + activityTitle(nx) + " — " +
          t("starts_in") + " " + fmtGap(nx.absStart - adj)) : t("finished");
      }
    }
    $("#nowLabel").textContent = label;
    bar.hidden = false;
  }

  function jumpNow() {
    var el = $(".cue.is-now") || $(".cue:not(.is-past)");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /* ---------- atraso ---------- */
  function renderDelayBar() {
    var bar = $("#delaybar");
    if (!delay) { bar.hidden = true; return; }
    bar.hidden = false;
    var who = "";
    if (syncOn() && delayMeta && delayMeta.by) {
      who = " · " + delayMeta.by + (delayMeta.at ? " " + agoTxt(delayMeta.at) : "");
    }
    bar.textContent = t("delay_on") + " " + (delay > 0 ? "+" : "") + delay +
                      " " + t("min") + who;
  }

  function renderDelayControls() {
    var readOnly = !canEdit();
    $$("[data-delay]").forEach(function (button) {
      var minutes = Number(button.dataset.delay);
      button.disabled = readOnly;
      button.setAttribute("aria-label", minutes === 0 ? t("reset_time") :
        t(minutes < 0 ? "advance" : "postpone") + " " + Math.abs(minutes) + " " + t("min"));
    });
    var display = (delay > 0 ? "+" : "") + delay;
    $("#delayVal").textContent = display;
    $("#quickDelayVal").textContent = display + " " + t("min");
    var hint = t(readOnly ? "delay_readonly" : syncOn() ? "delay_shared" : "delay_local");
    if (readOnly && delayMeta && delayMeta.by) {
      hint += " " + t("last_change") + " " + delayMeta.by +
        (delayMeta.at ? " " + agoTxt(delayMeta.at) : "") + ".";
    }
    $("#delayHint").textContent = hint;
  }

  function applyDelay(mins, push, meta) {
    delay = mins; set("delay", String(mins));
    if (meta) { delayMeta = meta; set("delayMeta", JSON.stringify(meta)); }
    renderDelayControls();
    renderDelayBar();
    render();
    if (push) syncPush();
  }

  /* ---------- sync ---------- */
  function pill(cls, txt) { var p = $("#syncPill"); p.className = "pill " + cls; p.textContent = txt; }
  function syncOn() { return !!(CFG.syncUrl && CFG.syncUrl.indexOf("http") === 0); }
  // sem sincronizacao: cada um ajusta o proprio aparelho.
  // com sincronizacao: so quem tem a chave de coordenacao altera a grade de todos.
  function canEdit() { return !syncOn() || !!CFG.coordKey; }

  function agoTxt(ms) {
    if (!ms) return "";
    var m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return t("just_now");
    if (m < 60) return m + " min " + t("ago");
    return Math.floor(m / 60) + "h " + (m % 60) + "m " + t("ago");
  }

  function syncPull() {
    if (!syncOn()) {
      pill("off", t("local_only"));
      $("#syncPill").title = t("local_status");
      return;
    }
    if (!navigator.onLine) { pill("off", t("offline")); return; }
    fetch(CFG.syncUrl, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error("http")); })
      .then(function (j) {
        if (typeof j.delay === "number") {
          var changed = (j.delay !== delay);
          delayMeta = { by: j.by, at: j.at };
          set("delayMeta", JSON.stringify(delayMeta));
          if (changed) applyDelay(j.delay, false, delayMeta);
          else renderDelayBar();
        }
        pill("ok", t("synced"));
      })
      .catch(function () { pill("err", t("offline")); });
  }

  function syncPush() {
    if (!syncOn() || !navigator.onLine) return;
    fetch(CFG.syncUrl, { method: "POST",
      headers: { "Content-Type": "application/json", "X-Coord-Key": CFG.coordKey || "" },
      body: JSON.stringify({ delay: delay, by: CFG.deviceName || "coordinator", at: Date.now() })
    }).then(function (r) { pill(r.ok ? "ok" : "err", r.ok ? t("synced") : t("offline")); })
      .catch(function () { pill("err", t("offline")); });
  }

  /* ---------- eventos ---------- */
  function setDept(v) {
    myDept = v; set("myDept", v);
    $("#deptSel").value = v; $("#myDept").value = v;
    render();
  }

  function wire() {
    document.addEventListener("click", function (ev) {
      var chip = ev.target.closest(".chip.day");
      if (chip) {
        $$(".chip.day").forEach(function (o) { o.setAttribute("aria-pressed", String(o === chip)); });
        state.day = chip.dataset.day; fillBlocks(); render(); return;
      }
      var sc = ev.target.closest(".chip.sec");
      if (sc) {
        var on = sc.getAttribute("aria-pressed") === "true";
        sc.setAttribute("aria-pressed", String(!on));
        var k = sc.dataset.sec, i = state.secs.indexOf(k);
        if (on) { if (i >= 0) state.secs.splice(i, 1); } else if (i < 0) state.secs.push(k);
        render(); return;
      }
      var md = ev.target.closest("#modeAll,#modeMine");
      if (md) { onlyMine = (md.id === "modeMine"); set("onlyMine", onlyMine ? "1" : "0"); render(); return; }
      var tick = ev.target.closest(".tick");
      if (tick) {
        ev.stopPropagation();
        var ref = tick.closest(".cue").dataset.ref;
        var index = D.cues.findIndex(function (cue) { return cue.ref === ref; });
        if (done[ref]) {
          D.cues.slice(index).forEach(function (cue) { delete done[cue.ref]; });
        } else {
          D.cues.slice(0, index + 1).forEach(function (cue) { done[cue.ref] = 1; });
        }
        set("done", JSON.stringify(done));
        renderProgress();
        return;
      }
      var hd = ev.target.closest(".cue-hd");
      if (hd) { hd.parentNode.classList.toggle("open"); hd.querySelector(".cue-chevron").setAttribute("aria-expanded", String(hd.parentNode.classList.contains("open"))); return; }
      var db = ev.target.closest("[data-delay]");
      if (db) {
        if (!canEdit()) return;   // sem chave: leitura apenas
        applyDelay(db.classList.contains("zero") ? 0 : delay + (+db.dataset.delay), true,
                   { by: CFG.deviceName || "coordinator", at: Date.now() });
        return;
      }
      if (ev.target.closest("[data-close]")) { $("#sheet").hidden = true; return; }
    });

    $$("[data-language]").forEach(function (button) {
      button.addEventListener("click", function () {
        if (lang === button.dataset.language) return;
        lang = button.dataset.language;
        set("language", lang);
        buildStatic();
        renderDelayBar();
        render();
        syncPull();
      });
    });
    $("#deptSel").addEventListener("change", function (e) { setDept(e.target.value); });
    $("#myDept").addEventListener("change", function (e) { setDept(e.target.value); });
    $("#blockSel").addEventListener("change", function (e) { state.block = e.target.value; render(); });
    $("#q").addEventListener("input", function (e) { state.q = e.target.value.toLowerCase().trim(); render(); });
    $("#nowBtn").addEventListener("click", jumpNow);
    $("#quickNowBtn").addEventListener("click", jumpNow);
    $("#sidebarSetBtn").addEventListener("click", function () { $("#setBtn").click(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") $("#sheet").hidden = true;
    });

    $("#resetBtn").addEventListener("click", function () {
      state = { day: "all", block: "all", secs: [], q: "" };
      $$(".chip.day").forEach(function (o) { o.setAttribute("aria-pressed", String(o.dataset.day === "all")); });
      $$(".chip.sec").forEach(function (o) { o.setAttribute("aria-pressed", "false"); });
      $("#q").value = "";
      fillBlocks(); render();
    });

    $("#nightBtn").addEventListener("click", function () {
      theme = (theme === "night") ? "dark" : "night"; set("theme", theme);
      document.body.dataset.theme = theme;
      this.setAttribute("aria-pressed", String(theme === "night"));
      document.querySelector('meta[name="theme-color"]')
        .setAttribute("content", theme === "night" ? "#11151a" : "#f7f8fa");
    });

    $("#setBtn").addEventListener("click", function () {
      renderDelayControls();
      $("#sheet").hidden = false;
    });

    $("#clearDone").addEventListener("click", function () {
      done = {}; set("done", "{}");
      renderProgress();
    });

    window.addEventListener("online", syncPull);
    window.addEventListener("offline", function () { pill("off", t("offline")); });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) { paintNow(); syncPull(); }
    });
    if (syncOn()) setInterval(syncPull, 60000);

    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      var b = $("#installBtn");
      b.textContent = t("install");
      b.hidden = false;
      b.onclick = function () { b.hidden = true; e.prompt(); };
    });
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }
})();
