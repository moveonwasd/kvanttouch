/* ============================================================================
   ((квантtouch)) v2.9.25 — Core Controller
   ============================================================================ */

(() => {
  'use strict';

  const REQUIRED_SCRIPT_VERSION = '2.9.17';
  const B24_CHAT_SUPPORT = 'chat2915753'; // Поддержка: педагоги и админы
  const B24_CHAT_ZERO = 'chat2916055';    // Поддержка: новые клиенты + нулевые уроки
  const B24_CHAT_SEARCH = 'chat5284931';  // Поиск учеников(преподаватели)
  const isZeroLessonText = (s) => /нулев|(?<![\p{L}\p{N}])0\s*(?:-?[йы]|урок)|урок\s*0(?![\p{L}\p{N}])/iu.test(String(s || ''));
  const LS_BACKUP_KEY = 'kvant_touch_store_v2_backup';
  const CACHE_RETENTION_MS = 65 * 24 * 60 * 60 * 1000;   // ~2+ months unused
  const EMPTY_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;    // empty untouched drafts
  const STREAK_RETENTION_MS = 400 * 24 * 60 * 60 * 1000; // >1 year inactive
  const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;         // run at most once/day

  const BUILTIN_LINKS = [
    { id: 'erp', title: 'ERP', url: 'https://erp.kvantastica.ru/admin/teacher-study', icon: 'list', builtin: true },
    { id: 'crm', title: 'ALFACRM', url: 'https://codeclassonline.s20.online/teacher/1/calendar/index', icon: 'list', builtin: true },
    { id: 'b24', title: 'Битрикс24', url: 'https://b24-giokjj.bitrix24.ru/', icon: 'chat', builtin: true },
    { id: 'myquiz', title: 'MyQuiz', url: 'https://console.myquiz.ru/', icon: 'quiz', builtin: true },
    { id: 'base', title: 'База Крылова', url: 'https://base-by-krylov.ru/space/', icon: 'list', builtin: true }
  ];

  const COURSE_RULES = [
    { pattern: 'High Online Expert', code: 'EXPERT' },
    { pattern: 'High Expert', code: 'EXPERT' },
    { pattern: 'Expert.', code: 'EXPERT' },
    { pattern: 'High Online Super', code: 'SUPER' },
    { pattern: 'High Super', code: 'SUPER' },
    { pattern: 'Super.', code: 'SUPER' },
    { pattern: 'High Online', code: 'HIGH' },
    { pattern: 'Middle Online', code: 'MIDDLE' },
    { pattern: 'Junior Online', code: 'JUNIOR' },
    { pattern: 'Графический дизайн', code: 'ДИЗАЙН' },
    { pattern: 'Нейросети', code: 'НЕЙРО' },
    { pattern: 'Python', code: 'PYTHON' },
    { pattern: 'Roblox', code: 'ROBLOX' },
    { pattern: 'Scratch', code: 'SCRATCH' },
    { pattern: 'Unity', code: 'UNITY' },
    { pattern: 'Blender', code: '3D' },
    { pattern: '3D', code: '3D' },
    { pattern: 'Minecraft', code: 'MC' },
    { pattern: 'Stencyl', code: 'STENCYL' },
    { pattern: 'Web', code: 'WEB' }
  ];

  const KK_ITEMS_MAIN = [
    { key: 'debtLesson', label: 'Отработка урока', type: 'toggle', value: 2 },
    { key: 'selfTask', label: 'Самостоятельные задания', type: 'counter' },
    { key: 'additionalTask', label: 'Дополнительные задания', type: 'counter' },
    { key: 'spokeTask', label: 'Устные задания', type: 'counter' },
    { key: 'otherTask', label: 'Прочее', type: 'counter', mapsTo: 'spokeTask' },
    { key: 'activeWork', label: 'Активная работа на уроке', type: 'toggle', value: 1 },
    { key: 'helpStudent', label: 'Помог одногруппнику', type: 'toggle', value: 1 },
    { key: 'winMyQuiz', label: 'Победа в MyQuiz', type: 'toggle', value: 1 },
    { key: 'testGreat', label: 'Тест на 5 из 5 баллов', type: 'toggle', value: 1 }
  ];

  const KK_ITEMS_MORE = [
    { key: 'installApp', label: 'Установил ПО самостоятельно', type: 'toggle', value: 10 },
    { key: 'homeWorkNotPasses', label: 'ДЗ к 4 урокам подряд', type: 'toggle', value: 5 },
    { key: 'defendedProject', label: 'Защитил проект', type: 'toggle', value: 10 }
  ];

  const ISSUE_TYPES = {
    no_lessons: { label: 'Закончились занятия', level: 'normal', needsGroup: true, needsStudent: true, fixedChat: 'Поддержка: педагоги и админы' },
    frozen_came: { label: 'Пришёл замороженный ученик', level: 'normal', needsGroup: true, needsStudent: true, fixedChat: 'Поддержка: педагоги и админы' },
    no_erp: { label: 'Нет урока в ERP', level: 'urgent', needsGroup: true, needsStudent: false, fixedChat: 'Поддержка: педагоги и админы' },
    no_materials: { label: 'Нет материалов', level: 'urgent', needsGroup: true, needsStudent: false, fixedChat: 'Поддержка: педагоги и админы' },
    wrong_lesson: { label: 'Не тот урок в ERP', level: 'urgent', needsGroup: true, needsStudent: false, fixedChat: 'Поддержка: педагоги и админы' },
    roster_mismatch: { label: 'Списки учеников расходятся', level: 'normal', needsGroup: true, needsStudent: false, fixedChat: 'Поддержка: педагоги и админы' },
    time_mismatch: { label: 'Не совпадает время CRM / ERP', level: 'normal', needsGroup: true, needsStudent: false, fixedChat: 'Поддержка: педагоги и админы' },
    crm_overlap: { label: 'Пересечение уроков в CRM', level: 'urgent', needsGroup: true, needsStudent: false, fixedChat: 'Поддержка: педагоги и админы' },
    no_crm: { label: 'Лишний урок в ERP (нет в CRM)', level: 'normal', needsGroup: true, needsStudent: false, fixedChat: 'Поддержка: педагоги и админы' },
    not_finished_erp: { label: 'Не завершён в ERP', level: 'urgent', needsGroup: true, needsStudent: false, fixedChat: 'Поддержка: педагоги и админы' },
    other: { label: 'Другое', level: 'normal', needsGroup: false, needsStudent: false, fixedChat: '' }
  };

  function defaultStore() {
    return {
      settings: {
        talkUrl: '',
        b24Webhook: '',
        openPresIn: 'window',
        openMaterialsIn: 'tab',
        openLinksIn: 'tab',
        autoCloseTalk: true,
        warnHorizonDays: 1,
        studentAliases: ''
      },
      customLinks: [],
      tickets: [],
      ignoredWarnings: [],
      ignoredMeta: {},  // warningId -> timestamp
      drafts: {},       // lessonId -> { note, updatedAt, students: { [cid]: { present, reasonId, studentNote, kkForm } } }
      streaks: {},      // studentName/id -> number
      streakMeta: {},   // studentName/id -> lastSeen timestamp
      streakLastLesson: {}, // studentName/id -> last lessonId counted (prevents double-count)
      absentSent: {},   // lessonId -> timestamp
      absentPosts: {},  // lessonId -> { dialogId, messageId, sentAt, text, messages, unread }
      kkOtherMeta: {},  // `${userId}:${journalId}` -> { count, updatedAt }
      cacheMeta: { lastPrunedAt: 0 }
    };
  }

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  let store = loadBackupStore();
  let bridgeConnected = false;
  let bridgeChecked = false;
  let installedVersion = null;
  let selectedDate = getTodayISO();
  let isLoading = false;
  let lastLoadError = null;
  let lastPayload = null;
  let lessons = [];
  let pendingWarnings = [];
  let modalStack = [];
  let reqSeq = 0;
  let fetchSeq = 0;
  let lastVisibleFetchAt = Date.now();
  const pendingActions = new Set();
  const pendingCallbacks = new Map();
  let kkShowMore = false;
  let kkHistoryCache = {}; // `${userId}:${journalId}` -> array | 'loading' | 'error'
  let ticketFilters = { status: 'open', urgency: 'all' };
  let activeTicketDraft = null;
  let dragStartTarget = null;
  let toastTimer = null;
  const recPickerState = {
    lessonId: null,
    open: false,
    manual: false,
    loading: false,
    error: null,
    authRequired: false,
    items: [],
    openedAt: 0,
    timer: null,
    seq: 0,
    lastHtml: '',
    labels: {}
  };

  const REC_STOP_WORDS = new Set(['урок', 'группа', 'курс', 'модуль', 'онлайн', 'занятие', 'индив', 'индивы', 'online', 'lesson']);
  const isTalkRecStillRecording = (status) => /^(recording|live|active|in_?progress|started)$/i.test(String(status || '').trim());

  function stopRecPickerPoll() {
    if (recPickerState.timer) {
      clearTimeout(recPickerState.timer);
      recPickerState.timer = null;
    }
  }

  function resetRecPicker(lessonId = null) {
    stopRecPickerPoll();
    recPickerState.seq++;
    recPickerState.lessonId = lessonId;
    recPickerState.open = false;
    recPickerState.manual = false;
    recPickerState.loading = false;
    recPickerState.error = null;
    recPickerState.authRequired = false;
    recPickerState.items = [];
    recPickerState.openedAt = 0;
    recPickerState.lastHtml = '';
  }

  function scoreTalkRecording(rec, l) {
    if (!rec || !l) return 0;
    const recTitle = String(rec.title || '').toLowerCase();
    const rawTokens = `${l.entityName || ''} ${l.title || ''}`
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length >= 3 && !REC_STOP_WORDS.has(t));
    const seen = new Set();
    let score = 0;
    for (const t of rawTokens) {
      if (seen.has(t)) continue;
      seen.add(t);
      if (recTitle.includes(t)) score += 10;
    }
    if (rec.createdDate && l.startMin != null) {
      const d = new Date(rec.createdDate);
      if (!Number.isNaN(d.getTime())) {
        const recMin = getMskMinutes(d);
        const diffStart = Math.abs(recMin - l.startMin);
        if (diffStart <= 25) score += 6;
        else if (diffStart <= 65) score += 3;
        else if (diffStart <= 120) score += 1;
      }
    }
    return score;
  }

  function formatRecTime(iso) {
    return formatMskTime(iso);
  }

  function buildRecSelectOptionsHtml(l, currentUrl) {
    const opts = [];
    const talkNotAuthed = lastPayload?.talkAuthOk === false || recPickerState.authRequired;
    if (talkNotAuthed) {
      if (currentUrl) {
        opts.push(`<option value="url:${esc(currentUrl)}" selected>${esc(recPickerState.labels[currentUrl] || currentUrl)}</option>`);
      } else {
        opts.push(`<option value="" selected>Выбрать…</option>`);
      }
      opts.push(`<option value="__manual__">Ввести ссылку вручную…</option>`);
      return opts.join('');
    }
    if (recPickerState.loading && !recPickerState.items.length) {
      opts.push(`<option value="" selected>Загрузка записей…</option>`);
    } else if (recPickerState.error && !recPickerState.items.length) {
      opts.push(`<option value="" selected>${esc(recPickerState.error)}</option>`);
    } else {
      opts.push(`<option value="" ${!currentUrl ? 'selected' : ''}>Выбрать…</option>`);
      const scored = recPickerState.items
        .map((r) => ({ rec: r, score: scoreTalkRecording(r, l) }))
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          return new Date(b.rec.createdDate || 0).getTime() - new Date(a.rec.createdDate || 0).getTime();
        });
      const bestScore = scored[0]?.score || 0;
      let hasSelected = false;
      scored.forEach(({ rec, score }, idx) => {
        const isBest = idx === 0 && bestScore >= 10;
        const isLive = isTalkRecStillRecording(rec.status);
        const isSel = currentUrl && currentUrl === rec.url;
        if (isSel) hasSelected = true;
        const prefix = isLive ? '● ' : (isBest ? '★ ' : '');
        opts.push(`<option value="rec:${esc(rec.id)}" ${isSel ? 'selected' : ''}>${esc(prefix + rec.title)}</option>`);
      });
      if (currentUrl && !hasSelected) {
        opts.push(`<option value="url:${esc(currentUrl)}" selected>${esc(recPickerState.labels[currentUrl] || currentUrl)}</option>`);
      }
      if (!recPickerState.items.length && !currentUrl) {
        opts.push(`<option value="__empty__" disabled>За этот день записей пока нет</option>`);
      }
    }
    opts.push(`<option value="__manual__">Ввести ссылку вручную…</option>`);
    return opts.join('');
  }

  function updateRecPickerDom(lessonId, force = false) {
    const l = lessons.find((x) => x.id === lessonId);
    if (!l) return;
    const sel = document.getElementById('rec-picker-select');
    if (sel) {
      const draft = getDraft(lessonId);
      const currentUrl = (draft.videoUrl !== undefined ? draft.videoUrl : (l.crm?.videoUrl || '')).trim();
      const nextHtml = buildRecSelectOptionsHtml(l, currentUrl);
      if (force || nextHtml !== recPickerState.lastHtml) {
        recPickerState.lastHtml = nextHtml;
        sel.innerHTML = nextHtml;
      }
      sel.disabled = false;
    }
  }

  function scheduleRecPickerPoll(lessonId) {
    stopRecPickerPoll();
    if (!recPickerState.open || recPickerState.lessonId !== lessonId) return;
    const elapsed = Date.now() - recPickerState.openedAt;
    const delay = elapsed < 60000 ? 10000 : 30000;
    recPickerState.timer = setTimeout(() => {
      if (!recPickerState.open || recPickerState.lessonId !== lessonId) return;
      if (document.visibilityState === 'visible') {
        loadRecPickerList(lessonId, true);
      } else {
        scheduleRecPickerPoll(lessonId);
      }
    }, delay);
  }

  async function loadRecPickerList(lessonId, silent = false) {
    const l = lessons.find((x) => x.id === lessonId);
    if (!l) return;
    if (!store.settings.talkUrl) {
      recPickerState.loading = false;
      recPickerState.error = 'Сначала укажите ссылку на Контур.Толк в настройках';
      updateRecPickerDom(lessonId, true);
      return;
    }
    const mySeq = ++recPickerState.seq;
    recPickerState.loading = !silent;
    if (!silent) {
      recPickerState.error = null;
      updateRecPickerDom(lessonId, true);
    }
    const res = await callBridge('LIST_TALK_RECS', { talkUrl: store.settings.talkUrl, date: l.date }, 15000);
    if (mySeq !== recPickerState.seq || !recPickerState.open || recPickerState.lessonId !== lessonId) return;
    recPickerState.loading = false;
    if (!res?.ok) {
      if (res?.authRequired) {
        recPickerState.authRequired = true;
        recPickerState.error = null;
        if (lastPayload && lastPayload.talkAuthOk !== false) {
          lastPayload.talkAuthOk = false;
          renderSystemNotices();
        }
      } else if (!silent || !recPickerState.items.length) {
        recPickerState.authRequired = false;
        recPickerState.error = res?.error || 'Не удалось загрузить записи из Контур.Толка';
      }
      updateRecPickerDom(lessonId, false);
      if (!res?.authRequired) scheduleRecPickerPoll(lessonId);
      return;
    }
    recPickerState.error = null;
    recPickerState.authRequired = false;
    if (lastPayload && lastPayload.talkAuthOk !== true) {
      lastPayload.talkAuthOk = true;
      renderSystemNotices();
    }
    recPickerState.items = Array.isArray(res.recordings) ? res.recordings : [];
    recPickerState.items.forEach((r) => {
      if (r.url && r.title) recPickerState.labels[r.url] = r.title;
    });
    updateRecPickerDom(lessonId, false);
    scheduleRecPickerPoll(lessonId);
  }

  function buildRecordingFieldHtml(l, draft) {
    const currentUrl = (draft.videoUrl !== undefined ? draft.videoUrl : (l.crm?.videoUrl || '')).trim();
    const isThisPicker = recPickerState.lessonId === l.id;
    if (isThisPicker && recPickerState.manual) {
      return `
        <div class="expanded-footer-comment">
          <label class="field-label" for="lesson-rec-input">Ссылка на запись</label>
          <div class="rec-manual-row">
            <input class="kv-input pill" id="lesson-rec-input" value="${esc(currentUrl)}" placeholder="Вставьте ссылку на запись Контур.Толк" oninput="updateLessonVideoUrl('${esc(l.id)}', this.value)">
            <button type="button" class="pill-btn ghost" onclick="backToTalkRecPicker('${esc(l.id)}')">К списку</button>
          </div>
        </div>
      `;
    }
    const optsHtml = buildRecSelectOptionsHtml(l, currentUrl);
    recPickerState.lastHtml = optsHtml;
    return `
      <div class="expanded-footer-comment">
        <label class="field-label" for="rec-picker-select">Ссылка на запись</label>
        <select id="rec-picker-select" class="reason-select rec-native-select" onpointerdown="onTalkRecSelectOpen('${esc(l.id)}')" onfocus="onTalkRecSelectOpen('${esc(l.id)}')" onblur="onTalkRecSelectBlur('${esc(l.id)}')" onchange="onTalkRecSelectChange('${esc(l.id)}', this.value)">${optsHtml}</select>
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // Utilities
  // -------------------------------------------------------------------------
  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function safeUrl(raw) {
    try {
      const u = new URL(String(raw || '').trim());
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
    } catch (e) {}
    return '';
  }

  function showToast(msg) {
    let el = document.getElementById('kv-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'kv-toast';
      el.className = 'toast-bar';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(toastTimer);
    const ms = String(msg || '').length > 60 ? 5000 : 3200;
    toastTimer = setTimeout(() => { el.style.display = 'none'; }, ms);
  }

  const PH_ICON_MAP = {
    'tab-add': 'ph-bold ph-plus-square',
    'ticket': 'ph-fill ph-ticket',
    'tickets-stack': 'ph-fill ph-tickets',
    'ticket-plus': 'ph-fill ph-ticket',
    'external': 'ph-bold ph-arrow-square-out',
    'settings': 'ph-bold ph-gear-six',
    'hex-alert': 'ph-fill ph-warning-octagon',
    'tri-alert': 'ph-fill ph-warning',
    'user': 'ph-fill ph-user',
    'users': 'ph-fill ph-users',
    'clock': 'ph-fill ph-clock',
    'doc': 'ph-fill ph-file-text',
    'rec': 'ph-bold ph-record',
    'pres': 'ph-bold ph-presentation-chart',
    'check': 'ph-bold ph-check',
    'ban': 'ph-bold ph-prohibit',
    'zzz': 'ph-bold ph-moon-stars',
    'chevron': 'ph-bold ph-caret-down',
    'flame': 'ph-fill ph-flame',
    'snow': 'ph-bold ph-snowflake',
    'comment': 'ph-fill ph-chat-circle-dots',
    'pencil': 'ph-fill ph-pencil-simple',
    'send': 'ph-fill ph-paper-plane-tilt',
    'trash': 'ph-fill ph-trash',
    'eye': 'ph-bold ph-eye',
    'eye-off': 'ph-bold ph-eye-slash',
    'link-plus': 'ph-bold ph-link-simple',
    'chat': 'ph-fill ph-chat-teardrop-text',
    'list': 'ph-bold ph-list-bullets',
    'quiz': 'ph-fill ph-question',
    'minus': 'ph-bold ph-minus',
    'plus': 'ph-bold ph-plus',
    'video': 'ph-bold ph-video-camera',
    'download': 'ph-bold ph-download-simple',
    'star': 'ph-fill ph-star',
    'spinner': 'ph-bold ph-circle-notch'
  };

  function icon(name, size = 'inline') {
    const cls = PH_ICON_MAP[name] || 'ph-bold ph-dot';
    return `<i class="${cls} icon icon-${size}" aria-hidden="true"></i>`;
  }

  function getMskParts(input = new Date()) {
    const d = input instanceof Date ? input : new Date(input);
    const fmt = getMskParts._fmt || (getMskParts._fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Moscow',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23'
    }));
    const parts = {};
    for (const p of fmt.formatToParts(d)) {
      if (p.type !== 'literal') parts[p.type] = Number(p.value);
    }
    return {
      year: parts.year,
      month: parts.month,
      day: parts.day,
      hour: parts.hour === 24 ? 0 : parts.hour,
      minute: parts.minute,
      second: parts.second
    };
  }

  function getMskIsoDate(input = new Date()) {
    const p = getMskParts(input);
    const pad = (n) => String(n).padStart(2, '0');
    return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  }

  function getMskMinutes(input = new Date()) {
    const p = getMskParts(input);
    return p.hour * 60 + p.minute;
  }

  function formatMskTime(input) {
    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' });
  }

  function formatMskDateTime(input = new Date()) {
    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('ru-RU', {
      timeZone: 'Europe/Moscow',
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function getTodayISO() {
    return getMskIsoDate();
  }

  function formatShortDate(iso) {
    if (!iso || iso.length < 10) return '';
    const [y, m, d] = iso.split('-');
    return `${d}.${m}.${y}`;
  }

  function formatDayMonth(iso) {
    if (!iso || iso.length < 10) return '';
    const [, m, d] = iso.split('-');
    return `${d}.${m}`;
  }

  function getDayDiffFromToday(iso) {
    if (!iso || iso.length < 10) return null;
    const [ty, tm, td] = getTodayISO().split('-').map(Number);
    const [y, m, d] = iso.split('-').map(Number);
    const a = new Date(ty, tm - 1, td);
    const b = new Date(y, m - 1, d);
    return Math.round((b - a) / 86400000);
  }

  function formatRelativeDay(iso) {
    const diff = getDayDiffFromToday(iso);
    if (diff === 0) return 'сегодня';
    if (diff === 1) return 'завтра';
    if (diff === 2) return 'послезавтра';
    return formatDayMonth(iso);
  }

  function formatTicketDayLabel(iso) {
    if (!iso || iso.length < 10) return '';
    const diff = getDayDiffFromToday(iso);
    if (diff === 1) return `завтра (${formatDayMonth(iso)})`;
    if (diff === 2) return `послезавтра (${formatDayMonth(iso)})`;
    return formatDayMonth(iso);
  }

  function timeToMin(hhmm) {
    if (!hhmm || !hhmm.includes(':')) return 0;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }

  function formatDuration(min) {
    const abs = Math.max(0, Math.round(min));
    if (abs >= 60) {
      const h = Math.floor(abs / 60);
      const m = abs % 60;
      return m ? `${h}ч. ${m} мин.` : `${h}ч.`;
    }
    return `${abs} мин.`;
  }

  function compareSemver(a, b) {
    const pa = String(a || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) < (pb[i] || 0)) return -1;
      if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    }
    return 0;
  }

  function loadBackupStore() {
    try {
      const raw = localStorage.getItem(LS_BACKUP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return mergeDeep(defaultStore(), parsed);
      }
    } catch (e) {}
    return defaultStore();
  }

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  function isPlainObject(v) {
    return Boolean(v) && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
  }

  function mergeDeep(base, extra) {
    const out = { ...base };
    if (!isPlainObject(extra)) return out;
    for (const k of Object.keys(extra)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      if (isPlainObject(extra[k]) && Object.prototype.hasOwnProperty.call(base, k) && isPlainObject(base[k])) {
        out[k] = mergeDeep(base[k], extra[k]);
      } else if (Object.prototype.hasOwnProperty.call(base, k) && isPlainObject(base[k]) && !isPlainObject(extra[k])) {
        out[k] = { ...base[k] };
      } else if (Object.prototype.hasOwnProperty.call(base, k) && Array.isArray(base[k]) && !Array.isArray(extra[k])) {
        out[k] = [...base[k]];
      } else {
        out[k] = extra[k];
      }
    }
    return out;
  }

  function isDraftEmpty(d) {
    if (!d || typeof d !== 'object') return true;
    if ((d.note && d.note.trim()) || (d.videoUrl && d.videoUrl.trim()) || (d.topicOverride && d.topicOverride.trim())) return false;
    const students = d.students || {};
    for (const cid of Object.keys(students)) {
      const sd = students[cid];
      if (!sd) continue;
      if (sd.presentTouched) return false;
      if (sd.studentNote && sd.studentNote.trim()) return false;
      if (sd.kkForm && (sd.kkForm.homeWork1 || sd.kkForm.homeWork2 || sd.kkForm.homeWork3 || Object.values(sd.kkForm.counters || {}).some(Boolean))) return false;
    }
    return true;
  }

  function touchDraft(lessonId) {
    const d = getDraft(lessonId);
    d.updatedAt = Date.now();
    return d;
  }

  function pruneStaleCache(force = false) {
    const now = Date.now();
    store.cacheMeta = store.cacheMeta || { lastPrunedAt: 0 };
    if (!force && store.cacheMeta.lastPrunedAt && (now - store.cacheMeta.lastPrunedAt) < PRUNE_INTERVAL_MS) {
      return false;
    }

    let changed = false;
    const activeLessonIds = new Set(lessons.map((l) => l.id));

    // 1. Resolved tickets: keep open forever, purge resolved after ~2+ months
    if (!Array.isArray(store.tickets)) store.tickets = [];
    const prevTicketsLen = store.tickets.length;
    store.tickets = store.tickets.filter((t) => {
      if (t.status !== 'resolved' || !t.resolvedAt) return true;
      return (now - t.resolvedAt) < CACHE_RETENTION_MS;
    });
    if (store.tickets.length !== prevTicketsLen) changed = true;

    // 2. Lesson drafts: keep active lessons & anything used within ~2+ months.
    //    Legacy drafts without updatedAt get stamped once instead of being deleted.
    store.drafts = store.drafts || {};
    for (const [lid, d] of Object.entries(store.drafts)) {
      if (!d || typeof d !== 'object') {
        delete store.drafts[lid];
        changed = true;
        continue;
      }
      if (!d.updatedAt) {
        d.updatedAt = now;
        changed = true;
        continue;
      }
      if (activeLessonIds.has(lid)) continue;
      const age = now - d.updatedAt;
      if (isDraftEmpty(d) && age > EMPTY_DRAFT_TTL_MS) {
        delete store.drafts[lid];
        changed = true;
      } else if (age > CACHE_RETENTION_MS) {
        delete store.drafts[lid];
        changed = true;
      }
    }

    // 3. Sent absent-list timestamps & threads: purge after ~2+ months
    store.absentSent = store.absentSent || {};
    for (const [lid, ts] of Object.entries(store.absentSent)) {
      if (!ts || (now - ts) > CACHE_RETENTION_MS) {
        delete store.absentSent[lid];
        changed = true;
      }
    }
    store.absentPosts = store.absentPosts || {};
    for (const [lid, post] of Object.entries(store.absentPosts)) {
      if (!post || !post.sentAt || (now - post.sentAt) > CACHE_RETENTION_MS) {
        delete store.absentPosts[lid];
        changed = true;
      }
    }

    // 3b. KK "Прочее" (otherTask) split cache: purge after ~2+ months unused
    store.kkOtherMeta = store.kkOtherMeta || {};
    for (const [key, entry] of Object.entries(store.kkOtherMeta)) {
      const count = Number(entry?.count || 0);
      const ts = Number(entry?.updatedAt || 0);
      if (count <= 0 || !ts || (now - ts) > CACHE_RETENTION_MS) {
        delete store.kkOtherMeta[key];
        changed = true;
      }
    }

    // 4. Ignored warnings: stamp legacy entries once, purge after ~2+ months unused
    store.ignoredMeta = store.ignoredMeta || {};
    const keptIgnored = [];
    const seenIgnored = new Set();
    for (const wid of (store.ignoredWarnings || [])) {
      if (seenIgnored.has(wid)) { changed = true; continue; }
      seenIgnored.add(wid);
      const ts = store.ignoredMeta[wid];
      if (!ts) {
        store.ignoredMeta[wid] = now;
        keptIgnored.push(wid);
        changed = true;
      } else if ((now - ts) <= CACHE_RETENTION_MS) {
        keptIgnored.push(wid);
      } else {
        delete store.ignoredMeta[wid];
        changed = true;
      }
    }
    store.ignoredWarnings = keptIgnored;
    for (const wid of Object.keys(store.ignoredMeta)) {
      if (!seenIgnored.has(wid)) {
        delete store.ignoredMeta[wid];
        changed = true;
      }
    }

    // 5. Streaks: preserve active students long-term (>1 year inactive only)
    store.streaks = store.streaks || {};
    store.streakMeta = store.streakMeta || {};
    for (const sid of Object.keys(store.streaks)) {
      const ts = store.streakMeta[sid];
      if (!ts) {
        store.streakMeta[sid] = now;
        changed = true;
      } else if ((now - ts) > STREAK_RETENTION_MS) {
        delete store.streaks[sid];
        delete store.streakMeta[sid];
        changed = true;
      }
    }
    for (const sid of Object.keys(store.streakMeta)) {
      if (!Object.prototype.hasOwnProperty.call(store.streaks, sid) && (now - store.streakMeta[sid]) > STREAK_RETENTION_MS) {
        delete store.streakMeta[sid];
        changed = true;
      }
    }

    store.cacheMeta.lastPrunedAt = now;
    return changed;
  }

  let persistDebounceTimer = null;
  let pendingPersistBadge = null;

  function flushPersistStore() {
    if (!persistDebounceTimer) return;
    clearTimeout(persistDebounceTimer);
    persistDebounceTimer = null;
    const badge = pendingPersistBadge;
    pendingPersistBadge = null;
    persistStore(badge);
  }

  function schedulePersistStore(saveBadgeEl, delayMs = 350) {
    if (saveBadgeEl) pendingPersistBadge = saveBadgeEl;
    clearTimeout(persistDebounceTimer);
    persistDebounceTimer = setTimeout(() => {
      persistDebounceTimer = null;
      const badge = pendingPersistBadge;
      pendingPersistBadge = null;
      persistStore(badge);
    }, delayMs);
  }

  window.addEventListener('beforeunload', flushPersistStore);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPersistStore();
  });

  function persistStore(saveBadgeEl) {
    if (persistDebounceTimer) {
      clearTimeout(persistDebounceTimer);
      persistDebounceTimer = null;
      pendingPersistBadge = null;
    }
    pruneStaleCache(false);
    try {
      localStorage.setItem(LS_BACKUP_KEY, JSON.stringify(store));
    } catch (e) {
      // Storage quota fallback: force a cleanup pass and retry once
      pruneStaleCache(true);
      try {
        localStorage.setItem(LS_BACKUP_KEY, JSON.stringify(store));
      } catch (e2) {
        console.warn('[kvanttouch] localStorage quota exceeded even after prune', e2);
      }
    }
    if (bridgeConnected) {
      window.postMessage({ source: 'KVANT_UI', type: 'STORE_SAVE', payload: store }, window.location.origin);
    }
    if (saveBadgeEl) {
      saveBadgeEl.classList.add('visible');
      clearTimeout(saveBadgeEl._t);
      saveBadgeEl._t = setTimeout(() => saveBadgeEl.classList.remove('visible'), 1100);
    }
  }

  function openExternal(url, mode) {
    const clean = safeUrl(url);
    if (!clean) { showToast('Некорректная ссылка'); return; }
    if (mode === 'window') {
      window.open(clean, '_blank', 'noopener,noreferrer,width=1280,height=800');
    } else {
      window.open(clean, '_blank', 'noopener,noreferrer');
    }
  }

  // -------------------------------------------------------------------------
  // Blocky SVG Equal-Width Logo Engine (Canvas actualBoundingBox)
  // -------------------------------------------------------------------------
  const mCanvas = document.createElement('canvas');
  const mCtx = mCanvas.getContext('2d');
  let blockyReady = false;

  function measureInk(str, fs) {
    mCtx.font = `${fs}px Blocky, sans-serif`;
    const m = mCtx.measureText(str);
    return {
      width: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
      height: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
      left: m.actualBoundingBoxLeft,
      ascent: m.actualBoundingBoxAscent
    };
  }

  function renderBlockySvg(svgEl) {
    if (!svgEl || !blockyReady) return;
    const line1 = (svgEl.dataset.course || '').toUpperCase();
    const line2 = (svgEl.dataset.num || '').toUpperCase();
    const color = svgEl.dataset.color || '#FFFFFF';
    const targetW = Number(svgEl.dataset.width || 78);
    const ns = 'http://www.w3.org/2000/svg';

    svgEl.innerHTML = '';

    // Single-line logo (e.g. "?" when missing in ERP)
    if (!line2) {
      const m = measureInk(line1 || '?', 100);
      if (m.width <= 0) return;
      const fs = Math.min(100 * (targetW * 0.62 / m.width), 100 * (64 / m.height));
      const ink = measureInk(line1 || '?', fs);
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('font-family', 'Blocky');
      t.setAttribute('font-size', fs.toFixed(2));
      t.setAttribute('fill', color);
      t.setAttribute('x', ((targetW - ink.width) / 2 + ink.left).toFixed(2));
      t.setAttribute('y', ink.ascent.toFixed(2));
      t.textContent = line1 || '?';
      svgEl.appendChild(t);
      svgEl.setAttribute('viewBox', `0 0 ${targetW} ${ink.height.toFixed(2)}`);
      svgEl.style.width = `${targetW}px`;
      svgEl.style.height = `${ink.height.toFixed(2)}px`;
      return;
    }

    const gap = 3;
    const m1 = measureInk(line1, 100);
    const m2 = measureInk(line2, 100);
    if (m1.width <= 0 || m2.width <= 0) return;

    let fs1 = 100 * (targetW / m1.width);
    let fs2 = 100 * (targetW / m2.width);
    let i1 = measureInk(line1, fs1);
    let i2 = measureInk(line2, fs2);
    if (i1.width > 0) { fs1 *= targetW / i1.width; i1 = measureInk(line1, fs1); }
    if (i2.width > 0) { fs2 *= targetW / i2.width; i2 = measureInk(line2, fs2); }

    const add = (str, fs, x, y) => {
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('font-family', 'Blocky');
      t.setAttribute('font-size', fs.toFixed(2));
      t.setAttribute('fill', color);
      t.setAttribute('x', x.toFixed(2));
      t.setAttribute('y', y.toFixed(2));
      t.textContent = str;
      svgEl.appendChild(t);
    };

    add(line1, fs1, i1.left, i1.ascent);
    add(line2, fs2, i2.left, i1.height + gap + i2.ascent);
    const h = i1.height + gap + i2.height;
    svgEl.setAttribute('viewBox', `0 0 ${targetW} ${h.toFixed(2)}`);
    svgEl.style.width = `${targetW}px`;
    svgEl.style.height = `${h.toFixed(2)}px`;
  }

  function renderAllBlockyLogos() {
    document.querySelectorAll('.lesson-logo-svg').forEach(renderBlockySvg);
  }

  // -------------------------------------------------------------------------
  // Built-in Course Rules & Title Cleaning
  // -------------------------------------------------------------------------
  function parseCourseRules() {
    return COURSE_RULES;
  }

  function extractCourseBadge(erp) {
    if (!erp) return { course: '?', num: '' };
    const rules = parseCourseRules();
    const src = `${erp.courseTitle || ''} ${erp.lessonTitle || ''}`.toLowerCase();
    let course = '';
    for (const r of rules) {
      if (src.includes(r.pattern.toLowerCase())) { course = r.code; break; }
    }
    if (!course) {
      course = (erp.courseTitle || erp.lessonTitle || 'УРОК')
        .replace(/^(отработка|курс)\s+/i, '')
        .trim().split(/\s+/)[0].toUpperCase().slice(0, 8) || 'УРОК';
    }
    const num = erp.current != null ? String(erp.current).padStart(2, '0') : '—';
    return { course, num };
  }

  function isCustomCrmTopic(crmTopic, erp) {
    const t = String(crmTopic || '').trim();
    if (!t) return false;
    if (!erp) return true;
    const stripWrapper = (s) => String(s || '')
      .replace(/\u00A0/g, ' ')
      .replace(/^.*?\(\s*\d+\s+из\s+\d+\s*\)\s*:?\s*/i, '')
      .replace(/^Отработка\s+/i, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    const nt = stripWrapper(t);
    const rawErp = stripWrapper(erp.lessonTitle);
    const cleanErp = stripWrapper(cleanErpTitle(erp));
    if (rawErp && nt === rawErp) return false;
    if (cleanErp && nt === cleanErp) return false;
    const cleanCrm = stripWrapper(cleanErpTitle({ lessonTitle: t }));
    if (cleanErp && cleanCrm === cleanErp) return false;
    // Also match when raw CRM topic ends with clean ERP title after a colon (e.g. "Course: 1 урок")
    if (cleanErp && nt.endsWith(`: ${cleanErp}`)) return false;
    return true;
  }

  function cleanErpTitle(erp) {
    if (!erp) return 'Неизвестно';
    let t = (erp.lessonTitle || '').trim();
    if (!t) return erp.courseTitle || 'Неизвестно';
    t = t.replace(/^\(\s*\d+\s+из\s+\d+\s*\)\s*/i, '').replace(/^Отработка\s+/i, '');
    const prefixes = [];
    if (erp.courseTitle) {
      prefixes.push(erp.courseTitle);
      const base = erp.courseTitle.replace(/\s*(Квантастика|Онлайн\s*КК|Онлайн)\s*$/i, '').trim();
      if (base) prefixes.push(base);
    }
    // Strip only known course-level prefixes, never module names like "Roblox" / "Python" / "Unity"
    ['High Online Expert', 'High Expert', 'High Online Super', 'High Super', 'High Online', 'Middle Online', 'Junior Online', 'Expert', 'Super'].forEach((cp) => prefixes.push(cp));
    for (const p of prefixes) {
      if (!p) continue;
      const re = new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s.:,-]*`, 'i');
      t = t.replace(re, '');
    }
    t = t.replace(/Урок\s*№?\s*\d+\s*[.:,-]*\s*/gi, '').replace(/^\s*[.:,-]+\s*/, '').trim();
    return t || erp.lessonTitle;
  }

  const NAME_VARIANTS = {
    'данила': 'даниил', 'данил': 'даниил', 'даня': 'даниил',
    'наталия': 'наталья', 'софья': 'софия', 'алена': 'елена',
    'иоанн': 'иван', 'алекс': 'александр', 'саша': 'александр',
    'дима': 'дмитрий', 'миша': 'михаил', 'маша': 'мария',
    'кирил': 'кирилл', 'артем': 'артем', 'федор': 'федор'
  };

  function normToken(t) {
    const clean = (t || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, '');
    return NAME_VARIANTS[clean] || clean;
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const m = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 0; j <= b.length; j++) m[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        m[i][j] = a[i - 1] === b[j - 1]
          ? m[i - 1][j - 1]
          : 1 + Math.min(m[i - 1][j], m[i][j - 1], m[i - 1][j - 1]);
      }
    }
    return m[a.length][b.length];
  }

  function fuzzyTokenMatch(a, b) {
    const na = normToken(a);
    const nb = normToken(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    const maxDist = Math.min(na.length, nb.length) >= 6 ? 2 : (Math.min(na.length, nb.length) >= 4 ? 1 : 0);
    return maxDist > 0 && levenshtein(na, nb) <= maxDist;
  }

  function parseStudentAliases() {
    return (store.settings.studentAliases || '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.includes('=>'))
      .map((l) => {
        const [a, b] = l.split('=>').map((s) => s.trim().toLowerCase().replace(/ё/g, 'е'));
        return { a, b };
      })
      .filter((r) => r.a && r.b);
  }

  function extractEntityTokens(str) {
    const clean = (str || '')
      .split(/\/\/|\\\\|\//)[0]
      .replace(/\(\d+\)\s*$/g, '')
      .replace(/^(gr\.?|sub\.?|гр\.?|группа)\s*/i, '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^\p{L}\p{N}#]+/gu, ' ')
      .trim();
    return { clean, tokens: clean ? clean.split(/\s+/).map(normToken).filter(Boolean) : [] };
  }

  function isSameEntity(aStr, bStr) {
    const a = extractEntityTokens(aStr);
    const b = extractEntityTokens(bStr);
    if (!a.clean || !b.clean) return false;
    if (a.clean === b.clean) return true;

    // Manual alias override (e.g. maiden surname in CRM vs ERP)
    for (const al of parseStudentAliases()) {
      const hasA = a.clean.includes(al.a) || a.clean.includes(al.b);
      const hasB = b.clean.includes(al.a) || b.clean.includes(al.b);
      if (hasA && hasB && ((a.clean.includes(al.a) && b.clean.includes(al.b)) || (a.clean.includes(al.b) && b.clean.includes(al.a)))) {
        return true;
      }
    }

    // Group codes with #number must match exactly
    const aNum = a.clean.match(/#\s*(\d+)/);
    const bNum = b.clean.match(/#\s*(\d+)/);
    if (aNum || bNum) {
      return Boolean(aNum && bNum && aNum[1] === bNum[1]);
    }

    // Order-independent fuzzy ФИО / ИФО token match
    if (a.tokens.length >= 2 && b.tokens.length >= 2) {
      let matched = 0;
      const used = new Set();
      const shorter = a.tokens.length <= b.tokens.length ? a.tokens : b.tokens;
      const longer = a.tokens.length <= b.tokens.length ? b.tokens : a.tokens;
      for (const tok of shorter) {
        const idx = longer.findIndex((lt, j) => !used.has(j) && fuzzyTokenMatch(tok, lt));
        if (idx >= 0) { used.add(idx); matched++; }
      }
      if (matched >= 2) return true;
    }

    if (a.clean.length >= 5 && b.clean.length >= 5 && (a.clean.includes(b.clean) || b.clean.includes(a.clean))) {
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Merging CRM + ERP + Warnings
  // -------------------------------------------------------------------------
  function cleanCrmTitle(raw) {
    if (!raw) return '';
    let txt = String(raw);
    if (txt.includes('<') || txt.includes('&')) {
      try {
        const doc = new DOMParser().parseFromString(txt, 'text/html');
        txt = (doc.body && doc.body.textContent) ? doc.body.textContent : txt.replace(/<[^>]*>/g, '');
      } catch (e) {
        txt = txt.replace(/<[^>]*>/g, '');
      }
    }
    return txt
      .replace(/\s+/g, ' ')
      .replace(/\s*\(\s*\d+(?:\s*\/\s*\d+)?\s*\)\s*$/g, '')
      .trim();
  }

  function buildLessonsAndWarnings(payload) {
    const dateStr = payload.date || selectedDate;
    const isViewingToday = dateStr === getTodayISO();
    const crmCollection = payload.crm?.ok ? (payload.crm.data.collection || []) : [];
    const popovers = payload.popovers || {};
    const details = payload.details || {};

    const crmItems = crmCollection
      .filter((c) => c.date === dateStr)
      .map((c) => {
        const startTime = (c.start || '').slice(11, 16);
        const endTime = (c.end || '').slice(11, 16);
        const pop = popovers[String(c.id)] || { students: {} };
        const customers = Object.entries(c.customers || {}).map(([id, name]) => {
          const pInfo = pop.students[id] || {};
          const rawName = String(name || '');
          const isStrike = /<(strike|s|del)\b/i.test(rawName);
          const cleanName = rawName.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
          return {
            cid: id,
            name: cleanName,
            inCrm: true,
            inErp: false,
            connectedInErp: false,
            balance: pInfo.balance ?? null,
            balanceUntil: pInfo.balanceUntil ?? null,
            paused: Boolean(pInfo.paused || isStrike),
            pauseRange: pInfo.pauseRange || null,
            streak: store.streaks[id] || 0
          };
        });
        // Keep active students' streak timestamps fresh (long-term retention >1 year)
        const seenNow = Date.now();
        store.streakMeta = store.streakMeta || {};
        customers.forEach((s) => {
          if (s.cid && store.streaks?.[s.cid]) store.streakMeta[s.cid] = seenNow;
        });
        return {
          crmId: String(c.id),
          type: String(c.type) === '2' ? 'group' : 'individual',
          status: String(c.status), // 1 planned, 2 canceled, 3 conducted
          title: cleanCrmTitle(c.title || ''),
          startTime,
          endTime,
          startMin: timeToMin(startTime),
          endMin: timeToMin(endTime),
          note: c.note || '',
          topic: c.topic || '',
          videoUrl: c.videoUrl || '',
          customers
        };
      });

    const erpMap = new Map();
    const addErp = (e, fromArchive) => {
      const ds = (e.date_start || '').slice(0, 10);
      const ts = (e.date_start || '').slice(11, 16);
      if (!ds) return;
      if (ds !== dateStr) return;
      const sid = String(e.scheduleId || e.id);
      if (!erpMap.has(sid) || fromArchive) {
        erpMap.set(sid, {
          scheduleId: sid,
          url: e.url ? `https://erp.kvantastica.ru${e.url}` : `https://erp.kvantastica.ru/admin/teacher-study/${sid}`,
          lifecycleState: e.lifecycleState || (fromArchive ? 'completed' : 'scheduled'),
          groupTitle: e.groupTitle || '',
          courseTitle: e.courseTitle || '',
          lessonTitle: e.lessonTitle || '',
          current: e.current,
          max: e.max,
          date: ds,
          isStale: false,
          startTime: ts,
          startMin: timeToMin(ts),
          flag: Boolean(e.flag),
          startAt: e.start_at || null,
          endAt: e.end_at || null,
          detail: details[sid] || null
        });
      }
    };

    const erpLoaded = Boolean(payload.erpStudy?.ok && !payload.erpStudy?.partial);
    if (payload.erpStudy?.ok) (payload.erpStudy.data.data || []).forEach((e) => addErp(e, false));
    if (payload.erpArchive?.ok) (payload.erpArchive.data.data || []).forEach((e) => addErp(e, true));

    const erpItems = Array.from(erpMap.values());
    const usedErp = new Set();
    const result = [];
    const warningsList = [];

    const nowMin = getMskMinutes();

    for (const crm of crmItems) {
      // Find matching ERP candidates on dateStr
      const candidates = erpItems.filter((e) => {
        if (usedErp.has(e.scheduleId) || e.date !== dateStr) return false;
        const nameMatch = e.groupTitle
          ? isSameEntity(crm.title, e.groupTitle)
          : (e.detail?.students || []).some((s) => isSameEntity(crm.title, s.name) || crm.customers.some((cs) => isSameEntity(cs.name, s.name)));
        return nameMatch;
      });

      // Prefer time match within ±5 min
      candidates.sort((a, b) => Math.abs(crm.startMin - a.startMin) - Math.abs(crm.startMin - b.startMin));
      let matchedErp = candidates[0] || null;
      const ambiguous = candidates.length >= 2 && Math.abs(crm.startMin - candidates[1].startMin) <= 5;
      if (matchedErp) usedErp.add(matchedErp.scheduleId);

      const badge = extractCourseBadge(matchedErp);
      const students = crm.customers.map((s) => ({ ...s }));
      const erpStudents = matchedErp?.detail?.students || [];
      let rosterMismatch = false;

      if (matchedErp && erpStudents.length > 0) {
        const matchedErpUsers = new Set();
        // Individual lesson auto-pair: if both sides have exactly 1 student, they are the same person
        if (students.length === 1 && erpStudents.length === 1) {
          const st = students[0];
          const found = erpStudents[0];
          matchedErpUsers.add(found.name);
          st.inErp = true;
          st.connectedInErp = found.connected;
          st.erpUserId = found.userId;
          st.erpJournalId = found.journalId;
          st.coinsTotal = found.coinsTotal;
          st.coinsLesson = found.coinsLesson;
        } else {
          students.forEach((st) => {
            const found = erpStudents.find((es) => !matchedErpUsers.has(es.name) && isSameEntity(st.name, es.name));
            if (found) {
              matchedErpUsers.add(found.name);
              st.inErp = true;
              st.connectedInErp = found.connected;
              st.erpUserId = found.userId;
              st.erpJournalId = found.journalId;
              st.coinsTotal = found.coinsTotal;
              st.coinsLesson = found.coinsLesson;
            } else {
              rosterMismatch = true;
            }
          });
          erpStudents.forEach((es) => {
            if (!matchedErpUsers.has(es.name)) {
              rosterMismatch = true;
              students.push({
                cid: `erp-${es.userId || es.name}`,
                name: es.name,
                inCrm: false,
                inErp: true,
                connectedInErp: es.connected,
                erpUserId: es.userId,
                erpJournalId: es.journalId,
                coinsTotal: es.coinsTotal,
                coinsLesson: es.coinsLesson,
                balance: null,
                paused: false
              });
            }
          });
        }
      }

      const lessonWarnings = [];
      const addWarn = (type, text, extra = {}) => {
        const meta = ISSUE_TYPES[type] || { level: 'normal' };
        const w = {
          id: `${type}:${crm.crmId}:${extra.studentCid || ''}`,
          type,
          level: meta.level,
          text,
          lessonId: `crm-${crm.crmId}`,
          groupName: crm.title,
          studentName: extra.studentName || '',
          date: dateStr
        };
        lessonWarnings.push(w);
        warningsList.push(w);
      };

      const isCanceled = crm.status === '2';
      const isConducted = crm.status === '3';

      if (!isCanceled) {
        if (!matchedErp) {
          if (!isConducted && erpLoaded) addWarn('no_erp', 'Нет в ERP');
        } else {
          if (!isConducted && Math.abs(crm.startMin - matchedErp.startMin) > 5) {
            addWarn('time_mismatch', `Время ERP: ${matchedErp.startTime}`);
          }
          if (!isConducted && matchedErp.detail && matchedErp.detail.hasLessonData && !matchedErp.detail.hasMaterials) {
            addWarn('no_materials', 'Нет материалов');
          }
          if (matchedErp.detail && !matchedErp.detail.hasMaterials && erpStudents.length === 0) {
            console.warn('[kvanttouch] ERP detail parsed empty for', matchedErp.scheduleId, 'keys:', matchedErp.detail._keys || []);
          }
          if (!isConducted && rosterMismatch) {
            addWarn('roster_mismatch', 'Списки учеников расходятся');
          }
          if (isConducted && matchedErp.lifecycleState !== 'completed' && !matchedErp.endAt) {
            addWarn('not_finished_erp', 'Не завершён в ERP');
          }
        }
        if (!isConducted && ambiguous) {
          addWarn('other', 'Несколько уроков в ERP');
        }

        const allFrozen = crm.customers.length > 0 && crm.customers.every((c) => c.paused);
        const allUnavailable = crm.customers.length > 0 && crm.customers.every((c) => c.paused || (c.balance != null && c.balance <= 0));
        if (allUnavailable && crm.status === '1') {
          addWarn(allFrozen ? 'frozen_came' : 'no_lessons', 'Возможно, никто не придёт');
        }
      }

      const isEnded = isViewingToday && nowMin > crm.endMin;
      const unclosed = crm.status === '1' && isEnded;
      const escalated = crm.status === '1' && dateStr < getTodayISO();

      if (unclosed || escalated) {
        addWarn('not_finished_erp', 'Не закрыт');
      }

      result.push({
        id: `crm-${crm.crmId}`,
        crm,
        erp: matchedErp,
        type: crm.type,
        entityName: crm.title,
        course: badge.course,
        num: badge.num,
        title: (isConducted || isCanceled) && isCustomCrmTopic(crm.topic, matchedErp)
          ? crm.topic.trim()
          : (matchedErp ? cleanErpTitle(matchedErp) : (isCanceled ? (crm.note || 'Отменён') : 'Неизвестно')),
        startTime: crm.startTime,
        endTime: crm.endTime,
        startMin: crm.startMin,
        endMin: crm.endMin,
        date: dateStr,
        status: crm.status, // 1 planned, 2 canceled, 3 conducted
        unclosed,
        escalated,
        students,
        warnings: lessonWarnings,
        ambiguousCandidates: ambiguous ? candidates : null
      });
    }

    // Pass 2: Pair remaining unmatched CRM lessons with unmatched ERP lessons
    // (a) empty groupTitle at same start time (±5 min), OR
    // (b) canceled CRM lesson whose title/customers were wiped by AlfaCRM at exact same time (±5 min)
    for (const r of result) {
      if (!r.crm || r.erp) continue;
      const crmLooksWiped = (r.status === '2' || r.status === '3') && (!r.crm.title || r.crm.title === '(пусто)' || (r.crm.customers || []).length === 0);
      const timeOnlyCandidates = erpItems.filter((e) =>
        !usedErp.has(e.scheduleId) &&
        e.date === dateStr &&
        (!e.groupTitle || crmLooksWiped) &&
        Math.abs(r.crm.startMin - e.startMin) <= 5
      );
      if (timeOnlyCandidates.length === 1) {
        const erp = timeOnlyCandidates[0];
        usedErp.add(erp.scheduleId);
        r.erp = erp;
        const badge = extractCourseBadge(erp);
        r.course = badge.course;
        r.num = badge.num;
        r.title = cleanErpTitle(erp);
        if (crmLooksWiped) {
          const fallbackStudent = !erp.groupTitle && erp.detail?.students?.[0]?.name;
          r.entityName = erp.groupTitle || fallbackStudent || r.entityName;
        }
        r.warnings = r.warnings.filter((w) => w.type !== 'no_erp');
        const wi = warningsList.findIndex((w) => w.lessonId === r.id && w.type === 'no_erp');
        if (wi >= 0) warningsList.splice(wi, 1);
      }
    }

    // Unmatched ERP lessons ("Нет в CRM")
    for (const erp of erpItems) {
      if (usedErp.has(erp.scheduleId)) continue;
      const badge = extractCourseBadge(erp);
      const fallbackStudent = !erp.groupTitle && erp.detail?.students?.[0]?.name;
      const entityName = erp.groupTitle || fallbackStudent || 'Без названия группы';
      const w = {
        id: `no_crm:${erp.scheduleId}`,
        type: 'no_crm',
        level: 'normal',
        text: erp.isStale ? `Нет в CRM (${formatDayMonth(erp.date)})` : 'Нет в CRM',
        lessonId: `erp-${erp.scheduleId}`,
        groupName: entityName,
        date: erp.date
      };
      warningsList.push(w);
      result.push({
        id: `erp-${erp.scheduleId}`,
        crm: null,
        erp,
        type: (erp.detail?.students?.length || 0) > 1 ? 'group' : 'individual',
        entityName,
        course: badge.course,
        num: badge.num,
        title: cleanErpTitle(erp),
        startTime: erp.startTime,
        endTime: `${String(Math.floor((erp.startMin + 60) / 60) % 24).padStart(2, '0')}:${String((erp.startMin + 60) % 60).padStart(2, '0')}`,
        startMin: erp.isStale ? -1 : erp.startMin,
        endMin: erp.startMin + 60,
        date: erp.date,
        status: erp.lifecycleState === 'completed' ? '3' : '1',
        unclosed: false,
        escalated: false,
        students: (erp.detail?.students || []).map((es) => ({
          cid: `erp-${es.userId || es.name}`,
          name: es.name,
          inCrm: false,
          inErp: true,
          connectedInErp: es.connected,
          erpUserId: es.userId,
          erpJournalId: es.journalId,
          coinsTotal: es.coinsTotal,
          coinsLesson: es.coinsLesson,
          balance: null,
          paused: false
        })),
        warnings: [w]
      });
    }

    // Detect CRM time overlaps among non-canceled lessons on the selected date
    const activeCrmLessons = result.filter((r) => r.crm && r.status !== '2');
    for (let i = 0; i < activeCrmLessons.length; i++) {
      for (let j = i + 1; j < activeCrmLessons.length; j++) {
        const a = activeCrmLessons[i];
        const b = activeCrmLessons[j];
        if (a.startMin < b.endMin && b.startMin < a.endMin) {
          const wa = {
            id: `crm_overlap:${a.crm.crmId}:${b.crm.crmId}`,
            type: 'crm_overlap',
            level: 'urgent',
            text: `Пересечение с ${b.startTime}–${b.endTime}`,
            lessonId: a.id,
            groupName: a.entityName,
            date: dateStr
          };
          const wb = {
            id: `crm_overlap:${b.crm.crmId}:${a.crm.crmId}`,
            type: 'crm_overlap',
            level: 'urgent',
            text: `Пересечение с ${a.startTime}–${a.endTime}`,
            lessonId: b.id,
            groupName: b.entityName,
            date: dateStr
          };
          a.warnings.push(wa);
          b.warnings.push(wb);
          warningsList.push(wa, wb);
        }
      }
    }

    result.sort((a, b) => a.startMin - b.startMin);

    // Auto-resolve tickets ONLY when CRM, ERP study AND ERP archive all responded cleanly (and non-partial)
    const allSystemsOk = Boolean(
      payload.crm?.ok &&
      payload.erpStudy?.ok && !payload.erpStudy?.partial &&
      payload.erpArchive?.ok && !payload.erpArchive?.partial
    );
    if (allSystemsOk) {
      const activeWarnIds = new Set(warningsList.map((w) => w.id));
      const isTicketWarnStillActive = (sourceWarningId) => {
        if (activeWarnIds.has(sourceWarningId)) return true;
        if (sourceWarningId.startsWith('roster_mismatch:')) {
          const parts = sourceWarningId.split(':');
          const rawId = String(parts[1] || '').replace(/^crm-/, '');
          if (rawId && activeWarnIds.has(`roster_mismatch:${rawId}:`)) return true;
        }
        return false;
      };
      let changed = false;
      store.tickets.forEach((t) => {
        if (t.status === 'open' && t.sourceWarningId && t.date === dateStr && !isTicketWarnStillActive(t.sourceWarningId)) {
          t.status = 'resolved';
          t.resolvedAt = Date.now();
          changed = true;
        }
      });
      if (changed) persistStore();
    }

    // Mark active lesson & next upcoming lesson
    if (isViewingToday) {
      let foundActive = false;
      for (const l of result) {
        if (!l.crm || l.status !== '1') continue;
        if (nowMin >= l.startMin && nowMin <= l.endMin) {
          l.viewMode = 'active';
          foundActive = true;
          break;
        }
      }
      if (!foundActive) {
        for (const l of result) {
          if (!l.crm || l.status !== '1') continue;
          if (l.startMin > nowMin) {
            l.isNext = true;
            break;
          }
        }
      }
    }

    for (const l of result) {
      if (l.viewMode === 'active') continue;
      if (l.status === '3' || l.status === '2') l.viewMode = 'past';
      else l.viewMode = 'upcoming';
    }

    lessons = result;
    pendingWarnings = warningsList;
  }

  // -------------------------------------------------------------------------
  // Rendering: Header, System Notices, Lessons & Breaks
  // -------------------------------------------------------------------------
  function getOpenTicketWarningIds() {
    const out = new Set();
    for (const t of (store.tickets || [])) {
      if (t.status === 'open' && t.sourceWarningId) {
        out.add(t.sourceWarningId);
        // Backwards compatibility for per-student roster_mismatch tickets:
        // hide the parent lesson warning if that student is the only mismatch
        if (t.sourceWarningId.startsWith('roster_mismatch:')) {
          const parts = t.sourceWarningId.split(':');
          const rawId = String(parts[1] || '').replace(/^crm-/, '');
          if (rawId && parts.length >= 3 && parts[2]) {
            const lesson = lessons.find((x) => String(x.crm?.crmId || '') === rawId || x.id === parts[1]);
            if (lesson) {
              const hasErpRoster = Boolean(lesson.erp?.detail?.students?.length > 0);
              const mismatchCount = lesson.students.filter((s) => (!s.inCrm && s.inErp) || (hasErpRoster && s.inCrm && !s.inErp)).length;
              if (mismatchCount <= 1) out.add(`roster_mismatch:${rawId}:`);
            }
          }
        }
      }
    }
    return out;
  }

  function renderHeaderState() {
    // Counters (exclude ignored warnings & warnings with open tickets)
    const ignored = new Set(store.ignoredWarnings || []);
    const ticketed = getOpenTicketWarningIds();
    const activeW = pendingWarnings.filter((w) => !ignored.has(w.id) && !ticketed.has(w.id));
    const urgentCount = activeW.filter((w) => w.level === 'urgent').length;
    const normalCount = activeW.filter((w) => w.level === 'normal').length;

    const countersEl = document.getElementById('header-counters');
    const chips = [];
    if (urgentCount > 0) {
      chips.push(`<button class="warn-badge urgent" onclick="openAttentionModal()" title="Срочные предупреждения">${icon('hex-alert')}<span>${urgentCount}</span></button>`);
    }
    if (normalCount > 0) {
      chips.push(`<button class="warn-badge normal" onclick="openAttentionModal()" title="Несрочные предупреждения">${icon('tri-alert')}<span>${normalCount}</span></button>`);
    }
    countersEl.innerHTML = chips.join('');

    // Hide ? help button when there are no active warnings
    const helpBtn = document.getElementById('header-help-btn');
    if (helpBtn) {
      helpBtn.style.display = (urgentCount > 0 || normalCount > 0) ? 'inline-flex' : 'none';
    }

    // Tickets button (white pill with stacked icon + count if unread updates)
    const unreadTotal = (store.tickets || []).reduce((sum, t) => sum + (t.status === 'open' ? (t.unread || 0) : 0), 0);
    const tBtn = document.getElementById('tickets-btn');
    if (unreadTotal > 0) {
      tBtn.classList.add('has-updates');
      tBtn.innerHTML = `${icon('tickets-stack', 'action')}<span>${unreadTotal}</span>`;
    } else {
      tBtn.classList.remove('has-updates');
      tBtn.innerHTML = icon('ticket', 'action');
    }

    // Date label
    document.getElementById('date-label').textContent = formatRelativeDay(selectedDate);
  }

  function renderSystemNotices() {
    const box = document.getElementById('system-notices');
    const items = [];

    const noticeBtn = (label, hrefOrAction, isLink = false) => isLink
      ? `<a href="${esc(hrefOrAction)}" target="_blank" rel="noopener noreferrer" class="pill-btn" style="background:var(--ink-dark);color:var(--accent-yellow);padding:7px 16px;font-size:13.5px;text-decoration:none;">${esc(label)}</a>`
      : `<button type="button" class="pill-btn" style="background:var(--ink-dark);color:var(--accent-yellow);padding:7px 16px;font-size:13.5px;" onclick="${hrefOrAction}">${esc(label)}</button>`;
    const noticeRow = (html, actions, variant = 'urgent') =>
      `<div class="system-notice${variant === 'normal' ? ' normal' : ''}" style="justify-content:space-between;flex-wrap:wrap;gap:12px;"><span style="display:inline-flex;align-items:center;gap:10px;min-width:0;flex:1 1 260px;">${icon(variant === 'normal' ? 'tri-alert' : 'hex-alert')}<span>${html}</span></span><span style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;flex-shrink:0;">${actions}</span></div>`;
    const normalNoticeBtn = (label, href) =>
      `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" class="pill-btn white" style="padding:7px 16px;font-size:13.5px;text-decoration:none;">${esc(label)}</a>`;

    if (bridgeChecked && !bridgeConnected) {
      items.push(noticeRow('У вас <strong>не установлен скрипт</strong>.', noticeBtn('Установить скрипт', 'kvanttouch.user.js', true)));
    } else if (bridgeConnected && compareSemver(installedVersion || '0.0.0', REQUIRED_SCRIPT_VERSION) < 0) {
      items.push(noticeRow(`У вас <strong>устарел скрипт</strong> (${esc(installedVersion)} → ${REQUIRED_SCRIPT_VERSION}).`, noticeBtn('Обновить скрипт', 'kvanttouch.user.js', true)));
    }

    if (lastPayload) {
      if (lastPayload.crm?.authRequired) {
        items.push(noticeRow('Не выполнен вход в <strong>AlfaCRM</strong>.', noticeBtn('Войти в AlfaCRM', 'https://codeclassonline.s20.online/teacher/1/calendar/index', true)));
      } else if (lastPayload.crm && !lastPayload.crm.ok) {
        items.push(noticeRow(`<strong>AlfaCRM</strong> недоступна (${esc(lastPayload.crm.error || 'ошибка сети')}).`, noticeBtn('Повторить', 'fetchToday()')));
      }
      if (lastPayload.erpStudy?.authRequired || lastPayload.erpArchive?.authRequired) {
        items.push(noticeRow('Не выполнен вход в <strong>ERP</strong>.', noticeBtn('Войти в ERP', 'https://erp.kvantastica.ru/admin/teacher-study', true)));
      } else if (lastPayload.erpStudy && !lastPayload.erpStudy.ok && lastPayload.erpArchive && !lastPayload.erpArchive.ok) {
        items.push(noticeRow(`<strong>ERP</strong> недоступна (${esc(lastPayload.erpStudy.error || 'ошибка сети')}).`, noticeBtn('Повторить', 'fetchToday()')));
      } else if ((lastPayload.erpStudy && !lastPayload.erpStudy.ok) || (lastPayload.erpArchive && !lastPayload.erpArchive.ok)) {
        const err = (!lastPayload.erpStudy?.ok ? lastPayload.erpStudy?.error : lastPayload.erpArchive?.error) || 'ошибка сети';
        const part = !lastPayload.erpStudy?.ok ? 'расписание ERP' : 'архив ERP';
        items.push(noticeRow(`Частично недоступна <strong>ERP</strong> (${part}: ${esc(err)}).`, noticeBtn('Повторить', 'fetchToday()')));
      } else if (lastPayload.erpStudy?.partial || lastPayload.erpArchive?.partial) {
        items.push(noticeRow('Загружены не все страницы <strong>ERP</strong> — часть уроков и проверок могла не подтянуться.', noticeBtn('Повторить', 'fetchToday()')));
      }
      if (!store.settings.talkUrl) {
        items.push(noticeRow('Не указана ссылка на <strong>Контур.Толк</strong>.', noticeBtn('Открыть настройки', 'openSettingsModal()')));
      } else if (lastPayload.talkAuthOk === false) {
        const cleanTalk = safeUrl(store.settings.talkUrl);
        if (cleanTalk) {
          items.push(noticeRow('Не выполнен вход в <strong>Контур.Толк</strong> — ссылки на записи придётся вставлять вручную.', normalNoticeBtn('Войти в Толк', cleanTalk), 'normal'));
        } else {
          items.push(noticeRow('Некорректная ссылка на <strong>Контур.Толк</strong>.', noticeBtn('Исправить', 'openSettingsModal()')));
        }
      }
    }

    box.innerHTML = items.join('');
  }

  function isB24ChatAccessError(res) {
    const combined = `${res?.error || ''} ${res?.data?.error || ''} ${res?.data?.error_description || ''}`.toLowerCase();
    return /(access_error|dialog_not_found|chat_access|not_in_chat|empty_dialog|доступ|нет в чате|не найден чат|you are not in|no access)/i.test(combined);
  }

  async function handleB24SendError(res, msgText) {
    let copied = false;
    try { await navigator.clipboard.writeText(msgText); copied = true; } catch (e) {}
    if (isB24ChatAccessError(res)) {
      openInfoModal(
        'Нет доступа к чату Битрикс24',
        `Вас нет в этом чате в Битрикс24 — обратитесь к своему старшему преподавателю.${copied ? '\n\nТекст сообщения скопирован в буфер.' : ''}`
      );
      return;
    }
    showToast(`Не удалось отправить в Б24 (${res?.error || 'ошибка'})${copied ? ' — текст скопирован в буфер' : ''}`);
  }

  function renderCardWarnings(warnings) {
    if (!warnings || warnings.length === 0) return '';
    // Sort urgent first
    const sorted = [...warnings].sort((a, b) => (a.level === 'urgent' ? -1 : 1) - (b.level === 'urgent' ? -1 : 1));
    const visible = sorted.slice(0, 2);
    const extra = sorted.length - visible.length;

    const badges = visible.map((w) => {
      const cls = w.level === 'urgent' ? 'urgent' : 'normal';
      const ic = w.level === 'urgent' ? 'hex-alert' : 'tri-alert';
      return `<button class="warn-badge ${cls}" data-warn-ticket="${esc(w.id)}">${icon(ic)}<span>${esc(w.text)}</span></button>`;
    });
    if (extra > 0) {
      badges.push(`<span class="warn-badge more static">+${extra}</span>`);
    }
    return `<div class="lesson-badges-col">${badges.join('')}</div>`;
  }

  function renderSkeletons(count = 3) {
    return Array.from({ length: count }, () => `
      <div class="lesson-skeleton" aria-hidden="true">
        <div class="skel-logo"></div>
        <div class="skel-lines">
          <div class="skel-bar skel-sm"></div>
          <div class="skel-bar skel-lg"></div>
          <div class="skel-bar skel-xs"></div>
        </div>
        <div class="skel-action"></div>
      </div>
    `).join('');
  }

  function getBlockingNoticeType() {
    if (bridgeChecked && !bridgeConnected) return 'script';
    if (bridgeConnected && compareSemver(installedVersion || '0.0.0', REQUIRED_SCRIPT_VERSION) < 0) return 'script';
    if (lastPayload?.crm?.authRequired || lastPayload?.erpStudy?.authRequired || lastPayload?.erpArchive?.authRequired) {
      return 'auth';
    }
    if (lastPayload?.crm && !lastPayload.crm.ok) return 'outage';
    if (lastPayload?.erpStudy && !lastPayload.erpStudy.ok && lastPayload?.erpArchive && !lastPayload.erpArchive.ok) return 'outage';
    return null;
  }

  function renderLessons() {
    const container = document.getElementById('lessons-container');
    const blocking = getBlockingNoticeType();
    if (blocking) {
      const retryAction = blocking === 'script' ? 'location.reload()' : 'fetchToday()';
      container.innerHTML = `<div class="empty-state" style="padding:36px 20px;"><button class="pill-btn ghost" type="button" onclick="${retryAction}">Попробовать ещё раз</button></div>`;
      return;
    }
    if (isLoading || (!bridgeChecked && !bridgeConnected)) {
      container.innerHTML = renderSkeletons(3);
      return;
    }
    if (!lessons.length) {
      const crmFailed = lastPayload?.crm && lastPayload.crm.ok === false;
      const erpFailed = lastPayload?.erpStudy && lastPayload.erpStudy.ok === false;
      const outageMsg = lastLoadError || (crmFailed && erpFailed
        ? 'Не удалось загрузить расписание из AlfaCRM и ERP'
        : (crmFailed ? 'Не удалось загрузить расписание из AlfaCRM' : (erpFailed ? 'Не удалось загрузить расписание из ERP' : '')));
      container.innerHTML = outageMsg
        ? `<div class="empty-state" style="display:flex;flex-direction:column;align-items:center;gap:14px;"><span>${esc(outageMsg)}</span><button class="pill-btn ghost" type="button" onclick="fetchToday()">Попробовать ещё раз</button></div>`
        : `<div class="empty-state">На этот день нет уроков!</div>`;
      return;
    }

    const nowMin = getMskMinutes();
    const isToday = selectedDate === getTodayISO();
    const html = [];

    // Helper: find previous non-canceled, non-stale lesson for real break calculation
    let prevRealLesson = null;

    lessons.forEach((l) => {
      // Break indicator spans across canceled lessons (you don't wake up from break for a canceled lesson!)
      if (prevRealLesson && l.startMin >= 0 && l.status !== '2') {
        const gap = l.startMin - prevRealLesson.endMin;
        if (gap >= 15) {
          if (isToday && nowMin >= prevRealLesson.endMin && nowMin < l.startMin) {
            const left = l.startMin - nowMin;
            const pct = Math.min(100, Math.max(4, Math.round(((nowMin - prevRealLesson.endMin) / gap) * 100)));
            html.push(`
              <div class="break-active">
                <span class="break-active-label">${icon('zzz')}<span>Осталось ${formatDuration(left)}</span></span>
                <div class="step-progress light">
                  <div class="step-progress-track"></div>
                  <div class="step-progress-fill" style="width:${pct}%"></div>
                </div>
              </div>
            `);
          } else {
            html.push(`
              <div class="break-planned">
                <span class="break-planned-line"></span>
                <span class="break-planned-label">${icon('zzz')}<span>${formatDuration(gap)}</span></span>
                <span class="break-planned-line"></span>
              </div>
            `);
          }
        }
      }
      if (l.startMin >= 0 && l.status !== '2') {
        prevRealLesson = l;
      }

      const isActive = l.viewMode === 'active';
      const isPast = l.viewMode === 'past';
      const hasErp = Boolean(l.erp);
      const hasMaterials = Boolean(l.erp?.detail?.hasMaterials);
      const hasPres = Boolean(l.erp?.detail?.presentationUrl);
      const logoColor = (isActive || l.escalated) ? '#1F003A' : '#FFFFFF';
      const entityIcon = l.type === 'group' ? 'users' : 'user';

      const classes = ['lesson-card'];
      if (isActive) classes.push('active');
      if (isPast) classes.push('past');
      if (l.escalated) classes.push('escalated');

      // Right top buttons (hidden on conducted/canceled!)
      let actionIcons = '';
      if (!isPast) {
        const btns = [];
        if (hasErp && hasMaterials) {
          btns.push(`<button class="card-action-btn" title="Материалы урока" aria-label="Материалы урока" data-lesson-materials="${esc(l.id)}">${icon('doc', 'action')}</button>`);
        }
        btns.push(`<button class="card-action-btn" title="Скопировать название записи и войти в конференцию" aria-label="Скопировать название записи и войти в конференцию" data-lesson-talk="${esc(l.id)}">${icon('video', 'action')}</button>`);
        if (hasErp && hasPres) {
          btns.push(`<button class="card-action-btn" title="Презентация" aria-label="Презентация" data-lesson-pres="${esc(l.id)}">${icon('pres', 'action')}</button>`);
        }
        actionIcons = `<div class="card-action-icons">${btns.join('')}</div>`;
      }

      // Bottom-right status label
      let statusHtml = '';
      if (l.status === '3') {
        const label = l.crm ? 'Проведён' : 'Закрыт в ERP';
        statusHtml = `<div class="card-status-text">${icon('check')}<span>${label}</span></div>`;
      } else if (l.status === '2') {
        statusHtml = `<div class="card-status-text">${icon('ban')}<span>Отменён</span></div>`;
      } else if (l.unclosed || l.escalated) {
        statusHtml = `<div class="card-status-text unclosed">${icon('hex-alert')}<span>Не закрыт</span></div>`;
      } else if (isActive) {
        statusHtml = `<div class="card-status-text">Осталось ${formatDuration(l.endMin - nowMin)}</div>`;
      } else if (l.isNext) {
        statusHtml = `<div class="card-status-text">Через ${formatDuration(l.startMin - nowMin)}</div>`;
      }

      const progressPct = isActive
        ? Math.min(100, Math.max(4, Math.round(((nowMin - l.startMin) / Math.max(1, l.endMin - l.startMin)) * 100)))
        : 0;

      html.push(`
        <article class="${classes.join(' ')}" data-open-lesson="${esc(l.id)}">
          <div class="lesson-card-main">
            <div class="lesson-card-left">
              <svg class="lesson-logo-svg" data-course="${esc(l.course)}" data-num="${esc(l.num)}" data-color="${logoColor}" data-width="78"></svg>
              <div class="lesson-info">
                <div class="lesson-entity">${icon(entityIcon)}<span>${esc(l.entityName)}</span></div>
                <div class="lesson-title-row">
                  <span class="lesson-title" role="button" tabindex="0" data-open-lesson="${esc(l.id)}">${esc(l.title)}</span>
                  ${renderCardWarnings(l.warnings)}
                </div>
                <div class="lesson-time">${icon('clock')}<span>${esc(l.startTime)} — ${esc(l.endTime)}</span></div>
              </div>
            </div>
            <div class="lesson-card-right">
              ${actionIcons}
              ${statusHtml}
            </div>
          </div>
          ${isActive ? `<div class="step-progress"><div class="step-progress-track"></div><div class="step-progress-fill" style="width:${progressPct}%"></div></div>` : ''}
        </article>
      `);
    });

    container.innerHTML = html.join('');
    renderAllBlockyLogos();
  }

  function renderAll() {
    renderHeaderState();
    renderSystemNotices();
    renderLessons();
  }

  // -------------------------------------------------------------------------
  // Stacked Blurred Modals (no X buttons, drag-safe backdrop close, Esc)
  // -------------------------------------------------------------------------
  function syncModalInert() {
    const main = document.querySelector('main.app-shell');
    const hasModal = modalStack.length > 0;
    if (main) main.inert = hasModal;
    modalStack.forEach((m, i) => {
      m.layer.inert = i < modalStack.length - 1;
    });
  }

  function pushModal(id, panelClass, innerHtml, onMount) {
    const root = document.getElementById('modal-root');
    const layer = document.createElement('div');
    layer.className = 'modal-layer';
    layer.dataset.modalId = id;
    layer.style.zIndex = String(100 + modalStack.length * 10);
    layer.innerHTML = `<div class="modal-panel ${panelClass}" role="dialog" aria-modal="true" tabindex="-1">${innerHtml}</div>`;

    const panel = layer.querySelector('.modal-panel');
    const titleEl = panel.querySelector('.modal-title');
    if (titleEl) {
      if (!titleEl.id) titleEl.id = `modal-title-${id}`;
      panel.setAttribute('aria-labelledby', titleEl.id);
    }

    layer.addEventListener('mousedown', (e) => { dragStartTarget = e.target; });
    layer.addEventListener('click', (e) => {
      if (e.target === layer && dragStartTarget === layer) {
        popModal();
      }
      dragStartTarget = null;
    });

    root.appendChild(layer);
    const prevFocus = document.activeElement;
    modalStack.push({ id, layer, prevFocus });
    syncModalInert();
    if (onMount) onMount(layer);
    layer.querySelectorAll('.lesson-logo-svg').forEach(renderBlockySvg);
    const firstFocusable = panel.querySelector('button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
    try { (firstFocusable || panel).focus({ preventScroll: true }); } catch (e) {}
  }

  const closedCrmSnapshots = new Map(); // lessonId -> serialized baseline JSON for conducted lessons

  function captureClosedCrmSnapshot(l) {
    if (!l?.crm || l.status !== '3') return null;
    const draft = getDraft(l.id);
    const students = {};
    l.students.filter((st) => st.inCrm).sort((a, b) => String(a.cid).localeCompare(String(b.cid))).forEach((st) => {
      const sd = getStudentDraft(l, st);
      students[st.cid] = {
        present: Boolean(sd.present),
        reasonId: String(sd.reasonId || ''),
        studentNote: String(sd.studentNote || '')
      };
    });
    return JSON.stringify({
      note: String(draft.note ?? ''),
      topic: String(draft.topicOverride || (l.title !== 'Неизвестно' ? l.title : '')),
      videoUrl: String(draft.videoUrl ?? l.crm?.videoUrl ?? '').trim(),
      students
    });
  }

  function autoSaveClosedLessonIfChanged(lessonId) {
    const baseline = closedCrmSnapshots.get(lessonId);
    closedCrmSnapshots.delete(lessonId);
    if (!baseline) return;
    const l = lessons.find((x) => x.id === lessonId);
    if (!l?.crm || l.status !== '3') return;
    const current = captureClosedCrmSnapshot(l);
    if (!current || current === baseline) return;
    window.saveConductedCrmAction(lessonId);
  }

  function closeModalById(id) {
    const idx = modalStack.findIndex((m) => m.id === id);
    if (idx < 0) return;
    if (idx === modalStack.length - 1) {
      popModal();
      return;
    }
    const [removed] = modalStack.splice(idx, 1);
    let pendingKkSnapshot = null;
    if (removed.id.startsWith('kk-') && kkModalState && removed.id === `kk-${kkModalState.cid}`) {
      if (!kkModalState.loading && !kkModalState.error && hasKkPayloadChanges(kkModalState)) {
        pendingKkSnapshot = { ...kkModalState, form: { ...kkModalState.form }, constCoins: { ...kkModalState.constCoins }, constOther: Number(kkModalState.constOther || 0) };
      }
      kkModalState = null;
    }
    const closedLessonId = removed.id.startsWith('lesson-') ? removed.id.slice('lesson-'.length) : null;
    if (closedLessonId) resetRecPicker();
    removed.layer.remove();
    syncModalInert();
    if (pendingKkSnapshot) saveKkSnapshotToErp(pendingKkSnapshot);
    if (closedLessonId) autoSaveClosedLessonIfChanged(closedLessonId);
  }

  function popModal() {
    const top = modalStack.pop();
    if (top) {
      if (top.id.startsWith('kk-') && kkModalState && !kkModalState.loading && !kkModalState.error && hasKkPayloadChanges(kkModalState)) {
        const snapshot = { ...kkModalState, form: { ...kkModalState.form }, constCoins: { ...kkModalState.constCoins }, constOther: Number(kkModalState.constOther || 0) };
        kkModalState = null;
        top.layer.remove();
        syncModalInert();
        if (top.prevFocus && top.prevFocus.isConnected && typeof top.prevFocus.focus === 'function') {
          try { top.prevFocus.focus(); } catch (e) {}
        }
        saveKkSnapshotToErp(snapshot);
        return;
      }
      if (top.id.startsWith('kk-')) kkModalState = null;
      const closedLessonId = top.id.startsWith('lesson-') ? top.id.slice('lesson-'.length) : null;
      if (closedLessonId) resetRecPicker();
      top.layer.remove();
      syncModalInert();
      if (closedLessonId) autoSaveClosedLessonIfChanged(closedLessonId);
      if (top.prevFocus && top.prevFocus.isConnected && typeof top.prevFocus.focus === 'function') {
        try { top.prevFocus.focus(); } catch (e) {}
      }
    }
  }

  const pendingKkPromises = new Map(); // `${lessonId}:${cid}` -> Promise

  async function saveKkSnapshotToErp(snapshot) {
    if (!snapshot) return;
    const { lessonId, cid } = snapshot;
    const l = lessons.find((x) => x.id === lessonId);
    const st = l?.students.find((s) => s.cid === cid);
    if (!l || !st) return;
    if (!hasKkPayloadChanges(snapshot)) return;
    if (!st.erpUserId || !st.erpJournalId) {
      showToast('Нет привязки ученика к ERP');
      return;
    }
    const kkKey = `${lessonId}:${cid}`;
    // If a save is already running for this student+lesson, queue behind it instead of dropping edits
    const prevSave = pendingKkPromises.get(kkKey);
    if (prevSave) {
      showToast('Сохранение кодкоинов поставлено в очередь…');
      try { await prevSave; } catch (e) {}
    }
    const payloadForm = buildErpCoinPayload(snapshot);
    const delta = calcKkModalDelta(snapshot);
    const prevLessonCoins = Number(st.coinsLesson) || 0;
    const prevTotalCoins = Number(st.coinsTotal) || 0;

    // Optimistic instant update so UI never flashes stale 0 КК while ERP responds
    st.coinsLesson = Math.max(0, prevLessonCoins + delta);
    st.coinsTotal = Math.max(0, prevTotalCoins + delta);
    const rawDetail = l.erp?.detail?.students?.find((es) => String(es.userId) === String(st.erpUserId) || es.name === st.name);
    if (rawDetail) {
      rawDetail.coinsLesson = st.coinsLesson;
      rawDetail.coinsTotal = st.coinsTotal;
    }
    rerenderExpandedLesson(lessonId);

    pendingActions.add(`kk-${kkKey}`);
    const savePromise = (async () => {
      try {
        console.log('[kvanttouch] saveKkToErp before:', snapshot.constCoins, 'sending:', payloadForm);
        const res = await callBridge('ERP_SAVE_COINS', { userId: st.erpUserId, journalId: st.erpJournalId, form: payloadForm });
        if (res?.ok) {
          if (Number(snapshot.form?.otherTask || 0) !== 0) {
            const key = `${st.erpUserId}:${st.erpJournalId}`;
            const nextOther = Math.max(0, Number(snapshot.constOther || 0) + Number(snapshot.form.otherTask || 0));
            store.kkOtherMeta = store.kkOtherMeta || {};
            if (nextOther > 0) {
              store.kkOtherMeta[key] = { count: nextOther, updatedAt: Date.now() };
            } else {
              delete store.kkOtherMeta[key];
            }
            persistStore();
          }
          showToast('Кодкоины сохранены в ERP');
          return;
        }
        // Roll back optimistic update on failure
        st.coinsLesson = prevLessonCoins;
        st.coinsTotal = prevTotalCoins;
        if (rawDetail) {
          rawDetail.coinsLesson = prevLessonCoins;
          rawDetail.coinsTotal = prevTotalCoins;
        }
        rerenderExpandedLesson(lessonId);
        showToast(`Не удалось сохранить в ERP: ${res?.error || 'ошибка'}`);
      } finally {
        pendingActions.delete(`kk-${kkKey}`);
        if (pendingKkPromises.get(kkKey) === savePromise) pendingKkPromises.delete(kkKey);
      }
    })();
    pendingKkPromises.set(kkKey, savePromise);
    await savePromise;
  }

  function openInfoModal(title, bodyText) {
    pushModal(`info-${Date.now()}`, 'compact', `
      <div class="modal-header">
        ${icon('quiz', 'action')}
        <h2 class="modal-title">${esc(title)}</h2>
      </div>
      <div style="font-size:15px;line-height:1.5;opacity:.92;white-space:pre-line;">${esc(bodyText)}</div>
    `);
  }

  function openConfirmModal({ title, text, confirmLabel = 'Подтвердить', cancelLabel = 'Отмена', onConfirm, onCancel }) {
    const modalId = `confirm-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    let settled = false;
    pushModal(modalId, 'compact', `
      <div class="modal-header">
        ${icon('tri-alert', 'action')}
        <h2 class="modal-title">${esc(title)}</h2>
      </div>
      <div style="font-size:15px;line-height:1.5;opacity:.92;margin-bottom:20px;white-space:pre-line;">${esc(text)}</div>
      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
        <button class="pill-btn ghost" type="button" data-dialog-cancel>${esc(cancelLabel)}</button>
        <button class="pill-btn white" type="button" data-dialog-ok>${esc(confirmLabel)}</button>
      </div>
    `, (layer) => {
      layer.querySelector('[data-dialog-cancel]')?.addEventListener('click', () => {
        if (settled) return;
        settled = true;
        closeModalById(modalId);
        if (onCancel) onCancel();
      });
      layer.querySelector('[data-dialog-ok]')?.addEventListener('click', () => {
        if (settled) return;
        settled = true;
        closeModalById(modalId);
        if (onConfirm) onConfirm();
      });
    });
  }

  function openPromptModal({ title, label, placeholder = '', defaultValue = '', confirmLabel = 'Сохранить', onConfirm }) {
    const inputId = `prompt-inp-${Date.now()}`;
    pushModal(`prompt-${Date.now()}`, 'compact', `
      <div class="modal-header">
        ${icon('pencil', 'action')}
        <h2 class="modal-title">${esc(title)}</h2>
      </div>
      <div style="margin-bottom:24px;">
        ${label ? `<label class="field-label" for="${inputId}" style="margin-bottom:16px;">${esc(label)}</label>` : ''}
        <textarea id="${inputId}" class="kv-textarea" data-dialog-input placeholder="${esc(placeholder)}">${esc(defaultValue)}</textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
        <button class="pill-btn ghost" type="button" data-dialog-cancel>Отмена</button>
        <button class="pill-btn white" type="button" data-dialog-ok>${esc(confirmLabel)}</button>
      </div>
    `, (layer) => {
      const inp = layer.querySelector('[data-dialog-input]');
      if (inp) setTimeout(() => inp.focus(), 40);
      layer.querySelector('[data-dialog-cancel]')?.addEventListener('click', popModal);
      layer.querySelector('[data-dialog-ok]')?.addEventListener('click', () => {
        const val = inp ? inp.value : '';
        popModal();
        if (onConfirm) onConfirm(val);
      });
    });
  }

  function refreshTopModal(id, fn) {
    const idx = modalStack.findIndex((m) => m.id === id);
    if (idx >= 0) {
      const top = modalStack[idx];
      const panel = top.layer.querySelector('.modal-panel');
      const active = document.activeElement;
      const focusKey = (active && panel?.contains(active))
        ? { id: active.id || '', aria: active.getAttribute('aria-label') || '', tag: active.tagName }
        : null;
      fn(panel);
      top.layer.querySelectorAll('.lesson-logo-svg').forEach(renderBlockySvg);
      if (focusKey && panel) {
        let next = null;
        if (focusKey.id) next = panel.querySelector(`#${CSS.escape(focusKey.id)}`);
        if (!next && focusKey.aria) {
          next = Array.from(panel.querySelectorAll(focusKey.tag)).find((el) => el.getAttribute('aria-label') === focusKey.aria && !el.disabled);
        }
        if (next && typeof next.focus === 'function') {
          try { next.focus({ preventScroll: true }); } catch (e) {}
        }
      }
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalStack.length > 0) {
      const top = modalStack[modalStack.length - 1];
      if (recPickerState.open && recPickerState.lessonId && top?.id === `lesson-${recPickerState.lessonId}`) {
        recPickerState.open = false;
        recPickerState.seq++;
        stopRecPickerPoll();
        rerenderExpandedLesson(recPickerState.lessonId);
        setTimeout(() => document.getElementById('rec-picker-select')?.focus(), 20);
        return;
      }
      popModal();
    }
  });

  // -------------------------------------------------------------------------
  // Draft Helpers
  // -------------------------------------------------------------------------
  function getDraft(lessonId) {
    if (!store.drafts[lessonId]) {
      store.drafts[lessonId] = { note: '', updatedAt: Date.now(), students: {} };
    }
    return store.drafts[lessonId];
  }

  function getStudentDraft(lesson, st) {
    const d = getDraft(lesson.id);
    if (!d.students[st.cid]) {
      d.students[st.cid] = {
        present: false,
        presentTouched: false,
        reasonId: st.paused ? '6' : '2',
        studentNote: '',
        kkForm: { homeWork1: false, homeWork2: false, homeWork3: false, counters: {} }
      };
    }
    return d.students[st.cid];
  }

  const KK_ALL_KEYS = [
    'homeWork1', 'homeWork2', 'homeWork3', 'debtLesson', 'activeWork', 'helpStudent',
    'winMyQuiz', 'testGreat', 'warmUpSession', 'NPPSession', 'installApp', 'notPasses',
    'homeWorkNotPasses', 'defendedProject', 'reviewSchool', 'selfTask', 'additionalTask', 'spokeTask'
  ];
  const KK_TOGGLE_VALUES = {
    homeWork1: 1, homeWork2: 2, homeWork3: 3, debtLesson: 2, activeWork: 1,
    helpStudent: 1, winMyQuiz: 1, testGreat: 1, warmUpSession: 1, NPPSession: 5,
    installApp: 10, notPasses: 5, homeWorkNotPasses: 5, defendedProject: 10, reviewSchool: 30
  };
  let kkModalState = null; // { lessonId, cid, cacheKey, loading, error, constCoins, toggledOff, form }

  function calcKkTotal(kkForm) {
    if (!kkForm) return 0;
    let total = 0;
    if (kkForm.homeWork1) total += 1;
    if (kkForm.homeWork2) total += 2;
    if (kkForm.homeWork3) total += 3;
    [...KK_ITEMS_MAIN, ...KK_ITEMS_MORE].forEach((item) => {
      const val = kkForm[item.key];
      if (item.type === 'toggle' && val) total += item.value;
      if (item.type === 'counter') total += Number(kkForm.counters?.[item.key] || 0);
    });
    return total;
  }

  function buildErpCoinPayload(state) {
    const out = {};
    KK_ALL_KEYS.forEach((k) => { out[k] = 0; });
    if (state) {
      // Pure delta only: untouched toggles ALWAYS send 0 (prevents double-awarding in ERP!)
      // Turning OFF sends -constCoins[k] so even duplicated values (e.g. homeWork3: 12) reset cleanly to 0
      Object.entries(KK_TOGGLE_VALUES).forEach(([k, val]) => {
        const initVal = Number(state.constCoins?.[k] || 0);
        const initOn = initVal !== 0;
        const curOn = Boolean(state.form?.[k]);
        if (curOn && !initOn) out[k] = val;
        else if (!curOn && initOn) out[k] = -initVal;
        else out[k] = 0;
      });
      out.selfTask = Number(state.form?.selfTask || 0);
      out.additionalTask = Number(state.form?.additionalTask || 0);
      out.spokeTask = Number(state.form?.spokeTask || 0) + Number(state.form?.otherTask || 0);
    }
    return out;
  }

  function hasKkPayloadChanges(state) {
    if (!state) return false;
    const payload = buildErpCoinPayload(state);
    return KK_ALL_KEYS.some((k) => Number(payload[k] || 0) !== 0);
  }

  function calcKkModalDelta(state) {
    if (!state) return 0;
    let delta = 0;
    Object.entries(KK_TOGGLE_VALUES).forEach(([k, val]) => {
      const initVal = Number(state.constCoins?.[k] || 0);
      const initOn = initVal !== 0;
      const curOn = Boolean(state.form?.[k]);
      if (curOn && !initOn) delta += val;
      else if (!curOn && initOn) delta -= initVal;
    });
    delta += Number(state.form?.selfTask || 0);
    delta += Number(state.form?.additionalTask || 0);
    delta += Number(state.form?.spokeTask || 0);
    delta += Number(state.form?.otherTask || 0);
    return delta;
  }

  // -------------------------------------------------------------------------
  // Modals: Expanded Lesson Card
  // -------------------------------------------------------------------------
  async function syncLessonLiveOnOpen(lessonId) {
    if (!bridgeConnected) return;
    const l = lessons.find((x) => x.id === lessonId);
    if (!l) return;
    const mySeq = fetchSeq;
    const reqDate = selectedDate;
    const preSyncSnap = (l.crm && l.status === '3') ? captureClosedCrmSnapshot(l) : null;
    const ind = document.getElementById('lesson-save-ind');
    if (ind) {
      ind.textContent = 'Обновление…';
      ind.classList.add('visible');
    }

    const res = await callBridge('FETCH_LESSON_LIVE', {
      crmId: l.crm?.crmId || null,
      status: l.status,
      scheduleId: l.erp?.scheduleId || null
    });
    if (mySeq !== fetchSeq || reqDate !== selectedDate) return;
    if (!res?.ok) {
      if (ind) {
        ind.textContent = 'Сохранено';
        ind.classList.remove('visible');
      }
      return;
    }

    let changed = false;
    // Update ERP detail (connected students, coins, materials, presentation)
    if (res.erpDetail && l.erp) {
      l.erp.detail = res.erpDetail;
      if (lastPayload?.details) lastPayload.details[l.erp.scheduleId] = res.erpDetail;
      changed = true;
    }

    // For closed lessons (conducted or canceled), CRM is authoritative for note/topic/videoUrl/attendance
    if (res.crm) {
      const draft = getDraft(l.id);
      const isClosed = l.status === '3' || l.status === '2';
      const isConducted = l.status === '3';
      const modalStillOpen = modalStack.some((m) => m.id === `lesson-${lessonId}`);
      const userEditedConducted = isConducted && preSyncSnap && captureClosedCrmSnapshot(l) !== preSyncSnap;
      const shouldSyncDraft = !userEditedConducted && (!isConducted || modalStillOpen);
      let draftChanged = false;
      const rawCrm = (lastPayload?.crm?.data?.collection || []).find((c) => String(c.id) === l.crm?.crmId);

      if (typeof res.crm.note === 'string') {
        if (shouldSyncDraft && (isClosed || !draft.note)) {
          if (draft.note !== res.crm.note) {
            draft.note = res.crm.note;
            draft.updatedAt = Date.now();
            draftChanged = true;
          }
        }
        if (l.crm) l.crm.note = res.crm.note;
        if (rawCrm) rawCrm.note = res.crm.note;
      }

      if (isClosed) {
        const liveCustomTopic = res.crm.topic && isCustomCrmTopic(res.crm.topic, l.erp) ? res.crm.topic.trim() : '';
        if (l.crm) l.crm.topic = liveCustomTopic;
        if (rawCrm) rawCrm.topic = liveCustomTopic;
        if (shouldSyncDraft && draft.topicOverride) {
          draft.topicOverride = '';
          draft.updatedAt = Date.now();
          draftChanged = true;
        }
      } else if (res.crm.topic && isCustomCrmTopic(res.crm.topic, l.erp)) {
        if (l.crm) l.crm.topic = res.crm.topic.trim();
        if (rawCrm) rawCrm.topic = res.crm.topic.trim();
      }

      if (res.crm.videoUrl) {
        if (l.crm) l.crm.videoUrl = res.crm.videoUrl;
        if (rawCrm) rawCrm.videoUrl = res.crm.videoUrl;
        if (shouldSyncDraft && isClosed && draft.videoUrl !== res.crm.videoUrl) {
          draft.videoUrl = res.crm.videoUrl;
          draft.updatedAt = Date.now();
          draftChanged = true;
        }
      } else if (isClosed) {
        if (l.crm) l.crm.videoUrl = '';
        if (rawCrm) rawCrm.videoUrl = '';
        if (shouldSyncDraft && draft.videoUrl) {
          draft.videoUrl = '';
          draft.updatedAt = Date.now();
          draftChanged = true;
        }
      }

      Object.entries(res.crm.students || {}).forEach(([cid, sInfo]) => {
        const st = l.students.find((x) => x.cid === cid);
        if (!st) return;
        const sd = getStudentDraft(l, st);
        if (isConducted && shouldSyncDraft) {
          const nextPresent = Boolean(sInfo.present);
          if (sd.present !== nextPresent) { sd.present = nextPresent; draftChanged = true; }
          if (sInfo.reasonId && sd.reasonId !== String(sInfo.reasonId)) { sd.reasonId = String(sInfo.reasonId); draftChanged = true; }
          if (typeof sInfo.studentNote === 'string' && sd.studentNote !== sInfo.studentNote) { sd.studentNote = sInfo.studentNote; draftChanged = true; }
        }
      });

      if (draftChanged) persistStore();
      if (isConducted && modalStillOpen && !userEditedConducted) {
        const updatedSnap = captureClosedCrmSnapshot(l);
        if (updatedSnap) closedCrmSnapshots.set(l.id, updatedSnap);
      }
      changed = true;
    }

    if (changed) {
      if (lastPayload) {
        buildLessonsAndWarnings(lastPayload);
        renderAll();
      }
      const stillOpen = modalStack.some((m) => m.id === `lesson-${lessonId}`);
      const activeTag = document.activeElement?.tagName;
      const userTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      const recMenuOpen = recPickerState.open && recPickerState.lessonId === lessonId;
      if (stillOpen && !userTyping && !recMenuOpen) rerenderExpandedLesson(lessonId);
      else if (ind) { ind.textContent = 'Сохранено'; ind.classList.remove('visible'); }
    } else if (ind) {
      ind.textContent = 'Сохранено';
      ind.classList.remove('visible');
    }
  }

  const recHydrateInFlight = new Set();
  const recHydrateFailed = new Map(); // url -> timestamp (2-min negative cache)

  async function hydrateTalkRecLabel(lessonId, rawUrl) {
    if (!bridgeConnected || !rawUrl) return;
    const m = String(rawUrl).match(/https?:\/\/[^/]*ktalk\.ru\/(?:content\/artifacts\/)?recordings\/([A-Za-z0-9_-]+)/i);
    if (!m) return;
    const recId = m[1];
    const cleanUrl = rawUrl.trim();
    if (recPickerState.labels[cleanUrl] || recHydrateInFlight.has(cleanUrl)) return;
    const failedAt = recHydrateFailed.get(cleanUrl) || 0;
    if (failedAt && (Date.now() - failedAt) < 120000) return;
    recHydrateInFlight.add(cleanUrl);
    try {
      const res = await callBridge('GET_TALK_REC_INFO', { talkUrl: cleanUrl, recId }, 10000);
      if (res?.ok && res.title) {
        recPickerState.labels[cleanUrl] = res.title;
        if (res.url) recPickerState.labels[res.url] = res.title;
        const stillOpen = modalStack.some((x) => x.id === `lesson-${lessonId}`);
        if (stillOpen && recPickerState.lessonId === lessonId && !recPickerState.manual) {
          updateRecPickerDom(lessonId, true);
        }
      } else {
        recHydrateFailed.set(cleanUrl, Date.now());
      }
    } finally {
      recHydrateInFlight.delete(cleanUrl);
    }
  }

  function openLessonModal(lessonId) {
    const l = lessons.find((x) => x.id === lessonId);
    if (!l) return;
    if (l.crm && (l.status === '2' || l.status === '3')) {
      const d = getDraft(l.id);
      let dirty = false;
      if (typeof l.crm.note === 'string' && d.note !== l.crm.note) {
        d.note = l.crm.note;
        d.updatedAt = Date.now();
        dirty = true;
      }
      if (d.topicOverride) {
        d.topicOverride = '';
        d.updatedAt = Date.now();
        dirty = true;
      }
      if (dirty) persistStore();
    }
    if (l.crm && l.status === '3') {
      const snap = captureClosedCrmSnapshot(l);
      if (snap) closedCrmSnapshots.set(l.id, snap);
    }
    resetRecPicker(l.id);
    pushModal(`lesson-${l.id}`, 'wide', buildExpandedLessonHtml(l));
    syncLessonLiveOnOpen(l.id);
    const curRecUrl = (getDraft(l.id).videoUrl !== undefined ? getDraft(l.id).videoUrl : (l.crm?.videoUrl || '')).trim();
    if (curRecUrl) hydrateTalkRecLabel(l.id, curRecUrl);
  }

  function buildExpandedLessonHtml(l) {
    const draft = getDraft(l.id);
    const hasErp = Boolean(l.erp);
    const hasMaterials = Boolean(l.erp?.detail?.hasMaterials);
    const hasPres = Boolean(l.erp?.detail?.presentationUrl);
    const nowMin = getMskMinutes();
    const isActive = l.viewMode === 'active';
    const isEnded = l.date < getTodayISO() || (l.date === getTodayISO() && nowMin >= l.endMin);
    const canConduct = l.crm && l.status === '1' && (isActive || isEnded);
    const canCancel = l.crm && l.status === '1';
    const canReturn = l.crm && (l.status === '2' || l.status === '3');

    const headBtns = [];
    if (hasErp && hasMaterials) {
      headBtns.push(`<button class="pill-btn white" onclick="openLessonMaterials('${esc(l.id)}')">${icon('doc')}<span>Материалы</span></button>`);
    }
    headBtns.push(`<button class="pill-btn white" onclick="startTalkRecording('${esc(l.id)}')" title="Скопировать название записи и войти в конференцию">${icon('video')}<span>Войти в конференцию</span></button>`);
    if (hasErp && hasPres) {
      headBtns.push(`<button class="pill-btn white" onclick="openLessonPresentation('${esc(l.id)}')">${icon('pres')}<span>Презентация</span></button>`);
    }

    const erpRosterLoaded = Boolean(l.erp?.detail?.students?.length > 0);
    const crmCustomTopic = (l.status === '2' || l.status === '3') && isCustomCrmTopic(l.crm?.topic, l.erp) ? l.crm.topic.trim() : '';
    const displayTitle = draft.topicOverride || crmCustomTopic || l.title;
    const studentsHtml = (l.students || []).map((st) => {
      const sd = getStudentDraft(l, st);
      const baseLessonCoins = Number(st.coinsLesson) || 0;
      const kkDraft = calcKkTotal(sd.kkForm);
      const kkSum = baseLessonCoins + kkDraft;
      const balChip = st.balance != null
        ? (st.balance <= 0
          ? `<button class="warn-badge normal" type="button" data-ticket-no-lessons data-group="${esc(l.entityName)}" data-student="${esc(st.name)}">${icon('tri-alert')}<span>${st.balance} ост.</span></button>`
          : `<span class="meta-chip">${st.balance} ост.</span>`)
        : '';
      const streakChip = st.streak > 0 ? `<span class="meta-chip">${icon('flame')}<span>${st.streak}</span></span>` : '';
      const pauseChip = st.paused ? `<span class="meta-chip">${icon('snow')}<span>Заморозка</span></span>` : '';
      const mismatchChip = erpRosterLoaded && !st.inErp
        ? `<button class="warn-badge normal" type="button" data-roster-lesson="${esc(l.id)}" data-roster-cid="${esc(st.cid)}">${icon('tri-alert')}<span>Нет в ERP</span></button>`
        : (!st.inCrm ? `<button class="warn-badge normal" type="button" data-roster-lesson="${esc(l.id)}" data-roster-cid="${esc(st.cid)}">${icon('tri-alert')}<span>Нет в CRM</span></button>` : '');

      const kkInactive = !st.inErp || !st.connectedInErp;
      const kkTitle = kkInactive
        ? (!st.inErp ? 'Недоступно: ученик не найден в ERP' : 'Недоступно: ученик ещё не подключился в ERP')
        : `Всего: ${Number(st.coinsTotal) || 0} КК${kkDraft > 0 ? ' (есть несохранённый черновик)' : ''}`;
      const reasonDisabled = !st.inCrm || sd.present || st.paused;

      return `
        <div class="student-row ${st.paused ? 'disabled-all' : ''}">
          <div class="student-identity">
            ${icon('user')}
            <span>${esc(st.name)}</span>
            ${balChip}
            ${mismatchChip}
            ${pauseChip}
            ${streakChip}
          </div>

          <div class="kk-control ${kkInactive ? 'inactive' : ''}" title="${esc(kkTitle)}">
            <button class="kk-value" ${kkInactive ? 'disabled' : ''} data-open-kk-lesson="${esc(l.id)}" data-open-kk-cid="${esc(st.cid)}" title="${esc(kkTitle)}">${kkSum}${kkDraft > 0 ? '*' : ''} кодкоин.</button>
          </div>

          ${st.inCrm ? `
            <select class="reason-select ${sd.reasonId === '1' && !sd.present ? 'highlight' : ''} ${sd.present ? 'is-hidden' : ''}" aria-label="Причина отсутствия ${esc(st.name)}" ${reasonDisabled ? 'disabled' : ''} onchange="updateStudentReason('${esc(l.id)}','${esc(st.cid)}',this.value)">
              ${st.paused ? `<option value="${esc(sd.reasonId)}" selected>Заморозка</option>` : `
                <option value="2" ${sd.reasonId === '2' ? 'selected' : ''}>Причина неизвестна</option>
                <option value="1" ${sd.reasonId === '1' ? 'selected' : ''}>Причина известна</option>
              `}
            </select>
            <button class="note-btn ${sd.studentNote ? 'filled' : ''}" title="Примечание об ученике" aria-label="Примечание об ученике" data-open-note-lesson="${esc(l.id)}" data-open-note-cid="${esc(st.cid)}">
              ${icon('comment', 'action')}
            </button>
            <input type="checkbox" class="kv-check" ${sd.present ? 'checked' : ''} onchange="toggleStudentPresent('${esc(l.id)}','${esc(st.cid)}',this.checked)" aria-label="Присутствие ${esc(st.name)}">
          ` : `
            <div class="reason-select" style="visibility:hidden;pointer-events:none;" aria-hidden="true"></div>
            <div class="note-btn" style="visibility:hidden;pointer-events:none;" aria-hidden="true">${icon('comment', 'action')}</div>
            <div class="kv-check" style="visibility:hidden;pointer-events:none;" aria-hidden="true"></div>
          `}
        </div>
      `;
    }).join('');

    const sentAt = store.absentSent[l.id];
    const absentBtnText = sentAt ? 'Список отсутствующих отправлен' : 'Отправить список отсутствующих';
    const progressPct = isActive
      ? Math.min(100, Math.max(4, Math.round(((nowMin - l.startMin) / Math.max(1, l.endMin - l.startMin)) * 100)))
      : (l.status === '3' ? 100 : 0);

    const footerActions = [];
    if (canCancel) {
      footerActions.push(`<button class="pill-btn ghost" onclick="cancelLessonAction('${esc(l.id)}')">${icon('ban')}<span>Отменить</span></button>`);
    }
    if (canConduct) {
      footerActions.push(`<button class="pill-btn white" onclick="conductLessonAction('${esc(l.id)}')">${icon('check')}<span>Провести</span></button>`);
    } else if (l.crm && l.status === '1') {
      footerActions.push(`<button class="pill-btn ghost" disabled title="Провести урок можно во время урока или после его окончания">Провести (с ${esc(l.startTime)})</button>`);
    }
    if (canReturn) {
      footerActions.push(`<button class="pill-btn ghost" onclick="returnLessonAction('${esc(l.id)}')">Вернуть в план</button>`);
    }
    // Conducted lessons auto-save to CRM on modal close when changes are made (no manual Save button)
    // Recoverable split-brain: show ONLY "Закрыть в ERP" on ERP-only OR CRM-closed/canceled lessons where ERP is still open
    // (auto-starts ERP before finishing if not started yet)
    const showCloseErp = Boolean(l.erp && l.erp.lifecycleState !== 'completed' && !l.erp.endAt && l.erp.detail?.selfServiceAllowed !== false && (!l.crm || l.status === '2' || l.status === '3'));
    if (!showCloseErp && l.erp && !l.erp.startAt && !l.erp.endAt && l.erp.lifecycleState !== 'completed' && l.erp.flag) {
      footerActions.push(`<button class="pill-btn ghost" onclick="startErpManualAction('${esc(l.id)}')">${icon('pres')}<span>Начать в ERP</span></button>`);
    }
    if (showCloseErp) {
      const canCloseNow = l.erp.flag || l.date < getTodayISO() || nowMin >= l.startMin;
      if (canCloseNow) {
        footerActions.push(`<button class="pill-btn white" onclick="closeErpOnlyLesson('${esc(l.id)}')">${icon('check')}<span>Закрыть в ERP</span></button>`);
      } else {
        footerActions.push(`<button class="pill-btn ghost" disabled title="В ERP можно закрыть только после начала урока по времени">Закрыть в ERP (с ${esc(l.startTime)})</button>`);
      }
    }

    return `
      <div class="expanded-top">
        <div class="expanded-head-left">
          <svg class="lesson-logo-svg" data-course="${esc(l.course)}" data-num="${esc(l.num)}" data-color="#FFFFFF" data-width="84"></svg>
          <div class="lesson-info">
            <div class="lesson-entity">${icon(l.type === 'group' ? 'users' : 'user')}<span>${esc(l.entityName)}</span></div>
            <div class="lesson-title-row">
              <h2 class="modal-title lesson-title">${esc(displayTitle)}</h2>
              <button class="lesson-title-edit" type="button" title="Изменить тему урока вручную" aria-label="Изменить тему урока вручную" onclick="editLessonTopicAction('${esc(l.id)}')">${icon('pencil')}</button>
              ${l.warnings.map((w) => `<button class="warn-badge ${w.level === 'urgent' ? 'urgent' : 'normal'}" onclick="openNewTicketFromWarning('${esc(w.id)}')">${icon(w.level === 'urgent' ? 'hex-alert' : 'tri-alert')}<span>${esc(w.text)}</span></button>`).join('')}
            </div>
            <div class="lesson-time">${icon('clock')}<span>${esc(l.startTime)} — ${esc(l.endTime)}</span></div>
          </div>
        </div>
        <div class="expanded-head-actions">${headBtns.join('')}</div>
      </div>

      <div class="students-list">${studentsHtml || '<div style="opacity:.7;font-size:14.5px;padding:10px 0;">Список учеников пуст</div>'}</div>

      <div class="expanded-footer">
        <div class="expanded-footer-comment">
          <label class="field-label" for="lesson-comment-input">Комментарий <span id="lesson-save-ind" class="modal-subtitle-note" role="status" aria-live="polite">Сохранено</span></label>
          <textarea id="lesson-comment-input" class="kv-textarea" placeholder="Выпишите здесь все нетривиальные моменты (напр.: «кто-то отключился и не вернулся на урок»)." oninput="updateLessonNote('${esc(l.id)}', this.value)">${esc(draft.note !== undefined && draft.note !== null ? draft.note : (l.crm?.note || ''))}</textarea>
        </div>
        ${l.crm ? `
        ${buildRecordingFieldHtml(l, draft)}
        <div class="expanded-footer-row" style="gap:10px;flex-wrap:wrap;">
          ${(() => {
            const absentPost = store.absentPosts?.[l.id] || null;
            if (absentPost || sentAt) {
              const unread = Number(absentPost?.unread || 0);
              const badge = unread > 0 ? `<span class="pill-badge">+${unread}</span>` : '';
              return `<button class="pill-btn ${unread > 0 ? 'white' : 'ghost'}" type="button" onclick="openAbsentPostModal('${esc(l.id)}')">${icon('chat')}<span>${absentBtnText}</span>${badge}</button>`;
            }
            const activeCrmCount = l.students.filter((st) => st.inCrm && !st.paused);
            const absentCount = activeCrmCount.filter((st) => !getStudentDraft(l, st).present).length;
            if (absentCount === 0) {
              return `<button class="pill-btn ghost" type="button" disabled title="Все активные ученики отмечены присутствующими">${icon('chat')}<span>${absentBtnText}</span></button>`;
            }
            const isZeroLesson = isZeroLessonText(l.title) || isZeroLessonText(l.erp?.lessonTitle) || isZeroLessonText(l.entityName) || isZeroLessonText(l.crm?.title) || isZeroLessonText(l.crm?.topic);
            const wait5Min = !isZeroLesson && l.date === getTodayISO() && nowMin < l.startMin + 5;
            if (wait5Min) {
              const readyMin = l.startMin + 5;
              const readyStr = `${String(Math.floor(readyMin / 60) % 24).padStart(2, '0')}:${String(readyMin % 60).padStart(2, '0')}`;
              return `<button id="absent-send-btn" class="pill-btn ghost" type="button" disabled data-absent-send="${esc(l.id)}" data-wait-until="${readyMin}" title="В канал «Поиск учеников(преподаватели)» можно отправлять спустя 5 минут от начала урока">${icon('chat')}<span>${absentBtnText} (с ${readyStr})</span></button>`;
            }
            return `<button id="absent-send-btn" class="pill-btn white" type="button" data-absent-send="${esc(l.id)}">${icon('chat')}<span>${absentBtnText}</span></button>`;
          })()}
        </div>` : ''}
        ${footerActions.length ? `<div class="expanded-footer-actions">${footerActions.join('')}</div>` : ''}
        ${isActive ? `
          <div class="expanded-footer-remaining">Осталось ${formatDuration(l.endMin - nowMin)}</div>
          <div class="step-progress light">
            <div class="step-progress-track"></div>
            <div class="step-progress-fill" style="width:${progressPct}%"></div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function rerenderExpandedLesson(lessonId) {
    const l = lessons.find((x) => x.id === lessonId);
    if (!l) return;
    refreshTopModal(`lesson-${lessonId}`, (panel) => { panel.innerHTML = buildExpandedLessonHtml(l); });
  }

  // -------------------------------------------------------------------------
  // Modals: KK Calculator, Student Note, Help
  // -------------------------------------------------------------------------
  async function loadKkModalState(lessonId, cid) {
    const l = lessons.find((x) => x.id === lessonId);
    const st = l?.students.find((s) => s.cid === cid);
    if (!l || !st) return;
    if (!bridgeConnected || !st.erpUserId || !st.erpJournalId) {
      kkModalState = { lessonId, cid, loading: false, error: 'Нет привязки к ERP', constCoins: {}, form: {} };
      refreshTopModal(`kk-${cid}`, (p) => { p.innerHTML = buildKkHtml(l, st); });
      return;
    }
    kkModalState = { lessonId, cid, loading: true, error: null, constCoins: {}, form: {} };
    refreshTopModal(`kk-${cid}`, (p) => { p.innerHTML = buildKkHtml(l, st); });

    // Always wait for any in-flight save for this student+lesson so we NEVER read stale constCoins
    const inflightSave = pendingKkPromises.get(`${lessonId}:${cid}`);
    if (inflightSave) {
      try { await inflightSave; } catch (e) {}
      if (!kkModalState || kkModalState.lessonId !== lessonId || kkModalState.cid !== cid) return;
    }

    const res = await callBridge('ERP_LIST_COINS', { userId: st.erpUserId, journalId: st.erpJournalId });
    if (!kkModalState || kkModalState.lessonId !== lessonId || kkModalState.cid !== cid) return;
    if (res?.ok && res.data && typeof res.data.result === 'object' && res.data.result !== null) {
      const raw = res.data.result;
      console.log('[kvanttouch] loadKk raw from ERP:', { userId: st.erpUserId, journalId: st.erpJournalId, raw });
      const constCoins = {};
      const form = { selfTask: 0, additionalTask: 0, spokeTask: 0, otherTask: 0 };
      KK_ALL_KEYS.forEach((k) => { constCoins[k] = Number(raw[k] || 0); });
      Object.keys(KK_TOGGLE_VALUES).forEach((k) => { form[k] = constCoins[k] !== 0; });
      const otherKey = `${st.erpUserId}:${st.erpJournalId}`;
      const rawSpoke = Math.max(0, Number(raw.spokeTask || 0));
      const cachedOther = Math.max(0, Number(store.kkOtherMeta?.[otherKey]?.count || 0));
      const constOther = Math.min(rawSpoke, cachedOther);
      constCoins.spokeTask = Math.max(0, rawSpoke - constOther);
      if (cachedOther > constOther && store.kkOtherMeta?.[otherKey]) {
        if (constOther > 0) store.kkOtherMeta[otherKey] = { count: constOther, updatedAt: Date.now() };
        else delete store.kkOtherMeta[otherKey];
        schedulePersistStore();
      }
      kkModalState = { lessonId, cid, loading: false, error: null, constCoins, constOther, form };
    } else {
      kkModalState = { lessonId, cid, loading: false, error: res?.error || 'Не удалось загрузить КК из ERP', constCoins: {}, constOther: 0, form: {} };
    }
    refreshTopModal(`kk-${cid}`, (p) => { p.innerHTML = buildKkHtml(l, st); });
  }

  function openKkModal(lessonId, cid) {
    const l = lessons.find((x) => x.id === lessonId);
    const st = l?.students.find((s) => s.cid === cid);
    if (!l || !st) return;
    kkShowMore = false;
    kkModalState = { lessonId, cid, loading: true, error: null, constCoins: {}, form: {} };
    pushModal(`kk-${cid}`, 'kk-panel', buildKkHtml(l, st));
    loadKkModalState(lessonId, cid);
  }

  function buildKkHtml(l, st) {
    const s = (kkModalState && kkModalState.lessonId === l.id && kkModalState.cid === st.cid) ? kkModalState : null;
    const baseLessonCoins = Number(st.coinsLesson) || 0;
    if (!s || s.loading) {
      return `
        <div class="modal-header">
          <h2 class="modal-title">${esc(st.name)}</h2>
          <span style="margin-left:auto;font-size:13.5px;color:var(--ink-soft);">Всего: ${Number(st.coinsTotal) || 0} КК</span>
        </div>
        <div style="padding:20px 0;opacity:.8;font-size:14.5px;">Загрузка кодкоинов из ERP…</div>
      `;
    }
    if (s.error) {
      return `
        <div class="modal-header">
          <h2 class="modal-title">${esc(st.name)}</h2>
          <span style="margin-left:auto;font-size:13.5px;color:var(--ink-soft);">Всего: ${Number(st.coinsTotal) || 0} КК</span>
        </div>
        <div class="kk-history" style="margin-bottom:14px;">
          <div class="kk-history-row">
            <span>${esc(s.error)}</span>
            <button class="pill-btn white" type="button" onclick="retryLoadKkHistory('${esc(l.id)}','${esc(st.cid)}')">Повторить</button>
          </div>
        </div>
      `;
    }

    const f = s.form;
    const totalNow = Number(st.coinsTotal) || 0;
    const delta = calcKkModalDelta(s);
    const lessonAfter = baseLessonCoins + delta;
    const totalBefore = totalNow - baseLessonCoins;
    const totalAfter = totalNow + delta;
    const totalLine = lessonAfter === 0 && delta === 0
      ? `<strong>${totalNow} КК</strong>`
      : `${totalBefore} КК → <strong>${totalAfter} КК</strong> (${lessonAfter >= 0 ? '+' : ''}${lessonAfter} за урок)`;

    const itemRow = (it) => {
      if (it.type === 'toggle') {
        const active = Boolean(f[it.key]);
        const rawVal = Number(s.constCoins?.[it.key] || 0);
        const dupTag = rawVal !== 0 && rawVal !== it.value ? ` (${rawVal})` : '';
        return `<div class="kk-item"><span>${esc(it.label)}</span><button class="kk-toggle ${active ? 'active' : ''}" type="button" aria-pressed="${active}" aria-label="${esc(it.label)}: ${it.value} КК${dupTag}" title="${dupTag ? `В ERP сейчас начислено ${rawVal} КК — снятие обнулит полностью` : ''}" onclick="toggleKkField('${esc(l.id)}','${esc(st.cid)}','${it.key}')">${it.value} КК${dupTag}</button></div>`;
      }
      const deltaVal = Number(f[it.key] || 0);
      const existing = it.mapsTo ? Number(s.constOther || 0) : Number(s.constCoins[it.key] || 0);
      const displayed = existing + deltaVal;
      const pillStyle = displayed > 0 ? 'background:var(--surface-active);color:var(--ink-dark);font-weight:700;' : '';
      return `<div class="kk-item"><span>${esc(it.label)}</span><div class="kk-control"><button class="kk-round" type="button" ${displayed <= 0 ? 'disabled' : ''} onclick="stepKkCounter('${esc(l.id)}','${esc(st.cid)}','${it.key}',-1)" aria-label="Уменьшить: ${esc(it.label)}">${icon('minus')}</button><span class="kk-value kk-num" style="${pillStyle}">${displayed}</span><button class="kk-round" type="button" onclick="stepKkCounter('${esc(l.id)}','${esc(st.cid)}','${it.key}',1)" aria-label="Увеличить: ${esc(it.label)}">${icon('plus')}</button></div></div>`;
    };

    return `
      <div class="modal-header" style="flex-direction:column;align-items:flex-start;gap:4px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:10px;width:100%;">
          <h2 class="modal-title">${esc(st.name)}</h2>
          <span class="modal-subtitle-note visible" role="status" aria-live="polite" style="margin-left:auto;">Автосохранение при закрытии</span>
        </div>
        <span class="kk-total-pill" style="margin-left:0;">${totalLine}</span>
      </div>
      <div class="kk-list">
        <div class="kk-item">
          <span>Домашнее задание</span>
          <div class="kk-hw-group">
            ${[1, 2, 3].map((v) => {
              const k = `homeWork${v}`;
              const on = Boolean(f[k]);
              const rawVal = Number(s.constCoins?.[k] || 0);
              const dupTag = rawVal !== 0 && rawVal !== v ? ` (${rawVal})` : '';
              return `<button class="kk-toggle ${on ? 'active' : ''}" type="button" aria-pressed="${on}" aria-label="Домашнее задание: ${v} КК${dupTag}" title="${dupTag ? `В ERP сейчас начислено ${rawVal} КК — снятие обнулит полностью` : ''}" onclick="toggleKkField('${esc(l.id)}','${esc(st.cid)}','${k}')">${v} КК${dupTag}</button>`;
            }).join('')}
          </div>
        </div>
        ${KK_ITEMS_MAIN.map(itemRow).join('')}
      </div>
      <div class="kk-more-wrap">
        <button class="pill-btn ghost" type="button" onclick="toggleKkMore('${esc(l.id)}','${esc(st.cid)}')">
          ${icon('chevron')}<span>${kkShowMore ? 'Скрыть дополнительные' : 'Отобразить весь список'}</span>
        </button>
        ${kkShowMore ? `<div class="kk-list" style="margin-top:10px;">${KK_ITEMS_MORE.map(itemRow).join('')}</div>` : ''}
      </div>
    `;
  }

  function openStudentNoteModal(lessonId, cid) {
    const l = lessons.find((x) => x.id === lessonId);
    const st = l?.students.find((s) => s.cid === cid);
    if (!l || !st) return;
    const sd = getStudentDraft(l, st);
    pushModal(`note-${cid}`, 'narrow', `
      <div class="modal-header">
        ${icon('comment', 'action')}
        <h2 class="modal-title">Комментарий о ${esc(st.name)}</h2>
        <span id="note-save-ind" class="modal-subtitle-note" role="status" aria-live="polite">Сохранено</span>
      </div>
      <textarea class="kv-textarea" aria-label="Комментарий об ученике" placeholder="Укажите здесь причину отсутствия, если выбрали «Другое» или прочие пометки об этом(-й) ученике(-це)." oninput="updateStudentNote('${esc(lessonId)}','${esc(cid)}',this.value)">${esc(sd.studentNote || '')}</textarea>
    `);
  }

  function openHelpModal() {
    pushModal('help', 'narrow', `
      <div class="modal-header">
        <span class="help-circle" style="cursor:default;">?</span>
        <h2 class="modal-title">Справка</h2>
      </div>
      <div style="text-align:center;line-height:1.65;font-size:15px;">
        <p>Это <strong>счётчик предупреждений</strong>.<br>Предупреждения бывают <strong>двух</strong> видов:</p>
        <p><span class="warn-badge normal static">${icon('tri-alert')}<span>Несрочные</span></span> — с ними <strong>можно провести</strong> урок, но они всё равно стоят вашего внимания.</p>
        <p><span class="warn-badge urgent static">${icon('hex-alert')}<span>Срочные</span></span> — препятствующие проведению урока. Их нужно разрешить в первую очередь, <strong>до начала урока</strong>.</p>
        <p style="margin-top:16px;">Предупреждения могут быть как для <strong>конкретного урока</strong> (напр.: нет материалов), так и для <strong>отдельного ученика</strong> в группе (напр.: закончились занятия в абонементе).</p>
        <p style="margin-top:16px;"><strong>Нажмите</strong> на подсвеченное предупреждение, если видите его, чтобы создать <strong>обращение</strong> к админам.</p>
      </div>
    `);
  }

  // -------------------------------------------------------------------------
  // Modals: Tickets, Attention, New Ticket, Ticket Chat
  // -------------------------------------------------------------------------
  function openTicketsModal() {
    pushModal('tickets', '', buildTicketsHtml());
  }

  function buildTicketsHtml() {
    pruneStaleCache(false);
    const list = (store.tickets || []).filter((t) => {
      if (t.status !== ticketFilters.status) return false;
      if (ticketFilters.urgency !== 'all' && t.level !== ticketFilters.urgency) return false;
      return true;
    });
    const ignored = new Set(store.ignoredWarnings || []);
    const ticketed = getOpenTicketWarningIds();
    const activeWarnCount = pendingWarnings.filter((w) => !ignored.has(w.id) && !ticketed.has(w.id)).length;

    const cards = list.length
      ? list.map((t) => {
          const dayChip = t.date ? `<span class="meta-chip" style="flex-shrink:0;">${esc(formatRelativeDay(t.date))}</span>` : '';
          return `
          <button class="ticket-card ${t.level === 'urgent' ? 'urgent' : 'normal'}" onclick="openTicketChat('${esc(t.id)}')">
            <span class="ticket-text">${icon(t.level === 'urgent' ? 'hex-alert' : 'tri-alert')}<span>${esc(t.title)}</span></span>
            <span style="display:inline-flex;align-items:center;gap:8px;flex-shrink:0;">
              ${dayChip}
              ${t.unread > 0 ? `<span class="ticket-unread">+${t.unread}</span>` : ''}
            </span>
          </button>
        `;
        }).join('')
      : `<div style="text-align:center;color:var(--ink-muted);padding:26px 0;font-size:15px;">Пока пусто</div>`;

    return `
      <div class="modal-header">
        ${icon('ticket', 'action')}
        <h2 class="modal-title">Ваши обращения</h2>
      </div>
      <div class="filters-row">
        <select class="reason-select" aria-label="Фильтр по статусу" onchange="setTicketFilter('status', this.value)">
          <option value="open" ${ticketFilters.status === 'open' ? 'selected' : ''}>нерешённые</option>
          <option value="resolved" ${ticketFilters.status === 'resolved' ? 'selected' : ''}>решённые</option>
        </select>
        <select class="reason-select" aria-label="Фильтр по срочности" onchange="setTicketFilter('urgency', this.value)">
          <option value="all" ${ticketFilters.urgency === 'all' ? 'selected' : ''}>любая срочность</option>
          <option value="normal" ${ticketFilters.urgency === 'normal' ? 'selected' : ''}>несрочные</option>
          <option value="urgent" ${ticketFilters.urgency === 'urgent' ? 'selected' : ''}>срочные</option>
        </select>
      </div>
      ${ticketFilters.status === 'resolved' ? `<div style="font-size:13px;color:var(--ink-soft);opacity:.82;margin-bottom:14px;">Решённые обращения автоматически удаляются из кэша через 65 дней.</div>` : ''}
      <div class="ticket-list">${cards}</div>
      <div style="display:flex;flex-direction:column;align-items:flex-start;gap:10px;">
        ${activeWarnCount > 0 ? (() => {
          const hasUrg = pendingWarnings.some((w) => !ignored.has(w.id) && !ticketed.has(w.id) && w.level === 'urgent');
          return `<button class="pill-btn ${hasUrg ? 'yellow' : 'ghost'}" onclick="openAttentionModal()">${icon(hasUrg ? 'hex-alert' : 'tri-alert')}<span>Требуют внимания (${activeWarnCount})</span></button>`;
        })() : ''}
        <button class="pill-btn white" onclick="openNewTicketModal()">${icon('ticket-plus')}<span>Новое обращение</span></button>
      </div>
    `;
  }

  function openAttentionModal() {
    pushModal('attention', '', buildAttentionHtml());
  }

  function buildAttentionHtml() {
    const ignored = new Set(store.ignoredWarnings || []);
    const ticketed = getOpenTicketWarningIds();
    const visibleWarnings = pendingWarnings.filter((w) => !ticketed.has(w.id));
    const activeCount = visibleWarnings.filter((w) => !ignored.has(w.id)).length;
    const rows = visibleWarnings.length
      ? visibleWarnings.map((w) => {
          const isIgn = ignored.has(w.id);
          if (isIgn) {
            return `
              <div class="ticket-card ignored">
                <span class="ticket-text">${icon(w.level === 'urgent' ? 'hex-alert' : 'tri-alert')}<span>${esc(w.text)} — ${esc(w.groupName)}</span></span>
                <button class="icon-btn" style="color:inherit;" title="Вернуть из игнора" aria-label="Вернуть из игнора" onclick="toggleIgnoreWarning('${esc(w.id)}')">${icon('eye', 'action')}</button>
              </div>
            `;
          }
          return `
            <div class="ticket-card ${w.level === 'urgent' ? 'urgent' : 'normal'}" style="cursor:default;">
              <span class="ticket-text">${icon(w.level === 'urgent' ? 'hex-alert' : 'tri-alert')}<span>${esc(w.text)} для ${esc(w.groupName)}</span></span>
              <div style="display:flex;gap:4px;">
                <button class="icon-btn" style="color:inherit;" title="Игнорировать" aria-label="Игнорировать" onclick="toggleIgnoreWarning('${esc(w.id)}')">${icon('eye-off', 'action')}</button>
                <button class="icon-btn" style="color:inherit;" title="Создать обращение" aria-label="Создать обращение" onclick="openNewTicketFromWarning('${esc(w.id)}')">${icon('ticket-plus', 'action')}</button>
              </div>
            </div>
          `;
        }).join('')
      : `<div style="text-align:center;color:var(--ink-muted);padding:24px 0;">Всё чисто — предупреждений нет.</div>`;

    const hasUrgHeader = visibleWarnings.some((w) => !ignored.has(w.id) && w.level === 'urgent');
    return `
      <div class="modal-header">
        ${icon(hasUrgHeader ? 'hex-alert' : 'tri-alert', 'action')}
        <h2 class="modal-title">Требуют внимания (${activeCount})</h2>
      </div>
      <div class="ticket-list">${rows}</div>
    `;
  }

  function findExistingOpenTicket({ sourceWarningId, type, group, student, date } = {}) {
    const openTickets = (store.tickets || []).filter((t) => t && t.status === 'open');
    if (sourceWarningId) {
      const byWarn = openTickets.find((t) => t.sourceWarningId && t.sourceWarningId === sourceWarningId);
      if (byWarn) return byWarn;
    }
    if (type && group) {
      const gLow = String(group).trim().toLowerCase();
      const sLow = String(student || '').trim().toLowerCase();
      const needsStudent = Boolean(ISSUE_TYPES[type]?.needsStudent);
      const gEsc = gLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const gRe = new RegExp(`(^|[\\s(\\[,;—–\\-])${gEsc}($|[\\s)\\],;—–\\-])`, 'i');
      const byKey = openTickets.find((t) => {
        if (t.type !== type) return false;
        if (date && t.date && t.date !== date) return false;
        const tg = String(t.group || '').trim().toLowerCase();
        const titleLow = String(t.title || '').toLowerCase();
        const groupMatch = tg ? tg === gLow : gRe.test(titleLow);
        if (!groupMatch) return false;
        if (needsStudent) {
          const ts = String(t.student || '').trim().toLowerCase();
          if (sLow) return ts ? ts === sLow : titleLow.includes(sLow);
          return !ts;
        }
        if (type === 'roster_mismatch' && sLow) {
          const ts = String(t.student || '').trim().toLowerCase();
          if (ts) return ts === sLow;
          return titleLow.includes(sLow);
        }
        return true;
      });
      if (byKey) return byKey;
    }
    return null;
  }

  function openNewTicketFromWarning(warningId) {
    const w = pendingWarnings.find((x) => x.id === warningId);
    if (!w) { openNewTicketModal(); return; }
    const l = lessons.find((x) => x.id === w.lessonId) || null;
    const existing = findExistingOpenTicket({
      sourceWarningId: w.id,
      type: w.type,
      group: w.groupName,
      student: w.studentName || '',
      date: l?.date || selectedDate
    });
    if (existing) {
      showToast('Открыто существующее обращение');
      openTicketChat(existing.id);
      return;
    }
    openNewTicketModal({
      type: w.type,
      group: w.groupName,
      student: w.studentName || '',
      lesson: l,
      sourceWarningId: w.id
    });
  }

  function openRosterTicketForStudent(lessonId, cid) {
    const l = lessons.find((x) => x.id === lessonId);
    const st = l?.students.find((s) => s.cid === cid);
    if (!l || !st) return;
    const onlyInErp = !st.inCrm ? [st.name] : [];
    const onlyInCrm = st.inCrm && !st.inErp ? [st.name] : [];
    const hasErpRoster = Boolean(l.erp?.detail?.students?.length > 0);
    const mismatchStudents = l.students.filter((s) => (!s.inCrm && s.inErp) || (hasErpRoster && s.inCrm && !s.inErp));
    const baseId = l.crm?.crmId || l.erp?.scheduleId || l.id;
    const sourceWarningId = mismatchStudents.length <= 1
      ? `roster_mismatch:${baseId}:`
      : `roster_mismatch:${baseId}:${st.name}`;
    openNewTicketModal({
      type: 'roster_mismatch',
      group: l.entityName,
      student: st.name,
      lesson: l,
      date: l.date,
      onlyInErp,
      onlyInCrm,
      sourceWarningId
    });
  }

  function openNewTicketModal(prefill = {}) {
    const type = prefill.type && ISSUE_TYPES[prefill.type] ? prefill.type : 'no_lessons';
    const group = prefill.group || '';
    const student = prefill.student || '';
    const targetLesson = prefill.lesson || (group ? lessons.find((x) => x.entityName === group) : null) || null;
    const date = prefill.date || targetLesson?.date || selectedDate;
    if (!prefill.forceNew && (prefill.sourceWarningId || (prefill.type && prefill.group))) {
      const existing = findExistingOpenTicket({
        sourceWarningId: prefill.sourceWarningId || null,
        type,
        group,
        student,
        date
      });
      if (existing) {
        openTicketChat(existing.id);
        return;
      }
    }
    const extra = { onlyInErp: prefill.onlyInErp || null, onlyInCrm: prefill.onlyInCrm || null, lesson: prefill.lesson || null, date };
    if (type === 'roster_mismatch' && !extra.onlyInErp && !extra.onlyInCrm) {
      if (targetLesson) {
        const hasErpRoster = Boolean(targetLesson.erp?.detail?.students?.length > 0);
        extra.onlyInErp = targetLesson.students.filter((s) => !s.inCrm && s.inErp).map((s) => s.name);
        extra.onlyInCrm = hasErpRoster ? targetLesson.students.filter((s) => s.inCrm && !s.inErp).map((s) => s.name) : [];
      }
    }
    activeTicketDraft = {
      type,
      group,
      student,
      date,
      extra,
      textManual: Boolean(prefill.text),
      sourceWarningId: prefill.sourceWarningId || null,
      text: prefill.text || generateTicketText(type, group, student, extra),
      editing: false
    };
    pushModal('new-ticket', '', buildNewTicketHtml());
  }

  function generateTicketText(type, group, student, extra = {}) {
    const meta = ISSUE_TYPES[type] || ISSUE_TYPES.other;
    const dayTag = extra.date && extra.date !== getTodayISO() ? `Урок на ${formatTicketDayLabel(extra.date)}\n` : '';
    const sameName = Boolean(group && student && group.trim().toLowerCase() === student.trim().toLowerCase());
    const header = [group, (!sameName ? student : '')].filter(Boolean).join('\n');
    const headBlock = header ? `${header}\n` : '';
    if (type === 'no_lessons') return `${dayTag}${headBlock}закончились занятия (0 ост.), передайте в продление, пожалуйста`;
    if (type === 'frozen_came') return `${dayTag}${headBlock}пришёл(ла) на занятие, но стоит заморозка. Снимите, пожалуйста`;
    if (type === 'roster_mismatch') {
      const lines = [group || ''].filter(Boolean);
      const onlyErp = extra.onlyInErp || [];
      const onlyCrm = extra.onlyInCrm || [];
      if (onlyErp.length || onlyCrm.length) {
        if (dayTag) lines.unshift(`Урок на ${formatTicketDayLabel(extra.date)}`);
        lines.push('Списки учеников расходятся:');
        if (onlyErp.length) {
          lines.push('', 'Есть в ERP, но нет в CRM:');
          onlyErp.forEach((n) => lines.push(`— ${n}`));
        }
        if (onlyCrm.length) {
          lines.push('', 'Есть в CRM, но нет в ERP:');
          onlyCrm.forEach((n) => lines.push(`— ${n}`));
        }
        return lines.join('\n');
      }
    }
    return `${dayTag}${headBlock}${meta.label}`;
  }

  function buildNewTicketHtml() {
    const d = activeTicketDraft;
    const meta = ISSUE_TYPES[d.type] || ISSUE_TYPES.other;
    const isNonToday = Boolean(d.date && d.date !== getTodayISO());

    const groupNames = [];
    const seenGroups = new Set();
    lessons.forEach((l) => {
      if (l.entityName && !seenGroups.has(l.entityName)) {
        seenGroups.add(l.entityName);
        groupNames.push(l.entityName);
      }
    });
    if (d.group && !seenGroups.has(d.group)) groupNames.unshift(d.group);

    const matchedLesson = d.group ? lessons.find((l) => l.entityName === d.group) : null;
    const studentPool = matchedLesson ? (matchedLesson.students || []) : lessons.flatMap((l) => l.students || []);
    const studentNames = [];
    const seenStudents = new Set();
    studentPool.forEach((s) => {
      if (s?.name && !seenStudents.has(s.name)) {
        seenStudents.add(s.name);
        studentNames.push(s.name);
      }
    });
    if (d.student && !seenStudents.has(d.student)) studentNames.unshift(d.student);
    const isIndivGroupSelected = Boolean(
      matchedLesson && (
        matchedLesson.type === 'individual' ||
        (studentNames.length === 1 && d.group.trim().toLowerCase() === studentNames[0].trim().toLowerCase())
      )
    );

    return `
      <div class="modal-header">
        ${icon('ticket-plus', 'action')}
        <h2 class="modal-title">Новое обращение</h2>
        ${isNonToday ? `<span class="meta-chip" style="margin-left:auto;">${icon('clock')}<span>Урок на ${esc(formatTicketDayLabel(d.date))}</span></span>` : ''}
      </div>
      <div class="new-ticket-fields">
        <select class="reason-select" aria-label="Тип обращения" onchange="changeTicketDraftType(this.value)">
          ${Object.entries(ISSUE_TYPES).map(([k, v]) => `<option value="${k}" ${d.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
        </select>
        ${meta.needsGroup ? `<select class="reason-select" aria-label="Группа или урок" onchange="updateTicketDraftField('group', this.value)">
          <option value="" ${!d.group ? 'selected' : ''}>Выберите группу / урок</option>
          ${groupNames.map((g) => `<option value="${esc(g)}" ${d.group === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
        </select>` : ''}
        ${meta.needsStudent ? `<select class="reason-select" aria-label="Ученик" ${isIndivGroupSelected ? 'disabled' : ''} onchange="updateTicketDraftField('student', this.value)">
          <option value="" ${!d.student ? 'selected' : ''}>Выберите ученика</option>
          ${studentNames.map((s) => `<option value="${esc(s)}" ${d.student === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
        </select>` : ''}
        ${meta.fixedChat ? `<div class="new-ticket-chat-pill">${esc(
          (isZeroLessonText(d.group) || isZeroLessonText(d.text) || isZeroLessonText(matchedLesson?.title) || isZeroLessonText(matchedLesson?.erp?.lessonTitle))
            ? 'Поддержка: новые клиенты + нулевые уроки'
            : 'Поддержка: педагоги и админы'
        )}</div>` : ''}
      </div>
      <div style="position:relative;margin-bottom:20px;">
        <textarea id="ticket-draft-text" class="kv-textarea" aria-label="Текст обращения" style="min-height:110px;padding-right:48px;" ${d.editing ? '' : 'readonly'} oninput="onTicketTextInput(this.value)">${esc(d.text)}</textarea>
        <button id="ticket-edit-btn" class="icon-btn" style="position:absolute;top:10px;right:10px;color:${d.editing ? 'var(--ink-dark)' : 'var(--ink-soft)'};" title="${d.editing ? 'Завершить правку' : 'Редактировать текст'}" aria-label="${d.editing ? 'Завершить правку' : 'Редактировать текст'}" onclick="toggleTicketTextEdit()">${icon(d.editing ? 'check' : 'pencil', 'action')}</button>
      </div>
      <div style="display:flex;justify-content:flex-end;">
        <button id="ticket-submit-btn" class="pill-btn white" onclick="submitNewTicket()">${icon('send')}<span>Отправить</span></button>
      </div>
    `;
  }

  function isB24ReplyToMessage(m, targetId, origText) {
    if (!m || !targetId) return false;
    const tid = String(targetId);
    const params = m.params || {};
    if (String(params.REPLY_ID || params.reply_id || '') === tid) return true;
    if (Array.isArray(params.CONNECTOR_MID) && params.CONNECTOR_MID.map(String).includes(tid)) return true;
    const txt = String(m.text || '');
    if (new RegExp(`#${tid}(?!\\d)`).test(txt) || new RegExp(`MESSAGE_ID=${tid}(?!\\d)`).test(txt)) return true;
    // Match Bitrix24 [QUOTE] block containing the first line of our post
    if (/\[QUOTE\]|\[quote\]/.test(txt) && origText) {
      const firstLine = String(origText).split('\n')[0].trim().slice(0, 32);
      if (firstLine && firstLine.length >= 6 && txt.toLowerCase().includes(firstLine.toLowerCase())) return true;
    }
    return false;
  }

  async function fetchFilteredB24Replies(dialogId, baseMessageId, origText, knownIds) {
    if (!store.settings.b24Webhook || !dialogId || !baseMessageId) return [];
    const res = await callBridge('B24_CALL', {
      webhook: store.settings.b24Webhook,
      method: 'im.dialog.messages.get',
      params: { DIALOG_ID: dialogId, FIRST_ID: baseMessageId, LIMIT: 40 }
    });
    if (!res?.ok || !Array.isArray(res.data?.result?.messages)) return [];
    const usersMap = {};
    (res.data.result.users || []).forEach((u) => {
      usersMap[String(u.id)] = [u.first_name, u.last_name].filter(Boolean).join(' ') || u.name || 'Поддержка';
    });
    return res.data.result.messages
      .filter((m) => Number(m.id) > Number(baseMessageId) && !knownIds.has(String(m.id)) && isB24ReplyToMessage(m, baseMessageId, origText))
      .sort((a, b) => Number(a.id) - Number(b.id))
      .map((m) => {
        const dt = m.date ? new Date(m.date) : new Date();
        return {
          b24Id: String(m.id),
          self: false,
          author: usersMap[String(m.author_id)] || 'Поддержка',
          text: String(m.text || ''),
          time: formatMskDateTime(dt)
        };
      });
  }

  async function syncTicketRepliesFromB24(ticketId) {
    const t = store.tickets.find((x) => x.id === ticketId);
    if (!t || !store.settings.b24Webhook || !t.b24DialogId || !t.b24MessageId) return;
    const knownIds = new Set((t.messages || []).map((m) => String(m.b24Id || '')).filter(Boolean));
    knownIds.add(String(t.b24MessageId));
    const origText = t.messages?.[0]?.text || '';
    const fresh = await fetchFilteredB24Replies(t.b24DialogId, t.b24MessageId, origText, knownIds);
    if (!fresh.length) return;
    t.messages.push(...fresh);
    persistStore();
    refreshTopModal(`chat-${t.id}`, (p) => { p.innerHTML = buildTicketChatHtml(t); });
  }

  async function syncAbsentPostReplies(lessonId, silent = false) {
    const post = store.absentPosts?.[lessonId];
    if (!post || !store.settings.b24Webhook || !post.dialogId || !post.messageId) return;
    const knownIds = new Set((post.messages || []).map((m) => String(m.b24Id || '')).filter(Boolean));
    knownIds.add(String(post.messageId));
    const fresh = await fetchFilteredB24Replies(post.dialogId, post.messageId, post.text || '', knownIds);
    if (!fresh.length) return;
    post.messages = (post.messages || []).concat(fresh);
    if (silent && !modalStack.some((m) => m.id === `absent-post-${lessonId}`)) {
      post.unread = (Number(post.unread) || 0) + fresh.length;
    }
    persistStore();
    refreshTopModal(`absent-post-${lessonId}`, (p) => { p.innerHTML = buildAbsentPostHtml(lessonId); });
    if (modalStack.some((m) => m.id === `lesson-${lessonId}`)) {
      const activeTag = document.activeElement?.tagName;
      if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') rerenderExpandedLesson(lessonId);
    }
  }

  function buildAbsentPostHtml(lessonId) {
    const post = store.absentPosts?.[lessonId];
    const l = lessons.find((x) => x.id === lessonId);
    if (!post) return `<div style="padding:20px 0;opacity:.8;">Пост об отсутствующих не найден.</div>`;
    const msgs = (post.messages || []).map((m) => `
      <div class="chat-msg ${m.self ? 'self' : 'other'}">
        <div class="chat-author">${m.self ? 'Вы' : esc(m.author)}</div>
        <div class="chat-bubble">${esc(m.text)}</div>
        <div class="chat-time">${esc(m.time)}</div>
      </div>
    `).join('');
    const b24ChatUrl = post.dialogId
      ? `https://b24-giokjj.bitrix24.ru/online/?IM_DIALOG=${encodeURIComponent(post.dialogId)}${post.messageId ? `&IM_MESSAGE=${encodeURIComponent(post.messageId)}` : ''}`
      : 'https://b24-giokjj.bitrix24.ru/online/';
    return `
      <div class="modal-header">
        ${icon('chat', 'action')}
        <h2 class="modal-title">Отсутствующие${l ? ` — ${esc(l.entityName)}` : ''}</h2>
        <button class="pill-btn ghost" type="button" style="margin-left:auto;" onclick="openExternal('${esc(b24ChatUrl)}', 'tab')">${icon('external')}<span>Открыть в Б24</span></button>
      </div>
      <div class="chat-thread">${msgs}</div>
      <div class="chat-reply-row">
        <input id="absent-reply-input" class="kv-input pill" aria-label="Ответ в переписке" placeholder="Ответ..." onkeydown="if(event.key==='Enter')sendAbsentPostReply('${esc(lessonId)}')">
        <button class="send-circle" type="button" onclick="sendAbsentPostReply('${esc(lessonId)}')" aria-label="Отправить ответ">${icon('send', 'action')}</button>
      </div>
    `;
  }

  function openAbsentPostModal(lessonId) {
    const post = store.absentPosts?.[lessonId];
    if (!post) {
      showToast('История ответов для этого поста не сохранена');
      return;
    }
    post.unread = 0;
    persistStore();
    if (modalStack.some((m) => m.id === `lesson-${lessonId}`)) {
      const activeTag = document.activeElement?.tagName;
      if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') rerenderExpandedLesson(lessonId);
    }
    pushModal(`absent-post-${lessonId}`, '', buildAbsentPostHtml(lessonId));
    syncAbsentPostReplies(lessonId, false);
  }

  function openTicketChat(ticketId) {
    const t = store.tickets.find((x) => x.id === ticketId);
    if (!t) return;
    t.unread = 0;
    persistStore();
    renderHeaderState();
    pushModal(`chat-${t.id}`, '', buildTicketChatHtml(t));
    syncTicketRepliesFromB24(ticketId);
  }

  function buildTicketChatHtml(t) {
    const msgs = (t.messages || []).map((m) => `
      <div class="chat-msg ${m.self ? 'self' : 'other'}">
        <div class="chat-author">${m.self ? 'Вы' : esc(m.author)}</div>
        <div class="chat-bubble">${esc(m.text)}</div>
        <div class="chat-time">${esc(m.time)}</div>
      </div>
    `).join('');
    const dateLabel = t.date ? `${formatRelativeDay(t.date)}${getDayDiffFromToday(t.date) >= 0 && getDayDiffFromToday(t.date) <= 2 ? ` (${formatDayMonth(t.date)})` : ''}` : '';

    const b24ChatUrl = t.b24DialogId
      ? `https://b24-giokjj.bitrix24.ru/online/?IM_DIALOG=${encodeURIComponent(t.b24DialogId)}${t.b24MessageId ? `&IM_MESSAGE=${encodeURIComponent(t.b24MessageId)}` : ''}`
      : 'https://b24-giokjj.bitrix24.ru/online/';

    return `
      <div class="modal-header">
        ${icon('ticket', 'action')}
        <h2 class="modal-title">Обращение</h2>
        <button class="pill-btn ghost" type="button" style="margin-left:auto;" onclick="openExternal('${esc(b24ChatUrl)}', 'tab')">${icon('external')}<span>Открыть в Б24</span></button>
      </div>
      <div class="ticket-card ${t.level === 'urgent' ? 'urgent' : 'normal'}" style="cursor:default;flex-wrap:wrap;gap:8px;">
        <span class="ticket-text">${icon(t.level === 'urgent' ? 'hex-alert' : 'tri-alert')}<span>${esc(t.title)}</span></span>
        ${dateLabel ? `<span class="meta-chip" style="margin-left:auto;flex-shrink:0;">Урок: ${esc(dateLabel)}</span>` : ''}
      </div>
      <div class="chat-thread">${msgs}</div>
      <div class="chat-reply-row">
        <input id="chat-reply-input" class="kv-input pill" aria-label="Ответ в обращении" placeholder="Ответ..." onkeydown="if(event.key==='Enter')sendTicketReply('${esc(t.id)}')">
        <button class="send-circle" onclick="sendTicketReply('${esc(t.id)}')" aria-label="Отправить ответ">${icon('send', 'action')}</button>
      </div>
      <button class="pill-btn ghost" onclick="deleteTicket('${esc(t.id)}')">${icon('trash')}<span>Удалить обращение</span></button>
    `;
  }

  // -------------------------------------------------------------------------
  // Modals: Settings & External Links
  // -------------------------------------------------------------------------
  function openSettingsModal() {
    const s = store.settings;
    pushModal('settings', '', `
      <div class="modal-header">
        ${icon('settings', 'action')}
        <h2 class="modal-title">Настройки</h2>
        <span id="settings-save-ind" class="modal-subtitle-note" role="status" aria-live="polite">Сохранено</span>
      </div>
      <div class="settings-group">
        <div>
          <label class="field-label" for="set-talk-url">Ссылка на вашу конференцию в Контур.Толк</label>
          <input id="set-talk-url" class="kv-input pill" value="${esc(s.talkUrl)}" placeholder="https://kvantastica.ktalk.ru/..." oninput="updateSetting('talkUrl', this.value)">
        </div>
        <div>
          <label class="field-label" for="set-b24-hook">Хук для отправки сообщений в Битрикс24 <button class="help-circle" type="button" aria-label="Где взять вебхук Битрикс24" title="Где взять вебхук Битрикс24" style="width:20px;height:20px;font-size:12px;" onclick="openB24HelpModal()">?</button></label>
          <input id="set-b24-hook" class="kv-input pill" value="${esc(s.b24Webhook)}" placeholder="https://b24-giokjj.bitrix24.ru/rest/..." oninput="updateSetting('b24Webhook', this.value)">
        </div>
        <div class="setting-inline">
          <label for="set-open-pres">Открывать презентацию</label>
          <select id="set-open-pres" class="reason-select" onchange="updateSetting('openPresIn', this.value)">
            <option value="window" ${s.openPresIn === 'window' ? 'selected' : ''}>в новом окне</option>
            <option value="tab" ${s.openPresIn === 'tab' ? 'selected' : ''}>в новой вкладке</option>
          </select>
        </div>
        <div class="setting-inline">
          <label for="set-open-mats">Открывать материалы</label>
          <select id="set-open-mats" class="reason-select" onchange="updateSetting('openMaterialsIn', this.value)">
            <option value="tab" ${s.openMaterialsIn === 'tab' ? 'selected' : ''}>в новой вкладке</option>
            <option value="window" ${s.openMaterialsIn === 'window' ? 'selected' : ''}>в новом окне</option>
          </select>
        </div>
        <label class="setting-check">
          <input type="checkbox" class="kv-check" ${s.autoCloseTalk ? 'checked' : ''} onchange="updateSetting('autoCloseTalk', this.checked)">
          <span>Автоматически закрывать ссылки Контур.Толк в браузере после открытия приложения</span>
        </label>
        <div class="setting-inline">
          <label for="set-open-links">Открывать сохранённые ссылки</label>
          <select id="set-open-links" class="reason-select" onchange="updateSetting('openLinksIn', this.value)">
            <option value="tab" ${s.openLinksIn === 'tab' ? 'selected' : ''}>в новой вкладке</option>
            <option value="window" ${s.openLinksIn === 'window' ? 'selected' : ''}>в новом окне</option>
          </select>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;padding-top:4px;">
          <button class="pill-btn ghost" onclick="exportSettings()">Экспорт JSON</button>
          <button class="pill-btn ghost" onclick="importSettings()">Импорт JSON</button>
        </div>
      </div>
    `);
  }

  function openLinksModal() {
    pushModal('links', 'narrow', buildLinksHtml());
  }

  function buildLinksHtml() {
    const all = [...BUILTIN_LINKS, ...(store.customLinks || [])];
    const mode = store.settings.openLinksIn === 'window' ? 'window' : 'tab';
    const items = all.map((lnk) => `
      <div class="link-card" role="button" tabindex="0" data-open-external="${esc(lnk.url)}" data-open-mode="${mode}">
        <div class="link-card-main">
          <div class="link-card-title">${lnk.icon ? icon(lnk.icon) : ''}<span>${esc(lnk.title)}</span></div>
          <div class="link-card-url">${esc(lnk.url)}</div>
        </div>
        ${lnk.builtin ? '' : `<button class="icon-btn" type="button" title="Редактировать" aria-label="Редактировать" data-edit-link="${esc(lnk.id)}">${icon('pencil', 'action')}</button>`}
      </div>
    `).join('');
    return `
      <div class="modal-header">
        ${icon('tab-add', 'action')}
        <h2 class="modal-title">Открыть...</h2>
      </div>
      <div class="links-list">${items}</div>
      <button class="pill-btn white" onclick="openEditLinkModal(null)">${icon('link-plus')}<span>Добавить ссылку</span></button>
    `;
  }

  function openEditLinkModal(linkId) {
    const existing = linkId ? store.customLinks.find((x) => x.id === linkId) : null;
    const draftId = existing ? existing.id : `lnk-${Date.now()}`;
    const titleVal = existing ? existing.title : '';
    const urlVal = existing ? existing.url : '';
    pushModal('edit-link', 'narrow', `
      <div class="modal-header">
        ${icon('pencil', 'action')}
        <h2 class="modal-title">${existing ? 'Редактирование ссылки' : 'Новая ссылка'}</h2>
        <span id="link-save-ind" class="modal-subtitle-note" role="status" aria-live="polite">Сохранено</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:20px;">
        <input class="kv-input pill" aria-label="Название ссылки" value="${esc(titleVal)}" placeholder="Название" oninput="updateCustomLink('${esc(draftId)}','title',this.value)">
        <input class="kv-input pill" aria-label="URL ссылки" value="${esc(urlVal)}" placeholder="Ссылка" oninput="updateCustomLink('${esc(draftId)}','url',this.value)">
      </div>
      ${existing ? `<button class="pill-btn white" onclick="deleteCustomLink('${esc(draftId)}')">${icon('trash')}<span>Удалить</span></button>` : ''}
    `);
  }

  // -------------------------------------------------------------------------
  // Actions & Bridge Messaging
  // -------------------------------------------------------------------------
  function callBridge(type, payload, timeoutMs = 20000) {
    return new Promise((resolve) => {
      if (!bridgeConnected) { resolve({ ok: false, error: 'Скрипт не подключён' }); return; }
      const id = ++reqSeq;
      const timer = setTimeout(() => {
        if (pendingCallbacks.has(id)) {
          pendingCallbacks.delete(id);
          resolve({ ok: false, unreachable: true, error: 'Не удалось получить данные — сервисы не ответили вовремя.' });
        }
      }, timeoutMs);
      pendingCallbacks.set(id, (res) => {
        clearTimeout(timer);
        resolve(res);
      });
      window.postMessage({ source: 'KVANT_UI', type, requestId: id, payload }, window.location.origin);
    });
  }

  function fetchToday() {
    if (!bridgeConnected || compareSemver(installedVersion || '0.0.0', REQUIRED_SCRIPT_VERSION) < 0) {
      isLoading = false;
      renderAll();
      return;
    }
    const mySeq = ++fetchSeq;
    const reqDate = selectedDate;
    erpLivePollPausedForAuth = false;
    isLoading = true;
    lastLoadError = null;
    renderLessons();
    callBridge('FETCH_TODAY', { date: reqDate, horizonDays: 1, talkUrl: store.settings.talkUrl }, 45000).then((res) => {
      if (mySeq !== fetchSeq || reqDate !== selectedDate) return;
      lastVisibleFetchAt = Date.now();
      isLoading = false;
      if (!res || res.ok === false) {
        lastLoadError = res?.error || 'Не удалось загрузить расписание';
        showToast(lastLoadError);
        renderAll();
        return;
      }
      lastPayload = res;
      if (res.scriptVersion) installedVersion = res.scriptVersion;
      buildLessonsAndWarnings(res);
      renderAll();
      // Refresh any open lesson modal against newly fetched data
      modalStack.forEach((m) => {
        if (m.id.startsWith('lesson-')) rerenderExpandedLesson(m.id.slice('lesson-'.length));
      });
      checkAutoStartErp();
      prefetchClosedCrmTopics(reqDate, mySeq);
    }).catch(() => {
      if (mySeq !== fetchSeq || reqDate !== selectedDate) return;
      isLoading = false;
      lastLoadError = 'Не удалось загрузить расписание';
      renderAll();
    });
  }

  function prefetchClosedCrmTopics(reqDate, mySeq) {
    const targets = lessons.filter((l) => l.crm && (l.status === '2' || l.status === '3') && !l.crm.topic);
    if (!targets.length) return;
    let idx = 0;
    let anyChanged = false;
    const worker = async () => {
      while (idx < targets.length) {
        if (mySeq !== fetchSeq || reqDate !== selectedDate) return;
        const l = targets[idx++];
        const live = await callBridge('FETCH_LESSON_LIVE', {
          crmId: l.crm.crmId,
          status: l.status,
          scheduleId: null
        }, 12000);
        if (mySeq !== fetchSeq || reqDate !== selectedDate || !live?.ok || !live.crm) continue;
        const rawCrm = (lastPayload?.crm?.data?.collection || []).find((c) => String(c.id) === l.crm.crmId);
        if (live.crm.topic && isCustomCrmTopic(live.crm.topic, l.erp)) {
          l.crm.topic = live.crm.topic.trim();
          l.title = l.crm.topic;
          if (rawCrm) rawCrm.topic = l.crm.topic;
          anyChanged = true;
        }
        if (live.crm.videoUrl && !l.crm.videoUrl) {
          l.crm.videoUrl = live.crm.videoUrl;
          if (rawCrm) rawCrm.videoUrl = live.crm.videoUrl;
          anyChanged = true;
        }
      }
    };
    const poolSize = Math.min(3, targets.length);
    Promise.all(Array.from({ length: poolSize }, worker)).then(() => {
      if (mySeq !== fetchSeq || reqDate !== selectedDate) return;
      if (anyChanged) renderLessons();
    }).catch(() => {});
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.source !== window) return;
    if (!event.data || event.data.source !== 'KVANT_BRIDGE') return;
    const msg = event.data;

    if (msg.type === 'BRIDGE_READY') {
      const incomingVer = msg.version || msg.payload?.version || '0.0.0';
      if (!installedVersion || compareSemver(incomingVer, installedVersion) > 0) {
        installedVersion = incomingVer;
      }
      if (msg.payload?.store && !bridgeConnected) {
        store = mergeDeep(defaultStore(), msg.payload.store);
        if (pruneStaleCache(false)) persistStore();
      }
      if (!bridgeConnected) {
        bridgeConnected = true;
        fetchToday();
      } else {
        renderSystemNotices();
      }
    } else if (msg.requestId && pendingCallbacks.has(msg.requestId)) {
      const cb = pendingCallbacks.get(msg.requestId);
      pendingCallbacks.delete(msg.requestId);
      cb(msg.payload);
    }
  });

  // Expose handlers to inline markup
  Object.assign(window, {
    openDatePicker: () => {
      const p = document.getElementById('date-picker');
      if (p.showPicker) p.showPicker(); else p.click();
    },
    onDateChange: (v) => {
      if (!v) return;
      flushPersistStore();
      modalStack.slice().forEach((m) => {
        if (m.id.startsWith('kk-') || m.id.startsWith('lesson-') || m.id.startsWith('note-') || m.id.startsWith('absent-post-') || m.id === 'new-ticket') {
          closeModalById(m.id);
        }
      });
      activeTicketDraft = null;
      kkModalState = null;
      selectedDate = v;
      fetchToday();
    },
    openHelpModal, openTicketsModal, openAttentionModal, openNewTicketModal, openRosterTicketForStudent,
    fetchToday,
    openNewTicketFromWarning, openTicketChat, openAbsentPostModal, openSettingsModal, openLinksModal,
    openEditLinkModal, openLessonModal, openKkModal, openStudentNoteModal, openExternal,
    openLessonMaterials: (id) => {
      const l = lessons.find((x) => x.id === id);
      if (l?.erp?.url) openExternal(l.erp.url, store.settings.openMaterialsIn);
    },
    openLessonPresentation: (id) => {
      const l = lessons.find((x) => x.id === id);
      if (l?.erp?.detail?.presentationUrl) openExternal(l.erp.detail.presentationUrl, store.settings.openPresIn);
    },
    startTalkRecording: async (id) => {
      const l = lessons.find((x) => x.id === id);
      if (!store.settings.talkUrl) { openSettingsModal(); return; }
      const erpGroup = l?.erp?.groupTitle || l?.entityName || '';
      const erpLesson = l?.erp ? cleanErpTitle(l.erp) : (l?.title || '');
      const recordName = `${erpGroup} ${erpLesson}`.replace(/\s+/g, ' ').trim();
      if (recordName) {
        try { await navigator.clipboard.writeText(recordName); } catch (e) {}
        showToast('Название записи скопировано — вставьте в Контур.Толк (Ctrl+V)');
      }
      openExternal(store.settings.talkUrl, 'tab');
    },
    quickAdjustKk: (lessonId, cid, delta) => {
      const l = lessons.find((x) => x.id === lessonId);
      const st = l?.students.find((s) => s.cid === cid);
      if (!l || !st) return;
      const sd = getStudentDraft(l, st);
      sd.kkForm.counters.otherTask = Math.max(0, Number(sd.kkForm.counters.otherTask || 0) + delta);
      persistStore();
      rerenderExpandedLesson(lessonId);
    },
    toggleKkField: (lessonId, cid, key) => {
      const l = lessons.find((x) => x.id === lessonId);
      const st = l?.students.find((s) => s.cid === cid);
      if (!l || !st || !kkModalState || kkModalState.lessonId !== lessonId || kkModalState.cid !== cid) return;
      kkModalState.form[key] = !kkModalState.form[key];
      refreshTopModal(`kk-${cid}`, (p) => { p.innerHTML = buildKkHtml(l, st); });
    },
    stepKkCounter: (lessonId, cid, key, delta) => {
      const l = lessons.find((x) => x.id === lessonId);
      const st = l?.students.find((s) => s.cid === cid);
      if (!l || !st || !kkModalState || kkModalState.lessonId !== lessonId || kkModalState.cid !== cid) return;
      const existing = key === 'otherTask' ? Number(kkModalState.constOther || 0) : Number(kkModalState.constCoins?.[key] || 0);
      const cur = Number(kkModalState.form[key] || 0);
      const minDelta = existing > 0 ? -existing : 0;
      kkModalState.form[key] = Math.max(minDelta, cur + delta);
      refreshTopModal(`kk-${cid}`, (p) => { p.innerHTML = buildKkHtml(l, st); });
    },
    setKkHomework: (lessonId, cid, v) => {
      const l = lessons.find((x) => x.id === lessonId);
      const st = l?.students.find((s) => s.cid === cid);
      if (!l || !st) return;
      const sd = getStudentDraft(l, st);
      sd.kkForm.homeWork = sd.kkForm.homeWork === v ? 0 : v;
      persistStore();
      refreshTopModal(`kk-${cid}`, (p) => { p.innerHTML = buildKkHtml(l, st); });
      rerenderExpandedLesson(lessonId);
    },
    toggleKkMore: (lessonId, cid) => {
      const l = lessons.find((x) => x.id === lessonId);
      const st = l?.students.find((s) => s.cid === cid);
      if (!l || !st) return;
      kkShowMore = !kkShowMore;
      refreshTopModal(`kk-${cid}`, (p) => { p.innerHTML = buildKkHtml(l, st); });
    },
    saveKkToErp: async (lessonId, cid) => {
      if (!kkModalState || kkModalState.lessonId !== lessonId || kkModalState.cid !== cid) return;
      if (!hasKkPayloadChanges(kkModalState)) return;
      const snapshot = { ...kkModalState, form: { ...kkModalState.form }, constCoins: { ...kkModalState.constCoins }, constOther: Number(kkModalState.constOther || 0) };
      kkModalState = null;
      closeModalById(`kk-${cid}`);
      await saveKkSnapshotToErp(snapshot);
    },
    retryLoadKkHistory: (lessonId, cid) => {
      loadKkModalState(lessonId, cid);
    },
    startErpManualAction: async (lessonId) => {
      const l = lessons.find((x) => x.id === lessonId);
      if (!l?.erp || pendingActions.has(`erpstart-${lessonId}`)) return;
      pendingActions.add(`erpstart-${lessonId}`);
      try {
        const res = await callBridge('ERP_START', { scheduleId: l.erp.scheduleId });
        if (!res?.ok) { showToast(`Не удалось начать в ERP: ${res?.error || 'ошибка'}`); return; }
        autoStartAttempted.add(l.erp.scheduleId);
        l.erp.startAt = new Date().toISOString();
        const rawErp = (lastPayload?.erpStudy?.data?.data || []).find((e) => String(e.scheduleId || e.id) === l.erp.scheduleId);
        if (rawErp) rawErp.start_at = l.erp.startAt;
        showToast('Урок начат в ERP');
        rerenderExpandedLesson(lessonId);
        fetchToday();
      } finally {
        pendingActions.delete(`erpstart-${lessonId}`);
      }
    },
    saveConductedCrmAction: async (lessonId) => {
      const l = lessons.find((x) => x.id === lessonId);
      if (!l?.crm || pendingActions.has(`savecrm-${lessonId}`)) return;
      pendingActions.add(`savecrm-${lessonId}`);
      try {
        const draft = getDraft(lessonId);
        const studentsMap = {};
        l.students.filter((st) => st.inCrm).forEach((st) => {
          const sd = getStudentDraft(l, st);
          studentsMap[st.cid] = { present: sd.present, reasonId: sd.reasonId, studentNote: sd.studentNote };
        });
        const topicToSend = draft.topicOverride || (l.title !== 'Неизвестно' ? l.title : '');
        const videoToSend = (draft.videoUrl ?? l.crm?.videoUrl ?? '').trim();
        const res = await callBridge('CRM_CONDUCT', {
          lessonId: l.crm.crmId,
          data: { note: draft.note, topic: topicToSend, videoUrl: videoToSend, students: studentsMap }
        });
        if (!res?.ok) { showToast(`Не удалось сохранить в CRM: ${res?.error || 'ошибка'}`); return; }
        showToast('Изменения сохранены в CRM');
        fetchToday();
      } finally {
        pendingActions.delete(`savecrm-${lessonId}`);
      }
    },
    deleteErpCoin: (lessonId, cid, coinId) => {
      const l = lessons.find((x) => x.id === lessonId);
      const st = l?.students.find((s) => s.cid === cid);
      if (!l || !st || !st.erpUserId) return;
      openConfirmModal({
        title: 'Удалить начисление?',
        text: 'Удалить эту запись кодкоинов у ученика в ERP?',
        confirmLabel: 'Удалить',
        cancelLabel: 'Отмена',
        onConfirm: async () => {
          const res = await callBridge('ERP_DELETE_COIN', { coinId, userId: st.erpUserId });
          if (!res?.ok) { showToast(`Не удалось удалить: ${res?.error || 'ошибка'}`); return; }
          showToast('Начисление удалено');
          const cacheKey = `${st.erpUserId}:${st.erpJournalId}`;
          if (Array.isArray(kkHistoryCache[cacheKey])) {
            kkHistoryCache[cacheKey] = kkHistoryCache[cacheKey].filter((c) => String(c.id) !== String(coinId));
          }
          refreshTopModal(`kk-${cid}`, (p) => { p.innerHTML = buildKkHtml(l, st); });
          fetchToday();
        }
      });
    },
    editLessonTopicAction: (lessonId) => {
      const l = lessons.find((x) => x.id === lessonId);
      if (!l) return;
      const draft = getDraft(lessonId);
      openConfirmModal({
        title: 'Изменить тему урока?',
        text: 'Меняйте тему вручную только если в ERP сбился счётчик или указан неверный урок. Именно эта тема отправится в CRM.',
        confirmLabel: 'Изменить',
        cancelLabel: 'Отмена',
        onConfirm: () => {
          openPromptModal({
            title: 'Новая тема урока',
            label: 'Тема для CRM (оставьте пустым, чтобы вернуть тему из ERP)',
            placeholder: l.title,
            defaultValue: draft.topicOverride || l.title,
            confirmLabel: 'Сохранить тему',
            onConfirm: (val) => {
              const newTopic = val.trim();
              draft.topicOverride = newTopic && newTopic !== l.title ? newTopic : '';
              draft.updatedAt = Date.now();
              persistStore();
              rerenderExpandedLesson(lessonId);
              if (draft.topicOverride) {
                showToast('Тема урока изменена для CRM');
                const dayPrefix = l.date && l.date !== getTodayISO() ? `Урок на ${formatTicketDayLabel(l.date)}\n` : '';
                const dayWord = l.date && l.date !== getTodayISO() ? 'урок' : 'сегодняшний урок';
                const reqText = `${dayPrefix}${l.entityName}\nпоправьте в ERP, чтобы ${dayWord} был «${draft.topicOverride}», пожалуйста`;
                openConfirmModal({
                  title: 'Создать обращение в ERP?',
                  text: `Предложить админам/методистам исправить тему урока в ERP на «${draft.topicOverride}»?`,
                  confirmLabel: 'Создать обращение',
                  cancelLabel: 'Не нужно',
                  onConfirm: () => openNewTicketModal({
                    type: 'wrong_lesson',
                    group: l.entityName,
                    lesson: l,
                    date: l.date,
                    text: reqText
                  })
                });
              } else {
                showToast('Возвращена тема из ERP');
              }
            }
          });
        }
      });
    },
    updateLessonVideoUrl: (lessonId, val) => {
      touchDraft(lessonId).videoUrl = val;
      schedulePersistStore(document.getElementById('lesson-save-ind'));
    },
    onTalkRecSelectOpen: (lessonId) => {
      if (lastPayload?.talkAuthOk === false || recPickerState.authRequired) return;
      if (recPickerState.lessonId === lessonId && recPickerState.open) return;
      recPickerState.lessonId = lessonId;
      recPickerState.manual = false;
      recPickerState.open = true;
      recPickerState.openedAt = Date.now();
      loadRecPickerList(lessonId, false);
    },
    onTalkRecSelectBlur: (lessonId) => {
      setTimeout(() => {
        const activeEl = document.activeElement;
        if (activeEl && activeEl.id === 'rec-picker-select') return;
        if (recPickerState.lessonId === lessonId && recPickerState.open) {
          recPickerState.open = false;
          recPickerState.seq++;
          stopRecPickerPoll();
        }
      }, 250);
    },
    onTalkRecSelectChange: (lessonId, val) => {
      if (val === '__manual__') {
        window.switchTalkRecToManual(lessonId);
        return;
      }
      if (!val || val === '__empty__') {
        stopRecPickerPoll();
        recPickerState.open = false;
        touchDraft(lessonId).videoUrl = '';
        persistStore(document.getElementById('lesson-save-ind'));
        updateRecPickerDom(lessonId, true);
        return;
      }
      if (val.startsWith('rec:')) {
        window.selectTalkRecording(lessonId, val.slice(4));
      }
    },
    backToTalkRecPicker: (lessonId) => {
      stopRecPickerPoll();
      recPickerState.lessonId = lessonId;
      recPickerState.manual = false;
      recPickerState.open = false;
      rerenderExpandedLesson(lessonId);
      setTimeout(() => document.getElementById('rec-picker-select')?.focus(), 20);
    },
    clearTalkRecording: (lessonId) => {
      stopRecPickerPoll();
      recPickerState.open = false;
      recPickerState.manual = false;
      touchDraft(lessonId).videoUrl = '';
      persistStore(document.getElementById('lesson-save-ind'));
      rerenderExpandedLesson(lessonId);
      showToast('Ссылка на запись сброшена');
    },
    toggleTalkRecPicker: (lessonId) => {
      if (recPickerState.lessonId === lessonId && recPickerState.open) {
        recPickerState.open = false;
        recPickerState.seq++;
        stopRecPickerPoll();
        rerenderExpandedLesson(lessonId);
        return;
      }
      recPickerState.lessonId = lessonId;
      recPickerState.manual = false;
      recPickerState.open = true;
      recPickerState.openedAt = Date.now();
      recPickerState.loading = true;
      recPickerState.error = null;
      rerenderExpandedLesson(lessonId);
      loadRecPickerList(lessonId, false);
    },
    switchTalkRecToManual: (lessonId) => {
      stopRecPickerPoll();
      recPickerState.seq++;
      recPickerState.lessonId = lessonId;
      recPickerState.open = false;
      recPickerState.manual = true;
      rerenderExpandedLesson(lessonId);
      setTimeout(() => document.getElementById('lesson-rec-input')?.focus(), 20);
    },
    selectTalkRecording: async (lessonId, recId) => {
      const rec = recPickerState.items.find((r) => r.id === recId);
      if (!rec) { showToast('Список записей обновился — выберите запись ещё раз'); updateRecPickerDom(lessonId, true); return; }
      if (isTalkRecStillRecording(rec.status)) {
        // Reset <select> immediately back to "Выбрать…" / previously saved recording
        updateRecPickerDom(lessonId, true);
        openInfoModal(
          'Запись ещё идёт',
          'Эта запись сейчас идёт в Контур.Толке — сначала остановите её там.\n\nЕсли вы уже остановили запись, подождите несколько секунд и попробуйте выбрать её ещё раз.'
        );
        return;
      }
      if (pendingActions.has(`rec-sel-${lessonId}`)) return;
      pendingActions.add(`rec-sel-${lessonId}`);
      try {
        stopRecPickerPoll();
        recPickerState.seq++;
        recPickerState.open = false;
        recPickerState.manual = false;
        recPickerState.labels[rec.url] = rec.title;
        touchDraft(lessonId).videoUrl = rec.url;
        persistStore(document.getElementById('lesson-save-ind'));
        rerenderExpandedLesson(lessonId);
        const res = await callBridge('ENABLE_TALK_REC_ACCESS', { talkUrl: store.settings.talkUrl, recId: rec.id }, 15000);
        if (res?.ok && res.accessUpdated) {
          showToast('Доступ к записи открыт для всех по ссылке');
        } else if (res?.authRequired) {
          recPickerState.authRequired = true;
          if (lastPayload && lastPayload.talkAuthOk !== false) {
            lastPayload.talkAuthOk = false;
            renderSystemNotices();
          }
          showToast('Ссылка вставлена, но для открытия доступа выполните вход в Контур.Толк');
        } else if (!res?.ok) {
          showToast(res?.error ? `Ссылка вставлена, но: ${res.error}` : 'Проверьте доступ к записи в Контур.Толке вручную');
        }
      } finally {
        pendingActions.delete(`rec-sel-${lessonId}`);
      }
    },
    grabLatestTalkRecording: async (lessonId) => {
      if (!store.settings.talkUrl) {
        showToast('Сначала укажите ссылку на Контур.Толк в настройках');
        openSettingsModal();
        return;
      }
      if (pendingActions.has(`grab-rec-${lessonId}`)) return;
      pendingActions.add(`grab-rec-${lessonId}`);
      try {
        showToast('Получаем последнюю запись из Толка…');
        const res = await callBridge('GRAB_TALK_REC', { talkUrl: store.settings.talkUrl }, 36000);
        if (!res?.ok || !res.url) {
          showToast(res?.error || 'Запись ещё обрабатывается или не найдена — вставьте ссылку вручную');
          return;
        }
        touchDraft(lessonId).videoUrl = res.url;
        persistStore(document.getElementById('lesson-save-ind'));
        const inp = document.getElementById('lesson-rec-input');
        if (inp) inp.value = res.url;
        showToast(res.accessUpdated ? 'Ссылка получена, доступ открыт для всех по ссылке' : 'Ссылка на запись получена и вставлена');
      } finally {
        pendingActions.delete(`grab-rec-${lessonId}`);
      }
    },
    toggleStudentPresent: (lessonId, cid, checked) => {
      const l = lessons.find((x) => x.id === lessonId);
      const st = l?.students.find((s) => s.cid === cid);
      if (!l || !st) return;
      if (checked && st.paused) {
        // Never silently mark a frozen student present — CRM will reject it
        getStudentDraft(l, st).present = false;
        persistStore();
        rerenderExpandedLesson(lessonId);
        openConfirmModal({
          title: 'Ученик на заморозке',
          text: 'У ученика стоит заморозка — в CRM его нельзя провести. Создать обращение админам?',
          confirmLabel: 'Создать обращение',
          cancelLabel: 'Не нужно',
          onConfirm: () => openNewTicketModal({ type: 'frozen_came', group: l.entityName, student: st.name })
        });
        return;
      }
      touchDraft(lessonId);
      const sd = getStudentDraft(l, st);
      sd.present = checked;
      sd.presentTouched = true;
      persistStore();
      rerenderExpandedLesson(lessonId);
    },
    updateStudentReason: (lessonId, cid, val) => {
      const l = lessons.find((x) => x.id === lessonId);
      const st = l?.students.find((s) => s.cid === cid);
      if (!l || !st) return;
      touchDraft(lessonId);
      getStudentDraft(l, st).reasonId = val;
      persistStore();
      rerenderExpandedLesson(lessonId);
    },
    updateStudentNote: (lessonId, cid, val) => {
      const l = lessons.find((x) => x.id === lessonId);
      const st = l?.students.find((s) => s.cid === cid);
      if (!l || !st) return;
      touchDraft(lessonId);
      getStudentDraft(l, st).studentNote = val;
      schedulePersistStore(document.getElementById('note-save-ind'));
      // Update only the filled indicator dot without thrashing the expanded modal DOM
      const btn = document.querySelector(`.note-btn[data-open-note-cid="${CSS.escape(cid)}"]`);
      if (btn) btn.classList.toggle('filled', Boolean(val.trim()));
    },
    updateLessonNote: (lessonId, val) => {
      touchDraft(lessonId).note = val;
      schedulePersistStore(document.getElementById('lesson-save-ind'));
    },
    sendAbsentList: async (lessonId) => {
      const l = lessons.find((x) => x.id === lessonId);
      if (!l || pendingActions.has(`absent-${lessonId}`) || pendingActions.has(`absent-open-${lessonId}`)) return;
      pendingActions.add(`absent-open-${lessonId}`);
      try {
      const crmStudents = l.students.filter((st) => st.inCrm);
      const activeCrm = crmStudents.filter((st) => !st.paused);
      const absentStudents = activeCrm.filter((st) => !getStudentDraft(l, st).present);
      if (absentStudents.length === 0) {
        showToast('Нет отсутствующих учеников');
        return;
      }
      const absent = absentStudents.map((st) => st.name);
      const frozen = crmStudents.filter((st) => st.paused).map((st) => st.name);
      const nobodyCame = activeCrm.length > 0 && absent.length === activeCrm.length;
      const isIndiv = l.type === 'individual' || activeCrm.length === 1;
      const isZero = isZeroLessonText(l.title) || isZeroLessonText(l.erp?.lessonTitle) || isZeroLessonText(l.entityName) || isZeroLessonText(l.crm?.title) || isZeroLessonText(l.crm?.topic);
      const nowMin = getMskMinutes();
      if (!isZero && l.date === getTodayISO() && nowMin < l.startMin + 5) {
        const readyMin = l.startMin + 5;
        const readyStr = `${String(Math.floor(readyMin / 60) % 24).padStart(2, '0')}:${String(readyMin % 60).padStart(2, '0')}`;
        showToast(`Отправлять в «Поиск учеников» можно с ${readyStr} (спустя 5 минут от начала урока)`);
        return;
      }
      const dialogId = isZero ? B24_CHAT_ZERO : B24_CHAT_SEARCH;
      const chatName = isZero ? 'Поддержка: новые клиенты + нулевые уроки' : 'Поиск учеников(преподаватели)';

      let text = '';
      const missingDobNames = [];
      if (isZero) {
        const lines = [`${l.entityName} (${l.startTime})`];
        if (nobodyCame) {
          lines.push(isIndiv ? 'Не подключается на индив, поищите, пожалуйста' : 'Никто не подключается, поищите, пожалуйста');
        } else {
          lines.push('Отсутствуют:', ...(absent.length ? absent.map((n) => `— ${n}`) : ['— все на месте']));
        }
        if (frozen.length) {
          lines.push('', 'На заморозке:', ...frozen.map((n) => `— ${n}`));
        }
        text = lines.join('\n');
      } else {
        // Plain-text FIO list for AI parsing in «Поиск учеников(преподаватели)»
        // Fetch DOB from AlfaCRM for students without a patronymic (< 3 words)
        const needDob = absentStudents.filter((st) => String(st.name || '').trim().split(/\s+/).filter(Boolean).length < 3);
        const dobMap = new Map();
        if (needDob.length && bridgeConnected) {
          await Promise.all(needDob.map(async (st) => {
            try {
              const res = await callBridge('CRM_GET_CUSTOMER_DOB', { customerId: st.cid }, 4500);
              if (res?.ok && res.dob) dobMap.set(st.cid, res.dob);
              else missingDobNames.push(st.name);
            } catch (e) {
              missingDobNames.push(st.name);
            }
          }));
        } else if (needDob.length) {
          needDob.forEach((st) => missingDobNames.push(st.name));
        }
        const aiLines = absentStudents.map((st) => {
          const hasNoPatronymic = String(st.name || '').trim().split(/\s+/).filter(Boolean).length < 3;
          const dob = dobMap.get(st.cid);
          if (dob) return `${st.name} (д.р. ${dob})`;
          if (hasNoPatronymic) return `${st.name} (к д.р. нет доступа)`;
          return st.name;
        });
        const singleSameName = aiLines.length === 1 && l.entityName
          && l.entityName.trim().toLowerCase() === String(absentStudents[0]?.name || '').trim().toLowerCase();
        text = (singleSameName ? aiLines : [l.entityName, ...aiLines]).filter(Boolean).join('\n');
      }

      const doSend = async (finalText) => {
        const msgText = (finalText || '').trim();
        if (!msgText) { showToast('Текст сообщения пуст'); return; }
        if (pendingActions.has(`absent-${lessonId}`)) return;
        pendingActions.add(`absent-${lessonId}`);
        try {
          if (!store.settings.b24Webhook) {
            let copied = false;
            try { await navigator.clipboard.writeText(msgText); copied = true; } catch (e) {}
            showToast(copied ? 'Список скопирован в буфер (вебхук Б24 не указан)' : 'Не отправлено — вебхук Б24 не указан');
            return;
          }
          const res = await callBridge('B24_CALL', {
            webhook: store.settings.b24Webhook,
            method: 'im.message.add',
            params: { DIALOG_ID: dialogId, MESSAGE: msgText }
          });
          if (!res?.ok) {
            await handleB24SendError(res, msgText);
            return;
          }
          const b24MessageId = res.data?.result || null;
          const nowStr = formatMskDateTime();
          store.absentPosts = store.absentPosts || {};
          const existingPost = store.absentPosts[l.id];
          if (existingPost) {
            existingPost.dialogId = dialogId;
            existingPost.messageId = b24MessageId;
            existingPost.sentAt = Date.now();
            existingPost.text = msgText;
            existingPost.messages = existingPost.messages || [];
            existingPost.messages.push({ b24Id: b24MessageId ? String(b24MessageId) : undefined, self: true, author: 'Вы', text: msgText, time: nowStr });
          } else {
            store.absentPosts[l.id] = {
              dialogId,
              messageId: b24MessageId,
              sentAt: Date.now(),
              text: msgText,
              unread: 0,
              messages: [{ b24Id: b24MessageId ? String(b24MessageId) : undefined, self: true, author: 'Вы', text: msgText, time: nowStr }]
            };
          }
          store.absentSent[l.id] = Date.now();
          persistStore();
          rerenderExpandedLesson(lessonId);
          showToast(`Отправлено в «${chatName}»`);
        } finally {
          pendingActions.delete(`absent-${lessonId}`);
        }
      };

      const modalId = `absent-${lessonId}`;
      pushModal(modalId, '', `
        <div class="modal-header">
          ${icon('tri-alert', 'action')}
          <h2 class="modal-title">${absent.length === 0 ? 'Нет отсутствующих — отправить?' : 'Отправить список отсутствующих?'}</h2>
        </div>
        <div class="new-ticket-fields" style="margin-bottom:12px;">
          <div class="new-ticket-chat-pill">${esc(chatName)}</div>
        </div>
        <div style="position:relative;margin-bottom:20px;">
          <textarea id="absent-msg-text" class="kv-textarea" aria-label="Текст сообщения" style="min-height:115px;padding-right:48px;" readonly>${esc(text)}</textarea>
          <button id="absent-edit-btn" class="icon-btn" type="button" style="position:absolute;top:10px;right:10px;color:var(--ink-soft);" title="Редактировать текст" aria-label="Редактировать текст">${icon('pencil', 'action')}</button>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
          <button class="pill-btn ghost" type="button" data-absent-cancel>Отмена</button>
          <button class="pill-btn white" type="button" data-absent-send>${icon('send')}<span>${store.settings.b24Webhook ? 'Отправить в Б24' : 'Скопировать'}</span></button>
        </div>
      `, (layer) => {
        let editing = false;
        const ta = layer.querySelector('#absent-msg-text');
        const editBtn = layer.querySelector('#absent-edit-btn');
        editBtn?.addEventListener('click', () => {
          editing = !editing;
          if (ta) {
            ta.readOnly = !editing;
            if (editing) ta.focus();
          }
          if (editBtn) {
            editBtn.innerHTML = icon(editing ? 'check' : 'pencil', 'action');
            editBtn.title = editing ? 'Завершить правку' : 'Редактировать текст';
            editBtn.setAttribute('aria-label', editBtn.title);
            editBtn.style.color = editing ? 'var(--ink-dark)' : 'var(--ink-soft)';
          }
        });
        layer.querySelector('[data-absent-cancel]')?.addEventListener('click', () => closeModalById(modalId));
        layer.querySelector('[data-absent-send]')?.addEventListener('click', async () => {
          const finalText = ta ? ta.value : text;
          closeModalById(modalId);
          await doSend(finalText);
        });
      });
      } finally {
        pendingActions.delete(`absent-open-${lessonId}`);
      }
    },
    cancelLessonAction: (lessonId) => {
      const l = lessons.find((x) => x.id === lessonId);
      if (!l?.crm || pendingActions.has(`cancel-${lessonId}`)) return;
      const nowMin = getMskMinutes();
      const erpCanClose = Boolean(l.erp && l.erp.lifecycleState !== 'completed' && !l.erp.endAt && l.erp.detail?.selfServiceAllowed !== false);
      const willCloseErp = erpCanClose && (Boolean(l.erp.flag) || l.date < getTodayISO() || nowMin >= l.startMin);
      const presentCount = l.students.filter((st) => st.inCrm && getStudentDraft(l, st).present).length;
      const extraWarn = presentCount > 0 ? ` Внимание: отмечено присутствующих: ${presentCount}.` : '';
      const draft = getDraft(lessonId);
      const existingNote = (draft.note !== undefined && draft.note !== null ? draft.note : (l.crm?.note || '')).trim();
      openPromptModal({
        title: 'Отмена урока',
        label: (willCloseErp
          ? 'Причина отмены. В ERP урок закроется автоматически.'
          : 'Причина отмены') + extraWarn,
        placeholder: 'Например: ученик заболел / перенос по просьбе родителя',
        defaultValue: existingNote,
        confirmLabel: willCloseErp ? 'Отменить и закрыть в ERP' : 'Отменить урок',
        onConfirm: async (note) => {
          draft.note = note;
          draft.updatedAt = Date.now();
          persistStore();
          pendingActions.add(`cancel-${lessonId}`);
          try {
            const res = await callBridge('CRM_CANCEL', { lessonId: l.crm.crmId, note });
            if (!res?.ok) { showToast(`Не удалось отменить в CRM: ${res?.error || 'ошибка'}`); return; }
            if (willCloseErp) {
              if (!l.erp.startAt) {
                const startRes = await callBridge('ERP_START', { scheduleId: l.erp.scheduleId });
                if (startRes?.ok) l.erp.startAt = new Date().toISOString();
              }
              const erpRes = await callBridge('ERP_FINISH', {
                scheduleId: l.erp.scheduleId,
                lessonCommunicationsEnabled: Boolean(l.erp.detail?.lessonCommunicationsEnabled)
              });
              if (erpRes?.needsForce) {
                popModal();
                fetchToday();
                openConfirmModal({
                  title: 'Принудительное закрытие ERP',
                  text: 'В CRM урок отменён. ERP просит подтвердить принудительное завершение — закрыть урок принудительно?',
                  confirmLabel: 'Закрыть принудительно',
                  cancelLabel: 'Отмена',
                  onConfirm: async () => {
                    if (pendingActions.has(`erpforce-${lessonId}`)) return;
                    pendingActions.add(`erpforce-${lessonId}`);
                    try {
                      const r2 = await callBridge('ERP_FINISH', {
                        scheduleId: l.erp.scheduleId,
                        lessonCommunicationsEnabled: Boolean(l.erp.detail?.lessonCommunicationsEnabled),
                        force: true
                      });
                      if (!r2?.ok) { showToast(`Не удалось закрыть в ERP: ${r2?.error || 'ошибка'}`); return; }
                      showToast('Урок закрыт в ERP');
                      fetchToday();
                    } finally {
                      pendingActions.delete(`erpforce-${lessonId}`);
                    }
                  }
                });
                return;
              }
              if (!erpRes?.ok) {
                showToast(`В CRM отменено, но ERP не закрылась: ${erpRes?.error || 'ошибка'}`);
                popModal();
                fetchToday();
                return;
              }
            }
            showToast(willCloseErp ? 'Урок отменён в CRM и закрыт в ERP' : 'Урок отменён в CRM');
            popModal();
            fetchToday();
            if (l.erp?.lessonTitle) {
              const fullErpTopic = String(l.erp.lessonTitle).trim();
              const dayPrefix = l.date && l.date !== getTodayISO() ? `Урок на ${formatTicketDayLabel(l.date)}\n` : '';
              const shiftText = `${dayPrefix}${l.entityName}\nУрок отменён, поправьте, пожалуйста, в ERP, чтобы следующий урок был ${fullErpTopic}`;
              openConfirmModal({
                title: 'Создать обращение «Смещение в ERP»?',
                text: `Попросить админов/методистов сдвинуть расписание в ERP так, чтобы следующий урок был «${fullErpTopic}»?`,
                confirmLabel: 'Создать обращение',
                cancelLabel: 'Не нужно',
                onConfirm: () => openNewTicketModal({
                  type: 'wrong_lesson',
                  group: l.entityName,
                  lesson: l,
                  date: l.date,
                  text: shiftText
                })
              });
            }
          } finally {
            pendingActions.delete(`cancel-${lessonId}`);
          }
        }
      });
    },
    returnLessonAction: async (lessonId) => {
      const l = lessons.find((x) => x.id === lessonId);
      if (!l?.crm || pendingActions.has(`return-${lessonId}`)) return;
      const doReturn = async () => {
        pendingActions.add(`return-${lessonId}`);
        try {
          const res = await callBridge('CRM_RETURN', { lessonId: l.crm.crmId, status: l.status });
          if (!res?.ok) { showToast(`Не удалось вернуть урок: ${res?.error || 'ошибка'}`); return; }
          showToast('Урок возвращён в план');
          popModal();
          fetchToday();
        } finally {
          pendingActions.delete(`return-${lessonId}`);
        }
      };
      if (l.erp && (l.erp.lifecycleState === 'completed' || l.erp.endAt)) {
        openConfirmModal({
          title: 'Вернуть урок в план?',
          text: 'В CRM урок вернётся в план, но в ERP он уже закрыт навсегда — вернуть его там нельзя.',
          confirmLabel: 'Вернуть в CRM',
          cancelLabel: 'Отмена',
          onConfirm: doReturn
        });
        return;
      }
      doReturn();
    },
    conductLessonAction: (lessonId) => {
      const l = lessons.find((x) => x.id === lessonId);
      if (!l?.crm || pendingActions.has(`conduct-${lessonId}`)) return;
      const willCloseErp = Boolean(l.erp && l.erp.lifecycleState !== 'completed' && !l.erp.endAt && l.erp.detail?.selfServiceAllowed !== false);
      const presentCount = l.students.filter((st) => st.inCrm && getStudentDraft(l, st).present).length;
      const executeConduct = async (durationMinOverride = null) => {
        if (pendingActions.has(`conduct-${lessonId}`)) return;
        pendingActions.add(`conduct-${lessonId}`);
        try {
          const draft = getDraft(lessonId);
          const studentsMap = {};
          l.students.filter((st) => st.inCrm).forEach((st) => {
            const sd = getStudentDraft(l, st);
            studentsMap[st.cid] = {
              present: sd.present,
              reasonId: sd.reasonId,
              studentNote: sd.studentNote
            };
          });
          // Conduct in CRM FIRST so ERP is never closed while CRM stays planned
          const topicToSend = draft.topicOverride || (l.title !== 'Неизвестно' ? l.title : '');
          const videoToSend = String(draft.videoUrl ?? l.crm?.videoUrl ?? '').trim();
          const newEndMin = durationMinOverride ? l.startMin + durationMinOverride : null;
          const newEndTime = newEndMin !== null
            ? `${String(Math.floor(newEndMin / 60) % 24).padStart(2, '0')}:${String(newEndMin % 60).padStart(2, '0')}`
            : null;
          const crmRes = await callBridge('CRM_CONDUCT', {
            lessonId: l.crm.crmId,
            data: {
              note: draft.note,
              topic: topicToSend,
              videoUrl: videoToSend,
              students: studentsMap,
              ...(durationMinOverride ? { durationMin: durationMinOverride, newEndTime } : {})
            }
          });
          if (!crmRes?.ok) {
            showToast(`Не удалось провести в CRM: ${crmRes?.error || 'ошибка'}`);
            return;
          }
          // Update attendance streaks once per lesson per student
          store.streaks = store.streaks || {};
          store.streakMeta = store.streakMeta || {};
          store.streakLastLesson = store.streakLastLesson || {};
          let streakChanged = false;
          const nowTs = Date.now();
          l.students.filter((st) => st.inCrm && !st.paused).forEach((st) => {
            if (store.streakLastLesson[st.cid] === l.id) return;
            const sd = getStudentDraft(l, st);
            if (sd.present) {
              store.streaks[st.cid] = (Number(store.streaks[st.cid]) || 0) + 1;
            } else {
              delete store.streaks[st.cid];
            }
            store.streakMeta[st.cid] = nowTs;
            store.streakLastLesson[st.cid] = l.id;
            st.streak = Number(store.streaks[st.cid] || 0);
            streakChanged = true;
          });
          if (streakChanged) persistStore();

          if (willCloseErp) {
            if (!l.erp.startAt) {
              const startRes = await callBridge('ERP_START', { scheduleId: l.erp.scheduleId });
              if (startRes?.ok) l.erp.startAt = new Date().toISOString();
            }
            const erpRes = await callBridge('ERP_FINISH', {
              scheduleId: l.erp.scheduleId,
              lessonCommunicationsEnabled: Boolean(l.erp.detail?.lessonCommunicationsEnabled)
            });
            if (erpRes?.needsForce) {
              closeModalById(`lesson-${lessonId}`);
              fetchToday();
              openConfirmModal({
                title: 'Принудительное закрытие ERP',
                text: 'В CRM урок проведён. ERP просит подтвердить принудительное завершение — закрыть урок принудительно?',
                confirmLabel: 'Закрыть принудительно',
                cancelLabel: 'Отмена',
                onConfirm: async () => {
                  if (pendingActions.has(`erpforce-${lessonId}`)) return;
                  pendingActions.add(`erpforce-${lessonId}`);
                  try {
                    const r2 = await callBridge('ERP_FINISH', {
                      scheduleId: l.erp.scheduleId,
                      lessonCommunicationsEnabled: Boolean(l.erp.detail?.lessonCommunicationsEnabled),
                      force: true
                    });
                    if (!r2?.ok) { showToast(`Не удалось закрыть в ERP: ${r2?.error || 'ошибка'}`); return; }
                    showToast('Урок закрыт в ERP');
                    fetchToday();
                  } finally {
                    pendingActions.delete(`erpforce-${lessonId}`);
                  }
                }
              });
              return;
            }
            if (!erpRes?.ok) {
              showToast(`В CRM проведено, но ERP не закрылась: ${erpRes?.error || 'ошибка'}`);
              closeModalById(`lesson-${lessonId}`);
              fetchToday();
              return;
            }
          }
          showToast(willCloseErp ? 'Урок проведён в CRM и закрыт в ERP' : 'Урок проведён');
          closeModalById(`lesson-${lessonId}`);
          fetchToday();
        } finally {
          pendingActions.delete(`conduct-${lessonId}`);
        }
      };
      const continueConduct = (durationOverride) => {
        if (willCloseErp || presentCount === 0) {
          const parts = [];
          if (presentCount === 0) parts.push('Никто не отмечен присутствующим.');
          if (willCloseErp) parts.push('Урок проведётся в CRM и закроется в ERP (необратимо).');
          if (durationOverride) parts.push(`Длительность в CRM будет изменена на ${durationOverride} мин.`);
          openConfirmModal({
            title: 'Провести урок?',
            text: parts.join(' '),
            confirmLabel: willCloseErp ? 'Провести и закрыть' : 'Провести всё равно',
            cancelLabel: 'Отмена',
            onConfirm: () => executeConduct(durationOverride)
          });
          return;
        }
        executeConduct(durationOverride);
      };

      const needsDurationPrompt = l.type === 'group' && presentCount === 1 && (l.endMin - l.startMin) > 60;
      if (needsDurationPrompt) {
        openConfirmModal({
          title: 'Изменить длительность?',
          text: 'Отмечен только один ученик. Поменять длительность урока в CRM на 60 минут?',
          confirmLabel: 'Да, 60 минут',
          cancelLabel: 'Оставить как есть',
          onConfirm: () => continueConduct(60),
          onCancel: () => continueConduct(null)
        });
        return;
      }
      continueConduct(null);
    },
    closeErpOnlyLesson: (lessonId) => {
      const l = lessons.find((x) => x.id === lessonId);
      if (!l?.erp || pendingActions.has(`erpclose-${lessonId}`)) return;
      openConfirmModal({
        title: 'Закрыть урок в ERP?',
        text: 'Закрытие урока в ERP необратимо — вернуть его в план будет невозможно.',
        confirmLabel: 'Закрыть в ERP',
        cancelLabel: 'Отмена',
        onConfirm: async () => {
          if (pendingActions.has(`erpclose-${lessonId}`)) return;
          pendingActions.add(`erpclose-${lessonId}`);
          try {
            if (!l.erp.startAt) {
              const startRes = await callBridge('ERP_START', { scheduleId: l.erp.scheduleId });
              if (!startRes?.ok && startRes?.status !== 400 && startRes?.status !== 422) {
                showToast(`Не удалось открыть урок в ERP: ${startRes?.error || 'ошибка'}`);
                return;
              }
              if (startRes?.ok) l.erp.startAt = new Date().toISOString();
            }
            const res = await callBridge('ERP_FINISH', {
              scheduleId: l.erp.scheduleId,
              lessonCommunicationsEnabled: Boolean(l.erp.detail?.lessonCommunicationsEnabled)
            });
            if (res?.needsForce) {
              openConfirmModal({
                title: 'Принудительное закрытие ERP',
                text: 'ERP просит подтвердить принудительное завершение. Закрыть урок принудительно?',
                confirmLabel: 'Закрыть принудительно',
                cancelLabel: 'Отмена',
                onConfirm: async () => {
                  if (pendingActions.has(`erpforce-${lessonId}`)) return;
                  pendingActions.add(`erpforce-${lessonId}`);
                  try {
                    const r2 = await callBridge('ERP_FINISH', {
                      scheduleId: l.erp.scheduleId,
                      lessonCommunicationsEnabled: Boolean(l.erp.detail?.lessonCommunicationsEnabled),
                      force: true
                    });
                    if (!r2?.ok) { showToast(`Не удалось закрыть в ERP: ${r2?.error || 'ошибка'}`); return; }
                    showToast('Урок закрыт в ERP');
                    popModal();
                    fetchToday();
                  } finally {
                    pendingActions.delete(`erpforce-${lessonId}`);
                  }
                }
              });
              return;
            }
            if (!res?.ok) { showToast(`Не удалось закрыть в ERP: ${res?.error || 'ошибка'}`); return; }
            showToast('Урок закрыт в ERP');
            popModal();
            fetchToday();
          } finally {
            pendingActions.delete(`erpclose-${lessonId}`);
          }
        }
      });
    },
    setTicketFilter: (k, v) => {
      ticketFilters[k] = v;
      refreshTopModal('tickets', (p) => { p.innerHTML = buildTicketsHtml(); });
    },
    toggleIgnoreWarning: (id) => {
      store.ignoredWarnings = store.ignoredWarnings || [];
      store.ignoredMeta = store.ignoredMeta || {};
      const i = store.ignoredWarnings.indexOf(id);
      if (i >= 0) {
        store.ignoredWarnings.splice(i, 1);
        delete store.ignoredMeta[id];
      } else {
        store.ignoredWarnings.push(id);
        store.ignoredMeta[id] = Date.now();
      }
      persistStore();
      renderHeaderState();
      refreshTopModal('attention', (p) => { p.innerHTML = buildAttentionHtml(); });
      refreshTopModal('tickets', (p) => { p.innerHTML = buildTicketsHtml(); });
    },
    changeTicketDraftType: (type) => {
      if (!activeTicketDraft) return;
      activeTicketDraft.type = type;
      if (!activeTicketDraft.textManual) {
        activeTicketDraft.text = generateTicketText(type, activeTicketDraft.group, activeTicketDraft.student, activeTicketDraft.extra || {});
      }
      refreshTopModal('new-ticket', (p) => { p.innerHTML = buildNewTicketHtml(); });
    },
    onTicketTextInput: (val) => {
      if (!activeTicketDraft) return;
      activeTicketDraft.text = val;
      activeTicketDraft.textManual = true;
    },
    toggleTicketTextEdit: () => {
      if (!activeTicketDraft) return;
      activeTicketDraft.editing = !activeTicketDraft.editing;
      const ta = document.getElementById('ticket-draft-text');
      const btn = document.getElementById('ticket-edit-btn');
      if (ta) {
        ta.readOnly = !activeTicketDraft.editing;
        if (activeTicketDraft.editing) ta.focus();
      }
      if (btn) {
        btn.innerHTML = icon(activeTicketDraft.editing ? 'check' : 'pencil', 'action');
        btn.title = activeTicketDraft.editing ? 'Завершить правку' : 'Редактировать текст';
        btn.setAttribute('aria-label', btn.title);
        btn.style.color = activeTicketDraft.editing ? 'var(--ink-dark)' : 'var(--ink-soft)';
      }
    },
    updateTicketDraftField: (field, val) => {
      if (!activeTicketDraft) return;
      activeTicketDraft[field] = val;
      if (field === 'group') {
        const matched = val ? lessons.find((l) => l.entityName === val) : null;
        if (matched && Array.isArray(matched.students)) {
          if (matched.students.length === 1) {
            activeTicketDraft.student = matched.students[0].name || '';
          } else if (activeTicketDraft.student && !matched.students.some((s) => s.name === activeTicketDraft.student)) {
            activeTicketDraft.student = '';
          }
        }
      }
      if (!activeTicketDraft.textManual) {
        activeTicketDraft.text = generateTicketText(
          activeTicketDraft.type,
          activeTicketDraft.group,
          activeTicketDraft.student,
          activeTicketDraft.extra || {}
        );
      }
      if (field === 'group') {
        refreshTopModal('new-ticket', (p) => { p.innerHTML = buildNewTicketHtml(); });
      } else {
        const ta = document.getElementById('ticket-draft-text');
        if (ta && !activeTicketDraft.textManual) ta.value = activeTicketDraft.text;
      }
    },
    submitNewTicket: async () => {
      const d = activeTicketDraft;
      if (!d || pendingActions.has('new-ticket')) return;
      // Always read live text directly from textarea so edits are never lost
      const ta = document.getElementById('ticket-draft-text');
      const msgText = ((ta ? ta.value : d.text) || '').trim();
      if (!msgText) { showToast('Введите текст обращения'); return; }
      d.text = msgText;

      const meta = ISSUE_TYPES[d.type] || ISSUE_TYPES.other;
      const title = `${meta.label}${d.student ? ` у ${d.student}` : ''}${d.group ? ` для ${d.group}` : ''}`;
      const origLesson = d.extra?.lesson || null;
      const isZero = isZeroLessonText(d.group) || isZeroLessonText(d.text) || isZeroLessonText(origLesson?.title) || isZeroLessonText(origLesson?.erp?.lessonTitle) || isZeroLessonText(origLesson?.crm?.title) || isZeroLessonText(origLesson?.crm?.topic);
      const dialogId = isZero ? B24_CHAT_ZERO : B24_CHAT_SUPPORT;
      const nowStr = formatMskDateTime();
      let b24MessageId = null;

      if (d.sourceWarningId || (d.type && d.group)) {
        const dup = findExistingOpenTicket({
          sourceWarningId: d.sourceWarningId || null,
          type: d.type,
          group: d.group,
          student: d.student,
          date: d.date || selectedDate
        });
        if (dup) {
          closeModalById('new-ticket');
          showToast('Открыто существующее обращение');
          openTicketChat(dup.id);
          return;
        }
      }

      pendingActions.add('new-ticket');
      const submitBtn = document.getElementById('ticket-submit-btn');
      if (submitBtn) submitBtn.disabled = true;
      try {
        if (!store.settings.b24Webhook) {
          let copied = false;
          try { await navigator.clipboard.writeText(msgText); copied = true; } catch (e) {}
          showToast(copied ? 'Не отправлено — вебхук Б24 не указан. Текст скопирован в буфер' : 'Не отправлено — вебхук Б24 не указан');
          return;
        }
        const res = await callBridge('B24_CALL', {
          webhook: store.settings.b24Webhook,
          method: 'im.message.add',
          params: { DIALOG_ID: dialogId, MESSAGE: msgText }
        });
        if (!res?.ok) {
          await handleB24SendError(res, msgText);
          return;
        }
        b24MessageId = res.data?.result || null;
        showToast('Обращение отправлено в Битрикс24');

        store.tickets.unshift({
          id: `t-${Date.now()}`,
          type: d.type,
          level: meta.level,
          status: 'open',
          date: d.date || selectedDate,
          group: d.group || '',
          student: d.student || '',
          title,
          b24DialogId: dialogId,
          b24MessageId,
          sentToB24: true,
          sourceWarningId: d.sourceWarningId,
          unread: 0,
          messages: [{ self: true, author: 'Вы', text: msgText, time: nowStr }]
        });
        persistStore();
        renderHeaderState();
        closeModalById('new-ticket');
        // Refresh any underlying attention / tickets modals so handled warning disappears immediately
        modalStack.forEach((m) => {
          if (m.id === 'attention') m.layer.querySelector('.modal-panel').innerHTML = buildAttentionHtml();
          if (m.id === 'tickets') m.layer.querySelector('.modal-panel').innerHTML = buildTicketsHtml();
        });
      } finally {
        pendingActions.delete('new-ticket');
        if (submitBtn) submitBtn.disabled = false;
      }
    },
    sendAbsentPostReply: async (lessonId) => {
      const post = store.absentPosts?.[lessonId];
      const inp = document.getElementById('absent-reply-input');
      const text = (inp?.value || '').trim();
      if (!post || !text || pendingActions.has(`abs-reply-${lessonId}`)) return;
      pendingActions.add(`abs-reply-${lessonId}`);
      try {
        if (!store.settings.b24Webhook) {
          let copied = false;
          try { await navigator.clipboard.writeText(text); copied = true; } catch (e) {}
          showToast(copied ? 'Не отправлено — вебхук Б24 не указан. Текст скопирован в буфер' : 'Не отправлено — вебхук Б24 не указан');
          return;
        }
        if (!post.dialogId) {
          let copied = false;
          try { await navigator.clipboard.writeText(text); copied = true; } catch (e) {}
          showToast(copied ? 'Не отправлено — у поста нет чата Б24. Текст скопирован в буфер' : 'Не отправлено — у поста нет чата Б24');
          return;
        }
        const res = await callBridge('B24_CALL', {
          webhook: store.settings.b24Webhook,
          method: 'im.message.add',
          params: { DIALOG_ID: post.dialogId, MESSAGE: text, ...(post.messageId ? { REPLY_ID: post.messageId } : {}) }
        });
        if (!res?.ok) {
          await handleB24SendError(res, text);
          return;
        }
        const b24Id = res?.data?.result ? String(res.data.result) : undefined;
        const nowStr = formatMskDateTime();
        post.messages = post.messages || [];
        post.messages.push({ b24Id, self: true, author: 'Вы', text, time: nowStr });
        persistStore();
        refreshTopModal(`absent-post-${lessonId}`, (p) => { p.innerHTML = buildAbsentPostHtml(lessonId); });
      } finally {
        pendingActions.delete(`abs-reply-${lessonId}`);
      }
    },
    sendTicketReply: async (id) => {
      const t = store.tickets.find((x) => x.id === id);
      const inp = document.getElementById('chat-reply-input');
      const text = (inp?.value || '').trim();
      if (!t || !text || pendingActions.has(`reply-${id}`)) return;
      pendingActions.add(`reply-${id}`);
      try {
        if (!store.settings.b24Webhook) {
          let copied = false;
          try { await navigator.clipboard.writeText(text); copied = true; } catch (e) {}
          showToast(copied ? 'Не отправлено — вебхук Б24 не указан. Текст скопирован в буфер' : 'Не отправлено — вебхук Б24 не указан');
          return;
        }
        if (!t.b24DialogId) {
          let copied = false;
          try { await navigator.clipboard.writeText(text); copied = true; } catch (e) {}
          showToast(copied ? 'Не отправлено — у обращения нет чата Б24. Текст скопирован в буфер' : 'Не отправлено — у обращения нет чата Б24');
          return;
        }
        const res = await callBridge('B24_CALL', {
          webhook: store.settings.b24Webhook,
          method: 'im.message.add',
          params: { DIALOG_ID: t.b24DialogId, MESSAGE: text, ...(t.b24MessageId ? { REPLY_ID: t.b24MessageId } : {}) }
        });
        if (!res?.ok) {
          await handleB24SendError(res, text);
          return;
        }
        const b24Id = res?.data?.result ? String(res.data.result) : undefined;
        const nowStr = formatMskDateTime();
        t.messages.push({ b24Id, self: true, author: 'Вы', text, time: nowStr });
        persistStore();
        refreshTopModal(`chat-${t.id}`, (p) => { p.innerHTML = buildTicketChatHtml(t); });
      } finally {
        pendingActions.delete(`reply-${id}`);
      }
    },
    deleteTicket: (id) => {
      const t = store.tickets.find((x) => x.id === id);
      if (!t) return;
      const finishDelete = (ignoreWarn) => {
        if (ignoreWarn && t.sourceWarningId && !store.ignoredWarnings.includes(t.sourceWarningId)) {
          store.ignoredWarnings.push(t.sourceWarningId);
          store.ignoredMeta = store.ignoredMeta || {};
          store.ignoredMeta[t.sourceWarningId] = Date.now();
        }
        store.tickets = store.tickets.filter((x) => x.id !== id);
        persistStore();
        renderHeaderState();
        closeModalById(`chat-${id}`);
        refreshTopModal('tickets', (p) => { p.innerHTML = buildTicketsHtml(); });
        if (t.absentForLessonId) rerenderExpandedLesson(t.absentForLessonId);
      };
      if (t.status === 'open' && t.sourceWarningId && pendingWarnings.some((w) => w.id === t.sourceWarningId)) {
        openConfirmModal({
          title: 'Удаление обращения',
          text: 'Проблема ещё не решена — игнорировать её предупреждение?',
          confirmLabel: 'Удалить и игнорировать',
          cancelLabel: 'Только удалить',
          onConfirm: () => finishDelete(true),
          onCancel: () => finishDelete(false)
        });
        return;
      }
      finishDelete(false);
    },
    openB24HelpModal: () => {
      openInfoModal(
        'Где взять вебхук Битрикс24',
        'Битрикс24 → Разработчикам → Другое → Входящий вебхук. Выдайте права log, sonet_group и im (для чатов поддержки), затем вставьте ссылку в поле настроек.'
      );
    },
    updateSetting: (k, v) => {
      store.settings[k] = v;
      persistStore(document.getElementById('settings-save-ind'));
      renderSystemNotices();
      if (k === 'studentAliases' && lastPayload) { buildLessonsAndWarnings(lastPayload); renderAll(); }
    },
    exportSettings: () => {
      const blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kvanttouch-backup-${getTodayISO()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    importSettings: () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'application/json';
      inp.onchange = async () => {
        const file = inp.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          store = mergeDeep(defaultStore(), JSON.parse(text));
          persistStore();
          popModal();
          openSettingsModal();
          showToast('Настройки импортированы');
          if (lastPayload) { buildLessonsAndWarnings(lastPayload); renderAll(); }
        } catch (e) {
          showToast('Не удалось прочитать JSON-файл');
        }
      };
      inp.click();
    },
    updateCustomLink: (id, key, val) => {
      let lnk = store.customLinks.find((x) => x.id === id);
      if (!lnk) {
        if (!val.trim()) return;
        lnk = { id, title: '', url: '' };
        store.customLinks.push(lnk);
      }
      lnk[key] = val;
      persistStore(document.getElementById('link-save-ind'));
      refreshTopModal('links', (p) => { p.innerHTML = buildLinksHtml(); });
    },
    deleteCustomLink: (id) => {
      store.customLinks = store.customLinks.filter((x) => x.id !== id);
      persistStore();
      popModal();
      refreshTopModal('links', (p) => { p.innerHTML = buildLinksHtml(); });
    }
  });

  const autoStartAttempted = new Set();
  const autoStartInFlight = new Set();
  const autoStartMaterialMeta = new Map(); // sid -> { count, lastTryAt }
  let erpLivePollPausedForAuth = false;

  async function checkAutoStartErp() {
    if (!bridgeConnected || document.visibilityState !== 'visible' || selectedDate !== getTodayISO()) return;
    if (erpLivePollPausedForAuth) return;
    const nowMs = Date.now();
    const nowMin = getMskMinutes(nowMs);
    for (const l of lessons) {
      if (!l.crm || l.status !== '1' || !l.erp) continue;
      const sid = l.erp.scheduleId;
      if (autoStartAttempted.has(sid) || autoStartInFlight.has(sid)) continue;
      if (l.erp.startAt || l.erp.endAt) continue;
      if (nowMin < l.startMin - 15 || nowMin > l.endMin) continue;

      autoStartInFlight.add(sid);
      try {
        // Refresh live ERP state only (crmId: null) with backoff (5 min, max 3 tries) when materials aren't ready
        if (!l.erp.flag || !l.erp.detail?.hasMaterials) {
          const meta = autoStartMaterialMeta.get(sid) || { count: 0, lastTryAt: 0 };
          if (meta.count >= 3 || (nowMs - meta.lastTryAt) < 5 * 60 * 1000) continue;
          const mySeq = fetchSeq;
          const live = await callBridge('FETCH_LESSON_LIVE', { crmId: null, scheduleId: sid }, 12000);
          if (live?.erpAuthRequired) { erpLivePollPausedForAuth = true; return; }
          if (mySeq !== fetchSeq || selectedDate !== getTodayISO()) return;
          autoStartMaterialMeta.set(sid, { count: meta.count + 1, lastTryAt: nowMs });
          const freshDetail = live?.erpDetail || null;
          if (freshDetail) {
            const merged = { ...(l.erp.detail || {}), ...freshDetail };
            l.erp.detail = merged;
            if (lastPayload?.details) lastPayload.details[sid] = merged;
            if (freshDetail.flag !== undefined) l.erp.flag = Boolean(freshDetail.flag);
            if (freshDetail.startAt) l.erp.startAt = freshDetail.startAt;
            if (freshDetail.endAt) l.erp.endAt = freshDetail.endAt;
          }
          if (l.erp.startAt || l.erp.endAt) { autoStartAttempted.add(sid); continue; }
          if (!l.erp.detail?.hasMaterials) continue;
        }

        const startSeq = fetchSeq;
        const res = await callBridge('ERP_START', { scheduleId: sid });
        if (startSeq !== fetchSeq || selectedDate !== getTodayISO()) return;
        if (res?.ok) {
          autoStartAttempted.add(sid);
          l.erp.startAt = new Date().toISOString();
          const rawErp = (lastPayload?.erpStudy?.data?.data || []).find((e) => String(e.scheduleId || e.id) === sid);
          if (rawErp) rawErp.start_at = l.erp.startAt;
          showToast(`Урок ${l.entityName} начат в ERP`);
        } else if ((res?.status === 400 || res?.status === 422) && !/ран|early|before|позж/i.test(res?.error || '')) {
          autoStartAttempted.add(sid);
          console.warn('[kvanttouch] Auto-start ERP rejected permanently for', sid, res);
        } else {
          console.warn('[kvanttouch] Auto-start ERP transient failure for', sid, res);
        }
      } finally {
        autoStartInFlight.delete(sid);
      }
    }
  }

  // Boot — render immediately without blocking on Blocky TTF download
  (function boot() {
    renderAll();
    document.fonts.load('100px Blocky').then(() => {
      blockyReady = true;
      document.querySelectorAll('.lesson-logo-svg').forEach(renderBlockySvg);
    }).catch(() => {});

    let lastRenderedMinute = getMskMinutes();
    setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const nowMin = getMskMinutes();
      if (nowMin === lastRenderedMinute) return;
      lastRenderedMinute = nowMin;
      if (lastPayload && selectedDate === getTodayISO()) {
        buildLessonsAndWarnings(lastPayload);
        renderAll();
        checkAutoStartErp();
      } else {
        renderLessons();
      }
      // Also update live timer, progress bar, and planned->active transition in any open lesson modal without losing input focus
      const activeTag = document.activeElement?.tagName;
      const userTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      modalStack.forEach((m) => {
        if (!m.id.startsWith('lesson-')) return;
        const lid = m.id.slice('lesson-'.length);
        const l = lessons.find((x) => x.id === lid);
        if (!l) return;
        const isNowActive = l.status === '1' && selectedDate === getTodayISO() && nowMin >= l.startMin && nowMin < l.endMin;
        if (isNowActive && l.viewMode !== 'active') {
          l.viewMode = 'active';
          if (!userTyping) rerenderExpandedLesson(lid);
        }
        // Auto-unlock "Отправить список отсутствующих (с ЧЧ:ММ)" in-place once startMin + 5 MSK arrives
        const absentBtn = m.layer.querySelector('#absent-send-btn[data-wait-until]');
        if (absentBtn && (selectedDate < getTodayISO() || (selectedDate === getTodayISO() && nowMin >= Number(absentBtn.dataset.waitUntil)))) {
          absentBtn.disabled = false;
          absentBtn.removeAttribute('data-wait-until');
          absentBtn.removeAttribute('title');
          absentBtn.classList.remove('ghost');
          absentBtn.classList.add('white');
          const labelSpan = absentBtn.querySelector('span');
          if (labelSpan) labelSpan.textContent = 'Отправить список отсутствующих';
        }
        if (l.viewMode !== 'active') return;
        const timerEl = m.layer.querySelector('.expanded-footer-remaining');
        if (timerEl) {
          timerEl.textContent = `Осталось ${formatDuration(l.endMin - nowMin)}`;
        }
        const barEl = m.layer.querySelector('.step-progress-fill');
        if (barEl) {
          const pct = Math.min(100, Math.max(4, Math.round(((nowMin - l.startMin) / Math.max(1, l.endMin - l.startMin)) * 100)));
          barEl.style.width = `${pct}%`;
        }
      });
    }, 15000);

    // Silent ERP-only live poll (60s) for student connections while a planned/active lesson card is open
    // (Slashes network budget from ~360-540 req/h down to ~60 req/h!)
    setInterval(async () => {
      if (!bridgeConnected || erpLivePollPausedForAuth || document.visibilityState !== 'visible') return;
      const openLesson = modalStack.find((m) => m.id.startsWith('lesson-'));
      if (!openLesson) return;
      const lid = openLesson.id.slice('lesson-'.length);
      const l = lessons.find((x) => x.id === lid);
      if (!l || l.status !== '1' || !l.erp?.scheduleId) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
      const mySeq = fetchSeq;
      const reqDate = selectedDate;
      const prevSig = JSON.stringify((l.erp.detail?.students || []).map((s) => `${s.userId}:${s.connected ? 1 : 0}:${s.coinsLesson}`));
      const live = await callBridge('FETCH_LESSON_LIVE', { crmId: null, scheduleId: l.erp.scheduleId }, 12000);
      if (live?.erpAuthRequired) { erpLivePollPausedForAuth = true; return; }
      if (mySeq !== fetchSeq || reqDate !== selectedDate || !live?.erpDetail) return;
      const nextSig = JSON.stringify((live.erpDetail.students || []).map((s) => `${s.userId}:${s.connected ? 1 : 0}:${s.coinsLesson}`));
      l.erp.detail = live.erpDetail;
      if (prevSig !== nextSig) {
        if (lastPayload?.details) lastPayload.details[l.erp.scheduleId] = live.erpDetail;
        if (lastPayload) buildLessonsAndWarnings(lastPayload);
        const curTag = document.activeElement?.tagName;
        if (curTag !== 'INPUT' && curTag !== 'TEXTAREA' && curTag !== 'SELECT') rerenderExpandedLesson(lid);
      }
    }, 60000);

    // Separate B24 replies poll (90s) only when an absent post exists for the open lesson
    setInterval(() => {
      if (!bridgeConnected || document.visibilityState !== 'visible' || !store.settings.b24Webhook) return;
      const openLesson = modalStack.find((m) => m.id.startsWith('lesson-'));
      if (!openLesson) return;
      const lid = openLesson.id.slice('lesson-'.length);
      if (store.absentPosts?.[lid]) syncAbsentPostReplies(lid, true);
    }, 90000);

    // Delegated handlers for data-* attributes (prevents apostrophe/quote breakout in inline onclick)
    document.addEventListener('click', (e) => {
      const recItem = e.target.closest?.('[data-rec-select]');
      if (recItem) {
        window.selectTalkRecording(recItem.dataset.recSelect || '', recItem.dataset.recId || '');
        return;
      }
      const noLessonsBtn = e.target.closest?.('[data-ticket-no-lessons]');
      if (noLessonsBtn) {
        openNewTicketModal({
          type: 'no_lessons',
          group: noLessonsBtn.dataset.group || '',
          student: noLessonsBtn.dataset.student || ''
        });
        return;
      }
      const editLinkBtn = e.target.closest?.('[data-edit-link]');
      if (editLinkBtn) {
        e.stopPropagation();
        openEditLinkModal(editLinkBtn.dataset.editLink || '');
        return;
      }
      const extCard = e.target.closest?.('[data-open-external]');
      if (extCard) {
        openExternal(extCard.dataset.openExternal || '', extCard.dataset.openMode || 'tab');
        return;
      }
      const warnBtn = e.target.closest?.('[data-warn-ticket]');
      if (warnBtn) {
        e.stopPropagation();
        openNewTicketFromWarning(warnBtn.dataset.warnTicket || '');
        return;
      }
      const matBtn = e.target.closest?.('[data-lesson-materials]');
      if (matBtn) {
        e.stopPropagation();
        window.openLessonMaterials(matBtn.dataset.lessonMaterials || '');
        return;
      }
      const talkBtn = e.target.closest?.('[data-lesson-talk]');
      if (talkBtn) {
        e.stopPropagation();
        window.startTalkRecording(talkBtn.dataset.lessonTalk || '');
        return;
      }
      const presBtn = e.target.closest?.('[data-lesson-pres]');
      if (presBtn) {
        e.stopPropagation();
        window.openLessonPresentation(presBtn.dataset.lessonPres || '');
        return;
      }
      const lessonCard = e.target.closest?.('[data-open-lesson]');
      if (lessonCard) {
        openLessonModal(lessonCard.dataset.openLesson || '');
        return;
      }
      const rosterBtn = e.target.closest?.('[data-roster-lesson]');
      if (rosterBtn) {
        openRosterTicketForStudent(rosterBtn.dataset.rosterLesson || '', rosterBtn.dataset.rosterCid || '');
        return;
      }
      const kkBtn = e.target.closest?.('[data-open-kk-lesson]');
      if (kkBtn && !kkBtn.disabled) {
        openKkModal(kkBtn.dataset.openKkLesson || '', kkBtn.dataset.openKkCid || '');
        return;
      }
      const noteBtn = e.target.closest?.('[data-open-note-lesson]');
      if (noteBtn) {
        openStudentNoteModal(noteBtn.dataset.openNoteLesson || '', noteBtn.dataset.openNoteCid || '');
        return;
      }
      const absentBtn = e.target.closest?.('[data-absent-send]');
      if (absentBtn && !absentBtn.disabled) {
        window.sendAbsentList(absentBtn.dataset.absentSend || '');
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest?.('button, a, input, select, textarea')) return;
      const lessonCard = e.target.closest?.('[data-open-lesson]');
      if (lessonCard) {
        e.preventDefault();
        openLessonModal(lessonCard.dataset.openLesson || '');
        return;
      }
      const extCard = e.target.closest?.('[data-open-external]');
      if (extCard) {
        e.preventDefault();
        openExternal(extCard.dataset.openExternal || '', extCard.dataset.openMode || 'tab');
      }
    });

    let tries = 0;
    const t = setInterval(() => {
      if (bridgeConnected || tries >= 10) {
        clearInterval(t);
        bridgeChecked = true;
        if (!bridgeConnected) renderAll();
        return;
      }
      tries++;
      window.postMessage({ source: 'KVANT_UI', type: 'PING' }, window.location.origin);
    }, 220);

    // Re-sync schedule when returning from sleep/background tab or regaining internet
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && bridgeConnected && (Date.now() - lastVisibleFetchAt) > 180000) {
        lastVisibleFetchAt = Date.now();
        fetchToday();
      }
    });
    let lastOnlineFetchAt = 0;
    window.addEventListener('online', () => {
      if (!bridgeConnected) return;
      if ((Date.now() - lastOnlineFetchAt) < 15000) return;
      lastOnlineFetchAt = Date.now();
      fetchToday();
    });
  })();
})();
