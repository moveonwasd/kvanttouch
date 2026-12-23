// ==UserScript==
// @name         ((квантtouch))
// @namespace    https://moveonwasd.github.io/kvanttouch/
// @version      2.0.0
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
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        GM_openInTab
// @grant        window.close
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const host = window.location.hostname;
    const SCRIPT_VERSION = (typeof GM_info !== 'undefined' && GM_info.script) ? GM_info.script.version : '2.0.0';
    const STORE_KEY = 'kvant_touch_store_v2';

    const CRM_BASE = 'https://codeclassonline.s20.online';
    const ERP_BASE = 'https://erp.kvantastica.ru';

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------
    function gmRequest(options) {
        return new Promise((resolve) => {
            try {
                GM_xmlhttpRequest({
                    method: options.method || 'GET',
                    url: options.url,
                    data: options.data,
                    timeout: options.timeout || 12000,
                    anonymous: false,
                    headers: {
                        'Accept': options.accept || 'application/json, text/plain, */*',
                        'X-Requested-With': 'XMLHttpRequest',
                        ...(options.headers || {})
                    },
                    onload: (res) => {
                        const finalUrl = res.finalUrl || options.url;
                        const text = (res.responseText || '').trim();
                        const looksLikeLogin =
                            finalUrl.includes('/login') ||
                            finalUrl.includes('/auth') ||
                            res.status === 401 ||
                            res.status === 403 ||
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
                    ontimeout: () => resolve({ ok: false, unreachable: true, error: 'Таймаут (12с)' }),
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

    function getDatePair(dateStr) {
        const pad = (n) => String(n).padStart(2, '0');
        const d = dateStr
            ? new Date(...dateStr.split('-').map((v, i) => (i === 1 ? Number(v) - 1 : Number(v))))
            : new Date();
        const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const next = new Date(d);
        next.setDate(next.getDate() + 1);
        const tomorrow = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
        return { today, tomorrow };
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
    // CRM Popover Parser (balances & paused/frozen dates)
    // -------------------------------------------------------------------------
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
            const items = doc.querySelectorAll('.popover-participants-container a[href*="/customer/view"], .popover-participants-container li, .popover-participants-container div');
            items.forEach((el) => {
                const link = el.tagName === 'A' ? el : el.querySelector('a[href*="/customer/view"]');
                if (!link) return;
                const hm = (link.getAttribute('href') || '').match(/id=(\d+)/);
                if (!hm) return;
                const cid = hm[1];
                const fullText = (el.textContent || '').replace(/\s+/g, ' ').trim();
                const balMatch = fullText.match(/\((-?\d+)\s*ост(?:,\s*([\d.]+))?\)/i);
                const pauseMatch = fullText.match(/\(пауза\s*([^)]+)\)/i);
                const isPaused = Boolean(
                    pauseMatch ||
                    link.classList.contains('text-muted') ||
                    el.querySelector('.ion-ios-pause')
                );
                if (!result.students[cid]) {
                    result.students[cid] = {
                        balance: balMatch ? Number(balMatch[1]) : null,
                        balanceUntil: balMatch && balMatch[2] ? balMatch[2] : null,
                        paused: isPaused,
                        pauseRange: pauseMatch ? pauseMatch[1].trim() : null
                    };
                }
            });
        } catch (e) {}
        return result;
    }

    // -------------------------------------------------------------------------
    // ERP app_data Parser (materials, presentations, students, self_service)
    // -------------------------------------------------------------------------
    function parseAppDataFromHtml(html) {
        if (!html || !html.includes('app_data')) return null;
        try {
            const match = html.match(/app_data\s*=\s*(\{[\s\S]*?\});\s*(?:window\.|<\/script>|var\s|const\s|let\s)/);
            if (!match) return null;
            const appData = JSON.parse(match[1]);
            const lesson = appData.lesson || {};
            const schedule = appData.schedule || {};
            const docs = [];
            ['blanks', 'finished_project', 'presentation', 'training_manual', 'workbook'].forEach((slot) => {
                const link = lesson[`${slot}_link`] || lesson[`file_${slot}`];
                if (link) {
                    const isPres = slot === 'presentation';
                    const isMan = slot === 'training_manual';
                    const encoded = btoa(unescape(encodeURIComponent(String(link))));
                    docs.push({
                        slot,
                        url: link.startsWith('http')
                            ? `${ERP_BASE}/admin/teacher-study-document-view/?document=${encodeURIComponent(encoded)}&type=${isPres ? 'pres' : (isMan ? 'man' : slot)}`
                            : `${ERP_BASE}${link}`,
                        directUrl: link
                    });
                }
            });
            const presDoc = docs.find((d) => d.slot === 'presentation') || null;
            const presentList = Array.isArray(appData.journalPresent) ? appData.journalPresent : [];
            const absentList = Array.isArray(appData.journalsNot) ? appData.journalsNot : [];

            return {
                scheduleId: String(schedule.id || ''),
                flag: Boolean(schedule.flag),
                selfServiceAllowed: schedule.self_service_allowed !== false,
                startAt: schedule.start_at || null,
                endAt: schedule.end_at || null,
                lessonCommunicationsEnabled: Boolean(appData.lessonCommunicationsEnabled),
                hasLessonData: Boolean(lesson.title),
                hasMaterials: docs.length > 0 || (Array.isArray(appData.stages) && appData.stages.length > 0),
                presentationUrl: presDoc ? presDoc.url : null,
                materialsCount: docs.length,
                stagesCount: Array.isArray(appData.stages) ? appData.stages.length : 0,
                students: [...presentList.map((s) => ({ ...s, connected: true })), ...absentList.map((s) => ({ ...s, connected: false }))]
                    .map((s) => ({
                        userId: s.user_id || s.user?.id || null,
                        journalId: s.id || null,
                        name: s.user?.name || s.name || '',
                        connected: s.connected,
                        coinsTotal: s.coins ?? 0,
                        coinsLesson: s.coinsLesson ?? 0
                    }))
            };
        } catch (e) {
            return null;
        }
    }

    // -------------------------------------------------------------------------
    // Same-origin ERP Tab Bridge Fallback
    // -------------------------------------------------------------------------
    function callErpTabBridge(action, payload) {
        return new Promise((resolve) => {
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
                if (bgTab && typeof bgTab.close === 'function') {
                    try { bgTab.close(); } catch (e) {}
                }
            };

            listenerId = GM_addValueChangeListener('kvant_erp_res_v2', (name, oldVal, newVal) => {
                if (settled || !newVal || newVal.reqId !== reqId) return;
                settled = true;
                cleanup();
                resolve(newVal.result);
            });

            GM_setValue('kvant_erp_req_v2', { reqId, action, payload, ts: Date.now() });

            openTimer = setTimeout(() => {
                if (settled || typeof GM_openInTab !== 'function') return;
                try {
                    const encoded = encodeURIComponent(JSON.stringify({ reqId, action, payload }));
                    bgTab = GM_openInTab(`${ERP_BASE}/admin/teacher-study#kvant_sync=${encoded}`, {
                        active: false, insert: false, setParent: true
                    });
                } catch (e) {}
            }, 850);

            hardTimer = setTimeout(() => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(null);
            }, 12000);
        });
    }

    // -------------------------------------------------------------------------
    // Data Fetching for Selected Date (+ Horizon for Warnings)
    // -------------------------------------------------------------------------
    async function fetchScheduleData(dateStr, horizonDays = 1) {
        const { today, tomorrow } = getDatePair(dateStr);
        const endDate = new Date(...today.split('-').map((v, i) => (i === 1 ? Number(v) - 1 : Number(v))));
        endDate.setDate(endDate.getDate() + Math.max(1, Number(horizonDays) || 1));
        const pad = (n) => String(n).padStart(2, '0');
        const rangeEnd = `${endDate.getFullYear()}-${pad(endDate.getMonth() + 1)}-${pad(endDate.getDate())}`;

        const [crm, erpStudyRes, erpArchiveRes] = await Promise.all([
            gmRequest({
                url: `${CRM_BASE}/teacher/1/calendar/fetch?start=${today}&end=${rangeEnd}&page=1`,
                expectJson: true,
                validate: isCrmValid,
                headers: crmHeaders
            }),
            gmRequest({
                url: `${ERP_BASE}/api/admin/teacher/study?page=1`,
                expectJson: true,
                validate: isErpValid,
                headers: erpHeaders
            }),
            gmRequest({
                url: `${ERP_BASE}/api/admin/teacher/study/archive?page=1`,
                expectJson: true,
                validate: isErpValid,
                headers: erpHeaders
            })
        ]);

        let erpStudy = erpStudyRes;
        let erpArchive = erpArchiveRes;

        // If ERP GM_xmlhttpRequest failed auth, use same-origin ERP tab bridge
        if ((!erpStudy.ok && erpStudy.authRequired) || (!erpArchive.ok && erpArchive.authRequired)) {
            const bridge = await callErpTabBridge('FETCH_LISTS', { today, rangeEnd });
            if (bridge) {
                erpStudy = bridge.erpStudy;
                erpArchive = bridge.erpArchive;
            }
        }

        // Fetch popovers for today's CRM lessons (balances + paused flags)
        const popovers = {};
        if (crm.ok && Array.isArray(crm.data.collection)) {
            const targetCrm = crm.data.collection.filter((c) => c.date === today);
            await Promise.all(targetCrm.map(async (c) => {
                const pop = await gmRequest({
                    url: `${CRM_BASE}/common/1/ajax/popover?module=teacher&id=${c.id}&regular=0&date=${today}`,
                    expectJson: false,
                    headers: crmHeaders
                });
                if (pop.ok) {
                    popovers[String(c.id)] = parsePopoverHtml(pop.text);
                }
            }));
        }

        // Fetch app_data for today's & stale ERP lessons (materials, presentation, empty groupTitle student)
        const details = {};
        const erpPool = [
            ...(erpStudy.ok ? (erpStudy.data.data || []) : []),
            ...(erpArchive.ok ? (erpArchive.data.data || []) : [])
        ];
        const neededDetails = erpPool.filter((e) => {
            const d = (e.date_start || '').slice(0, 10);
            const isTarget = d === today;
            const isStaleAttention = d < today && e.lifecycleState !== 'completed';
            return isTarget || isStaleAttention;
        }).slice(0, 16);

        if (erpStudy.ok && neededDetails.length > 0) {
            await Promise.all(neededDetails.map(async (e) => {
                const sid = String(e.scheduleId || e.id);
                const page = await gmRequest({
                    url: `${ERP_BASE}/admin/teacher-study/${sid}`,
                    expectJson: false,
                    headers: erpHeaders
                });
                if (page.ok) {
                    const parsed = parseAppDataFromHtml(page.text);
                    if (parsed) details[sid] = parsed;
                }
            }));
        }

        // Check Kontur.Talk session health lightly if URL provided
        const store = GM_getValue(STORE_KEY, {});
        let talkAuthOk = true;
        if (store.settings && store.settings.talkUrl) {
            try {
                const talkOrigin = new URL(store.settings.talkUrl).origin;
                const check = await gmRequest({
                    url: `${talkOrigin}/api/profile`,
                    expectJson: true
                });
                if (check.authRequired) talkAuthOk = false;
            } catch (e) {}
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
    async function crmChangeStatus(lessonId, status) {
        return gmRequest({
            url: `${CRM_BASE}/teacher/1/calendar/status?id=${lessonId}&status=${status}`,
            expectJson: false,
            headers: crmHeaders
        });
    }

    async function crmReturnToPlanned(lessonId, currentStatus) {
        if (String(currentStatus) === '3') {
            return gmRequest({
                url: `${CRM_BASE}/teacher/1/calendar/done-to-planned?id=${lessonId}`,
                expectJson: false,
                headers: crmHeaders
            });
        }
        return crmChangeStatus(lessonId, 1);
    }

    async function crmCancelWithNote(lessonId, noteText) {
        // Fresh read calendar/update to preserve CSRF and existing fields
        const formRes = await gmRequest({
            url: `${CRM_BASE}/teacher/1/calendar/update?id=${lessonId}`,
            expectJson: false,
            headers: crmHeaders
        });
        if (formRes.ok && noteText) {
            const doc = new DOMParser().parseFromString(formRes.text, 'text/html');
            const form = doc.querySelector('form');
            if (form) {
                const fd = new URLSearchParams();
                form.querySelectorAll('input, select, textarea').forEach((el) => {
                    if (!el.name) return;
                    if (el.type === 'checkbox' || el.type === 'radio') {
                        if (el.checked) fd.append(el.name, el.value || '1');
                    } else if (el.name.endsWith('[note]')) {
                        fd.append(el.name, noteText);
                    } else {
                        fd.append(el.name, el.value || '');
                    }
                });
                await gmRequest({
                    method: 'POST',
                    url: `${CRM_BASE}${form.getAttribute('action') || `/teacher/1/calendar/update?id=${lessonId}`}`,
                    data: fd.toString(),
                    headers: { ...crmHeaders, 'Content-Type': 'application/x-www-form-urlencoded' }
                });
            }
        }
        return crmChangeStatus(lessonId, 2);
    }

    async function erpStartLesson(scheduleId) {
        return gmRequest({
            method: 'POST',
            url: `${ERP_BASE}/api/admin/teacher/study/lessons/${scheduleId}`,
            expectJson: true,
            headers: erpHeaders
        });
    }

    async function erpFinishLesson(scheduleId) {
        let res = await gmRequest({
            method: 'POST',
            url: `${ERP_BASE}/api/admin/teacher/study/lessons/${scheduleId}/finish`,
            data: JSON.stringify({ summary_message: '', skip_summary: true }),
            expectJson: true,
            headers: { ...erpHeaders, 'Content-Type': 'application/json' }
        });
        if (!res.ok && res.status === 449) {
            res = await gmRequest({
                method: 'POST',
                url: `${ERP_BASE}/api/admin/teacher/study/lessons/${scheduleId}/finish?force`,
                data: JSON.stringify({ summary_message: '', skip_summary: true }),
                expectJson: true,
                headers: { ...erpHeaders, 'Content-Type': 'application/json' }
            });
        }
        return res;
    }

    async function erpSaveCoins(userId, journalId, formObj) {
        return gmRequest({
            method: 'POST',
            url: `${ERP_BASE}/api/admin/coin/add-form`,
            data: JSON.stringify({ form: formObj, user_id: userId, journal_id: journalId }),
            expectJson: true,
            headers: { ...erpHeaders, 'Content-Type': 'application/json' }
        });
    }

    async function bitrixCall(webhookBase, method, params) {
        if (!webhookBase) return { ok: false, error: 'Не указан вебхук Битрикс24' };
        const clean = webhookBase.replace(/\/+$/, '');
        return gmRequest({
            method: 'POST',
            url: `${clean}/${method}.json`,
            data: JSON.stringify(params || {}),
            expectJson: true,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    // -------------------------------------------------------------------------
    // ROLE 1: DASHBOARD (GitHub Pages)
    // -------------------------------------------------------------------------
    if (host.includes('github.io')) {
        const send = (type, payload, requestId) => {
            window.postMessage({ source: 'KVANT_BRIDGE', type, payload, requestId, version: SCRIPT_VERSION }, '*');
        };

        window.addEventListener('message', async (event) => {
            if (event.origin !== window.location.origin) return;
            if (!event.data || event.data.source !== 'KVANT_UI') return;
            const { type, requestId, payload } = event.data;

            if (type === 'PING') {
                send('BRIDGE_READY', { version: SCRIPT_VERSION, store: GM_getValue(STORE_KEY, null) }, requestId);
            } else if (type === 'STORE_SAVE') {
                GM_setValue(STORE_KEY, payload);
                send('STORE_SAVED', { ok: true }, requestId);
            } else if (type === 'FETCH_TODAY') {
                const data = await fetchScheduleData(payload?.date, payload?.horizonDays);
                send('TODAY_DATA', data, requestId);
            } else if (type === 'CRM_CANCEL') {
                const res = await crmCancelWithNote(payload.lessonId, payload.note);
                send('ACTION_RESULT', res, requestId);
            } else if (type === 'CRM_RETURN') {
                const res = await crmReturnToPlanned(payload.lessonId, payload.status);
                send('ACTION_RESULT', res, requestId);
            } else if (type === 'ERP_START') {
                const res = await erpStartLesson(payload.scheduleId);
                send('ACTION_RESULT', res, requestId);
            } else if (type === 'ERP_FINISH') {
                const res = await erpFinishLesson(payload.scheduleId);
                send('ACTION_RESULT', res, requestId);
            } else if (type === 'ERP_SAVE_COINS') {
                const res = await erpSaveCoins(payload.userId, payload.journalId, payload.form);
                send('ACTION_RESULT', res, requestId);
            } else if (type === 'B24_CALL') {
                const res = await bitrixCall(payload.webhook, payload.method, payload.params);
                send('ACTION_RESULT', res, requestId);
            } else if (type === 'OPEN_TALK_REC') {
                const talkUrl = payload?.url;
                if (talkUrl) {
                    const hashName = encodeURIComponent(payload.recordName || '');
                    GM_openInTab(`${talkUrl}#kvant_rec=${hashName}`, { active: true });
                    send('ACTION_RESULT', { ok: true }, requestId);
                } else {
                    send('ACTION_RESULT', { ok: false, error: 'Не указана ссылка на Контур.Толк' }, requestId);
                }
            }
        });

        send('BRIDGE_READY', { version: SCRIPT_VERSION, store: GM_getValue(STORE_KEY, null) });
    }

    // -------------------------------------------------------------------------
    // ROLE 2: ERP SAME-ORIGIN WORKER
    // -------------------------------------------------------------------------
    else if (host.includes('erp.kvantastica.ru')) {
        async function sameOriginFetch(url) {
            try {
                const headers = { 'Accept': 'application/json, text/plain, */*', 'X-Requested-With': 'XMLHttpRequest' };
                const csrf = document.querySelector('meta[name="csrf-token"]');
                if (csrf?.content) headers['X-CSRF-TOKEN'] = csrf.content;
                const xsrf = getCookie('XSRF-TOKEN');
                if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;
                const res = await fetch(url, { credentials: 'same-origin', headers });
                if (res.redirected && res.url.includes('/login')) return { ok: false, authRequired: true };
                if (res.status === 401 || res.status === 403) return { ok: false, authRequired: true };
                if (!res.ok) return { ok: false, unreachable: true, error: `HTTP ${res.status}` };
                const text = await res.text();
                if (text.trim().startsWith('<')) return { ok: false, authRequired: true };
                return { ok: true, data: JSON.parse(text) };
            } catch (e) {
                return { ok: false, unreachable: true, error: String(e) };
            }
        }

        async function handleErpBridge(req) {
            if (!req || !req.reqId) return;
            if (window.location.pathname.includes('/login')) {
                GM_setValue('kvant_erp_res_v2', {
                    reqId: req.reqId,
                    result: {
                        erpStudy: { ok: false, authRequired: true },
                        erpArchive: { ok: false, authRequired: true }
                    }
                });
                return;
            }
            const [erpStudy, erpArchive] = await Promise.all([
                sameOriginFetch('/api/admin/teacher/study?page=1'),
                sameOriginFetch('/api/admin/teacher/study/archive?page=1')
            ]);
            GM_setValue('kvant_erp_res_v2', { reqId: req.reqId, result: { erpStudy, erpArchive } });
        }

        const hash = window.location.hash || '';
        if (hash.includes('kvant_sync=')) {
            try {
                const raw = decodeURIComponent(hash.split('kvant_sync=')[1]);
                const req = JSON.parse(raw);
                handleErpBridge(req).then(() => setTimeout(() => { try { window.close(); } catch (e) {} }, 120));
            } catch (e) {}
        } else {
            GM_addValueChangeListener('kvant_erp_req_v2', (name, oldVal, newVal, remote) => {
                if (remote && newVal?.reqId) handleErpBridge(newVal);
            });
        }
    }
})();
