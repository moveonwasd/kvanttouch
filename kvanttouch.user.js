// ==UserScript==
// @name         ((квантtouch))
// @namespace    https://moveonwasd.github.io/kvanttouch/
// @version      2.9.17
// @description  Мост для синхронизации AlfaCRM, ERP Квантастика, Контур.Толк и Битрикс24 в едином интерфейсе ((квантtouch))
// @author       Kvantastica
// @updateURL    https://moveonwasd.github.io/kvanttouch/kvanttouch.user.js
// @downloadURL  https://moveonwasd.github.io/kvanttouch/kvanttouch.user.js
// @match        https://moveonwasd.github.io/kvanttouch/*
// @match        https://codeclassonline.s20.online/*
// @match        https://erp.kvantastica.ru/*
// @match        https://*.ktalk.ru/*
// @connect      codeclassonline.s20.online
// @connect      erp.kvantastica.ru
// @connect      ktalk.ru
// @connect      bitrix24.ru
// @connect      b24-giokjj.bitrix24.ru
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        GM_openInTab
// @grant        GM_cookie
// @grant        window.close
// @grant        unsafeWindow
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    const host = window.location.hostname;
    const SCRIPT_VERSION = (typeof GM_info !== 'undefined' && GM_info.script) ? GM_info.script.version : '2.9.17';
    const STORE_KEY = 'kvant_touch_store_v2';

    const CRM_BASE = 'https://codeclassonline.s20.online';
    const ERP_BASE = 'https://erp.kvantastica.ru';
    const READONLY_REASONS = new Set(['3', '4', '5', '6', '7']);

    function gmRequest(options) {
        return new Promise((resolve) => {
            try {
                GM_xmlhttpRequest({
                    method: options.method || 'GET',
                    url: options.url,
                    data: options.data,
                    timeout: options.timeout || 12000,
                    anonymous: false,
                    withCredentials: true,
                    ...(options.cookie ? { cookie: options.cookie } : {}),
                    headers: {
                        'Accept': options.accept || (options.expectJson ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'),
                        ...(options.expectJson !== false || options.xhr ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
                        ...(options.headers || {})
                    },
                    onload: (res) => {
                        const finalUrl = res.finalUrl || options.url;
                        const finalUrlLow = String(finalUrl).toLowerCase();
                        const text = (res.responseText || '').trim();
                        const looksLikeLogin =
                            finalUrlLow.includes('/login') ||
                            finalUrlLow.includes('/signin') ||
                            finalUrlLow.includes('/log-in') ||
                            finalUrlLow.includes('/auth') ||
                            finalUrlLow.includes('auth.kontur') ||
                            finalUrlLow.includes('passport.') ||
                            res.status === 302 ||
                            res.status === 401 ||
                            res.status === 419 ||
                            (Boolean(options.treat403AsAuth) && res.status === 403) ||
                            (options.expectJson && text.startsWith('<'));

                        if (looksLikeLogin) {
                            resolve({ ok: false, authRequired: true, status: res.status, finalUrl });
                            return;
                        }
                        if (res.status < 200 || res.status >= 300) {
                            resolve({ ok: false, authRequired: false, unreachable: res.status >= 500, status: res.status, text, error: `HTTP ${res.status}` });
                            return;
                        }
                        if (options.expectJson) {
                            try {
                                const json = JSON.parse(text);
                                if (options.validate && !options.validate(json)) {
                                    resolve({ ok: false, authRequired: json?.message === 'Unauthenticated.', unreachable: true, error: 'Неожиданный формат ответа' });
                                    return;
                                }
                                resolve({ ok: true, data: json });
                            } catch (e) {
                                resolve({ ok: false, unreachable: true, error: 'Ответ не является JSON' });
                            }
                        } else {
                            resolve({ ok: true, text, finalUrl });
                        }
                    },
                    onerror: () => resolve({ ok: false, unreachable: true, error: 'Ошибка сети' }),
                    ontimeout: () => resolve({ ok: false, unreachable: true, error: `Таймаут (${Math.round((options.timeout || 12000) / 1000)}с)` }),
                    onabort: () => resolve({ ok: false, unreachable: true, error: 'Запрос прерван' })
                });
            } catch (err) {
                resolve({ ok: false, unreachable: true, error: String(err) });
            }
        });
    }

    function getCookie(name) {
        const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
        return m ? decodeURIComponent(m[1]) : null;
    }

    function formatIsoDate(d) {
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }

    const SCHOOL_TZ = 'Europe/Moscow';
    const mskDatePartsFmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: SCHOOL_TZ,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hourCycle: 'h23'
    });

    function getMskIsoDate(input = new Date()) {
        const d = input instanceof Date ? input : new Date(input);
        if (Number.isNaN(d.getTime())) return '';
        const parts = {};
        for (const p of mskDatePartsFmt.formatToParts(d)) {
            if (p.type !== 'literal') parts[p.type] = p.value;
        }
        return `${parts.year}-${parts.month}-${parts.day}`;
    }

    function parseIsoDate(str) {
        if (!str) {
            const msk = getMskIsoDate(new Date());
            const [y, m, d] = msk.split('-').map(Number);
            return new Date(y, m - 1, d);
        }
        const [y, m, d] = str.split('-').map(Number);
        return new Date(y, m - 1, d);
    }

    const isCrmValid = (j) => j && Array.isArray(j.collection);
    const isErpValid = (j) => j && Array.isArray(j.data);

    const crmHeaders = {
        'Referer': `${CRM_BASE}/teacher/1/calendar/index`,
        'Origin': CRM_BASE
    };
    const erpHeaders = {
        'Referer': `${ERP_BASE}/admin/teacher-study`,
        'Origin': ERP_BASE
    };

    // -------------------------------------------------------------------------
    // Balanced-brace JSON extractor for ERP `app_data = {...}`
    // -------------------------------------------------------------------------
    function toArray(v) {
        if (Array.isArray(v)) return v;
        if (v && typeof v === 'object') return Object.values(v);
        return [];
    }

    function extractBalancedSlice(src, start) {
        const openCh = src[start];
        const closeCh = openCh === '[' ? ']' : '}';
        let depth = 0;
        let quote = null;
        let escaped = false;
        for (let i = start; i < src.length; i++) {
            const ch = src[i];
            if (quote) {
                if (escaped) escaped = false;
                else if (ch === '\\') escaped = true;
                else if (ch === quote) quote = null;
                continue;
            }
            if (ch === '"' || ch === "'") quote = ch;
            else if (ch === openCh) depth++;
            else if (ch === closeCh) {
                depth--;
                if (depth === 0) return src.slice(start, i + 1);
            }
        }
        return null;
    }

    function parseBalancedJsonFrom(src, braceStart) {
        const slice = extractBalancedSlice(src, braceStart);
        if (!slice) return null;
        try { return JSON.parse(slice); } catch (e) { return null; }
    }

    function extractPropValue(block, propName) {
        // Scan strictly at top-level depth === 1 outside strings
        let depth = 0;
        let quote = null;
        let escaped = false;
        for (let i = 0; i < block.length; i++) {
            const ch = block[i];
            if (quote) {
                if (escaped) escaped = false;
                else if (ch === '\\') escaped = true;
                else if (ch === quote) quote = null;
                continue;
            }
            if (ch === '"' || ch === "'") {
                if (depth === 1) {
                    const rest = block.slice(i + 1);
                    const qm = rest.match(new RegExp(`^${propName}${ch}\\s*:\\s*`));
                    if (qm) {
                        const pos = i + 1 + qm[0].length;
                        return parseValueAt(block, pos);
                    }
                }
                quote = ch;
                continue;
            }
            if (ch === '{' || ch === '[') { depth++; continue; }
            if (ch === '}' || ch === ']') { depth--; continue; }
            if (depth === 1 && (i === 0 || /[,{\s]/.test(block[i - 1]))) {
                const rest = block.slice(i);
                const um = rest.match(new RegExp(`^${propName}\\s*:\\s*`));
                if (um) {
                    return parseValueAt(block, i + um[0].length);
                }
            }
        }
        return undefined;
    }

    function parseValueAt(block, startPos) {
        let pos = startPos;
        while (pos < block.length && /\s/.test(block[pos])) pos++;
        const ch = block[pos];
        if (ch === '{' || ch === '[') {
            const raw = extractBalancedSlice(block, pos);
            if (!raw) return undefined;
            try { return JSON.parse(raw); } catch (e) { return undefined; }
        }
        if (block.slice(pos, pos + 4) === 'true') return true;
        if (block.slice(pos, pos + 5) === 'false') return false;
        if (block.slice(pos, pos + 4) === 'null') return null;
        const num = block.slice(pos).match(/^-?\d+(?:\.\d+)?/);
        if (num) return Number(num[0]);
        return undefined;
    }

    function parseJsObjectLiteralAppData(block) {
        const keys = ['schedule', 'course', 'lesson', 'group', 'stages', 'journalPresent', 'journalMarked', 'journalsNot', 'journalNot', 'lessonCommunicationsEnabled', 'documents'];
        const out = {};
        for (const k of keys) {
            const val = extractPropValue(block, k);
            if (val !== undefined) out[k] = val;
        }
        if (out.schedule || out.lesson || out.stages || out.journalPresent || out.journalMarked || out.journalsNot || out.journalNot) {
            return out;
        }
        return null;
    }

    function extractAppDataObject(html) {
        const re = /(?:window\.|(?:var|let|const)\s+)?app_data\s*=\s*/g;
        let match;
        let fallbackObj = null;

        while ((match = re.exec(html)) !== null) {
            let pos = match.index + match[0].length;
            while (pos < html.length && /\s/.test(html[pos])) pos++;

            let obj = null;
            if (html[pos] === '{') {
                // First try strict JSON, then safely parse ERP's unquoted-key JS object literal
                obj = parseBalancedJsonFrom(html, pos);
                if (!obj) {
                    const rawBlock = extractBalancedSlice(html, pos);
                    if (rawBlock) obj = parseJsObjectLiteralAppData(rawBlock);
                }
            } else if (html.slice(pos, pos + 11) === 'JSON.parse(') {
                const quotePos = pos + 11;
                const q = html[quotePos];
                if (q === "'" || q === '"') {
                    let end = quotePos + 1;
                    let esc = false;
                    while (end < html.length) {
                        const c = html[end];
                        if (esc) esc = false;
                        else if (c === '\\') esc = true;
                        else if (c === q) break;
                        end++;
                    }
                    const raw = html.slice(quotePos + 1, end);
                    try {
                        const unesc = q === '"'
                            ? JSON.parse(`"${raw}"`)
                            : raw.replace(/\\(['"\\nrtbfv])/g, (m, c) => ({ "'": "'", '"': '"', '\\': '\\', n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' }[c] || c));
                        obj = JSON.parse(unesc);
                    } catch (e) { obj = null; }
                }
            }

            if (obj && typeof obj === 'object') {
                if (obj.schedule || obj.lesson || obj.stages || obj.journalPresent || obj.journalMarked || obj.journalsNot) {
                    return obj;
                }
                if (!fallbackObj && Object.keys(obj).length > 0) fallbackObj = obj;
            }
        }
        return fallbackObj;
    }

    function parsePopoverHtml(html) {
        const result = { students: {}, groupId: null };
        if (!html) return result;
        try {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const groupLink = doc.querySelector('a[href*="/group/view?id="]');
            if (groupLink) {
                const gm = groupLink.getAttribute('href').match(/id=(\d+)/);
                if (gm) result.groupId = gm[1];
            }
            const links = doc.querySelectorAll('.popover-participants-container a[href*="/customer/view"]');
            links.forEach((link) => {
                const hm = (link.getAttribute('href') || '').match(/id=(\d+)/);
                if (!hm) return;
                const cid = hm[1];
                if (result.students[cid]) return;

                // Pick only the immediate row (li or parent div containing exactly this link)
                const parent = link.closest('li') || link.parentElement;
                const rowText = (parent && parent.querySelectorAll('a[href*="/customer/view"]').length === 1
                    ? parent.textContent
                    : link.textContent || ''
                ).replace(/\s+/g, ' ').trim();

                const balMatch = rowText.match(/\((-?\d+)\s*ост(?:,\s*([\d.]+))?\)/i);
                const pauseMatch = rowText.match(/\(пауза\s*([^)]+)\)/i);
                const isPaused = Boolean(
                    pauseMatch ||
                    link.classList.contains('text-muted') ||
                    (parent && parent.querySelectorAll('a[href*="/customer/view"]').length === 1 && parent.querySelector('.ion-ios-pause'))
                );
                result.students[cid] = {
                    balance: balMatch ? Number(balMatch[1]) : null,
                    balanceUntil: balMatch && balMatch[2] ? balMatch[2] : null,
                    paused: isPaused,
                    pauseRange: pauseMatch ? pauseMatch[1].trim() : null
                };
            });
        } catch (e) {}
        return result;
    }

    function parseAppDataFromHtml(html) {
        if (!html || !html.includes('app_data')) return null;
        try {
            const appData = extractAppDataObject(html);
            if (!appData) return null;
            const lesson = appData.lesson || {};
            const schedule = appData.schedule || {};
            const docs = [];
            const seenUrls = new Set();

            const pushDoc = (slot, rawLink) => {
                if (!rawLink) return;
                const raw = String(rawLink).trim();
                if (!raw || seenUrls.has(raw)) return;
                seenUrls.add(raw);
                const isPres = slot === 'presentation';
                const isMan = slot === 'training_manual';
                const encoded = btoa(unescape(encodeURIComponent(raw)));
                docs.push({
                    slot,
                    url: raw.startsWith('http')
                        ? `${ERP_BASE}/admin/teacher-study-document-view/?document=${encodeURIComponent(encoded)}&type=${isPres ? 'pres' : (isMan ? 'man' : slot)}`
                        : `${ERP_BASE}${raw.startsWith('/') ? '' : '/'}${raw}`,
                    directUrl: raw
                });
            };

            ['blanks', 'finished_project', 'presentation', 'training_manual', 'workbook'].forEach((slot) => {
                pushDoc(slot, lesson[`${slot}_link`] || lesson[`file_${slot}`] || appData[`${slot}_link`] || appData[`file_${slot}`]);
            });

            // Also support array-style documents/materials if returned by newer ERP templates
            toArray(lesson.documents || appData.documents).forEach((d) => {
                if (!d) return;
                pushDoc(d.type || d.slot || 'doc', d.url || d.link || d.file);
            });

            const presDoc = docs.find((d) => d.slot === 'presentation') || null;
            const stagesArr = toArray(appData.stages).length > 0 ? toArray(appData.stages) : toArray(lesson.stages);
            const presentList = toArray(appData.journalPresent).length > 0
                ? toArray(appData.journalPresent)
                : toArray(appData.journalMarked);
            const absentList = toArray(appData.journalsNot).length > 0
                ? toArray(appData.journalsNot)
                : toArray(appData.journalNot);

            const extractErpStudentName = (s) => {
                const u = s.user || s.student || {};
                const last = String(u.last_name || s.last_name || '').trim();
                const first = String(u.first_name || s.first_name || '').trim();
                const middle = String(u.middle_name || s.middle_name || '').trim();
                const rawName = String(u.name || u.full_name || s.full_name || s.fio || s.student_name || s.name || '').trim();
                if (last && rawName && !rawName.toLowerCase().includes(last.toLowerCase())) {
                    return [last, rawName, middle].filter(Boolean).join(' ').trim();
                }
                if (rawName) return rawName;
                return [last, first, middle].filter(Boolean).join(' ').trim();
            };

            const students = [
                ...presentList.map((s) => ({ ...s, connected: true })),
                ...absentList.map((s) => ({ ...s, connected: false }))
            ].map((s) => ({
                userId: s.user_id || s.user?.id || s.id || null,
                journalId: s.journalId || s.journal_id || null,
                name: extractErpStudentName(s),
                connected: s.connected,
                coinsTotal: Number(s.coins ?? s.total_coins ?? 0) || 0,
                coinsLesson: Number(s.coinsLesson ?? s.lesson_coins ?? 0) || 0
            })).filter((s) => s.name);

            const hasKnownPayload = Boolean(
                appData.schedule ||
                appData.lesson ||
                stagesArr.length > 0 ||
                docs.length > 0 ||
                students.length > 0
            );
            if (!hasKnownPayload) return null;

            return {
                scheduleId: String(schedule.id || ''),
                flag: Boolean(schedule.flag),
                selfServiceAllowed: schedule.self_service_allowed !== false,
                startAt: schedule.start_at || null,
                endAt: schedule.end_at || null,
                lessonCommunicationsEnabled: Boolean(appData.lessonCommunicationsEnabled),
                hasLessonData: Boolean(lesson.title || docs.length > 0 || stagesArr.length > 0),
                hasMaterials: docs.length > 0 || stagesArr.length > 0,
                presentationUrl: presDoc ? presDoc.url : null,
                materialsCount: docs.length,
                stagesCount: stagesArr.length,
                students,
                _keys: Object.keys(appData)
            };
        } catch (e) {
            return null;
        }
    }

    // -------------------------------------------------------------------------
    // Same-origin ERP Tab Bridge Fallback
    // -------------------------------------------------------------------------
    // Serialized queue so overlapping ERP tab-bridge calls NEVER overwrite kvant_erp_req_v3
    let erpBridgeQueue = Promise.resolve();
    let erpGmAuthBypassUntil = 0;

    function callErpTabBridge(action, payload) {
        const runOne = () => new Promise((resolve) => {
            const reqId = `erp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            let settled = false;
            let bgTab = null;
            let listenerId = null;
            let openTimer = null;
            let hardTimer = null;

            const cleanup = () => {
                if (listenerId !== null) {
                    try { GM_removeValueChangeListener(listenerId); } catch (e) {}
                }
                if (openTimer) clearTimeout(openTimer);
                if (hardTimer) clearTimeout(hardTimer);
                try {
                    const curReq = GM_getValue('kvant_erp_req_v3', null);
                    if (curReq && curReq.reqId === reqId) GM_deleteValue('kvant_erp_req_v3');
                } catch (e) {}
                if (bgTab && typeof bgTab.close === 'function') {
                    try { bgTab.close(); } catch (e) {}
                }
            };

            listenerId = GM_addValueChangeListener('kvant_erp_res_v3', (name, oldVal, newVal) => {
                if (settled || !newVal || newVal.reqId !== reqId) return;
                settled = true;
                cleanup();
                try { GM_setValue('kvant_erp_res_v3', null); } catch (e) {}
                resolve(newVal.result);
            });

            GM_setValue('kvant_erp_req_v3', { reqId, action, payload, ts: Date.now() });

            const isMutating = action === 'SAVE_COINS' || action === 'START' || action === 'FINISH' || action === 'DELETE_COIN';
            openTimer = setTimeout(() => {
                if (settled || typeof GM_openInTab !== 'function') return;
                // Do not spawn a second tab if an existing ERP tab has already claimed this mutating request
                if (isMutating) {
                    try {
                        const claims = GM_getValue('kvant_erp_claims_v3', {});
                        if (claims && claims[reqId]) return;
                    } catch (e) {}
                }
                try {
                    const encoded = encodeURIComponent(JSON.stringify({ reqId, action, payload }));
                    bgTab = GM_openInTab(`${ERP_BASE}/admin/teacher-study#kvant_sync=${encoded}`, {
                        active: false, insert: false, setParent: true
                    });
                } catch (e) {}
            }, isMutating ? 900 : 600);

            hardTimer = setTimeout(() => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(null);
            }, 18000);
        });
        const next = erpBridgeQueue.then(runOne, runOne);
        erpBridgeQueue = next.catch(() => {});
        return next;
    }

    async function fetchAllErpPages(baseUrl, stopFn, hdrs = erpHeaders) {
        let res = await gmRequest({ url: `${baseUrl}?page=1`, expectJson: true, validate: isErpValid, headers: hdrs });
        if (!res.ok) return res;
        let page = 1;
        let stoppedEarly = false;
        while (res.data?.links?.next && page < 8) {
            const list = res.data.data || [];
            if (stopFn && list.length > 0 && stopFn(list[list.length - 1])) { stoppedEarly = true; break; }
            let nextUrl = '';
            try {
                const u = new URL(res.data.links.next, ERP_BASE);
                if (u.origin !== ERP_BASE) break;
                nextUrl = u.href;
            } catch (e) { break; }
            page++;
            const nextRes = await gmRequest({ url: nextUrl, expectJson: true, validate: isErpValid, headers: hdrs });
            if (!nextRes.ok) {
                return { ok: true, partial: true, error: `Ошибка загрузки стр. ${page} ERP`, data: res.data };
            }
            res.data.data = list.concat(nextRes.data.data || []);
            res.data.links = nextRes.data.links;
        }
        if (!stoppedEarly && res.data?.links?.next) {
            return { ok: true, partial: true, error: 'Загружены не все страницы ERP', data: res.data };
        }
        return res;
    }

    const TALK_AUTH_KEY = 'kvant_talk_auth_v1';

    function getCachedTalkAuth(talkOrigin) {
        const cached = GM_getValue(TALK_AUTH_KEY, null);
        if (!cached || !cached.auth || cached.origin !== talkOrigin) return null;
        if (cached.expiresAt && Date.now() >= cached.expiresAt - 15000) return null;
        return cached;
    }

    function clearCachedTalkAuth(talkOrigin) {
        const cached = GM_getValue(TALK_AUTH_KEY, null);
        if (cached && cached.origin === talkOrigin) {
            try { GM_deleteValue(TALK_AUTH_KEY); } catch (e) {}
        }
    }

    async function talkRequest(talkOrigin, url, options = {}) {
        const cached = getCachedTalkAuth(talkOrigin);
        const headers = {
            'Accept': 'application/json',
            'X-Platform': 'web',
            ...(cached ? { 'Authorization': cached.auth } : {}),
            ...(options.headers || {})
        };
        const res = await gmRequest({
            ...options,
            url,
            headers
        });
        if (res.status === 401) {
            console.warn('[kvanttouch] talkRequest 401:', { hasCachedToken: Boolean(cached), path: url.replace(talkOrigin, '') });
            if (cached) clearCachedTalkAuth(talkOrigin);
        }
        return res;
    }

    async function checkTalkAuth(talkUrl) {
        if (!talkUrl) return null;
        let talkOrigin = null;
        try {
            const u = new URL(String(talkUrl).trim());
            if (u.protocol === 'https:' && (u.hostname === 'ktalk.ru' || u.hostname.endsWith('.ktalk.ru'))) {
                talkOrigin = u.origin;
            }
        } catch (e) {}
        if (!talkOrigin) return null;
        const cached = getCachedTalkAuth(talkOrigin);
        const [mineRes, allRes] = await Promise.all([
            talkRequest(talkOrigin, `${talkOrigin}/api/recordings?skip=0&top=1&initiator=true`, { expectJson: true, timeout: 8000 }),
            talkRequest(talkOrigin, `${talkOrigin}/api/recordings?skip=0&top=1&initiator=false`, { expectJson: true, timeout: 8000 })
        ]);
        if (mineRes.ok || allRes.ok) return true;
        // If we had a cached Bearer token and it returned 401, session truly expired.
        if (cached && (mineRes.status === 401 || allRes.status === 401)) return false;
        // Otherwise, Kontur.Talk requires its SPA Bearer token (captured when visiting *.ktalk.ru once).
        console.warn('[kvanttouch] checkTalkAuth inconclusive (no cached token or non-401):', {
            hasCachedToken: Boolean(cached),
            mine: { status: mineRes.status, auth: mineRes.authRequired },
            all: { status: allRes.status, auth: allRes.authRequired }
        });
        return null;
    }

    async function fetchScheduleData(dateStr, horizonDays = 1, talkUrl = '') {
        const d = parseIsoDate(dateStr);
        const today = formatIsoDate(d);
        const endDate = new Date(d);
        endDate.setDate(endDate.getDate() + Math.max(1, Number(horizonDays) || 1));
        const rangeEnd = formatIsoDate(endDate);

        const csrf = await getErpCsrfToken(false);
        const erpListHdrs = { ...erpHeaders, ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}) };

        let [crm, erpStudy, erpArchive, talkAuthOk] = await Promise.all([
            gmRequest({
                url: `${CRM_BASE}/teacher/1/calendar/fetch?start=${today}&end=${rangeEnd}&page=1`,
                expectJson: true,
                treat403AsAuth: true,
                validate: isCrmValid,
                headers: crmHeaders
            }),
            fetchAllErpPages(`${ERP_BASE}/api/admin/teacher/study`, (last) => (last.date_start || '').slice(0, 10) > rangeEnd, erpListHdrs),
            fetchAllErpPages(`${ERP_BASE}/api/admin/teacher/study/archive`, (last) => (last.date_start || '').slice(0, 10) < today, erpListHdrs),
            checkTalkAuth(talkUrl)
        ]);

        if ((!erpStudy.ok && erpStudy.authRequired) || (!erpArchive.ok && erpArchive.authRequired)) {
            const bridge = await callErpTabBridge('FETCH_LISTS', { today, rangeEnd });
            if (bridge) {
                erpStudy = bridge.erpStudy;
                erpArchive = bridge.erpArchive;
            } else {
                // Bridge timed out — do NOT falsely report "not logged in"
                const timeoutErr = { ok: false, unreachable: true, error: 'Таймаут ответа от вкладки ERP' };
                if (!erpStudy.ok && erpStudy.authRequired) erpStudy = timeoutErr;
                if (!erpArchive.ok && erpArchive.authRequired) erpArchive = timeoutErr;
            }
        }

        // Fetch popovers for selected date's CRM lessons (balances + paused flags)
        const popovers = {};
        if (crm.ok && Array.isArray(crm.data.collection)) {
            const targetCrm = crm.data.collection.filter((c) => c.date === today);
            await Promise.all(targetCrm.map(async (c) => {
                const pop = await gmRequest({
                    url: `${CRM_BASE}/common/1/ajax/popover?module=teacher&id=${c.id}&regular=0&date=${today}`,
                    expectJson: false,
                    xhr: true,
                    headers: crmHeaders
                });
                if (pop.ok) popovers[String(c.id)] = parsePopoverHtml(pop.text);
            }));
        }

        // Fetch app_data when either study OR archive succeeded (no 16-lesson cap)
        const details = {};
        const erpPool = [
            ...(erpStudy.ok ? (erpStudy.data.data || []) : []),
            ...(erpArchive.ok ? (erpArchive.data.data || []) : [])
        ];
        const seenSids = new Set();
        const neededDetails = erpPool.filter((e) => {
            const sid = String(e.scheduleId || e.id);
            if (seenSids.has(sid)) return false;
            const ed = (e.date_start || '').slice(0, 10);
            const needed = ed === today;
            if (needed) seenSids.add(sid);
            return needed;
        });

        if ((erpStudy.ok || erpArchive.ok) && neededDetails.length > 0) {
            await Promise.all(neededDetails.map(async (e) => {
                const sid = String(e.scheduleId || e.id);
                const page = await gmRequest({
                    url: `${ERP_BASE}/admin/teacher-study/${sid}`,
                    expectJson: false,
                    headers: erpHeaders
                });
                if (page.ok) {
                    const parsed = parseAppDataFromHtml(page.text);
                    if (parsed) {
                        details[sid] = parsed;
                        if (!parsed.hasMaterials || parsed.students.length === 0) {
                            console.warn(`[kvanttouch] ERP ${sid}: mats=${parsed.materialsCount} stages=${parsed.stagesCount} students=${parsed.students.length}`, parsed._keys);
                        }
                    } else {
                        console.warn(`[kvanttouch] ERP ${sid}: failed to parse app_data (htmlLen=${(page.text || '').length})`);
                    }
                }
            }));
        }

        return {
            date: today,
            scriptVersion: SCRIPT_VERSION,
            crm,
            erpStudy,
            erpArchive,
            popovers,
            details,
            talkAuthOk
        };
    }

    // -------------------------------------------------------------------------
    // Mutating Actions (Fresh Read Before Write!)
    // -------------------------------------------------------------------------
    function resolveUrl(base, rawAction, fallbackPath) {
        const act = rawAction || fallbackPath;
        return /^https?:\/\//i.test(act) ? act : `${base}${act.startsWith('/') ? '' : '/'}${act}`;
    }

    function serializeForm(form, overridesFn) {
        const fd = new URLSearchParams();
        form.querySelectorAll('input, select, textarea').forEach((el) => {
            if (!el.name || el.disabled) return;
            if (el.type === 'submit' || el.type === 'button' || el.type === 'reset') return;
            if (overridesFn && overridesFn(el, fd) === true) return;
            // SAFETY: Never send empty customer_ids/client_ids/group_ids from Select2/AJAX fields (wipes students in AlfaCRM!)
            if (/\[?(customer_ids|client_ids|group_ids)\]?(\[\])?$/i.test(el.name)) {
                if (el.tagName === 'SELECT' && el.multiple) {
                    if (!el.selectedOptions || el.selectedOptions.length === 0) return;
                } else if (!String(el.value || '').trim()) {
                    return;
                }
            }
            if (el.type === 'checkbox' || el.type === 'radio') {
                if (el.checked) fd.append(el.name, el.value || '1');
            } else if (el.tagName === 'SELECT' && el.multiple) {
                Array.from(el.selectedOptions).forEach((opt) => fd.append(el.name, opt.value || ''));
            } else {
                fd.append(el.name, el.value || '');
            }
        });
        return fd;
    }

    function checkCrmAjaxResponse(res) {
        if (!res.ok) return res;
        const txt = (res.text || '').trim();
        if (txt.startsWith('{')) {
            try {
                const j = JSON.parse(txt);
                if (j.success === false || j.status === 'error') {
                    return { ok: false, error: j.message || j.error || 'CRM отклонила действие' };
                }
            } catch (e) {}
        }
        return res;
    }

    async function crmChangeStatus(lessonId, status) {
        const res = await gmRequest({
            url: `${CRM_BASE}/teacher/1/calendar/status?id=${lessonId}&status=${status}`,
            expectJson: false,
            xhr: true,
            headers: crmHeaders
        });
        return checkCrmAjaxResponse(res);
    }

    async function crmReturnToPlanned(lessonId, currentStatus) {
        if (String(currentStatus) === '3') {
            const res = await gmRequest({
                url: `${CRM_BASE}/teacher/1/calendar/done-to-planned?id=${lessonId}`,
                expectJson: false,
                xhr: true,
                headers: crmHeaders
            });
            return checkCrmAjaxResponse(res);
        }
        return crmChangeStatus(lessonId, 1);
    }

    async function crmCancelWithNote(lessonId, noteText) {
        // SAFETY: Do NOT POST /teacher/1/calendar/update here — its Select2/multi-select
        // customer_ids[] / group_ids[] fields wipe students from the lesson in AlfaCRM.
        // Only change lesson status directly, identical to native AlfaCRM cancel action.
        return crmChangeStatus(lessonId, 2);
    }

    async function crmConductLesson(lessonId, lessonData) {
        const formRes = await gmRequest({
            url: `${CRM_BASE}/teacher/1/lesson/update?id=${lessonId}&init=1`,
            expectJson: false,
            xhr: true,
            headers: crmHeaders
        });
        if (!formRes.ok) return formRes;
        const doc = new DOMParser().parseFromString(formRes.text, 'text/html');
        const form = doc.querySelector('form.lesson-done-form') || doc.querySelector('form');
        if (!form) return { ok: false, error: 'Не найдена форма проведения в CRM' };

        const studentMap = lessonData?.students || {};
        const fd = serializeForm(form, (el, out) => {
            if (el.name.endsWith('[note]') && typeof lessonData?.note === 'string') {
                out.append(el.name, lessonData.note);
                return true;
            }
            if (el.name.endsWith('[custom_temauroka]') && lessonData?.topic) {
                out.append(el.name, lessonData.topic);
                return true;
            }
            if (el.name.endsWith('[custom_videouroka]') && lessonData?.videoUrl) {
                out.append(el.name, lessonData.videoUrl);
                return true;
            }
            if (el.name.endsWith('[duration]') && Number(lessonData?.durationMin) > 0) {
                out.append(el.name, String(Number(lessonData.durationMin)));
                return true;
            }
            if (el.name.endsWith('[time_to]') && lessonData?.newEndTime) {
                out.append(el.name, String(lessonData.newEndTime));
                return true;
            }
            const attendMatch = el.name.match(/\[details_attends\]\[(\d+)\]/);
            if (attendMatch) {
                const cid = attendMatch[1];
                if (studentMap[cid] !== undefined) {
                    if (el.type === 'hidden') out.append(el.name, '0');
                    else if (studentMap[cid].present) out.append(el.name, el.value || '1');
                    return true;
                }
            }
            const reasonMatch = el.name.match(/\[details_reason_ids\]\[(\d+)\]/);
            if (reasonMatch) {
                const cid = reasonMatch[1];
                // Preserve read-only system reasons (3..7: freeze/pause/hold/delayed)
                if (READONLY_REASONS.has(String(el.value))) {
                    out.append(el.name, el.value);
                    return true;
                }
                if (studentMap[cid]?.reasonId && !READONLY_REASONS.has(String(studentMap[cid].reasonId))) {
                    out.append(el.name, String(studentMap[cid].reasonId));
                    return true;
                }
            }
            const noteMatch = el.name.match(/\[details_notes\]\[(\d+)\]/);
            if (noteMatch) {
                const cid = noteMatch[1];
                if (typeof studentMap[cid]?.studentNote === 'string') {
                    out.append(el.name, studentMap[cid].studentNote);
                    return true;
                }
            }
            return false;
        });

        // CRITICAL SAFETY: Preserve/refuse empty customer_ids & group_ids so AlfaCRM never wipes students to "(пусто)"
        const allFieldNames = Array.from(form.querySelectorAll('input, select, textarea')).map((el) => el.name || '');
        const hasCustField = allFieldNames.find((n) => /\[?(customer_ids|client_ids)\]?\[\]$/i.test(n))
            || allFieldNames.find((n) => /\[?(customer_ids|client_ids)\]?$/i.test(n));
        const hasGroupField = allFieldNames.find((n) => /\[?group_ids\]?\[\]$/i.test(n))
            || allFieldNames.find((n) => /\[?group_ids\]?$/i.test(n));
        const sentCustIds = Array.from(fd.keys()).filter((k) => /\[?(customer_ids|client_ids)\]?(\[\])?$/i.test(k)).flatMap((k) => fd.getAll(k)).filter(Boolean);
        const sentGroupIds = Array.from(fd.keys()).filter((k) => /\[?group_ids\]?(\[\])?$/i.test(k)).flatMap((k) => fd.getAll(k)).filter(Boolean);
        const numericCids = Object.keys(studentMap).filter((cid) => /^\d+$/.test(cid));

        if (hasCustField && sentCustIds.length === 0 && sentGroupIds.length === 0 && numericCids.length > 0) {
            // Re-attach known CRM student IDs so AlfaCRM preserves the roster
            numericCids.forEach((cid) => fd.append(hasCustField, cid));
            console.warn('[kvanttouch] crmConductLesson restored missing customer_ids:', hasCustField, numericCids);
        }

        const finalCustIds = Array.from(fd.keys()).filter((k) => /\[?(customer_ids|client_ids)\]?(\[\])?$/i.test(k)).flatMap((k) => fd.getAll(k)).filter(Boolean);
        const finalGroupIds = Array.from(fd.keys()).filter((k) => /\[?group_ids\]?(\[\])?$/i.test(k)).flatMap((k) => fd.getAll(k)).filter(Boolean);

        console.log('[kvanttouch] crmConductLesson POST fields:', {
            lessonId,
            keys: Array.from(new Set(Array.from(fd.keys()))),
            hasCustField: hasCustField || null,
            hasGroupField: hasGroupField || null,
            finalCustIds,
            finalGroupIds,
            hasAttends: Array.from(fd.keys()).some((k) => k.includes('details_attends'))
        });

        // Hard refuse: never submit lesson/update if both customer_ids and group_ids are missing when students exist
        if ((hasCustField || hasGroupField) && finalCustIds.length === 0 && finalGroupIds.length === 0 && numericCids.length > 0) {
            return {
                ok: false,
                error: 'Остановлено для безопасности: форма CRM не вернула список учеников/группы. Проведите урок вручную в AlfaCRM.'
            };
        }

        const postRes = await gmRequest({
            method: 'POST',
            url: resolveUrl(CRM_BASE, form.getAttribute('action'), `/teacher/1/lesson/update?id=${lessonId}`),
            data: fd.toString(),
            xhr: true,
            headers: { ...crmHeaders, 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        return checkCrmAjaxResponse(postRes);
    }

    function parseCrmLessonForm(html) {
        if (!html) return null;
        try {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const form = doc.querySelector('form.lesson-done-form') || doc.querySelector('form');
            if (!form) return null;
            const out = { note: '', topic: '', videoUrl: '', students: {} };
            const ensureSt = (cid) => {
                if (!out.students[cid]) out.students[cid] = { present: false, reasonId: '2', studentNote: '' };
                return out.students[cid];
            };
            form.querySelectorAll('input, select, textarea').forEach((el) => {
                const name = el.name || '';
                if (name.endsWith('[note]')) out.note = el.value || '';
                else if (name.endsWith('[custom_temauroka]')) out.topic = el.value || '';
                else if (name.endsWith('[custom_videouroka]')) out.videoUrl = el.value || '';
                else {
                    const am = name.match(/\[details_attends\]\[(\d+)\]/);
                    if (am && el.type === 'checkbox') { ensureSt(am[1]).present = Boolean(el.checked); return; }
                    const rm = name.match(/\[details_reason_ids\]\[(\d+)\]/);
                    if (rm) { ensureSt(rm[1]).reasonId = el.value || '2'; return; }
                    const nm = name.match(/\[details_notes\]\[(\d+)\]/);
                    if (nm) { ensureSt(nm[1]).studentNote = el.value || ''; }
                }
            });
            return out;
        } catch (e) {
            return null;
        }
    }

    async function fetchLessonLiveState(payload) {
        const { crmId, status, scheduleId } = payload || {};
        const result = { ok: true, crm: null, erpDetail: null, erpAuthRequired: false, erpUnreachable: false };
        const tasks = [];
        if (crmId) {
            tasks.push((async () => {
                const url = String(status) === '3'
                    ? `${CRM_BASE}/teacher/1/lesson/update?id=${crmId}`
                    : `${CRM_BASE}/teacher/1/lesson/update?id=${crmId}&init=1`;
                const r = await gmRequest({ url, expectJson: false, xhr: true, headers: crmHeaders });
                if (r.ok) result.crm = parseCrmLessonForm(r.text);
            })());
        }
        if (scheduleId) {
            tasks.push((async () => {
                let r = await gmRequest({
                    url: `${ERP_BASE}/admin/teacher-study/${scheduleId}`,
                    expectJson: false,
                    headers: erpHeaders
                });
                if (!r.ok && r.authRequired) {
                    const bridge = await callErpTabBridge('FETCH_DETAIL', { scheduleId });
                    if (bridge) r = bridge;
                }
                if (r.ok && (r.text || r.html)) {
                    const parsed = parseAppDataFromHtml(r.text || r.html);
                    if (parsed) result.erpDetail = parsed;
                } else {
                    result.erpAuthRequired = Boolean(r.authRequired);
                    result.erpUnreachable = Boolean(r.unreachable);
                }
            })());
        }
        await Promise.all(tasks);
        return result;
    }

    async function erpApiWithFallback(action, payload, xhrFn) {
        let res = await xhrFn(false);
        if (!res.ok && res.status === 419) {
            cachedErpCsrf = null;
            cachedErpCsrfAt = 0;
            res = await xhrFn(true);
        }
        if (!res.ok && res.authRequired) {
            const bridge = await callErpTabBridge(action, payload);
            if (bridge) return bridge;
        }
        return res;
    }

    async function erpStartLesson(scheduleId) {
        const sid = encodeURIComponent(String(scheduleId ?? ''));
        return erpApiWithFallback('START', { scheduleId }, async (forceCsrf) => {
            const csrf = await getErpCsrfToken(forceCsrf);
            return gmRequest({
                method: 'POST',
                url: `${ERP_BASE}/api/admin/teacher/study/lessons/${sid}`,
                expectJson: true,
                headers: { ...erpHeaders, ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}) }
            });
        });
    }

    async function erpFinishLesson(scheduleId, lessonCommunicationsEnabled, force = false) {
        const sid = encodeURIComponent(String(scheduleId ?? ''));
        return erpApiWithFallback('FINISH', { scheduleId, lessonCommunicationsEnabled, force: Boolean(force) }, async (forceCsrf) => {
            const csrf = await getErpCsrfToken(forceCsrf);
            if (lessonCommunicationsEnabled) {
                await gmRequest({
                    url: `${ERP_BASE}/api/admin/teacher/study/lessons/${sid}/summary`,
                    expectJson: true,
                    headers: { ...erpHeaders, ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}) }
                });
            }
            const res = await gmRequest({
                method: 'POST',
                url: `${ERP_BASE}/api/admin/teacher/study/lessons/${sid}/finish${force ? '?force' : ''}`,
                data: JSON.stringify({ summary_message: '', skip_summary: true }),
                expectJson: true,
                headers: { ...erpHeaders, 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}) }
            });
            if (!res.ok && res.status === 449 && !force) {
                return { ok: false, needsForce: true, status: 449, error: 'ERP требует подтвердить принудительное завершение' };
            }
            return res;
        });
    }

    async function erpListCoins(userId, journalId) {
        const uid = encodeURIComponent(String(userId ?? ''));
        const jid = encodeURIComponent(String(journalId ?? ''));
        return erpApiWithFallback('LIST_COINS', { userId, journalId }, async (forceCsrf) => {
            const csrf = await getErpCsrfToken(forceCsrf);
            return gmRequest({
                url: `${ERP_BASE}/api/admin/coin/list/user/${uid}/journal/${jid}`,
                expectJson: true,
                headers: { ...erpHeaders, ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}) }
            });
        });
    }

    async function erpDeleteCoin(coinId, userId) {
        const cid = encodeURIComponent(String(coinId ?? ''));
        const uid = encodeURIComponent(String(userId ?? ''));
        return erpApiWithFallback('DELETE_COIN', { coinId, userId }, async (forceCsrf) => {
            const csrf = await getErpCsrfToken(forceCsrf);
            return gmRequest({
                url: `${ERP_BASE}/api/admin/coin/delete/${cid}/${uid}`,
                expectJson: true,
                headers: { ...erpHeaders, ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}) }
            });
        });
    }

    const handledSaveReqs = new Map(); // reqId -> ts (in-process dedupe)

    let cachedErpCsrf = null;
    let cachedErpCsrfAt = 0;
    let erpCsrfPromise = null;

    async function getErpCookieInfo() {
        if (typeof GM_cookie === 'undefined' || typeof GM_cookie.list !== 'function') return { cookie: '', xsrf: '' };
        return new Promise((resolve) => {
            try {
                GM_cookie.list({ url: ERP_BASE }, (cookies, err) => {
                    if (err || !Array.isArray(cookies)) { resolve({ cookie: '', xsrf: '' }); return; }
                    const cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
                    const xsrfObj = cookies.find((c) => c.name === 'XSRF-TOKEN');
                    const xsrf = xsrfObj ? decodeURIComponent(xsrfObj.value) : '';
                    resolve({ cookie, xsrf });
                });
            } catch (e) {
                resolve({ cookie: '', xsrf: '' });
            }
        });
    }

    async function getErpCsrfToken(force = false, cookieHeader = '') {
        if (!force && cachedErpCsrf && (Date.now() - cachedErpCsrfAt) < 30 * 60 * 1000) return cachedErpCsrf;
        if (!force && erpCsrfPromise) return erpCsrfPromise;
        const p = (async () => {
            const r = await gmRequest({
                url: `${ERP_BASE}/admin/teacher-study`,
                expectJson: false,
                ...(cookieHeader ? { cookie: cookieHeader } : {}),
                headers: erpHeaders
            });
            if (!r.ok || !r.text) return '';
            const m = r.text.match(/<meta\s+name=["']csrf-token["']\s+content=["']([^"']+)["']/i)
                || r.text.match(/content=["']([^"']+)["']\s+name=["']csrf-token["']/i);
            if (m && m[1]) {
                cachedErpCsrf = m[1];
                cachedErpCsrfAt = Date.now();
                return cachedErpCsrf;
            }
            return '';
        })();
        erpCsrfPromise = p;
        try {
            return await p;
        } finally {
            if (erpCsrfPromise === p) erpCsrfPromise = null;
        }
    }

    async function erpSaveCoins(userId, journalId, formObj, reqId) {
        const now = Date.now();
        for (const [k, ts] of handledSaveReqs) {
            if (now - ts > 15000) handledSaveReqs.delete(k);
        }
        const dedupeKey = reqId ? `req:${reqId}` : `sig:${userId}:${journalId}:${JSON.stringify(formObj)}`;
        if (handledSaveReqs.has(dedupeKey)) {
            console.warn('[kvanttouch] BLOCKED duplicate erpSaveCoins:', dedupeKey);
            return { ok: true, skippedDuplicate: true };
        }
        handledSaveReqs.set(dedupeKey, now);
        console.log('[kvanttouch] erpSaveCoins EXEC:', { userId, journalId, reqId, formObj, scriptVer: SCRIPT_VERSION });
        let gmRes;
        try {
            gmRes = await erpApiWithFallback('SAVE_COINS', { userId, journalId, form: formObj }, async (forceCsrf) => {
                const { cookie, xsrf } = await getErpCookieInfo();
                const csrf = await getErpCsrfToken(forceCsrf, cookie);
                const hdrs = {
                    ...erpHeaders,
                    'Content-Type': 'application/json',
                    ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}),
                    ...(xsrf ? { 'X-XSRF-TOKEN': xsrf } : {})
                };
                const r = await gmRequest({
                    method: 'POST',
                    url: `${ERP_BASE}/api/admin/coin/add-form`,
                    data: JSON.stringify({ form: formObj, user_id: userId, journal_id: journalId }),
                    expectJson: true,
                    ...(cookie ? { cookie } : {}),
                    headers: hdrs
                });
                if (r.ok && (r.data?.success === false || r.data?.error)) {
                    return { ok: false, status: r.status, data: r.data, error: String(r.data.error || r.data.message || 'Ошибка ERP') };
                }
                console.log('[kvanttouch] erpSaveCoins gmRequest result:', { ok: r.ok, status: r.status, authRequired: r.authRequired, hasCsrf: Boolean(csrf), hasCookie: Boolean(cookie), error: r.error });
                return r;
            });
        } catch (err) {
            handledSaveReqs.delete(dedupeKey);
            throw err;
        }
        if (!gmRes?.ok) handledSaveReqs.delete(dedupeKey);
        console.log('[kvanttouch] erpSaveCoins FINAL result:', { ok: gmRes?.ok, status: gmRes?.status, data: gmRes?.data });
        return gmRes;
    }

    async function bitrixCall(webhookBase, method, params) {
        if (!webhookBase) return { ok: false, error: 'Не указан вебхук Битрикс24' };
        let parsed;
        try { parsed = new URL(webhookBase); } catch (e) { return { ok: false, error: 'Некорректный URL вебхука Б24' }; }
        if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.bitrix24.ru')) {
            return { ok: false, error: 'Вебхук должен быть на https://*.bitrix24.ru' };
        }
        if (!/^[a-z0-9_.]+$/i.test(method || '')) {
            return { ok: false, error: 'Недопустимый метод API Б24' };
        }
        const clean = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
        const res = await gmRequest({
            method: 'POST',
            url: `${clean}/${method}.json`,
            data: JSON.stringify(params || {}),
            expectJson: true,
            headers: { 'Content-Type': 'application/json' }
        });
        if (res.ok && res.data?.error) {
            return { ok: false, error: res.data.error_description || res.data.error, data: res.data };
        }
        return res;
    }

    // -------------------------------------------------------------------------
    // ROLE 1: DASHBOARD (GitHub Pages)
    // -------------------------------------------------------------------------
    if (host === 'moveonwasd.github.io' && window.location.pathname.startsWith('/kvanttouch/')) {
        const pageWinGuard = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
        if (pageWinGuard.__kvantTouchBridgeMounted) {
            console.warn('[kvanttouch] Duplicate userscript instance detected on dashboard (v' + SCRIPT_VERSION + ') — ignoring duplicate listener! Please delete the extra copy in Tampermonkey.');
            return;
        }
        pageWinGuard.__kvantTouchBridgeMounted = SCRIPT_VERSION;

        const send = (type, payload, requestId) => {
            window.postMessage({ source: 'KVANT_BRIDGE', type, payload, requestId, version: SCRIPT_VERSION }, window.location.origin);
        };

        window.addEventListener('message', async (event) => {
            if (event.origin !== window.location.origin) return;
            const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
            if (event.source && event.source !== window && event.source !== pageWin) return;
            if (!event.data || event.data.source !== 'KVANT_UI') return;
            const { type, requestId, payload } = event.data;

            try {
            if (type === 'PING') {
                send('BRIDGE_READY', { version: SCRIPT_VERSION, store: GM_getValue(STORE_KEY, null) }, requestId);
            } else if (type === 'STORE_SAVE') {
                GM_setValue(STORE_KEY, payload);
                send('STORE_SAVED', { ok: true }, requestId);
            } else if (type === 'FETCH_TODAY') {
                try {
                    send('TODAY_DATA', await fetchScheduleData(payload?.date, payload?.horizonDays, payload?.talkUrl), requestId);
                } catch (err) {
                    console.error('[kvanttouch] FETCH_TODAY failed:', err);
                    send('TODAY_DATA', { ok: false, error: `Ошибка скрипта: ${err?.message || err}` }, requestId);
                }
            } else if (type === 'FETCH_LESSON_LIVE') {
                send('ACTION_RESULT', await fetchLessonLiveState(payload), requestId);
            } else if (type === 'CRM_CONDUCT') {
                send('ACTION_RESULT', await crmConductLesson(payload.lessonId, payload.data), requestId);
            } else if (type === 'CRM_CANCEL') {
                send('ACTION_RESULT', await crmCancelWithNote(payload.lessonId, payload.note), requestId);
            } else if (type === 'CRM_RETURN') {
                send('ACTION_RESULT', await crmReturnToPlanned(payload.lessonId, payload.status), requestId);
            } else if (type === 'CRM_GET_CUSTOMER_DOB') {
                const cid = String(payload?.customerId || '').trim();
                if (!/^\d+$/.test(cid)) {
                    send('ACTION_RESULT', { ok: false, noAccess: true, error: 'Некорректный ID ученика' }, requestId);
                    return;
                }
                const page = await gmRequest({
                    url: `${CRM_BASE}/teacher/1/customer/view?id=${encodeURIComponent(cid)}`,
                    expectJson: false,
                    timeout: 4000
                });
                if (!page.ok || !page.text) {
                    send('ACTION_RESULT', { ok: false, noAccess: true, status: page.status, error: page.error || 'Нет доступа к профилю ученика' }, requestId);
                    return;
                }
                const m = page.text.match(/Дата\s+рождения[\s\S]{0,220}?(\d{2}\.\d{2}\.\d{4})/i)
                    || page.text.match(/(\d{2}\.\d{2}\.\d{4})[\s\S]{0,80}?(?:г\.?\s*р\.?|лет|год|года)/i);
                if (m && m[1]) {
                    send('ACTION_RESULT', { ok: true, dob: m[1] }, requestId);
                } else {
                    send('ACTION_RESULT', { ok: false, noAccess: true, error: 'Дата рождения не найдена' }, requestId);
                }
            } else if (type === 'ERP_START') {
                send('ACTION_RESULT', await erpStartLesson(payload.scheduleId), requestId);
            } else if (type === 'ERP_FINISH') {
                send('ACTION_RESULT', await erpFinishLesson(payload.scheduleId, payload.lessonCommunicationsEnabled, payload.force), requestId);
            } else if (type === 'ERP_SAVE_COINS') {
                send('ACTION_RESULT', await erpSaveCoins(payload.userId, payload.journalId, payload.form, requestId), requestId);
            } else if (type === 'ERP_LIST_COINS') {
                send('ACTION_RESULT', await erpListCoins(payload.userId, payload.journalId), requestId);
            } else if (type === 'ERP_DELETE_COIN') {
                send('ACTION_RESULT', await erpDeleteCoin(payload.coinId, payload.userId), requestId);
            } else if (type === 'GET_TALK_REC_INFO') {
                let talkOrigin = 'https://kvantastica.ktalk.ru';
                try {
                    const u = new URL(payload?.talkUrl || talkOrigin);
                    if (u.protocol === 'https:' && u.hostname.endsWith('.ktalk.ru')) talkOrigin = u.origin;
                } catch (e) {}
                const recId = String(payload?.recId || '').trim();
                if (!/^[A-Za-z0-9_-]+$/.test(recId)) {
                    send('ACTION_RESULT', { ok: false, error: 'Некорректный ID записи' }, requestId);
                    return;
                }
                const recRes = await talkRequest(
                    talkOrigin,
                    `${talkOrigin}/api/recordings/${encodeURIComponent(recId)}`,
                    { expectJson: true }
                );
                if (recRes.authRequired || recRes.status === 401 || recRes.status === 403) {
                    send('ACTION_RESULT', { ok: false, authRequired: true, error: 'Не выполнен вход в Контур.Толк' }, requestId);
                    return;
                }
                if (!recRes.ok || !recRes.data) {
                    send('ACTION_RESULT', { ok: false, error: recRes.error || 'Не удалось получить данные записи' }, requestId);
                    return;
                }
                const title = String(recRes.data.title || '').trim();
                const status = String(recRes.data.status || '').toLowerCase();
                send('ACTION_RESULT', {
                    ok: true,
                    id: recId,
                    title,
                    status,
                    url: `${talkOrigin}/recordings/${encodeURIComponent(recId)}`
                }, requestId);
            } else if (type === 'LIST_TALK_RECS') {
                let talkOrigin = 'https://kvantastica.ktalk.ru';
                try {
                    const u = new URL(payload?.talkUrl || talkOrigin);
                    if (u.protocol === 'https:' && u.hostname.endsWith('.ktalk.ru')) talkOrigin = u.origin;
                } catch (e) {}
                const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(payload?.date || '')) ? String(payload.date) : '';
                const toLocalISO = (iso) => getMskIsoDate(iso);
                const [mineRes, allRes] = await Promise.all([
                    talkRequest(talkOrigin, `${talkOrigin}/api/recordings?skip=0&top=50&initiator=true`, { expectJson: true }),
                    talkRequest(talkOrigin, `${talkOrigin}/api/recordings?skip=0&top=50&initiator=false`, { expectJson: true })
                ]);
                if (mineRes.authRequired || mineRes.status === 401 || (!mineRes.ok && (allRes.authRequired || allRes.status === 401))) {
                    send('ACTION_RESULT', { ok: false, authRequired: true, error: 'Не выполнен вход в Контур.Толк' }, requestId);
                    return;
                }
                const combinedMap = new Map();
                for (const resObj of [mineRes, allRes]) {
                    if (resObj.ok && Array.isArray(resObj.data?.recordings)) {
                        for (const r of resObj.data.recordings) {
                            if (r && /^[A-Za-z0-9_-]+$/.test(String(r.id || '')) && !combinedMap.has(String(r.id))) {
                                combinedMap.set(String(r.id), r);
                            }
                        }
                    }
                }
                if (!mineRes.ok && !allRes.ok) {
                    send('ACTION_RESULT', { ok: false, error: mineRes.error || allRes.error || 'Не удалось загрузить список записей из Контур.Толка' }, requestId);
                    return;
                }
                const mapped = Array.from(combinedMap.values())
                    .filter((r) => !targetDate || toLocalISO(r.createdDate) === targetDate)
                    .sort((a, b) => new Date(b.createdDate || 0).getTime() - new Date(a.createdDate || 0).getTime())
                    .map((r) => ({
                        id: String(r.id),
                        title: String(r.title || '').trim() || 'Без названия',
                        createdDate: String(r.createdDate || ''),
                        duration: Number(r.duration) || 0,
                        status: String(r.status || '').toLowerCase(),
                        url: `${talkOrigin}/recordings/${encodeURIComponent(String(r.id))}`
                    }));
                send('ACTION_RESULT', { ok: true, recordings: mapped }, requestId);
            } else if (type === 'ENABLE_TALK_REC_ACCESS') {
                let talkOrigin = 'https://kvantastica.ktalk.ru';
                try {
                    const u = new URL(payload?.talkUrl || talkOrigin);
                    if (u.protocol === 'https:' && u.hostname.endsWith('.ktalk.ru')) talkOrigin = u.origin;
                } catch (e) {}
                const recId = String(payload?.recId || '').trim();
                if (!/^[A-Za-z0-9_-]+$/.test(recId)) {
                    send('ACTION_RESULT', { ok: false, error: 'Некорректный ID записи' }, requestId);
                    return;
                }
                const recUrl = `${talkOrigin}/recordings/${encodeURIComponent(recId)}`;
                const accessUrl = `${talkOrigin}/api/recordings/${encodeURIComponent(recId)}/access`;
                const getAccess = async () => talkRequest(talkOrigin, accessUrl, { expectJson: true });
                const cur = await getAccess();
                if (cur.authRequired || cur.status === 401 || cur.status === 403) {
                    send('ACTION_RESULT', { ok: false, authRequired: true, error: 'Не выполнен вход в Контур.Толк' }, requestId);
                    return;
                }
                if (!cur.ok) {
                    send('ACTION_RESULT', { ok: false, url: recUrl, error: cur.error || 'Не удалось проверить доступ к записи' }, requestId);
                    return;
                }
                if (cur.data?.linkAccess?.scope === 'global') {
                    send('ACTION_RESULT', { ok: true, url: recUrl, accessUpdated: false }, requestId);
                    return;
                }
                const minimalUsers = (cur.data?.userAccesses || []).map((u) => ({
                    userKey: u.user?.key || u.userKey,
                    roleId: u.roleId
                })).filter((u) => u.userKey);
                const trySpecs = [
                    { name: 'linkAccess', url: accessUrl, method: 'PATCH', body: { linkAccess: { scope: 'global' } } },
                    { name: 'linkAccess+minUsers', url: accessUrl, method: 'PATCH', body: { linkAccess: { scope: 'global' }, userAccesses: minimalUsers } },
                    { name: 'linkAccess+patchAdd', url: accessUrl, method: 'PATCH', body: [{ op: 'add', path: '/linkAccess/scope', value: 'global' }], ct: 'application/json-patch+json' },
                    { name: 'linkAccess+patchReplace', url: accessUrl, method: 'PATCH', body: [{ op: 'replace', path: '/linkAccess', value: { scope: 'global' } }], ct: 'application/json-patch+json' },
                    { name: 'linkAccessScope', url: accessUrl, method: 'PATCH', body: { linkAccessScope: 'global' } },
                    { name: 'access.link', url: `${accessUrl}/link`, method: 'PUT', body: { scope: 'global' } },
                    { name: 'linkAccess.global.roles', url: accessUrl, method: 'PATCH', body: { linkAccess: { scope: 'global', roleId: 'viewer' } } }
                ];
                let firstErr = '';
                for (const spec of trySpecs) {
                    const patchRes = await talkRequest(talkOrigin, spec.url, {
                        method: spec.method,
                        headers: { 'Content-Type': spec.ct || 'application/json' },
                        data: JSON.stringify(spec.body)
                    });
                    console.log('[kvanttouch] ktalk access try:', spec.name, 'status=', patchRes.status, 'ok=', patchRes.ok, 'err=', patchRes.error || '');
                    if (patchRes.authRequired || patchRes.status === 401 || patchRes.status === 403) {
                        send('ACTION_RESULT', { ok: false, authRequired: true, url: recUrl, error: 'Не выполнен вход в Контур.Толк' }, requestId);
                        return;
                    }
                    if (patchRes.ok || patchRes.status === 200 || patchRes.status === 204) {
                        const verify = await getAccess();
                        console.log('[kvanttouch] ktalk access verify:', spec.name, verify.status, verify.data?.linkAccess);
                        if (verify.ok && verify.data?.linkAccess?.scope === 'global') {
                            send('ACTION_RESULT', { ok: true, url: recUrl, accessUpdated: true }, requestId);
                            return;
                        }
                    } else if (!firstErr) {
                        firstErr = `${spec.name}: ${patchRes.error || `HTTP ${patchRes.status}`}`;
                    }
                }
                send('ACTION_RESULT', { ok: false, url: recUrl, error: firstErr ? `Не удалось открыть доступ (${firstErr})` : 'Не удалось автоматически открыть доступ к записи — откройте его вручную в Толке' }, requestId);
            } else if (type === 'GRAB_TALK_REC') {
                let talkOrigin = 'https://kvantastica.ktalk.ru';
                try {
                    const u = new URL(payload?.talkUrl || talkOrigin);
                    if (u.protocol === 'https:' && u.hostname.endsWith('.ktalk.ru')) talkOrigin = u.origin;
                } catch (e) {}

                // Fast, 100% language-independent Kontur.Talk REST API path
                const grabViaApi = async () => {
                    let listRes = await talkRequest(talkOrigin, `${talkOrigin}/api/recordings?skip=0&top=5&initiator=true`, { expectJson: true });
                    if (listRes.status === 401 || listRes.status === 403) {
                        return { ok: false, authRequired: true, error: 'Не выполнен вход в Контур.Толк' };
                    }
                    if (!listRes.ok || !Array.isArray(listRes.data?.recordings) || !listRes.data.recordings.length) {
                        listRes = await talkRequest(talkOrigin, `${talkOrigin}/api/recordings?skip=0&top=5&initiator=false`, { expectJson: true });
                    }
                    if (listRes.status === 401 || listRes.status === 403) {
                        return { ok: false, authRequired: true, error: 'Не выполнен вход в Контур.Толк' };
                    }
                    if (!listRes.ok || !Array.isArray(listRes.data?.recordings)) return null;
                    const latest = listRes.data.recordings[0];
                    if (!latest?.id) {
                        return { ok: false, error: 'В Контур.Толке не найдено записей' };
                    }
                    const recStatus = String(latest.status || '').toLowerCase();
                    if (/^(recording|live|active|in_?progress|started)$/i.test(recStatus)) {
                        return { ok: false, live: true, error: 'Запись ещё идёт — сначала остановите её в Контур.Толке' };
                    }
                    const recId = String(latest.id);
                    const recUrl = `${talkOrigin}/recordings/${encodeURIComponent(recId)}`;
                    const accessUrl = `${talkOrigin}/api/recordings/${encodeURIComponent(recId)}/access`;

                    const getAccess = async () => talkRequest(talkOrigin, accessUrl, { expectJson: true });
                    const cur = await getAccess();
                    if (!cur.ok) return null;
                    if (cur.data?.linkAccess?.scope === 'global') {
                        console.log('[kvanttouch] ktalk API: already public:', recUrl);
                        return { ok: true, url: recUrl, viaApi: true, accessUpdated: false };
                    }

                    const tryBodies = [
                        { linkAccess: { scope: 'global' } },
                        { userAccesses: cur.data?.userAccesses || [], linkAccess: { scope: 'global' } }
                    ];
                    for (const bodyObj of tryBodies) {
                        const patchRes = await talkRequest(talkOrigin, accessUrl, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            data: JSON.stringify(bodyObj)
                        });
                        if (patchRes.authRequired || patchRes.status === 401 || patchRes.status === 403) {
                            return { ok: false, authRequired: true, url: recUrl, error: 'Не выполнен вход в Контур.Толк' };
                        }
                        if (patchRes.ok || patchRes.status === 200 || patchRes.status === 204) {
                            const verify = await getAccess();
                            if (verify.ok && verify.data?.linkAccess?.scope === 'global') {
                                console.log('[kvanttouch] ktalk API: public access enabled & verified:', recUrl);
                                return { ok: true, url: recUrl, viaApi: true, accessUpdated: true };
                            }
                        }
                    }
                    console.warn('[kvanttouch] ktalk API: could not verify public access switch, falling back to UI tab');
                    return null;
                };

                try {
                    const apiResult = await grabViaApi();
                    if (apiResult) {
                        send('ACTION_RESULT', apiResult, requestId);
                        return;
                    }
                } catch (e) {
                    console.warn('[kvanttouch] ktalk API grab error, falling back to tab:', e);
                }

                // Fallback: open recordings tab if API call failed or schema changed
                const reqId = `trec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                let settled = false;
                let bgTab = null;
                let lid = null;
                let timer = null;
                const done = (result) => {
                    if (settled) return;
                    settled = true;
                    if (lid !== null) { try { GM_removeValueChangeListener(lid); } catch (e) {} }
                    if (timer) clearTimeout(timer);
                    if (result?.ok && bgTab && typeof bgTab.close === 'function') { try { bgTab.close(); } catch (e) {} }
                    if (!result?.ok) console.warn('[kvanttouch] GRAB_TALK_REC failed:', result);
                    send('ACTION_RESULT', result, requestId);
                };
                lid = GM_addValueChangeListener('kvant_talk_rec_v2', (name, oldVal, newVal) => {
                    if (newVal && newVal.reqId === reqId) done(newVal);
                });
                timer = setTimeout(() => done({ ok: false, error: 'Таймаут получения ссылки из Толка — откройте «Записи» вручную' }), 35000);
                bgTab = GM_openInTab(`${talkOrigin}/content/artifacts/recordings#kvant_grab=${encodeURIComponent(reqId)}`, { active: true });
            } else if (type === 'B24_CALL') {
                send('ACTION_RESULT', await bitrixCall(payload.webhook, payload.method, payload.params), requestId);
            } else if (type === 'OPEN_TALK_REC') {
                const talkUrl = payload?.url;
                let safeTalkUrl = '';
                try {
                    const u = new URL(talkUrl || '');
                    if (u.protocol === 'https:' && (u.hostname === 'ktalk.ru' || u.hostname.endsWith('.ktalk.ru'))) {
                        safeTalkUrl = u.href.split('#')[0];
                    }
                } catch (e) {}
                if (safeTalkUrl) {
                    const meta = encodeURIComponent(JSON.stringify({
                        name: payload.recordName || '',
                        autoClose: Boolean(payload.autoClose)
                    }));
                    GM_openInTab(`${safeTalkUrl}#kvant_rec=${meta}`, { active: true });
                    send('ACTION_RESULT', { ok: true }, requestId);
                } else {
                    send('ACTION_RESULT', { ok: false, error: 'Не указана корректная ссылка на Контур.Толк' }, requestId);
                }
            }
            } catch (err) {
                console.error(`[kvanttouch] bridge handler ${type} failed:`, err);
                const replyType = type === 'FETCH_TODAY' ? 'TODAY_DATA' : 'ACTION_RESULT';
                send(replyType, { ok: false, error: `Ошибка скрипта: ${err?.message || err}` }, requestId);
            }
        });

        send('BRIDGE_READY', { version: SCRIPT_VERSION, store: GM_getValue(STORE_KEY, null) });
    }

    // -------------------------------------------------------------------------
    // ROLE 2: ERP SAME-ORIGIN WORKER
    // -------------------------------------------------------------------------
    else if (host === 'erp.kvantastica.ru') {
        function buildErpSameOriginHeaders(jsonBody) {
            const headers = { 'Accept': 'application/json, text/plain, */*', 'X-Requested-With': 'XMLHttpRequest' };
            if (jsonBody) headers['Content-Type'] = 'application/json';
            const csrf = document.querySelector('meta[name="csrf-token"]');
            if (csrf?.content) headers['X-CSRF-TOKEN'] = csrf.content;
            const xsrf = getCookie('XSRF-TOKEN');
            if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;
            return headers;
        }

        async function sameOriginFetch(url, opts = {}) {
            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
            try {
                const res = await fetch(url, {
                    method: opts.method || 'GET',
                    credentials: 'same-origin',
                    body: opts.body,
                    signal: ctrl ? ctrl.signal : undefined,
                    headers: buildErpSameOriginHeaders(Boolean(opts.body))
                });
                if ((res.redirected && res.url.includes('/login')) || res.status === 401 || res.status === 419) {
                    return { ok: false, authRequired: true, status: res.status };
                }
                if (res.status === 403) {
                    return { ok: false, status: 403, error: 'Доступ запрещён (HTTP 403)' };
                }
                if (!res.ok) return { ok: false, unreachable: res.status >= 500 || res.status === 429, status: res.status, error: `HTTP ${res.status}` };
                const text = await res.text();
                if (text.trim().startsWith('<')) return { ok: false, authRequired: true };
                return { ok: true, data: JSON.parse(text) };
            } catch (e) {
                return { ok: false, unreachable: true, error: e?.name === 'AbortError' ? 'Таймаут (12с)' : String(e) };
            } finally {
                if (timer) clearTimeout(timer);
            }
        }

        async function sameOriginFetchAllPages(basePath, stopFn) {
            const first = await sameOriginFetch(`${basePath}?page=1`);
            if (!first.ok) return first;
            let page = 1;
            let stoppedEarly = false;
            while (first.data?.links?.next && page < 8) {
                const list = first.data.data || [];
                if (stopFn && list.length > 0 && stopFn(list[list.length - 1])) { stoppedEarly = true; break; }
                let nextPath = '';
                try {
                    const u = new URL(first.data.links.next, ERP_BASE);
                    if (u.origin !== ERP_BASE) break;
                    nextPath = u.pathname + u.search;
                } catch (e) { break; }
                page++;
                const nextRes = await sameOriginFetch(nextPath);
                if (!nextRes.ok) {
                    return { ok: true, partial: true, error: `Ошибка стр. ${page} ERP`, data: first.data };
                }
                first.data.data = list.concat(nextRes.data.data || []);
                first.data.links = nextRes.data.links;
            }
            if (!stoppedEarly && first.data?.links?.next) {
                return { ok: true, partial: true, error: 'Загружены не все страницы ERP', data: first.data };
            }
            return first;
        }

        const isNumId = (v) => /^\d+$/.test(String(v || ''));

        async function handleErpBridge(req) {
            if (!req || !req.reqId) return;
            if (window.location.pathname.includes('/login')) {
                GM_setValue('kvant_erp_res_v3', { reqId: req.reqId, result: { ok: false, authRequired: true, erpStudy: { ok: false, authRequired: true }, erpArchive: { ok: false, authRequired: true } } });
                return;
            }
            const { action, payload } = req;
            let result;
            if (action === 'FETCH_LISTS') {
                const today = payload?.today || '';
                const rangeEnd = payload?.rangeEnd || today;
                const [erpStudy, erpArchive] = await Promise.all([
                    sameOriginFetchAllPages('/api/admin/teacher/study', rangeEnd ? (last) => (last.date_start || '').slice(0, 10) > rangeEnd : null),
                    sameOriginFetchAllPages('/api/admin/teacher/study/archive', today ? (last) => (last.date_start || '').slice(0, 10) < today : null)
                ]);
                result = { erpStudy, erpArchive };
            } else if (action === 'FETCH_DETAIL') {
                if (!isNumId(payload?.scheduleId)) {
                    result = { ok: false, error: 'Некорректный scheduleId' };
                } else {
                    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                    const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
                    try {
                        const r = await fetch(`/admin/teacher-study/${encodeURIComponent(payload.scheduleId)}`, { credentials: 'same-origin', signal: ctrl ? ctrl.signal : undefined });
                        if ((r.redirected && r.url.includes('/login')) || r.status === 401 || r.status === 419) {
                            result = { ok: false, authRequired: true, status: r.status };
                        } else if (!r.ok) {
                            result = { ok: false, unreachable: r.status >= 500, status: r.status, error: `HTTP ${r.status}` };
                        } else {
                            result = { ok: true, html: await r.text() };
                        }
                    } catch (e) {
                        result = { ok: false, unreachable: true, error: e?.name === 'AbortError' ? 'Таймаут (12с)' : String(e) };
                    } finally {
                        if (timer) clearTimeout(timer);
                    }
                }
            } else if (action === 'START') {
                result = isNumId(payload?.scheduleId)
                    ? await sameOriginFetch(`/api/admin/teacher/study/lessons/${encodeURIComponent(payload.scheduleId)}`, { method: 'POST' })
                    : { ok: false, error: 'Некорректный scheduleId' };
            } else if (action === 'FINISH') {
                if (!isNumId(payload?.scheduleId)) {
                    result = { ok: false, error: 'Некорректный scheduleId' };
                } else {
                    const sid = encodeURIComponent(payload.scheduleId);
                    if (payload.lessonCommunicationsEnabled) {
                        await sameOriginFetch(`/api/admin/teacher/study/lessons/${sid}/summary`);
                    }
                    result = await sameOriginFetch(`/api/admin/teacher/study/lessons/${sid}/finish${payload.force ? '?force' : ''}`, {
                        method: 'POST',
                        body: JSON.stringify({ summary_message: '', skip_summary: true })
                    });
                    if (!result.ok && result.status === 449 && !payload.force) {
                        result = { ok: false, needsForce: true, status: 449, error: 'ERP требует подтвердить принудительное завершение' };
                    }
                }
            } else if (action === 'SAVE_COINS') {
                if (!isNumId(payload?.userId) || !isNumId(payload?.journalId)) {
                    result = { ok: false, error: 'Некорректные userId/journalId' };
                } else {
                    result = await sameOriginFetch('/api/admin/coin/add-form', {
                        method: 'POST',
                        body: JSON.stringify({ form: payload.form, user_id: payload.userId, journal_id: payload.journalId })
                    });
                }
            } else if (action === 'LIST_COINS') {
                result = (isNumId(payload?.userId) && isNumId(payload?.journalId))
                    ? await sameOriginFetch(`/api/admin/coin/list/user/${encodeURIComponent(payload.userId)}/journal/${encodeURIComponent(payload.journalId)}`)
                    : { ok: false, error: 'Некорректные userId/journalId' };
            } else if (action === 'DELETE_COIN') {
                result = (isNumId(payload?.coinId) && isNumId(payload?.userId))
                    ? await sameOriginFetch(`/api/admin/coin/delete/${encodeURIComponent(payload.coinId)}/${encodeURIComponent(payload.userId)}`)
                    : { ok: false, error: 'Некорректные coinId/userId' };
            }
            GM_setValue('kvant_erp_res_v3', { reqId: req.reqId, result });
        }

        const workerId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        // Atomic same-origin lock + done marker so NO two ERP tabs can EVER double-POST SAVE_COINS / START / FINISH
        const runWithErpLock = async (req) => {
            if (!req?.reqId) return;
            const reqId = req.reqId;
            const isMutating = req.action === 'SAVE_COINS' || req.action === 'START' || req.action === 'FINISH' || req.action === 'DELETE_COIN';
            const execOnce = async () => {
                const doneKey = `kvant_erp_done_${reqId}`;
                try {
                    if (isMutating && localStorage.getItem(doneKey)) {
                        console.warn('[kvanttouch] Skipped duplicate mutating ERP request:', req.action, reqId);
                        return;
                    }
                    if (isMutating) {
                        localStorage.setItem(doneKey, String(Date.now()));
                        // Prune old done markers (>5 min)
                        const now = Date.now();
                        for (let i = localStorage.length - 1; i >= 0; i--) {
                            const k = localStorage.key(i);
                            if (k && k.startsWith('kvant_erp_done_')) {
                                const ts = Number(localStorage.getItem(k) || 0);
                                if (!ts || (now - ts) > 300000) localStorage.removeItem(k);
                            }
                        }
                    }
                } catch (e) {}
                try {
                    await handleErpBridge(req);
                } catch (err) {
                    if (isMutating) { try { localStorage.removeItem(doneKey); } catch (e) {} }
                    console.warn('[kvanttouch] handleErpBridge failed:', err);
                }
            };
            if (isMutating && navigator.locks && typeof navigator.locks.request === 'function') {
                await navigator.locks.request(`kvant_erp_${reqId}`, { ifAvailable: true }, async (lock) => {
                    if (!lock) {
                        console.warn('[kvanttouch] Lock held by another ERP tab, skipping duplicate:', req.action, reqId);
                        return;
                    }
                    await execOnce();
                });
            } else {
                await execOnce();
            }
        };

        // Single auto-pruned claims map (5-min TTL) instead of leaking kvant_erp_claim_* keys forever
        const claimReq = (reqId) => {
            const now = Date.now();
            const raw = GM_getValue('kvant_erp_claims_v3', {});
            const claims = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
            for (const k of Object.keys(claims)) {
                if (!claims[k] || (now - (claims[k].ts || 0)) > 300000) delete claims[k];
            }
            if (claims[reqId]) return false;
            claims[reqId] = { w: workerId, ts: now };
            GM_setValue('kvant_erp_claims_v3', claims);
            const after = GM_getValue('kvant_erp_claims_v3', {});
            return after?.[reqId]?.w === workerId;
        };

        const hash = window.location.hash || '';
        if (hash.includes('kvant_sync=')) {
            const rawHash = hash.split('kvant_sync=')[1];
            try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}
            const runSync = async () => {
                try {
                    const req = JSON.parse(decodeURIComponent(rawHash));
                    const pending = GM_getValue('kvant_erp_req_v3', null);
                    // CSRF guard: ONLY execute requests freshly originated by our dashboard
                    const valid = pending && pending.reqId === req.reqId && pending.action === req.action && (Date.now() - (pending.ts || 0)) < 15000;
                    if (!valid) {
                        console.warn('[kvanttouch] Rejected unverified #kvant_sync= request');
                        return;
                    }
                    if (claimReq(pending.reqId)) {
                        GM_setValue('kvant_erp_req_v3', null);
                        await runWithErpLock(pending);
                    }
                } catch (e) {
                    console.warn('[kvanttouch] Invalid #kvant_sync= payload', e);
                } finally {
                    setTimeout(() => { try { window.close(); } catch (e) {} }, 120);
                }
            };
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', runSync, { once: true });
            } else {
                runSync();
            }
        } else {
            GM_addValueChangeListener('kvant_erp_req_v3', (name, oldVal, newVal, remote) => {
                if (!remote || !newVal?.reqId) return;
                if ((Date.now() - (newVal.ts || 0)) > 15000) return;
                if (claimReq(newVal.reqId)) {
                    GM_setValue('kvant_erp_req_v3', null);
                    runWithErpLock(newVal).catch((e) => console.warn('[kvanttouch] ERP bridge listener error:', e));
                }
            });
        }
    }

    // -------------------------------------------------------------------------
    // ROLE 3: KONTUR.TALK (*.ktalk.ru)
    // -------------------------------------------------------------------------
    else if (host === 'ktalk.ru' || host.endsWith('.ktalk.ru')) {
        const hash = window.location.hash || '';

        // 3.0 Capture OIDC Bearer token from localStorage/sessionStorage or live SPA API calls (never logged)
        const saveTalkAuth = (authValue, expiresAt = 0, source = 'unknown') => {
            if (!authValue || typeof authValue !== 'string' || !/^Bearer\s+\S+/i.test(authValue.trim())) return;
            const prev = GM_getValue(TALK_AUTH_KEY, null);
            const cleanAuth = authValue.trim();
            const nextExp = (Number(expiresAt) || 0) || (prev && prev.origin === window.location.origin && prev.auth === cleanAuth ? Number(prev.expiresAt || 0) : 0);
            if (prev && prev.origin === window.location.origin && prev.auth === cleanAuth && Number(prev.expiresAt || 0) === nextExp) return;
            GM_setValue(TALK_AUTH_KEY, {
                origin: window.location.origin,
                auth: cleanAuth,
                expiresAt: nextExp,
                capturedAt: Date.now()
            });
            console.log('[kvanttouch] ktalk auth captured via', source, { hasExp: Boolean(nextExp) });
        };
        const scanStorageObj = (storage, storageName) => {
            try {
                for (let i = 0; i < storage.length; i++) {
                    const k = storage.key(i);
                    if (!k) continue;
                    const raw = storage.getItem(k);
                    if (!raw) continue;
                    if (raw[0] === '{' && raw.includes('access_token')) {
                        try {
                            const obj = JSON.parse(raw);
                            if (obj && typeof obj.access_token === 'string' && obj.access_token.length > 20) {
                                const expMs = obj.expires_at ? Number(obj.expires_at) * 1000 : 0;
                                if (!expMs || expMs > Date.now() + 15000) {
                                    saveTalkAuth(`${obj.token_type || 'Bearer'} ${obj.access_token}`, expMs, `${storageName}:oidc`);
                                    return true;
                                }
                            }
                        } catch (e) {}
                    } else if (/^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/.test(raw.trim())) {
                        saveTalkAuth(`Bearer ${raw.trim()}`, 0, `${storageName}:jwt`);
                        return true;
                    }
                }
            } catch (e) {}
            return false;
        };
        const scanTalkStorageForToken = () => scanStorageObj(localStorage, 'localStorage') || scanStorageObj(sessionStorage, 'sessionStorage');
        scanTalkStorageForToken();
        try {
            const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
            if (typeof pageWin.fetch === 'function' && !pageWin.__kvantTalkFetchHooked) {
                pageWin.__kvantTalkFetchHooked = true;
                const origFetch = pageWin.fetch.bind(pageWin);
                pageWin.fetch = function (input, init) {
                    try {
                        const headerSources = [init?.headers, (input && typeof input === 'object') ? input.headers : null];
                        for (const h of headerSources) {
                            if (!h) continue;
                            if (typeof h.get === 'function') {
                                const a = h.get('authorization') || h.get('Authorization');
                                if (a) { saveTalkAuth(a, 0, 'fetch'); break; }
                            } else if (Array.isArray(h)) {
                                const pair = h.find(([nk]) => String(nk).toLowerCase() === 'authorization');
                                if (pair) { saveTalkAuth(pair[1], 0, 'fetch'); break; }
                            } else if (typeof h === 'object') {
                                const key = Object.keys(h).find((nk) => nk.toLowerCase() === 'authorization');
                                if (key) { saveTalkAuth(h[key], 0, 'fetch'); break; }
                            }
                        }
                    } catch (e) {}
                    return origFetch(input, init);
                };
            }
            if (pageWin.XMLHttpRequest && !pageWin.__kvantTalkXhrHooked) {
                pageWin.__kvantTalkXhrHooked = true;
                const origSet = pageWin.XMLHttpRequest.prototype.setRequestHeader;
                pageWin.XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
                    try {
                        if (String(name || '').toLowerCase() === 'authorization' && value) {
                            saveTalkAuth(String(value), 0, 'xhr');
                        }
                    } catch (e) {}
                    return origSet.apply(this, arguments);
                };
            }
        } catch (e) {}

        const onDomReady = (fn) => {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', fn, { once: true });
            } else {
                fn();
            }
        };

        // Also re-scan storage once DOM is ready in case OIDC writes token after document-start
        onDomReady(() => { scanTalkStorageForToken(); });

        // 3A. Auto-grab latest recording link from /content/artifacts/recordings (waits for DOM)
        onDomReady(() => {
        const readGrabReq = () => {
            try {
                const raw = sessionStorage.getItem('kvant_grab_req');
                if (!raw) return null;
                if (raw.startsWith('{')) {
                    const obj = JSON.parse(raw);
                    if (obj?.reqId && (Date.now() - (obj.ts || 0)) < 60000) return obj.reqId;
                    sessionStorage.removeItem('kvant_grab_req');
                    return null;
                }
                return raw;
            } catch (e) { return null; }
        };
        const savedGrabReq = readGrabReq();
        if (hash.includes('kvant_grab=') || savedGrabReq) {
            const reqId = hash.includes('kvant_grab=')
                ? decodeURIComponent(hash.split('kvant_grab=')[1])
                : savedGrabReq;
            try { sessionStorage.setItem('kvant_grab_req', JSON.stringify({ reqId, ts: Date.now() })); } catch (e) {}
            if (window.location.pathname.includes('/recordings/')) {
                try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}
            }
            console.log('[kvanttouch] ktalk grab started:', { reqId, href: window.location.href });

            // Capture URL written by Talk's "Copy link" button (unsafeWindow + copy event + input fallback)
            let capturedUrl = null;
            const saveIfUrl = (txt) => {
                const s = String(txt || '').trim();
                try {
                    const u = new URL(s);
                    if (u.protocol === 'https:' && (u.hostname === 'ktalk.ru' || u.hostname.endsWith('.ktalk.ru'))) {
                        capturedUrl = u.href;
                    }
                } catch (e) {}
            };
            try {
                const uw = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
                if (uw.navigator?.clipboard && !uw.navigator.clipboard.__kvPatched) {
                    const orig = uw.navigator.clipboard.writeText.bind(uw.navigator.clipboard);
                    uw.navigator.clipboard.__kvPatched = true;
                    uw.navigator.clipboard.writeText = (t) => {
                        console.log('[kvanttouch] clipboard.writeText intercepted (isUrl=' + /^https?:\/\//i.test(String(t || '').trim()) + ')');
                        saveIfUrl(t);
                        return orig(t);
                    };
                }
                if (typeof uw.Clipboard?.prototype?.writeText === 'function' && !uw.Clipboard.prototype.__kvPatched) {
                    const origProto = uw.Clipboard.prototype.writeText;
                    uw.Clipboard.prototype.__kvPatched = true;
                    uw.Clipboard.prototype.writeText = function (t) {
                        console.log('[kvanttouch] Clipboard.proto.writeText intercepted (isUrl=' + /^https?:\/\//i.test(String(t || '').trim()) + ')');
                        saveIfUrl(t);
                        return origProto.call(this, t);
                    };
                }
            } catch (e) {}
            const onCopyCapture = (ev) => {
                saveIfUrl(ev.clipboardData?.getData('text/plain'));
            };
            try {
                document.addEventListener('copy', onCopyCapture, true);
            } catch (e) {}

            const toast = document.createElement('div');
            toast.style.cssText = 'position:fixed;top:60px;right:18px;z-index:999999;background:rgba(33,0,63,0.96);color:#F6E9FF;border-radius:14px;padding:12px 16px;font-family:"TikTok Sans",system-ui,sans-serif;font-size:13.5px;box-shadow:0 14px 36px rgba(0,0,0,.45),inset 0 1px 0 rgba(246,233,255,.12);max-width:360px;';
            const head = document.createElement('div');
            head.style.cssText = 'font-size:12px;font-weight:700;color:#F6E9FF;margin-bottom:4px;';
            head.textContent = '((квантtouch))';
            const body = document.createElement('div');
            body.textContent = 'Открываем последнюю запись и включаем доступ по ссылке…';
            toast.appendChild(head);
            toast.appendChild(body);
            document.body.appendChild(toast);

            let grabSettled = false;
            const finishGrab = (res) => {
                if (grabSettled) return;
                grabSettled = true;
                try { document.removeEventListener('copy', onCopyCapture, true); } catch (e) {}
                try { sessionStorage.removeItem('kvant_grab_req'); } catch (e) {}
                console.log('[kvanttouch] ktalk grab finish:', res);
                GM_setValue('kvant_talk_rec_v2', { reqId, ...res });
                body.textContent = res.ok ? 'Ссылка получена! Возвращаемся…' : (res.error || 'Не удалось получить ссылку');
                if (res.ok) {
                    setTimeout(() => { try { window.close(); } catch (e) {} }, 900);
                }
            };

            const findElByText = (sel, re) => Array.from(document.querySelectorAll(sel)).find((el) => {
                if (el.offsetParent === null) return false;
                const label = (el.textContent || '').trim() || (el.getAttribute('aria-label') || '').trim() || (el.getAttribute('title') || '').trim();
                return re.test(label);
            });

            let step = 0; // 0=open latest recording, 1=open access settings, 2=set share anyone, 3=copy link
            let tries = 0;
            const iv = setInterval(async () => {
                tries++;
                if (tries === 1) console.log('[kvanttouch] ktalk grab poll tick #1, step=', step, 'url=', window.location.href);
                if (tries > 60) {
                    clearInterval(iv);
                    finishGrab({ ok: false, error: 'Не удалось автоматически найти кнопки доступа/ссылки.' });
                    return;
                }
                if (step === 0) {
                    const accessBtn = findElByText('button, a', /access settings|настройки доступа|share|поделиться/i);
                    if (accessBtn) { console.log('[kvanttouch] ktalk step 0 -> 2 (accessBtn found)'); accessBtn.click(); step = 2; return; }
                    const isLiveOrProcessing = (el) => {
                        const txt = (el?.closest('article, [role="button"], li, div')?.textContent || el?.textContent || '').trim();
                        return /(идёт запись|запись идёт|записывается|обрабатывается|processing)/i.test(txt);
                    };
                    const recLink = document.querySelector('a[href*="/content/artifacts/recordings/"], a[href*="/recordings/"]');
                    if (recLink && recLink.offsetParent !== null) {
                        if (isLiveOrProcessing(recLink)) {
                            clearInterval(iv);
                            finishGrab({ ok: false, error: 'Запись ещё идёт — сначала остановите её в Контур.Толке' });
                            return;
                        }
                        console.log('[kvanttouch] ktalk step 0 -> 1 (recLink clicked):', recLink.getAttribute('href'));
                        recLink.click();
                        step = 1;
                        return;
                    }
                    const card = Array.from(document.querySelectorAll('article, [role="button"], div')).find((el) =>
                        el.offsetParent !== null && /\b(today|yesterday)\b|сегодня|вчера/i.test(el.textContent || '') && el.querySelector('img, canvas, [style*="border-radius"]') && el.clientWidth > 180 && el.clientWidth < 460
                    );
                    if (card) {
                        if (isLiveOrProcessing(card)) {
                            clearInterval(iv);
                            finishGrab({ ok: false, error: 'Запись ещё идёт — сначала остановите её в Контур.Толке' });
                            return;
                        }
                        console.log('[kvanttouch] ktalk step 0 -> 1 (card clicked)');
                        card.click();
                        step = 1;
                    }
                } else if (step === 1) {
                    const accessBtn = findElByText('button, a', /access settings|настройки доступа|share|поделиться|доступ/i);
                    if (accessBtn) { console.log('[kvanttouch] ktalk step 1 -> 2 (accessBtn clicked)'); accessBtn.click(); step = 2; return; }
                } else if (step === 2) {
                    const modalOpen = Boolean(findElByText('h1, h2, h3, [role="dialog"]', /access settings|настройки доступа/i));
                    if (!modalOpen) return;
                    const findShortClickable = (re) => Array.from(document.querySelectorAll('button, [role="button"], [role="combobox"], [role="option"], [role="menuitem"], li, span, div')).find((el) => {
                        if (el.offsetParent === null) return false;
                        const txt = (el.textContent || '').trim();
                        return txt.length > 0 && txt.length < 70 && re.test(txt);
                    });
                    const disabledTrigger = findShortClickable(/public access is disabled|публичный доступ отключ[её]н|доступ по ссылке отключ[её]н|доступ ограничен/i);
                    if (disabledTrigger) {
                        console.log('[kvanttouch] ktalk step 2 clicking disabled trigger:', (disabledTrigger.textContent || '').trim());
                        disabledTrigger.click();
                        step = 2.5;
                        setTimeout(() => {
                            const pubOpt = findShortClickable(/everyone on the internet|anyone with the link|share with anyone|available to everyone|всем в интернете|доступ по ссылке|доступен всем|открыть доступ|публичный доступ/i);
                            if (pubOpt && pubOpt !== disabledTrigger) {
                                console.log('[kvanttouch] ktalk step 2.5 clicking public option:', (pubOpt.textContent || '').trim());
                                pubOpt.click();
                            } else {
                                console.log('[kvanttouch] ktalk step 2.5 public option NOT found');
                            }
                            setTimeout(() => { console.log('[kvanttouch] ktalk step 2.5 -> 3'); step = 3; }, 450);
                        }, 380);
                        return;
                    }
                    const anyoneOpt = findElByText('[role="option"], [role="menuitem"], li, button', /everyone on the internet|share with anyone who has the link|anyone with the link|всем в интернете|по ссылке/i);
                    if (anyoneOpt) {
                        const txt = (anyoneOpt.textContent || '').trim();
                        console.log('[kvanttouch] ktalk step 2 option found:', txt);
                        if (/everyone on the internet|share with anyone|anyone with the link|всем в интернете|по ссылке/i.test(txt)) {
                            anyoneOpt.click();
                            step = 2.5;
                            setTimeout(() => {
                                const subOpt = findElByText('[role="option"], [role="menuitem"], li, button', /anyone|всем в интернете|everyone|по ссылке/i);
                                if (subOpt && subOpt !== anyoneOpt) subOpt.click();
                                setTimeout(() => { console.log('[kvanttouch] ktalk step 2.5 -> 3'); step = 3; }, 350);
                            }, 320);
                            return;
                        }
                    }
                    console.log('[kvanttouch] ktalk step 2 -> 3 (no access option needed/matched)');
                    step = 3;
                } else if (step === 2.5) {
                    // waiting for share dropdown selection to finish
                } else if (step === 3) {
                    const copyBtn = findElByText('button, a', /copy link|скопировать ссылку|копировать ссылку/i);
                    if (copyBtn) {
                        console.log('[kvanttouch] ktalk step 3 clicking copyBtn:', copyBtn.tagName, (copyBtn.textContent || '').trim(), copyBtn.getAttribute('href') || '');
                        if (copyBtn.tagName === 'A' && copyBtn.href) saveIfUrl(copyBtn.href);
                        copyBtn.click();
                        step = 4;
                        clearInterval(iv);
                        setTimeout(async () => {
                            let url = capturedUrl;
                            if (!url) {
                                const inp = document.querySelector('input[value*="ktalk.ru"], input[value^="https://"]');
                                if (inp?.value) saveIfUrl(inp.value);
                                url = capturedUrl;
                            }
                            if (!url) {
                                try { saveIfUrl(await navigator.clipboard.readText()); url = capturedUrl; } catch (e) {}
                            }
                            if (!url && /^\/(?:content\/artifacts\/)?recordings\/[A-Za-z0-9_-]+\/?$/.test(window.location.pathname)) {
                                saveIfUrl(window.location.origin + window.location.pathname.replace(/\/+$/, ''));
                                url = capturedUrl;
                                console.log('[kvanttouch] ktalk fallback to canonical location URL:', url);
                            }
                            console.log('[kvanttouch] ktalk grab result url:', Boolean(url), 'location:', window.location.href);
                            clearInterval(iv);
                            if (url && /^https?:\/\//i.test(url)) finishGrab({ ok: true, url });
                            else finishGrab({ ok: false, error: 'Не удалось получить ссылку на запись — проверьте консоль (F12)' });
                        }, 800);
                    }
                }
            }, 500);
            return;
        }

        if (!hash.includes('kvant_rec=')) return;

        let recMeta = { name: '', autoClose: false };
        try {
            const raw = decodeURIComponent(hash.split('kvant_rec=')[1]);
            if (raw.startsWith('{')) recMeta = JSON.parse(raw);
            else recMeta.name = raw;
        } catch (e) {}

        const recordName = String(recMeta.name || '').trim();
        const autoClose = Boolean(recMeta.autoClose);

        // Remove hash so manual reload doesn't re-trigger
        try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}

        // Copy name immediately as reliable fallback
        if (recordName) {
            try { navigator.clipboard.writeText(recordName); } catch (e) {}
        }

        // Clean violet card in the top-right corner, auto-dismisses smoothly
        const pill = document.createElement('div');
        pill.style.cssText = 'position:fixed;top:60px;right:18px;z-index:999999;background:rgba(33,0,63,0.96);color:#F6E9FF;border-radius:14px;padding:12px 16px;font-family:"TikTok Sans",system-ui,sans-serif;font-size:13.5px;line-height:1.4;box-shadow:0 14px 36px rgba(0,0,0,.45),inset 0 1px 0 rgba(246,233,255,.12);max-width:340px;cursor:pointer;transition:opacity 240ms ease,transform 240ms ease;';
        const titleLine = document.createElement('div');
        titleLine.style.cssText = 'font-size:12px;font-weight:700;color:#F6E9FF;margin-bottom:4px;letter-spacing:0.01em;';
        titleLine.textContent = '((квантtouch))';
        const statusSpan = document.createElement('div');
        statusSpan.textContent = recordName ? `Запись: «${recordName}»` : 'Запуск записи…';
        pill.appendChild(titleLine);
        pill.appendChild(statusSpan);
        document.body.appendChild(pill);

        const dismissPill = () => {
            pill.style.opacity = '0';
            pill.style.transform = 'translateY(-6px)';
            setTimeout(() => pill.remove(), 260);
        };
        pill.addEventListener('click', dismissPill);
        setTimeout(dismissPill, 5000);

        const setNativeValue = (el, val) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
            if (setter) setter.call(el, val);
            else el.value = val;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        };

        const findBtnByText = (re) => Array.from(document.querySelectorAll('button, a[role="button"]')).find((b) => {
            if (b.disabled || b.offsetParent === null) return false;
            const txt = (b.textContent || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
            return re.test(txt);
        });

        let step = 0; // 0=join browser/meeting, 1=open rec dialog & fill name, 2=confirm start recording
        let joinedRoom = false;
        let tries = 0;
        const timer = setInterval(() => {
            tries++;
            if (tries > 60) {
                clearInterval(timer);
                statusSpan.textContent = recordName
                    ? `Скопировано: «${recordName}» — запустите запись вручную.`
                    : 'Не удалось автоматически запустить запись.';
                return;
            }

            if (step === 0) {
                const browserBtn = findBtnByText(/продолжить в браузере|войти в браузере|открыть в браузере|continue in browser|open in browser/i);
                if (browserBtn) {
                    console.log('[kvanttouch] ktalk click browserBtn:', browserBtn.textContent.trim());
                    browserBtn.click();
                    return;
                }
                if (!joinedRoom) {
                    const joinBtn = findBtnByText(/^присоединиться$|^войти$|^join$|^join meeting$|^join the meeting$|^enter meeting$/i);
                    if (joinBtn) {
                        console.log('[kvanttouch] ktalk click joinBtn:', joinBtn.textContent.trim());
                        joinedRoom = true;
                        joinBtn.click();
                        return;
                    }
                }
                const recBtn = findBtnByText(/начать запись|запись|^record$|start recording|more actions|ещё|еще/i);
                if (recBtn) {
                    console.log('[kvanttouch] ktalk click recBtn:', (recBtn.textContent || recBtn.getAttribute('aria-label') || recBtn.getAttribute('title') || '').trim());
                    recBtn.click();
                    step = 1;
                    return;
                }
            } else if (step === 1) {
                const input = document.querySelector('input[placeholder*="назван" i], input[placeholder*="запис" i], input[placeholder*="name" i], input[placeholder*="title" i], input[placeholder*="record" i]');
                if (input && input.offsetParent !== null) {
                    console.log('[kvanttouch] ktalk fill record name');
                    if (recordName) setNativeValue(input, recordName);
                    step = 2;
                    return;
                }
                const recMenuBtn = findBtnByText(/начать запись|запустить запись|start recording|^record$/i);
                if (recMenuBtn) {
                    console.log('[kvanttouch] ktalk click recMenuBtn:', recMenuBtn.textContent.trim());
                    recMenuBtn.click();
                    return;
                }
            } else if (step === 2) {
                const confirmBtn = findBtnByText(/^начать$|^начать запись$|^старт$|^записать$|^start$|^start recording$|^record$/i);
                if (!confirmBtn) return; // NEVER jump to desktop app until recording actually started!
                console.log('[kvanttouch] ktalk confirm start recording:', confirmBtn.textContent.trim());
                confirmBtn.click();
                statusSpan.textContent = 'Запись запущена — открываем Контур.Толк на ПК…';
                clearInterval(timer);
                setTimeout(() => {
                    const appBtn = findBtnByText(/открыть в приложении|в приложении|open in app|desktop app/i);
                    if (appBtn) {
                        appBtn.click();
                    } else {
                        const roomPath = window.location.pathname.replace(/^\/+/, '');
                        const deepUrl = `ktalk://${host}/${roomPath}`;
                        const a = document.createElement('a');
                        a.href = deepUrl;
                        a.style.display = 'none';
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                    }
                    if (autoClose) {
                        setTimeout(() => { try { window.close(); } catch (e) {} }, 1800);
                    }
                }, 2500);
            }
        }, 500);
        }); // end onDomReady for Role 3A/3B
    }
})();
