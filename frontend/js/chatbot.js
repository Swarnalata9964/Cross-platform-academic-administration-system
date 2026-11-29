/**
 * Academic AI Assistant Chatbot Widget
 * Cross-Platform Academic Administration System
 *
 * Self-contained IIFE. Integrates with the project's api.js and auth.js.
 * Uses ams_token from auth / localStorage.
 *
 * API Endpoints consumed:
 *   GET  /chatbot/status        → { success, online, model, modelAvailable, message }
 *   GET  /chatbot/suggestions   → { success, role, suggestions }
 *   POST /chatbot/message       → { success, response, model, isAIGenerated, sources, runtimeNotice }
 *   POST /chatbot/clear         → { success, message }
 */
(function AMS_Chatbot() {
    'use strict';

    // Prevent duplicate initializations
    if (window.__AMS_CHATBOT_INITIALIZED__) {
        return;
    }
    window.__AMS_CHATBOT_INITIALIZED__ = true;

    /* ── Constants ─────────────────────────────────────────────────────────── */
    const MAX_CHARS = 500;

    /* ── State ──────────────────────────────────────────────────────────────── */
    let isOpen        = false;
    let isSending     = false;
    let currentStatus = { online: false, modelAvailable: false, model: 'unknown' };

    /* ── Auth & API Resolution ──────────────────────────────────────────────── */
    function getToken() {
        if (typeof auth !== 'undefined' && typeof auth.getToken === 'function') {
            return auth.getToken();
        }
        return localStorage.getItem('ams_token') || sessionStorage.getItem('ams_token') || null;
    }

    function getUser() {
        if (typeof auth !== 'undefined' && typeof auth.getUser === 'function') {
            return auth.getUser();
        }
        try {
            const raw = localStorage.getItem('ams_user');
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }

    async function apiGet(endpoint) {
        if (typeof api !== 'undefined' && typeof api.get === 'function') {
            const res = await api.get(endpoint);
            if (!res.ok) {
                const msg = (res.data && res.data.message) ? res.data.message : ('HTTP ' + res.status);
                throw new Error(msg);
            }
            return res.data;
        }
        // Direct fetch fallback
        const base = (typeof API_BASE_URL !== 'undefined') ? API_BASE_URL : 'http://localhost:5000/api';
        const token = getToken();
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;
        const resp = await fetch(base + endpoint, { headers });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
    }

    async function apiPost(endpoint, body) {
        if (typeof api !== 'undefined' && typeof api.post === 'function') {
            const res = await api.post(endpoint, body);
            if (!res.ok) {
                const msg = (res.data && res.data.message) ? res.data.message : ('HTTP ' + res.status);
                throw new Error(msg);
            }
            return res.data;
        }
        // Direct fetch fallback
        const base = (typeof API_BASE_URL !== 'undefined') ? API_BASE_URL : 'http://localhost:5000/api';
        const token = getToken();
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;
        const resp = await fetch(base + endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify(body)
        });
        if (!resp.ok) {
            let errMsg = 'HTTP ' + resp.status;
            try { const j = await resp.json(); errMsg = j.message || errMsg; } catch {}
            throw new Error(errMsg);
        }
        return resp.json();
    }

    /* ── Markdown-lite Safe Renderer ─────────────────────────────────────────── */
    function renderMarkdown(text) {
        if (!text) return '';
        // 1. Escape HTML entities
        let html = text
            .replace(/&/g,  '&amp;')
            .replace(/</g,  '&lt;')
            .replace(/>/g,  '&gt;');

        // 2. Bold **text**
        html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

        // 3. Italic *text*
        html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

        // 4. Bullets and linebreaks
        const lines = html.split('\n');
        const out = [];
        let inUl = false;
        for (const line of lines) {
            const bulletMatch = line.match(/^[•\-\*]\s+(.+)/);
            if (bulletMatch) {
                if (!inUl) { out.push('<ul>'); inUl = true; }
                out.push('<li>' + bulletMatch[1] + '</li>');
            } else {
                if (inUl) { out.push('</ul>'); inUl = false; }
                if (line.trim() === '') {
                    out.push('<br>');
                } else {
                    out.push('<p style="margin:2px 0">' + line + '</p>');
                }
            }
        }
        if (inUl) out.push('</ul>');
        return out.join('');
    }

    /* ── DOM Builder ─────────────────────────────────────────────────────────── */
    function buildWidget() {
        // Prevent double DOM injection
        if (document.getElementById('ams-chatbot-launcher')) return;

        const user = getUser();
        const role = user?.role || 'STUDENT';
        const roleName = role.charAt(0) + role.slice(1).toLowerCase();

        // ── Launcher Button
        const launcher = document.createElement('button');
        launcher.id = 'ams-chatbot-launcher';
        launcher.setAttribute('aria-label', 'Open Academic AI Assistant');
        launcher.setAttribute('title', 'Academic AI Assistant');
        launcher.setAttribute('type', 'button');
        launcher.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
            <span class="ams-chat-badge" aria-hidden="true"></span>`;

        // ── Chat Window
        const win = document.createElement('div');
        win.id = 'ams-chatbot-window';
        win.setAttribute('role', 'dialog');
        win.setAttribute('aria-label', 'Academic AI Assistant chat window');
        win.classList.add('ams-hidden');

        win.innerHTML = `
        <!-- Header -->
        <div id="ams-chatbot-header">
            <div class="ams-chatbot-avatar" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
                </svg>
            </div>
            <div class="ams-chatbot-title-block">
                <div class="ams-chatbot-title">Academic AI Assistant</div>
                <div class="ams-chatbot-subtitle">
                    <span class="ams-status-dot" id="ams-status-dot"></span>
                    <span id="ams-status-label">Checking runtime…</span>
                </div>
            </div>
            <div class="ams-chatbot-actions">
                <button class="ams-chatbot-action-btn" id="ams-clear-btn" aria-label="Clear conversation" title="Clear conversation" type="button">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.63"/>
                    </svg>
                </button>
                <button class="ams-chatbot-action-btn" id="ams-close-btn" aria-label="Close chat" title="Close chat" type="button">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                </button>
            </div>
        </div>

        <!-- Messages Container -->
        <div id="ams-chatbot-messages" aria-live="polite" aria-atomic="false">
            <div class="ams-welcome">
                <div class="ams-welcome-icon">🎓</div>
                <h6>Welcome, ${roleName}!</h6>
                <p>I am your verified Academic AI Assistant. Ask me about your ${role === 'STUDENT' ? 'attendance, enrolled subjects, grades, fees, or timetable' : role === 'FACULTY' ? 'assigned subjects, lecture schedule, or grading guidelines' : 'system metrics, curriculum, or administrative procedures'}.</p>
            </div>
        </div>

        <!-- Suggestions -->
        <div id="ams-chatbot-suggestions" aria-label="Suggested questions"></div>

        <!-- Input Row -->
        <div id="ams-chatbot-input-row">
            <textarea
                id="ams-chatbot-input"
                rows="1"
                placeholder="Ask an academic question…"
                maxlength="${MAX_CHARS}"
                aria-label="Your message"
            ></textarea>
            <button id="ams-chatbot-send" aria-label="Send message" disabled type="button">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
                </svg>
            </button>
        </div>`;

        document.body.appendChild(launcher);
        document.body.appendChild(win);
    }

    /* ── Scroll to Bottom ────────────────────────────────────────────────────── */
    function scrollToBottom() {
        const msgContainer = document.getElementById('ams-chatbot-messages');
        if (msgContainer) {
            msgContainer.scrollTop = msgContainer.scrollHeight;
        }
    }

    /* ── Render Message Bubble ───────────────────────────────────────────────── */
    function appendMessage(role, content, meta) {
        const msgContainer = document.getElementById('ams-chatbot-messages');
        if (!msgContainer) return;

        // Remove welcome screen on first user message
        const welcome = msgContainer.querySelector('.ams-welcome');
        if (welcome) welcome.remove();

        const bubble = document.createElement('div');
        bubble.className = 'ams-bubble ' + (role === 'user' ? 'ams-bubble-user' : 'ams-bubble-ai');

        const contentDiv = document.createElement('div');
        contentDiv.className = 'ams-bubble-content';

        if (role === 'user') {
            contentDiv.textContent = content; // textContent prevents injection
        } else {
            contentDiv.innerHTML = renderMarkdown(content);
        }
        bubble.appendChild(contentDiv);
        msgContainer.appendChild(bubble);

        // Metadata row for AI responses
        if (role === 'ai' && meta) {
            const metaEl = document.createElement('div');
            metaEl.className = 'ams-bubble-meta';

            const isAI = meta.isAIGenerated;
            const badge = isAI
                ? '<span class="ams-ai-badge ai">🤖 AI Model: ' + (meta.model || 'qwen2.5:1.5b') + '</span>'
                : '<span class="ams-ai-badge local">⚡ Factual Engine</span>';

            const notice = (!isAI && meta.runtimeNotice)
                ? ' <span class="ams-offline-notice">— Local LLM offline</span>'
                : '';

            metaEl.innerHTML = badge + notice;
            msgContainer.appendChild(metaEl);
        }

        scrollToBottom();
    }

    /* ── Typing Indicator ────────────────────────────────────────────────────── */
    function showTyping() {
        const msgContainer = document.getElementById('ams-chatbot-messages');
        if (!msgContainer) return;
        const el = document.createElement('div');
        el.id = 'ams-typing-indicator';
        el.className = 'ams-typing';
        el.innerHTML = '<div class="ams-typing-dot"></div><div class="ams-typing-dot"></div><div class="ams-typing-dot"></div>';
        msgContainer.appendChild(el);
        scrollToBottom();
    }

    function hideTyping() {
        const el = document.getElementById('ams-typing-indicator');
        if (el) el.remove();
    }

    /* ── Status Probe ─────────────────────────────────────────────────────────── */
    async function probeStatus() {
        const dot   = document.getElementById('ams-status-dot');
        const label = document.getElementById('ams-status-label');
        if (!dot || !label) return;

        try {
            const data = await apiGet('/chatbot/status');
            currentStatus = data;
            if (data.online && data.modelAvailable) {
                dot.className = 'ams-status-dot online';
                label.textContent = 'AI Online — ' + (data.model || 'qwen2.5:1.5b');
            } else if (data.online && !data.modelAvailable) {
                dot.className = 'ams-status-dot offline';
                label.textContent = 'Model pulling / loading…';
            } else {
                dot.className = 'ams-status-dot offline';
                label.textContent = 'Factual Engine (AI offline)';
            }
        } catch {
            dot.className = 'ams-status-dot error';
            label.textContent = 'Offline';
        }
    }

    /* ── Load Role Suggestions ────────────────────────────────────────────────── */
    async function loadSuggestions() {
        const container = document.getElementById('ams-chatbot-suggestions');
        if (!container) return;
        try {
            const data = await apiGet('/chatbot/suggestions');
            const suggestions = data.suggestions || [];
            container.innerHTML = '';
            suggestions.slice(0, 5).forEach(s => {
                const chip = document.createElement('button');
                chip.className = 'ams-chip';
                chip.type = 'button';
                chip.textContent = s;
                chip.addEventListener('click', () => {
                    const input = document.getElementById('ams-chatbot-input');
                    if (input) {
                        input.value = s;
                        autoResizeTextarea(input);
                        updateSendState();
                    }
                    sendMessage(s);
                });
                container.appendChild(chip);
            });
        } catch { /* suggestions optional */ }
    }

    /* ── Auto-resize Textarea ────────────────────────────────────────────────── */
    function autoResizeTextarea(ta) {
        ta.style.height = 'auto';
        ta.style.height = Math.min(ta.scrollHeight, 90) + 'px';
    }

    /* ── Enable / Disable Send Button ────────────────────────────────────────── */
    function updateSendState() {
        const input = document.getElementById('ams-chatbot-input');
        const btn   = document.getElementById('ams-chatbot-send');
        if (!input || !btn) return;
        const hasText = input.value.trim().length > 0;
        btn.disabled = !hasText || isSending;
    }

    /* ── Send Message ─────────────────────────────────────────────────────────── */
    async function sendMessage(overrideText) {
        if (isSending) return;
        const input = document.getElementById('ams-chatbot-input');
        const btn   = document.getElementById('ams-chatbot-send');
        if (!input || !btn) return;

        const text = (overrideText || input.value).trim();
        if (!text) return;

        input.value = '';
        autoResizeTextarea(input);
        btn.disabled = true;
        isSending = true;

        appendMessage('user', text, null);
        showTyping();

        try {
            const data = await apiPost('/chatbot/message', { message: text });
            hideTyping();
            appendMessage('ai', data.response, {
                isAIGenerated: data.isAIGenerated,
                model: data.model,
                runtimeNotice: data.runtimeNotice
            });
        } catch (err) {
            hideTyping();
            let errMsg = err.message || '';
            if (errMsg.includes('429')) {
                errMsg = 'Rate limit reached (max 20 messages/min). Please wait a moment.';
            } else if (errMsg.includes('401') || errMsg.includes('403')) {
                errMsg = 'Your session has expired. Please log in again.';
            } else if (!errMsg) {
                errMsg = 'An error occurred while connecting to the assistant. Please try again.';
            }
            appendMessage('ai', '⚠️ ' + errMsg, { isAIGenerated: false });
        } finally {
            isSending = false;
            updateSendState();
            input.focus();
        }
    }

    /* ── Clear Conversation ───────────────────────────────────────────────────── */
    async function clearConversation() {
        try {
            await apiPost('/chatbot/clear', {});
        } catch {}
        const msgContainer = document.getElementById('ams-chatbot-messages');
        if (msgContainer) {
            const user = getUser();
            const role = user?.role || 'STUDENT';
            const roleName = role.charAt(0) + role.slice(1).toLowerCase();
            msgContainer.innerHTML = `
                <div class="ams-welcome">
                    <div class="ams-welcome-icon">🎓</div>
                    <h6>Conversation Cleared</h6>
                    <p>Hello ${roleName}! Ask me any question about your records or institutional regulations.</p>
                </div>`;
        }
    }

    /* ── Toggle Window ───────────────────────────────────────────────────────── */
    function openChat() {
        const win      = document.getElementById('ams-chatbot-window');
        const launcher = document.getElementById('ams-chatbot-launcher');
        if (!win) return;
        isOpen = true;
        win.classList.remove('ams-hidden');
        launcher.classList.remove('has-unread');
        launcher.setAttribute('aria-expanded', 'true');
        const input = document.getElementById('ams-chatbot-input');
        if (input) input.focus();
        probeStatus();
    }

    function closeChat() {
        const win      = document.getElementById('ams-chatbot-window');
        const launcher = document.getElementById('ams-chatbot-launcher');
        if (!win) return;
        isOpen = false;
        win.classList.add('ams-hidden');
        launcher.setAttribute('aria-expanded', 'false');
    }

    /* ── Wire Events ─────────────────────────────────────────────────────────── */
    function wireEvents() {
        const launcher  = document.getElementById('ams-chatbot-launcher');
        const closeBtn  = document.getElementById('ams-close-btn');
        const clearBtn  = document.getElementById('ams-clear-btn');
        const input     = document.getElementById('ams-chatbot-input');
        const sendBtn   = document.getElementById('ams-chatbot-send');

        if (launcher) launcher.addEventListener('click', () => isOpen ? closeChat() : openChat());
        if (closeBtn) closeBtn.addEventListener('click', closeChat);
        if (clearBtn) clearBtn.addEventListener('click', clearConversation);

        if (input) {
            input.addEventListener('input', () => {
                autoResizeTextarea(input);
                updateSendState();
            });

            input.addEventListener('keydown', e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                }
            });
        }

        if (sendBtn) {
            sendBtn.addEventListener('click', () => sendMessage());
        }

        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && isOpen) closeChat();
        });
    }

    /* ── Init ─────────────────────────────────────────────────────────────────── */
    function init() {
        // Authenticated check: requires token
        if (!getToken()) {
            return;
        }

        buildWidget();
        wireEvents();
        loadSuggestions();
        probeStatus();

        // Background probe every 60s
        setInterval(probeStatus, 60000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
