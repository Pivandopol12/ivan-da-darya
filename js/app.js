/* Свадебный сайт «Иван да Дарья» — клиентская логика */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const STORAGE_KEY = "wedding_rsvp_v1";
  const MAX_GUESTS = 8;

  const state = {
    config: null,
    saved: null,
    guests: 1,
    submitting: false,
    lightbox: null,
    lastFocus: null,
  };

  // -------------------------------------------------------------------------
  // Config + countdown
  // -------------------------------------------------------------------------

  async function loadConfig() {
    const fallback = {
      dateISO: "2027-08-07T00:00:00+03:00",
      venue: "г. Козьмодемьянск, 3 микрорайон, д. 29",
      mapUrl: "https://yandex.ru/maps/?text=%D0%9A%D0%BE%D0%B7%D1%8C%D0%BC%D0%BE%D0%B4%D0%B5%D0%BC%D1%8C%D1%8F%D0%BD%D1%81%D0%BA",
      mapEmbed: "",
    };
    // Статическая версия (GitHub Pages): конфиг приходит из js/config.js.
    if (window.WEDDING_CONFIG && typeof window.WEDDING_CONFIG === "object") {
      state.config = { ...fallback, ...window.WEDDING_CONFIG };
      applyConfig();
      startCountdown();
      return;
    }
    try {
      const res = await fetch("/api/config", { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("config");
      state.config = { ...fallback, ...(await res.json()) };
    } catch (_) {
      state.config = fallback;
    }
    applyConfig();
    startCountdown();
  }

  function applyConfig() {
    const cfg = state.config || {};
    $$("[data-config]").forEach((el) => {
      const key = el.getAttribute("data-config");
      if (key && typeof cfg[key] === "string" && cfg[key]) el.textContent = cfg[key];
    });
    const mapLink = $("#mapLink");
    if (mapLink && cfg.mapUrl) mapLink.href = cfg.mapUrl;
    const mapFrame = $("#mapFrame");
    if (mapFrame && cfg.mapEmbed) mapFrame.src = cfg.mapEmbed;
  }

  function plural(n, forms) {
    const n10 = n % 10;
    const n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
    return forms[2];
  }

  function startCountdown() {
    const target = new Date(state.config?.dateISO || "2027-08-07T00:00:00+03:00").getTime();
    const els = {
      days: $('[data-cd="days"]'),
      hours: $('[data-cd="hours"]'),
      minutes: $('[data-cd="minutes"]'),
      seconds: $('[data-cd="seconds"]'),
    };
    const labels = {
      days: $('[data-cd-label="days"]'),
      hours: $('[data-cd-label="hours"]'),
      minutes: $('[data-cd-label="minutes"]'),
      seconds: $('[data-cd-label="seconds"]'),
    };
    const caption = $("[data-countdown-caption]");
    const forms = {
      days: ["день", "дня", "дней"],
      hours: ["час", "часа", "часов"],
      minutes: ["минута", "минуты", "минут"],
      seconds: ["секунда", "секунды", "секунд"],
    };
    if (!els.days) return;

    const set = (key, value, pad = 2) => {
      if (els[key]) els[key].textContent = String(value).padStart(pad, "0");
      if (labels[key]) labels[key].textContent = plural(value, forms[key]);
    };

    const tick = () => {
      const now = Date.now();
      let diff = target - now;
      if (diff <= 0) {
        set("days", 0);
        set("hours", 0);
        set("minutes", 0);
        set("seconds", 0);
        if (caption) {
          caption.textContent = now - target < 36 * 60 * 60 * 1000
            ? "Этот день настал! Ждём вас!"
            : "Свадьба уже состоялась!";
        }
        return;
      }
      const days = Math.floor(diff / 86400000);
      diff -= days * 86400000;
      const hours = Math.floor(diff / 3600000);
      diff -= hours * 3600000;
      const minutes = Math.floor(diff / 60000);
      diff -= minutes * 60000;
      const seconds = Math.floor(diff / 1000);
      set("days", days);
      set("hours", hours);
      set("minutes", minutes);
      set("seconds", seconds);
    };

    tick();
    window.setInterval(tick, 1000);
  }

  // -------------------------------------------------------------------------
  // Lightbox
  // -------------------------------------------------------------------------

  function initLightbox() {
    const triggers = $$("[data-lightbox-src]");
    if (!triggers.length) return;
    const groups = new Map();
    triggers.forEach((el) => {
      const group = el.getAttribute("data-lightbox-group") || "default";
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(el);
    });
    groups.forEach((items) => {
      items.forEach((el, index) => {
        el.addEventListener("click", () => openLightbox(items, index, el));
      });
    });

    const box = $("#lightbox");
    if (!box) return;
    $("#lightboxClose").addEventListener("click", closeLightbox);
    $("#lightboxPrev").addEventListener("click", () => stepLightbox(-1));
    $("#lightboxNext").addEventListener("click", () => stepLightbox(1));
    box.addEventListener("click", (event) => {
      if (event.target === box || event.target.classList.contains("lightbox-stage")) closeLightbox();
    });
    document.addEventListener("keydown", (event) => {
      if (!state.lightbox) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeLightbox();
      } else if (event.key === "ArrowLeft") {
        stepLightbox(-1);
      } else if (event.key === "ArrowRight") {
        stepLightbox(1);
      } else if (event.key === "Tab") {
        trapFocus(event, box);
      }
    });

    // Свайпы на телефоне
    let touchX = null;
    box.addEventListener("touchstart", (event) => {
      touchX = event.changedTouches[0]?.clientX ?? null;
    }, { passive: true });
    box.addEventListener("touchend", (event) => {
      if (touchX === null) return;
      const dx = (event.changedTouches[0]?.clientX ?? touchX) - touchX;
      touchX = null;
      if (Math.abs(dx) > 55) stepLightbox(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  function openLightbox(items, index, trigger) {
    const box = $("#lightbox");
    if (!box) return;
    state.lightbox = { items, index };
    state.lastFocus = trigger || document.activeElement;
    box.hidden = false;
    document.body.style.overflow = "hidden";
    renderLightbox();
    $("#lightboxClose")?.focus({ preventScroll: true });
  }

  function closeLightbox() {
    const box = $("#lightbox");
    if (!box || !state.lightbox) return;
    box.hidden = true;
    document.body.style.overflow = "";
    state.lightbox = null;
    const img = $("#lightboxImg");
    if (img) img.removeAttribute("src");
    if (state.lastFocus && typeof state.lastFocus.focus === "function") {
      state.lastFocus.focus({ preventScroll: true });
    }
  }

  function stepLightbox(delta) {
    if (!state.lightbox) return;
    const total = state.lightbox.items.length;
    if (total <= 1) return;
    state.lightbox.index = (state.lightbox.index + delta + total) % total;
    renderLightbox();
  }

  function renderLightbox() {
    if (!state.lightbox) return;
    const { items, index } = state.lightbox;
    const el = items[index];
    const src = el.getAttribute("data-lightbox-src") || "";
    const title = el.getAttribute("data-lightbox-title") || "";
    const download = el.getAttribute("data-lightbox-download") || "";
    const img = $("#lightboxImg");
    const titleEl = $("#lightboxTitle");
    const bottom = $("#lightboxBottom");
    const prev = $("#lightboxPrev");
    const next = $("#lightboxNext");
    img.src = src;
    img.alt = title;
    titleEl.textContent = items.length > 1 ? `${title} · ${index + 1} / ${items.length}` : title;
    const multi = items.length > 1;
    prev.hidden = !multi;
    next.hidden = !multi;
    bottom.innerHTML = "";
    if (download) {
      const a = document.createElement("a");
      a.href = download;
      a.download = "";
      a.textContent = "Скачать приглашение в PNG";
      bottom.appendChild(a);
    }
    if (multi) {
      const counter = document.createElement("span");
      counter.textContent = `${index + 1} / ${items.length}`;
      bottom.appendChild(counter);
    }
  }

  function trapFocus(event, container) {
    const focusable = $$(
      'button:not([hidden]):not([disabled]), a[href], input:not([hidden]), textarea:not([hidden]), [tabindex]:not([tabindex="-1"])',
      container,
    ).filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // -------------------------------------------------------------------------
  // RSVP
  // -------------------------------------------------------------------------

  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") return null;
      if (typeof data.editToken !== "string" || !data.editToken) return null;
      if (data.attending !== "yes" && data.attending !== "no") return null;
      return {
        editToken: data.editToken,
        name: typeof data.name === "string" ? data.name : "",
        attending: data.attending,
        guests: Number.isInteger(data.guests) ? Math.min(MAX_GUESTS, Math.max(1, data.guests)) : 1,
        message: typeof data.message === "string" ? data.message : "",
      };
    } catch (_) {
      return null;
    }
  }

  function saveSaved(record) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    } catch (_) {
      // приватный режим — не страшно, ответ уже сохранён на сервере
    }
  }

  function initRsvp() {
    const form = $("#rsvpForm");
    if (!form) return;
    const nameInput = $("#guestName");
    const yes = $("#attendingYes");
    const no = $("#attendingNo");
    const guestsBlock = $("#guestsBlock");
    const guestsValue = $("#guestsValue");
    const minus = $("#guestsMinus");
    const plus = $("#guestsPlus");
    const message = $("#guestMessage");
    const messageCount = $("#messageCount");
    const errorBox = $("#rsvpError");
    const submit = $("#rsvpSubmit");
    const formWrap = $("#rsvpFormWrap");
    const success = $("#rsvpSuccess");
    const savedNote = $("#savedNote");
    const savedNoteText = $("#savedNoteText");
    const successTitle = $("#successTitle");
    const successText = $("#successText");
    const successEdit = $("#successEditBtn");

    state.saved = loadSaved();

    const setGuests = (n) => {
      state.guests = Math.min(MAX_GUESTS, Math.max(1, Number(n) || 1));
      guestsValue.textContent = String(state.guests);
      minus.disabled = state.guests <= 1;
      plus.disabled = state.guests >= MAX_GUESTS;
    };

    const attending = () => (no.checked ? "no" : "yes");

    const syncAttending = () => {
      const isYes = attending() === "yes";
      guestsBlock.hidden = !isYes;
      setGuests(state.guests);
    };

    const updateCount = () => {
      messageCount.textContent = String(message.value.length);
    };

    const showError = (text) => {
      errorBox.textContent = text;
      errorBox.hidden = !text;
    };

    const updateSavedNote = () => {
      if (!state.saved) {
        savedNote.hidden = true;
        submit.textContent = "Отправить ответ";
        return;
      }
      const s = state.saved;
      savedNoteText.textContent = s.attending === "yes"
        ? `Вы уже ответили: придёте, гостей — ${s.guests}. Чтобы изменить ответ, поправьте данные ниже и нажмите «Обновить ответ».`
        : "Вы уже ответили: не сможете прийти. Чтобы изменить ответ, поправьте данные ниже и нажмите «Обновить ответ».";
      savedNote.hidden = false;
      submit.textContent = "Обновить ответ";
    };

    const fillForm = () => {
      if (!state.saved) return;
      nameInput.value = state.saved.name;
      message.value = state.saved.message;
      if (state.saved.attending === "no") no.checked = true;
      else yes.checked = true;
      state.guests = state.saved.guests;
      syncAttending();
      updateCount();
      updateSavedNote();
    };

    const showSuccess = (rsvp) => {
      formWrap.hidden = true;
      success.hidden = false;
      if (rsvp.attending === "yes") {
        successTitle.textContent = "Спасибо, ждём вас!";
        successText.textContent = `${rsvp.name}, мы очень рады! Отметили, что придёт гостей: ${rsvp.guests}. Если планы изменятся — просто нажмите «Изменить ответ».`;
      } else {
        successTitle.textContent = "Спасибо, что ответили!";
        successText.textContent = `${rsvp.name}, нам будет вас не хватать. Обязательно увидимся и отпразднуем вместе позже!`;
      }
      success.scrollIntoView({ behavior: "smooth", block: "center" });
    };

    minus.addEventListener("click", () => setGuests(state.guests - 1));
    plus.addEventListener("click", () => setGuests(state.guests + 1));
    yes.addEventListener("change", syncAttending);
    no.addEventListener("change", syncAttending);
    message.addEventListener("input", updateCount);
    nameInput.addEventListener("input", () => showError(""));

    successEdit.addEventListener("click", () => {
      success.hidden = true;
      formWrap.hidden = false;
      updateSavedNote();
      nameInput.focus({ preventScroll: true });
      formWrap.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.submitting) return;
      showError("");
      const name = nameInput.value.replace(/\s+/g, " ").trim();
      const att = attending();
      if (name.length < 2) {
        showError("Пожалуйста, укажите имя — хотя бы 2 символа.");
        nameInput.focus();
        return;
      }
      if (name.length > 80) {
        showError("Имя получилось слишком длинным — максимум 80 символов.");
        nameInput.focus();
        return;
      }
      if (message.value.length > 600) {
        showError("Пожелание получилось слишком длинным — максимум 600 символов.");
        message.focus();
        return;
      }
      const payload = {
        name,
        attending: att,
        guests: att === "yes" ? state.guests : 0,
        message: message.value.trim(),
      };
      if (state.saved?.editToken) payload.editToken = state.saved.editToken;

      state.submitting = true;
      const oldLabel = submit.textContent;
      submit.disabled = true;
      submit.textContent = "Отправляем...";
      try {
        const res = await fetch("/api/rsvp", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload),
        });
        let data = null;
        try {
          data = await res.json();
        } catch (_) {
          data = null;
        }
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || "Не получилось отправить ответ. Попробуйте ещё раз.");
        }
        const rsvp = data.rsvp;
        state.saved = {
          editToken: data.editToken || rsvp.token,
          name: rsvp.name,
          attending: rsvp.attending,
          guests: rsvp.guests,
          message: rsvp.message,
        };
        saveSaved(state.saved);
        updateSavedNote();
        showSuccess(rsvp);
      } catch (error) {
        showError(error?.message || "Не получилось отправить ответ. Проверьте интернет и попробуйте ещё раз.");
      } finally {
        state.submitting = false;
        submit.disabled = false;
        submit.textContent = state.saved ? "Обновить ответ" : oldLabel;
      }
    });

    fillForm();
    syncAttending();
    updateCount();
    updateSavedNote();
  }

  // -------------------------------------------------------------------------
  // Envelope intro
  // -------------------------------------------------------------------------

  function initEnvelopeIntro() {
    const overlay = $("#envelopeIntro");
    if (!overlay) return;
    const seal = $("#envelopeSeal");
    const envelope = $("#envelope");
    const params = new URLSearchParams(window.location.search);
    const forceShow = params.has("envelope");
    let seen = false;
    try {
      seen = window.sessionStorage.getItem("wedding_envelope_seen") === "1";
    } catch (_) {
      seen = false;
    }
    if (seen && !forceShow) {
      overlay.hidden = true;
      return;
    }

    overlay.hidden = false;
    document.body.classList.add("intro-lock");
    let opening = false;
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const open = () => {
      if (opening) return;
      opening = true;
      if (window.__weddingMusicStart) window.__weddingMusicStart();
      overlay.classList.add("is-opening");
      try {
        window.sessionStorage.setItem("wedding_envelope_seen", "1");
      } catch (_) {
        // приватный режим — просто откроем без запоминания
      }
      const fadeDelay = reduceMotion ? 30 : 1650;
      const hideDelay = reduceMotion ? 60 : 2400;
      window.setTimeout(() => overlay.classList.add("is-open"), fadeDelay);
      window.setTimeout(() => {
        overlay.hidden = true;
        overlay.setAttribute("aria-hidden", "true");
        document.body.classList.remove("intro-lock");
      }, hideDelay);
    };

    if (seal) seal.addEventListener("click", open);
    if (envelope) envelope.addEventListener("click", open);
    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        open();
      }
    });
  }

  // -------------------------------------------------------------------------
  // Download sheet (mobile-friendly download of invitation cards)
  // -------------------------------------------------------------------------

  function initDownloadSheet() {
    const btn = $("#downloadAllBtn");
    const sheet = $("#downloadSheet");
    if (!btn || !sheet) return;
    const isMobile =
      /Android|iPhone|iPad|iPod|Telegram|WhatsApp/i.test(navigator.userAgent || "") ||
      (window.matchMedia && window.matchMedia("(max-width: 760px)").matches);
    const close = () => {
      sheet.hidden = true;
      document.body.classList.remove("intro-lock");
    };
    btn.addEventListener("click", (event) => {
      if (!isMobile) return;
      event.preventDefault();
      sheet.hidden = false;
      document.body.classList.add("intro-lock");
    });
    sheet.addEventListener("click", (event) => {
      if (event.target.closest("[data-download-close]")) close();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !sheet.hidden) close();
    });
  }

  // -------------------------------------------------------------------------
  // Background music (3 variants, starts after opening the envelope)
  // -------------------------------------------------------------------------

  function initMusic() {
    const audio = $("#bgMusic");
    const player = $("#musicPlayer");
    const toggle = $("#musicToggle");
    if (!audio || !player || !toggle) return;
    const tracks = Array.from(player.querySelectorAll(".music-track"));
    const STORAGE_KEY = "wedding_music_track";
    const MUTE_KEY = "wedding_music_muted";
    let current = tracks[0] ? tracks[0].dataset.track : "music-gusli";
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved && tracks.some((t) => t.dataset.track === saved)) current = saved;
    } catch (_) {}
    let wantedPlaying = false;
    try {
      wantedPlaying = window.localStorage.getItem(MUTE_KEY) !== "1";
    } catch (_) {
      wantedPlaying = true;
    }
    const setActive = () => {
      tracks.forEach((t) => t.classList.toggle("is-active", t.dataset.track === current));
    };
    const setPlayingUi = (playing) => {
      player.classList.toggle("is-playing", playing);
      toggle.setAttribute("aria-pressed", playing ? "true" : "false");
      toggle.setAttribute("aria-label", playing ? "Выключить музыку" : "Включить музыку");
    };
    const load = (name) => {
      audio.src = "audio/" + name + ".mp3";
      audio.volume = 0.55;
      audio.load();
    };
    const play = () => {
      const p = audio.play();
      if (p && p.catch) p.catch(() => setPlayingUi(false));
      setPlayingUi(true);
      try { window.localStorage.setItem(MUTE_KEY, "0"); } catch (_) {}
    };
    const pause = () => {
      audio.pause();
      setPlayingUi(false);
      try { window.localStorage.setItem(MUTE_KEY, "1"); } catch (_) {}
    };
    load(current);
    setActive();
    player.hidden = false;
    audio.addEventListener("play", () => setPlayingUi(true));
    audio.addEventListener("pause", () => setPlayingUi(false));
    toggle.addEventListener("click", () => {
      if (audio.paused) play(); else pause();
    });
    tracks.forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.dataset.track;
        if (name !== current) {
          current = name;
          try { window.localStorage.setItem(STORAGE_KEY, current); } catch (_) {}
          setActive();
          load(current);
        }
        play();
      });
    });
    window.__weddingMusicStart = () => {
      player.hidden = false;
      let muted = false;
      try { muted = window.localStorage.getItem(MUTE_KEY) === "1"; } catch (_) {}
      if (!muted) play();
    };
  }

  // -------------------------------------------------------------------------
  // Start
  // -------------------------------------------------------------------------

  initMusic();
  initEnvelopeIntro();
  initDownloadSheet();
  loadConfig();
  initLightbox();
  initRsvp();
})();
