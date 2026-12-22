/* Штаб свадьбы — админ-панель */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const state = {
    data: null,
    rows: [],
    filter: "all",
    search: "",
    loading: false,
    toastTimer: null,
    confirmAction: null,
    confirmBusy: false,
    editRow: null,
    editBusy: false,
  };

  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function normalizeName(value) {
    return String(value || "")
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll("ё", "е")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  function plural(n, forms) {
    const n10 = Math.abs(n) % 10;
    const n100 = Math.abs(n) % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
    return forms[2];
  }

  function formatDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function showToast(message, isError = false) {
    const toast = $("#toast");
    if (!toast) return;
    window.clearTimeout(state.toastTimer);
    toast.textContent = message;
    toast.classList.toggle("is-error", Boolean(isError));
    toast.hidden = false;
    window.requestAnimationFrame(() => toast.classList.add("is-visible"));
    state.toastTimer = window.setTimeout(() => {
      toast.classList.remove("is-visible");
      window.setTimeout(() => {
        if (!toast.classList.contains("is-visible")) toast.hidden = true;
      }, 220);
    }, isError ? 5000 : 3200);
  }

  async function api(path, options = {}) {
    const { headers, ...rest } = options;
    const res = await fetch(path, {
      ...rest,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(headers || {}),
      },
    });
    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      data = null;
    }
    if (res.status === 401) {
      showLogin("Сессия истекла — войдите заново.");
      throw new ApiError("Сессия истекла", 401);
    }
    if (!res.ok) throw new ApiError(data?.error || "Не удалось выполнить запрос", res.status);
    return data;
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = String(value);
  }

  // -------------------------------------------------------------------------
  // Views
  // -------------------------------------------------------------------------

  function showLogin(message = "") {
    $("#dashboardView").hidden = true;
    $("#loginView").hidden = false;
    document.title = "Вход — Штаб свадьбы";
    closeAllModals();
    const error = $("#loginError");
    if (message) {
      error.textContent = message;
      error.hidden = false;
    } else {
      error.hidden = true;
    }
    window.setTimeout(() => $("#password")?.focus(), 60);
  }

  function showDashboard() {
    $("#loginView").hidden = true;
    $("#dashboardView").hidden = false;
    document.title = "Штаб свадьбы — Иван да Дарья";
  }

  // -------------------------------------------------------------------------
  // Login / logout
  // -------------------------------------------------------------------------

  function initAuth() {
    $("#loginForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const passwordInput = $("#password");
      const errorBox = $("#loginError");
      const button = $("#loginBtn");
      errorBox.hidden = true;
      const password = passwordInput.value;
      if (!password) {
        errorBox.textContent = "Введите пароль";
        errorBox.hidden = false;
        passwordInput.focus();
        return;
      }
      button.disabled = true;
      button.textContent = "Входим...";
      try {
        const res = await fetch("/api/admin/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ password }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || "Неверный пароль");
        passwordInput.value = "";
        showDashboard();
        await loadData();
      } catch (error) {
        errorBox.textContent = error.message || "Не удалось войти";
        errorBox.hidden = false;
        passwordInput.select();
      } finally {
        button.disabled = false;
        button.textContent = "Войти";
      }
    });

    $("#logoutBtn").addEventListener("click", async () => {
      try {
        await fetch("/api/admin/logout", {
          method: "POST",
          headers: { Accept: "application/json" },
        });
      } catch (_) {
        // всё равно показываем вход
      }
      showLogin();
    });
  }

  // -------------------------------------------------------------------------
  // Data loading
  // -------------------------------------------------------------------------

  async function loadData({ silent = false } = {}) {
    if (state.loading) return;
    state.loading = true;
    try {
      const data = await api("/api/admin/data");
      state.data = data;
      buildRows();
      renderStats();
      renderTable();
      const time = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
      setText("updatedAt", `Обновлено в ${time}`);
    } catch (error) {
      if (!silent && error.status !== 401) showToast(error.message || "Не удалось загрузить данные", true);
    } finally {
      state.loading = false;
      $("#refreshBtn")?.classList.remove("is-loading");
    }
  }

  function buildRows() {
    const data = state.data || { rsvps: [], invited: [] };
    const rsvps = Array.isArray(data.rsvps) ? data.rsvps : [];
    const invited = Array.isArray(data.invited) ? data.invited : [];

    const byName = new Map();
    for (const r of rsvps) {
      const key = normalizeName(r.name);
      const prev = byName.get(key);
      if (!prev || r.updatedAt > prev.updatedAt) byName.set(key, r);
    }

    const matchedTokens = new Set();
    const rows = [];

    for (const g of invited) {
      const r = byName.get(normalizeName(g.name));
      if (r) {
        matchedTokens.add(r.token);
        rows.push({
          key: `inv:${g.id}:resp:${r.token}`,
          name: r.name,
          group: g.group || "",
          status: r.attending,
          guests: r.guests,
          message: r.message || "",
          updatedAt: r.updatedAt,
          createdAt: r.createdAt,
          rsvpToken: r.token,
          invitedId: g.id,
          inList: true,
        });
      } else {
        rows.push({
          key: `inv:${g.id}`,
          name: g.name,
          group: g.group || "",
          status: "pending",
          guests: 0,
          message: "",
          updatedAt: "",
          createdAt: g.createdAt,
          rsvpToken: null,
          invitedId: g.id,
          inList: true,
        });
      }
    }

    for (const r of rsvps) {
      if (matchedTokens.has(r.token)) continue;
      rows.push({
        key: `resp:${r.token}`,
        name: r.name,
        group: "",
        status: r.attending,
        guests: r.guests,
        message: r.message || "",
        updatedAt: r.updatedAt,
        createdAt: r.createdAt,
        rsvpToken: r.token,
        invitedId: null,
        inList: false,
      });
    }

    rows.sort((a, b) => {
      const ap = a.status === "pending" ? 1 : 0;
      const bp = b.status === "pending" ? 1 : 0;
      if (ap !== bp) return ap - bp;
      if (!ap) return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
      return a.name.localeCompare(b.name, "ru");
    });

    state.rows = rows;
  }

  function renderStats() {
    const s = state.data?.stats || {};
    const yesGuests = Number(s.yesGuests || 0);
    const yesResponses = Number(s.yesResponses || 0);
    const noResponses = Number(s.noResponses || 0);
    const invitedTotal = Number(s.invitedTotal || 0);
    const invitedResponded = Number(s.invitedResponded || 0);
    const invitedPending = Number(s.invitedPending || 0);
    const uninvited = Number(s.uninvitedResponses || 0);

    setText("statYesPeople", yesGuests);
    setText("statYesSub", `${yesResponses} ${plural(yesResponses, ["ответ", "ответа", "ответов"])}`);
    setText("statNo", noResponses);
    setText("statNoSub", `${noResponses} ${plural(noResponses, ["ответ", "ответа", "ответов"])}`);
    setText("statPending", invitedPending);
    setText(
      "statPendingSub",
      invitedTotal
        ? `из ${invitedTotal} ${plural(invitedTotal, ["приглашённого", "приглашённых", "приглашённых"])}`
        : "добавьте список гостей",
    );
    setText("statInvited", invitedTotal);
    setText(
      "statInvitedSub",
      invitedTotal
        ? `ответили: ${invitedResponded} из ${invitedTotal}`
        : "гостей в списке",
    );

    const progressCard = $("#progressCard");
    if (invitedTotal > 0) {
      const percent = Math.max(0, Math.min(100, Math.round((invitedResponded / invitedTotal) * 100)));
      progressCard.hidden = false;
      setText("progressText", `Ответили ${invitedResponded} из ${invitedTotal} приглашённых`);
      setText("progressPercent", `${percent}%`);
      $("#progressFill").style.width = `${percent}%`;
      $("#progressBar").setAttribute("aria-valuenow", String(percent));
    } else {
      progressCard.hidden = true;
    }

    const note = $("#uninvitedNote");
    if (uninvited > 0) {
      note.hidden = false;
      note.textContent = `Ответов от гостей вне списка: ${uninvited}. Они тоже учтены в статистике и видны в таблице.`;
    } else {
      note.hidden = true;
    }
  }

  function filteredRows() {
    const q = normalizeName(state.search);
    return state.rows.filter((row) => {
      if (state.filter !== "all" && row.status !== state.filter) return false;
      if (!q) return true;
      const haystack = normalizeName(`${row.name} ${row.group} ${row.message}`);
      return haystack.includes(q);
    });
  }

  function renderTable() {
    const all = state.rows;
    setText("countAll", all.length);
    setText("countYes", all.filter((r) => r.status === "yes").length);
    setText("countNo", all.filter((r) => r.status === "no").length);
    setText("countPending", all.filter((r) => r.status === "pending").length);

    const rows = filteredRows();
    setText("totalRowsBadge", rows.length);

    const tbody = $("#guestTableBody");
    const table = $("#guestTable");
    const empty = $("#emptyState");
    tbody.textContent = "";

    if (!rows.length) {
      table.hidden = true;
      empty.hidden = false;
      const hasRows = all.length > 0;
      if (!hasRows) {
        setText("emptyTitle", "Пока никого нет");
        setText(
          "emptyText",
          "Как только гости заполнят форму на сайте, их ответы появятся здесь. Можно заранее добавить список приглашённых ниже.",
        );
      } else if (state.search.trim()) {
        setText("emptyTitle", "Ничего не найдено");
        setText("emptyText", "Попробуйте изменить запрос или сбросить фильтр.");
      } else {
        const labels = {
          yes: ["Пока никто не подтвердил участие", "Как только появятся ответы «Приду», они будут здесь."],
          no: ["Пока никто не отказался", "Здесь появятся ответы «Не смогу прийти»."],
          pending: ["Все ответили!", "В списке приглашённых не осталось гостей без ответа."],
        };
        const [title, text] = labels[state.filter] || ["Здесь пока пусто", "Попробуйте изменить фильтр."];
        setText("emptyTitle", title);
        setText("emptyText", text);
      }
      return;
    }

    table.hidden = false;
    empty.hidden = true;

    const frag = document.createDocumentFragment();
    for (const row of rows) {
      const tr = document.createElement("tr");
      tr.dataset.key = row.key;

      // Гость
      const tdGuest = document.createElement("td");
      tdGuest.className = "cell-guest";
      const name = document.createElement("span");
      name.className = "guest-name";
      name.textContent = row.name;
      tdGuest.appendChild(name);
      const meta = document.createElement("div");
      meta.className = "guest-meta";
      const sourceTag = document.createElement("span");
      sourceTag.className = "tag";
      sourceTag.textContent = row.inList ? "В списке" : "Вне списка";
      meta.appendChild(sourceTag);
      if (row.group) {
        const groupTag = document.createElement("span");
        groupTag.className = "tag tag-group";
        groupTag.textContent = row.group;
        meta.appendChild(groupTag);
      }
      tdGuest.appendChild(meta);
      tr.appendChild(tdGuest);

      // Статус
      const tdStatus = document.createElement("td");
      tdStatus.dataset.label = "Статус";
      const status = document.createElement("span");
      status.className = `status status-${row.status}`;
      status.textContent = row.status === "yes"
        ? "Придёт"
        : row.status === "no"
        ? "Не сможет"
        : "Не ответил(а)";
      tdStatus.appendChild(status);
      tr.appendChild(tdStatus);

      // Гостей
      const tdGuests = document.createElement("td");
      tdGuests.dataset.label = "Гостей";
      const count = document.createElement("span");
      count.className = "guest-count";
      count.textContent = row.status === "pending"
        ? "—"
        : `${row.guests} ${plural(row.guests, ["человек", "человека", "человек"])}`;
      tdGuests.appendChild(count);
      tr.appendChild(tdGuests);

      // Пожелание
      const tdMessage = document.createElement("td");
      tdMessage.dataset.label = "Пожелание";
      const msg = document.createElement("div");
      msg.className = "guest-message" + (row.message ? "" : " is-empty");
      msg.textContent = row.message || "Без пожеланий";
      if (row.message) msg.title = row.message;
      tdMessage.appendChild(msg);
      tr.appendChild(tdMessage);

      // Когда
      const tdWhen = document.createElement("td");
      tdWhen.dataset.label = "Когда";
      const when = document.createElement("span");
      when.className = "guest-when";
      when.textContent = row.updatedAt ? formatDate(row.updatedAt) : "Ждём ответа";
      if (row.updatedAt) when.title = new Date(row.updatedAt).toLocaleString("ru-RU");
      tdWhen.appendChild(when);
      tr.appendChild(tdWhen);

      // Действия
      const tdActions = document.createElement("td");
      tdActions.dataset.label = "Действия";
      const actions = document.createElement("div");
      actions.className = "row-actions";
      if (row.rsvpToken) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "row-btn";
        editBtn.dataset.action = "edit";
        editBtn.dataset.key = row.key;
        editBtn.textContent = "Изменить";
        actions.appendChild(editBtn);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "row-btn danger";
        delBtn.dataset.action = "delete-rsvp";
        delBtn.dataset.key = row.key;
        delBtn.textContent = "Удалить ответ";
        actions.appendChild(delBtn);
      }
      if (row.invitedId) {
        const invBtn = document.createElement("button");
        invBtn.type = "button";
        invBtn.className = "row-btn muted";
        invBtn.dataset.action = "delete-invited";
        invBtn.dataset.key = row.key;
        invBtn.textContent = "Убрать из списка";
        actions.appendChild(invBtn);
      }
      tdActions.appendChild(actions);
      tr.appendChild(tdActions);

      frag.appendChild(tr);
    }
    tbody.appendChild(frag);
  }

  function rowByKey(key) {
    return state.rows.find((r) => r.key === key) || null;
  }

  // -------------------------------------------------------------------------
  // Modals
  // -------------------------------------------------------------------------

  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.hidden = false;
    document.body.classList.add("modal-open");
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.hidden = true;
    if (!$$(".modal:not([hidden])").length) document.body.classList.remove("modal-open");
  }

  function closeAllModals() {
    $$(".modal").forEach((m) => { m.hidden = true; });
    document.body.classList.remove("modal-open");
  }

  function askConfirm({ title, text, okText = "Удалить", onOk }) {
    setText("confirmTitle", title);
    setText("confirmText", text);
    const ok = $("#confirmOk");
    ok.textContent = okText;
    ok.disabled = false;
    state.confirmAction = onOk;
    state.confirmBusy = false;
    openModal("confirmModal");
    window.setTimeout(() => ok.focus(), 50);
  }

  async function runConfirm() {
    if (!state.confirmAction || state.confirmBusy) return;
    const ok = $("#confirmOk");
    state.confirmBusy = true;
    ok.disabled = true;
    const original = ok.textContent;
    ok.textContent = "Удаляем...";
    try {
      await state.confirmAction();
      closeModal("confirmModal");
      state.confirmAction = null;
    } catch (error) {
      if (error.status !== 401) showToast(error.message || "Не удалось удалить", true);
    } finally {
      state.confirmBusy = false;
      ok.disabled = false;
      ok.textContent = original;
    }
  }

  function initConfirm() {
    $("#confirmCancel").addEventListener("click", () => {
      if (state.confirmBusy) return;
      closeModal("confirmModal");
      state.confirmAction = null;
    });
    $("#confirmOk").addEventListener("click", runConfirm);
    $("#confirmModal").addEventListener("click", (event) => {
      if (event.target === $("#confirmModal") && !state.confirmBusy) {
        closeModal("confirmModal");
        state.confirmAction = null;
      }
    });
  }

  function syncEditGuests() {
    const isYes = $("#editAttendingYes").checked;
    $("#editGuestsBlock").hidden = !isYes;
    if (isYes) {
      const input = $("#editGuests");
      if (!input.value || Number(input.value) < 1) input.value = "1";
    }
  }

  function openEditModal(row) {
    if (!row || !row.rsvpToken) return;
    state.editRow = row;
    $("#editToken").value = row.rsvpToken;
    $("#editName").value = row.name;
    $("#editMessage").value = row.message || "";
    $("#editAttendingYes").checked = row.status === "yes";
    $("#editAttendingNo").checked = row.status === "no";
    $("#editGuests").value = String(row.status === "yes" ? Math.max(1, row.guests) : 1);
    $("#editError").hidden = true;
    syncEditGuests();
    openModal("editModal");
    window.setTimeout(() => $("#editName")?.focus(), 60);
  }

  function closeEditModal() {
    if (state.editBusy) return;
    closeModal("editModal");
    state.editRow = null;
  }

  function initEditModal() {
    $("#editClose").addEventListener("click", closeEditModal);
    $("#editCancel").addEventListener("click", closeEditModal);
    $("#editModal").addEventListener("click", (event) => {
      if (event.target === $("#editModal")) closeEditModal();
    });
    $("#editAttendingYes").addEventListener("change", syncEditGuests);
    $("#editAttendingNo").addEventListener("change", syncEditGuests);

    $("#editForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.editBusy || !state.editRow) return;
      const errorBox = $("#editError");
      errorBox.hidden = true;
      const token = $("#editToken").value;
      const name = $("#editName").value.replace(/\s+/g, " ").trim();
      const attending = $("#editAttendingYes").checked ? "yes" : "no";
      const guests = attending === "yes" ? Number($("#editGuests").value) : 0;
      const message = $("#editMessage").value.trim();
      if (name.length < 2) {
        errorBox.textContent = "Имя должно быть не короче 2 символов.";
        errorBox.hidden = false;
        $("#editName").focus();
        return;
      }
      if (attending === "yes" && (!Number.isInteger(guests) || guests < 1 || guests > 8)) {
        errorBox.textContent = "Количество гостей должно быть целым числом от 1 до 8.";
        errorBox.hidden = false;
        $("#editGuests").focus();
        return;
      }
      const button = $("#editSave");
      state.editBusy = true;
      button.disabled = true;
      button.textContent = "Сохраняем...";
      try {
        await api(`/api/admin/rsvp/${encodeURIComponent(token)}`, {
          method: "PATCH",
          body: JSON.stringify({ name, attending, guests, message }),
        });
        state.editBusy = false;
        closeModal("editModal");
        state.editRow = null;
        showToast("Ответ обновлён");
        await loadData({ silent: true });
      } catch (error) {
        if (error.status !== 401) {
          errorBox.textContent = error.message || "Не удалось сохранить";
          errorBox.hidden = false;
        }
      } finally {
        state.editBusy = false;
        button.disabled = false;
        button.textContent = "Сохранить";
      }
    });
  }

  function initTableActions() {
    $("#guestTableBody").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      const row = rowByKey(button.dataset.key);
      if (!row) return;
      const action = button.dataset.action;
      if (action === "edit") {
        openEditModal(row);
      } else if (action === "delete-rsvp") {
        askConfirm({
          title: "Удалить ответ?",
          text: `Ответ гостя «${row.name}» будет удалён без возможности восстановления.${row.inList ? " Если гость есть в списке приглашённых, он вернётся в статус «Не ответил(а)»." : ""}`,
          okText: "Удалить ответ",
          onOk: async () => {
            await api(`/api/admin/rsvp/${encodeURIComponent(row.rsvpToken)}`, { method: "DELETE" });
            showToast("Ответ удалён");
            await loadData({ silent: true });
          },
        });
      } else if (action === "delete-invited") {
        askConfirm({
          title: "Убрать из списка?",
          text: `«${row.name}» будет убран(а) из списка приглашённых.${row.rsvpToken ? " Ответ с сайта при этом сохранится в таблице." : ""}`,
          okText: "Убрать из списка",
          onOk: async () => {
            await api(`/api/admin/invited/${encodeURIComponent(row.invitedId)}`, { method: "DELETE" });
            showToast("Гость убран из списка");
            await loadData({ silent: true });
          },
        });
      }
    });
  }

  // -------------------------------------------------------------------------
  // Filters, search, invite form, export
  // -------------------------------------------------------------------------

  function initControls() {
    $("#refreshBtn").addEventListener("click", () => {
      const btn = $("#refreshBtn");
      btn.classList.add("is-loading");
      loadData();
    });

    $$(".filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.filter = btn.dataset.filter || "all";
        $$(".filter-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderTable();
      });
    });

    $("#searchInput").addEventListener("input", (event) => {
      state.search = event.target.value || "";
      renderTable();
    });

    $("#inviteForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const textarea = $("#inviteNames");
      const groupInput = $("#inviteGroup");
      const button = $("#inviteSubmit");
      const names = textarea.value
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!names.length) {
        showToast("Введите хотя бы одно имя — по одному в строке", true);
        textarea.focus();
        return;
      }
      if (names.length > 300) {
        showToast("Слишком много имён за один раз — максимум 300", true);
        return;
      }
      button.disabled = true;
      const original = button.textContent;
      button.textContent = "Добавляем...";
      try {
        const result = await api("/api/admin/invited", {
          method: "POST",
          body: JSON.stringify({ names, group: groupInput.value.trim() }),
        });
        const added = result.added?.length || 0;
        const skipped = Number(result.skipped || 0);
        if (added === 0) {
          showToast(skipped ? "Все эти гости уже есть в списке" : "Не удалось добавить имена", skipped === 0);
        } else {
          showToast(`Добавлено: ${added}${skipped ? `, пропущено: ${skipped}` : ""}`);
          textarea.value = "";
          groupInput.value = "";
          await loadData({ silent: true });
        }
      } catch (error) {
        if (error.status !== 401) showToast(error.message || "Не удалось добавить гостей", true);
      } finally {
        button.disabled = false;
        button.textContent = original;
      }
    });

    $$("[data-export]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const type = btn.dataset.export || "rsvp";
        const original = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Готовим файл...";
        try {
          const res = await fetch(`/api/admin/export?type=${encodeURIComponent(type)}`, {
            headers: { Accept: "text/csv" },
          });
          if (res.status === 401) {
            showLogin("Сессия истекла — войдите заново.");
            return;
          }
          if (!res.ok) {
            const data = await res.json().catch(() => null);
            throw new Error(data?.error || "Не удалось выгрузить файл");
          }
          const blob = await res.blob();
          const disposition = res.headers.get("content-disposition") || "";
          const match = disposition.match(/filename="([^"]+)"/);
          const filename = match?.[1] || `ivan-darya-${type}.csv`;
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1500);
          showToast("Файл скачан");
        } catch (error) {
          showToast(error.message || "Не удалось выгрузить файл", true);
        } finally {
          btn.disabled = false;
          btn.textContent = original;
        }
      });
    });
  }

  function initKeyboard() {
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const confirmOpen = !$("#confirmModal").hidden;
      const editOpen = !$("#editModal").hidden;
      if (confirmOpen && !state.confirmBusy) {
        closeModal("confirmModal");
        state.confirmAction = null;
      } else if (editOpen) {
        closeEditModal();
      }
    });
  }

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------

  async function boot() {
    initAuth();
    initConfirm();
    initEditModal();
    initTableActions();
    initControls();
    initKeyboard();

    try {
      const res = await fetch("/api/admin/session", { headers: { Accept: "application/json" } });
      const data = await res.json().catch(() => null);
      if (data?.authenticated) {
        showDashboard();
        await loadData();
      } else {
        showLogin();
      }
    } catch (_) {
      showLogin("Не удалось связаться с сервером. Проверьте соединение.");
    }

    window.setInterval(() => {
      if (
        $("#dashboardView").hidden ||
        document.hidden ||
        state.loading ||
        $$(".modal:not([hidden])").length > 0
      ) return;
      loadData({ silent: true });
    }, 45000);
  }

  boot();
})();
