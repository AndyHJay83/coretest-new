/*
 * UI redesign (branch ui-redesign): Workflow Builder.
 * Adds a search box, category tabs, step badges on tiles, a steps tray pinned to the bottom
 * and a steps sheet (reorder / remove). Uses the existing builder functions in script.js:
 * showNormalFeatures, the category buttons' own click handlers, initializeFeatureSelection,
 * initializeInfoButtons. The Selected list (#selectedFeaturesList) stays the source of truth,
 * so SAVE works exactly as before.
 */
(function () {
    'use strict';

    const TABS = [
        { id: 'main', label: 'Main', dot: '#1B5E20' },
        { id: 'prefilters', label: 'Pre-filters', dot: '#424242', button: 'prefiltersModeButton' },
        { id: 't9', label: 'T9', dot: '#F57C00', button: 't9ModeButton' },
        { id: 'binary', label: 'Binary', dot: '#E91E63', button: 'binaryModeButton' }
    ];
    const MODE_BUTTON_IDS = ['t9ModeButton', 'prefiltersModeButton', 'binaryModeButton', 'alphanumericModeButton'];

    let activeTab = 'main';
    let featureIndex = null;
    let searchInput = null;
    let tabsEl = null;
    let trayCountEl = null;
    let sheetOpen = false;

    const $ = (id) => document.getElementById(id);
    const available = () => $('availableFeatures');
    const selectedList = () => $('selectedFeaturesList');

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function rewireFeatures() {
        if (typeof initializeFeatureSelection === 'function') initializeFeatureSelection();
        if (typeof initializeInfoButtons === 'function') initializeInfoButtons();
    }

    /** Back to the main set of filters (restores the saved Main markup). */
    function showMain() {
        const af = available();
        if (af && af.dataset.normalFeatures && typeof showNormalFeatures === 'function') {
            showNormalFeatures();
        }
    }

    /** Show one category using the app's own category buttons. */
    function showTabRaw(tab) {
        showMain();
        if (tab.button) {
            const btn = $(tab.button);
            if (btn) btn.click();
        }
    }

    function markModeGroups() {
        const af = available();
        if (!af) return;
        af.querySelectorAll('.feature-group').forEach((g) => {
            const isMode = MODE_BUTTON_IDS.some((id) => g.querySelector('#' + id));
            g.classList.toggle('wb-mode-group', isMode);
        });
    }

    /** Every filter the builder can add, gathered once from each category. */
    function buildIndex() {
        if (featureIndex) return featureIndex;
        const items = [];
        const seen = new Set();
        TABS.forEach((tab) => {
            showTabRaw(tab);
            const af = available();
            if (!af) return;
            af.querySelectorAll('.feature-group').forEach((g) => {
                if (g.getAttribute('data-builder-hidden') === 'true' || g.getAttribute('data-main-page-hidden') === 'true') return;
                const b = g.querySelector('.feature-button[data-feature]');
                if (!b) return;
                const f = b.dataset.feature;
                if (!f || seen.has(f)) return;
                seen.add(f);
                items.push({ feature: f, name: b.textContent.trim(), html: g.outerHTML, tab: tab.id });
            });
        });
        featureIndex = items;
        showTab(activeTab, true);
        return items;
    }

    function renderTabs() {
        if (!tabsEl) return;
        tabsEl.querySelectorAll('.wb-tab').forEach((b) => {
            const on = b.dataset.tab === activeTab && !(searchInput && searchInput.value.trim());
            b.classList.toggle('is-active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }

    function showTab(id, keepSearch) {
        const tab = TABS.find((t) => t.id === id) || TABS[0];
        activeTab = tab.id;
        if (!keepSearch && searchInput) {
            searchInput.value = '';
            searchInput.parentElement.classList.remove('has-text');
        }
        showTabRaw(tab);
        markModeGroups();
        renderTabs();
        refreshBadges();
    }

    function runSearch() {
        const q = (searchInput.value || '').trim().toUpperCase();
        searchInput.parentElement.classList.toggle('has-text', !!q);
        if (!q) {
            showTab(activeTab, true);
            return;
        }
        const items = buildIndex();
        const af = available();
        if (!af) return;
        if (!af.dataset.normalFeatures) {
            showTabRaw(TABS[1]);
            showMain();
        }
        const matches = items.filter((it) => it.name.toUpperCase().includes(q) || it.feature.toUpperCase().includes(q));
        af.innerHTML = matches.length
            ? matches.map((m) => m.html).join('')
            : `<div class="wb-empty">No filters match “${esc(searchInput.value.trim())}”</div>`;
        rewireFeatures();
        renderTabs();
        refreshBadges();
    }

    /** Step numbers on tiles that are already in the workflow. */
    function refreshBadges() {
        const af = available();
        const list = selectedList();
        if (!af || !list) return;
        const steps = Array.from(list.querySelectorAll('.selected-feature-item')).map((el) => el.dataset.feature);
        af.querySelectorAll('.feature-group').forEach((g) => {
            const b = g.querySelector('.feature-button[data-feature]');
            const f = b && b.dataset.feature;
            const nums = [];
            steps.forEach((s, i) => { if (s === f) nums.push(i + 1); });
            g.classList.toggle('is-selected', nums.length > 0);
            if (nums.length) g.setAttribute('data-step', nums.join(','));
            else g.removeAttribute('data-step');
        });
    }

    function refreshTray() {
        const list = selectedList();
        if (!list || !trayCountEl) return;
        const n = list.querySelectorAll('.selected-feature-item').length;
        trayCountEl.textContent = n === 1 ? '1 step' : `${n} steps`;
        list.scrollLeft = list.scrollWidth;
        if (sheetOpen) renderSheet();
    }

    /* ---------- Steps sheet ---------- */

    let backdrop = null;
    let sheet = null;

    function stepName(item) {
        const span = item.querySelector('span');
        const name = (span ? span.textContent : item.textContent || '').trim();
        return item.classList.contains('t9-selected-feature') && !/^T9\b/i.test(name) ? `T9 ${name}` : name;
    }

    function icon(path) {
        return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${path}</svg>`;
    }

    function renderSheet() {
        if (!sheet) return;
        const list = selectedList();
        const items = list ? Array.from(list.querySelectorAll('.selected-feature-item')) : [];
        const body = sheet.querySelector('.wb-sheet-list');
        if (!items.length) {
            body.innerHTML = '<div class="wb-sheet-empty">No steps yet. Tap filters to add them.</div>';
            return;
        }
        body.innerHTML = items.map((item, i) => `
            <div class="wb-step-row" data-index="${i}">
                <span class="wb-step-num">${i + 1}</span>
                <span class="wb-step-name">${esc(stepName(item))}</span>
                <button type="button" class="wb-step-btn" data-act="up" aria-label="Move ${esc(stepName(item))} up" ${i === 0 ? 'disabled' : ''}>${icon('<path d="M6 15l6-6 6 6"/>')}</button>
                <button type="button" class="wb-step-btn" data-act="down" aria-label="Move ${esc(stepName(item))} down" ${i === items.length - 1 ? 'disabled' : ''}>${icon('<path d="M6 9l6 6 6-6"/>')}</button>
                <button type="button" class="wb-step-btn wb-step-btn--remove" data-act="remove" aria-label="Remove ${esc(stepName(item))}">${icon('<path d="M6 6l12 12M18 6L6 18"/>')}</button>
            </div>`).join('');
    }

    function onSheetAction(e) {
        const btn = e.target.closest('.wb-step-btn');
        if (!btn || btn.disabled) return;
        e.preventDefault();
        const row = btn.closest('.wb-step-row');
        const list = selectedList();
        if (!row || !list) return;
        const items = Array.from(list.querySelectorAll('.selected-feature-item'));
        const i = parseInt(row.dataset.index, 10);
        const item = items[i];
        if (!item) return;
        const act = btn.dataset.act;
        if (act === 'up' && i > 0) list.insertBefore(item, items[i - 1]);
        else if (act === 'down' && i < items.length - 1) list.insertBefore(items[i + 1], item);
        else if (act === 'remove') item.remove();
        if (typeof adjustSelectedFeaturesHeight === 'function') adjustSelectedFeaturesHeight();
        renderSheet();
    }

    function openSheet() {
        if (!sheet) {
            backdrop = document.createElement('div');
            backdrop.className = 'wb-sheet-backdrop';
            sheet = document.createElement('div');
            sheet.className = 'wb-sheet';
            sheet.setAttribute('role', 'dialog');
            sheet.setAttribute('aria-label', 'Workflow steps');
            sheet.innerHTML = `
                <div class="wb-sheet-grip" aria-hidden="true"></div>
                <div class="wb-sheet-head"><h2>Workflow steps</h2></div>
                <div class="wb-sheet-list"></div>
                <button type="button" class="wb-sheet-done">DONE</button>`;
            sheet.addEventListener('click', onSheetAction);
            sheet.querySelector('.wb-sheet-done').addEventListener('click', closeSheet);
            backdrop.addEventListener('click', closeSheet);
        }
        document.body.appendChild(backdrop);
        document.body.appendChild(sheet);
        sheetOpen = true;
        renderSheet();
    }

    function closeSheet() {
        sheetOpen = false;
        if (backdrop && backdrop.parentNode) backdrop.remove();
        if (sheet && sheet.parentNode) sheet.remove();
    }

    /* ---------- Mount ---------- */

    function mount() {
        const creation = $('workflowCreation');
        const af = available();
        const list = selectedList();
        if (!creation || !af || !list || creation.dataset.wbV2) return;
        creation.dataset.wbV2 = '1';

        // Title in the top bar
        const actions = $('workflowBuilderActions');
        const right = actions && actions.querySelector('.workflow-builder-actions-right');
        if (actions && right && !actions.querySelector('.wb-title')) {
            const title = document.createElement('span');
            title.className = 'wb-title';
            title.textContent = 'Workflow Builder';
            actions.insertBefore(title, right);
        }
        const savedBtn = $('toggleSavedWorkflows');
        if (savedBtn) savedBtn.textContent = 'SAVED';

        // Search + tabs above the tiles
        const wrap = af.parentElement;
        const search = document.createElement('div');
        search.className = 'wb-search';
        search.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5b6158" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
            <input type="search" id="wbSearchInput" placeholder="Search all filters" autocomplete="off" aria-label="Search all filters">
            <button type="button" class="wb-search-clear" aria-label="Clear search">×</button>`;
        tabsEl = document.createElement('div');
        tabsEl.className = 'wb-tabs';
        tabsEl.innerHTML = TABS.map((t) =>
            `<button type="button" class="wb-tab" data-tab="${t.id}"><span class="wb-dot" style="background:${t.dot}"></span>${esc(t.label)}</button>`
        ).join('');
        wrap.insertBefore(search, af);
        wrap.insertBefore(tabsEl, af);
        searchInput = search.querySelector('input');
        searchInput.addEventListener('input', runSearch);
        search.querySelector('.wb-search-clear').addEventListener('click', () => {
            searchInput.value = '';
            runSearch();
        });
        tabsEl.addEventListener('click', (e) => {
            const b = e.target.closest('.wb-tab');
            if (b) showTab(b.dataset.tab);
        });

        // Tray header
        const tray = list.closest('.selected-features');
        if (tray && !tray.querySelector('.wb-tray-head')) {
            const head = document.createElement('div');
            head.className = 'wb-tray-head';
            head.innerHTML = '<span class="wb-tray-count">0 steps</span><button type="button" class="wb-tray-edit">Edit steps</button>';
            tray.insertBefore(head, list);
            trayCountEl = head.querySelector('.wb-tray-count');
            head.querySelector('.wb-tray-edit').addEventListener('click', openSheet);
        }

        // In the tray a tap opens the steps sheet instead of deleting the step straight away,
        // so sideways scrolling through the steps can never remove one by accident.
        list.addEventListener('touchstart', (e) => {
            if (e.target.closest('.selected-feature-item')) e.stopPropagation();
        }, { capture: true, passive: true });
        list.addEventListener('click', (e) => {
            if (!e.target.closest('.selected-feature-item')) return;
            e.stopPropagation();
            e.preventDefault();
            openSheet();
        }, true);

        new MutationObserver(() => { refreshTray(); refreshBadges(); }).observe(list, { childList: true });
        new MutationObserver(() => { markModeGroups(); refreshBadges(); }).observe(af, { childList: true });

        // Each time the builder opens, start on Main with an empty search.
        let wasVisible = false;
        new MutationObserver(() => {
            const visible = creation.style.display !== 'none' && getComputedStyle(creation).display !== 'none';
            if (visible && !wasVisible) {
                closeSheet();
                showTab('main');
                refreshTray();
            }
            wasVisible = visible;
        }).observe(creation, { attributes: true, attributeFilter: ['style', 'class'] });

        markModeGroups();
        renderTabs();
        refreshTray();
        refreshBadges();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount);
    } else {
        mount();
    }
})();
