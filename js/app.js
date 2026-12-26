import { StoreDB } from './db.js';
import { MagnitMap } from './map.js';
import { SmartSearch } from './search.js';
import { ActsManager } from './acts.js';
import { TasksManager } from './tasks.js';
import { CloudSync } from './sync.js?v=4';


const db = new StoreDB();
const cloud = new CloudSync();

let allStores = [];
let selectedStore = null;
let currentFilter = 'ALL';
let searchEngine = null;
let tasksManager = null;

const mapController = new MagnitMap('map', (store, coLocated) => {
  openStoreSheet(store, coLocated);
});

const actsManager = new ActsManager(
  cloud,
  (storeCode, count) => {
    if (selectedStore && selectedStore.storeCode === storeCode) {
      document.getElementById('actsCount').textContent = count;
    }
  },
  (store) => {
    jumpToStoreOnMap(store);
  }
);


function applySavedTheme() {
  const isDark = localStorage.getItem('magnit_dark_theme') === '1';
  document.body.classList.toggle('dark-theme', isDark);
  const headerBtn = document.getElementById('headerThemeBtn');
  const settingsBtn = document.getElementById('settingsThemeToggleBtn');
  if (headerBtn) headerBtn.textContent = isDark ? '☀️' : '🌙';
  if (settingsBtn) settingsBtn.textContent = isDark ? 'Выключить' : 'Включить';
}

function toggleTheme() {
  const nextDark = !document.body.classList.contains('dark-theme');
  localStorage.setItem('magnit_dark_theme', nextDark ? '1' : '0');
  applySavedTheme();
}

async function updateTasksNavBadge() {
  const badge = document.getElementById('navTasksBadge');
  const mobileCount = document.getElementById('mobileTicketsCount');
  const mobilePill = document.getElementById('mobileFloatingTicketsBtn');

  const tasks = await cloud.getCloudTasks();
  const activeCount = tasks.filter(t => !t.is_done).length;

  if (badge) {
    badge.textContent = activeCount;
    badge.classList.toggle('hidden', activeCount === 0);
  }
  if (mobileCount) mobileCount.textContent = activeCount;
  if (mobilePill) mobilePill.classList.toggle('has-active', activeCount > 0);
}

function jumpToStoreOnMap(store) {
  document.querySelector('.nav-item[data-target="mapTab"]')?.click();
  setTimeout(() => {
    mapController.map?.container.fitToViewport();
    mapController.focusOnStore(store);
    const coLocated = mapController.findCoLocatedStores(store);
    openStoreSheet(store, coLocated);
  }, 120);
}

async function bootstrap() {
  applySavedTheme();
  bindEvents();

  await db.init();
  allStores = await db.seedInitialDataIfEmpty();
  actsManager.setStores(allStores);
  searchEngine = new SmartSearch(allStores);

  tasksManager = new TasksManager(cloud, allStores, searchEngine, (store) => {
    jumpToStoreOnMap(store);
  });


  updateCounters();
  renderSidebarStoreList();

 registerServiceWorker();
const mapPromise = mapController.init(allStores).catch((e) => console.warn(e));


  cloud.pullVisits(allStores, db).then(async (updated) => {
    allStores = updated;
    actsManager.setStores(allStores);
    searchEngine.setStores(allStores);
    updateCounters();
    renderSidebarStoreList();
    await mapPromise;
    mapController.renderStores(allStores);
    mapController.applyFilter(currentFilter);
  }).catch(() => {});

  tasksManager.renderTasks().then(() => updateTasksNavBadge()).catch(() => {});

  await mapPromise;
  registerServiceWorker();
}

function updateCounters() {
  const total = allStores.length;
  const visitedCount = allStores.filter(s => s.visited).length;
  const pct = total > 0 ? Math.round((visitedCount / total) * 100) : 0;

  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setTxt('countAll', total);
  setTxt('countVisited', visitedCount);
  setTxt('statTotal', total);
  setTxt('statVisited', visitedCount);
  setTxt('statPercent', `${pct}%`);

  const bar = document.getElementById('statProgressBar');
  if (bar) bar.style.width = `${pct}%`;
}

function renderSidebarStoreList() {
  const listEl = document.getElementById('sidebarStoreList');
  const countEl = document.getElementById('sidebarListCount');
  const mobileSheetCount = document.getElementById('mobileSheetCount');
  if (!listEl) return;

  const query = (document.getElementById('searchInput')?.value || '').trim();
    const matchesFilter = s => {
    if (currentFilter === 'ALL') return true;
    if (currentFilter === 'VISITED') return s.visited;
    if (currentFilter === 'UNVISITED') return !s.visited;
    return s.storeTypeV2 === currentFilter;
  };

  const list = query
    ? searchEngine.search(query, Infinity, matchesFilter)
    : allStores.filter(s => s.isActive && matchesFilter(s));


  if (countEl) countEl.textContent = list.length;
  if (mobileSheetCount) mobileSheetCount.textContent = list.length;

  listEl.innerHTML = '';
  const slice = list.slice(0, 120);
  const shortLabels = { MM: 'ММ', MC: 'МК', DG: 'МД', GM: 'ГМ', ME: 'МЭ' };

  slice.forEach(store => {
    const typeCode = store.storeTypeV2 || 'MM';
    const typeLabel = shortLabels[typeCode] || typeCode;

    const item = document.createElement('div');
    item.className = `sidebar-store-item ${selectedStore?.storeCode === store.storeCode ? 'selected' : ''}`;
    item.innerHTML = `
      <div class="search-item-main">
        <div class="search-item-title" style="display: flex; align-items: center; gap: 6px;">
          <span class="type-pill ${typeCode}">${typeLabel}</span>
          <span>#${store.storeCode}</span>
        </div>
        <div class="search-item-addr" style="margin-top: 3px;">${store.fullAddress}</div>
      </div>
      ${store.visited
        ? `<span class="visited-pill">✓ Посещён</span>`
        : `<span class="search-status-dot"></span>`
      }
    `;
    item.onclick = () => {
      const sidebar = document.querySelector('.map-sidebar');
      if (sidebar) sidebar.classList.remove('expanded');
      mapController.focusOnStore(store);
      const coLocated = mapController.findCoLocatedStores(store);
      openStoreSheet(store, coLocated);
    };
    listEl.appendChild(item);
  });
}

function renderSearchResults(query) {
  const dropdown = document.getElementById('searchResults');
  const clearBtn = document.getElementById('clearSearchBtn');

  renderSidebarStoreList();

  if (!query.trim()) {
    dropdown.classList.add('hidden');
    clearBtn.classList.add('hidden');
    return;
  }

  clearBtn.classList.remove('hidden');

  if (window.innerWidth >= 860 || document.querySelector('.map-sidebar')?.classList.contains('expanded')) {
    dropdown.classList.add('hidden');
    return;
  }

  const matches = searchEngine.search(query);
  if (matches.length === 0) {
    dropdown.innerHTML = `<div class="search-empty">Ничего не найдено по запросу «${query}»</div>`;
    dropdown.classList.remove('hidden');
    return;
  }

  dropdown.innerHTML = '';
  const shortLabels = { MM: 'ММ', MC: 'МК', DG: 'МД', GM: 'ГМ', ME: 'МЭ' };

  matches.forEach(store => {
    const typeCode = store.storeTypeV2 || 'MM';
    const typeLabel = shortLabels[typeCode] || typeCode;

    const item = document.createElement('div');
    item.className = 'search-item';
    item.innerHTML = `
      <div class="search-item-main">
        <div class="search-item-title" style="display: flex; align-items: center; gap: 6px;">
          <span class="type-pill ${typeCode}">${typeLabel}</span>
          <span>#${store.storeCode}</span>
        </div>
        <div class="search-item-addr" style="margin-top: 3px;">${store.fullAddress}</div>
      </div>
      ${store.visited
        ? `<span class="visited-pill">✓ Посещён</span>`
        : `<span class="search-status-dot"></span>`
      }
    `;
    item.onclick = () => {
      dropdown.classList.add('hidden');
      document.getElementById('searchInput').blur();
      mapController.focusOnStore(store);
      const coLocated = mapController.findCoLocatedStores(store);
      openStoreSheet(store, coLocated);
    };
    dropdown.appendChild(item);
  });

  dropdown.classList.remove('hidden');
}

async function openStoreSheet(store, coLocated = [store]) {
  selectedStore = store;
  renderSidebarStoreList();

  const sheet = document.getElementById('storeSheet');
  const tabsContainer = document.getElementById('coLocatedTabs');

  if (coLocated.length > 1) {
    tabsContainer.innerHTML = '';
    coLocated.forEach(item => {
      const btn = document.createElement('button');
      btn.className = `colocated-btn ${item.storeCode === store.storeCode ? 'active' : ''}`;
      btn.textContent = `${item.storeTypeV2} #${item.storeCode}`;
      btn.onclick = () => openStoreSheet(item, coLocated);
      tabsContainer.appendChild(btn);
    });
    tabsContainer.classList.remove('hidden');
  } else {
    tabsContainer.classList.add('hidden');
  }

  const typeNames = {
    MM: 'Магнит у дома',
    MC: 'Магнит Косметик',
    DG: 'Моя Цена (Дискаунтер)',
    GM: 'Гипермаркет',
    ME: 'Магнит Экстра'
  };

  const sheetBadge = document.getElementById('sheetBadge');
  sheetBadge.textContent = typeNames[store.storeTypeV2] || store.storeTypeV2;
  sheetBadge.className = `badge ${store.storeTypeV2 || 'MM'}`;

  document.getElementById('sheetCode').textContent = `Код: ${store.storeCode}`;
  document.getElementById('sheetAddress').textContent = store.fullAddress;

  const mon = store.timetable?.monday;
  document.getElementById('sheetHours').textContent = mon?.openingTime
    ? `График: ${mon.openingTime} – ${mon.closingTime}`
    : 'График: уточняется';

  const visitBtn = document.getElementById('toggleVisitBtn');
  visitBtn.textContent = store.visited ? '✓ Посещён' : 'Отметить посещение';
  visitBtn.classList.toggle('visited', store.visited);

  document.getElementById('navBtn').href =
    'https://' + `yandex.ru/maps/?rtext=~${store.latitude},${store.longitude}&rtt=auto`;

  document.getElementById('actsCount').textContent = '...';
  sheet.classList.remove('hidden');

    const cloudActs = await cloud.getCloudActs(store.storeCode);
  if (selectedStore && selectedStore.storeCode === store.storeCode) {
    document.getElementById('actsCount').textContent = cloudActs.length;
  }
}

function bindEvents() {
  const searchInput = document.getElementById('searchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');
  const sidebar = document.querySelector('.map-sidebar');
  const mobileHandle = document.getElementById('mobileSheetHandle');

  if (mobileHandle && sidebar) {
    mobileHandle.onclick = () => sidebar.classList.toggle('expanded');

    let startY = 0;
    let currentDeltaY = 0;
    let isDragging = false;

    const onTouchStart = (e) => {
      if (window.innerWidth > 1024 && !window.matchMedia('(pointer: coarse)').matches) return;
      startY = e.touches[0].clientY;
      currentDeltaY = 0;
      isDragging = true;
      sidebar.style.transition = 'none';
    };

    const onTouchMove = (e) => {
      if (!isDragging) return;
      currentDeltaY = e.touches[0].clientY - startY;
      const isExpanded = sidebar.classList.contains('expanded');
      const collapsedOffset = sidebar.offsetHeight - 154;
      const baseOffset = isExpanded ? 0 : collapsedOffset;
      const nextOffset = Math.max(0, Math.min(collapsedOffset, baseOffset + currentDeltaY));
      sidebar.style.transform = `translateY(${nextOffset}px)`;
    };

    const onTouchEnd = () => {
      if (!isDragging) return;
      isDragging = false;
      sidebar.style.transition = '';
      sidebar.style.transform = '';
      if (currentDeltaY < -35) {
        sidebar.classList.add('expanded');
      } else if (currentDeltaY > 35) {
        sidebar.classList.remove('expanded');
      }
    };

    mobileHandle.addEventListener('touchstart', onTouchStart, { passive: true });
    mobileHandle.addEventListener('touchmove', onTouchMove, { passive: true });
    mobileHandle.addEventListener('touchend', onTouchEnd);
  }

  document.getElementById('mobileFloatingTicketsBtn')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-target="tasksTab"]')?.click();
  });
  document.getElementById('mobileSettingsFab')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-target="settingsTab"]')?.click();
  });
  document.getElementById('mobileActsFab')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-target="allActsTab"]')?.click();
  });

  document.getElementById('headerThemeBtn')?.addEventListener('click', toggleTheme);
  document.getElementById('settingsThemeToggleBtn')?.addEventListener('click', toggleTheme);

  document.getElementById('openActsBtn').onclick = () => {
    if (selectedStore) actsManager.openModal(selectedStore);
  };
  document.getElementById('closeActsModalBtn').onclick = () => actsManager.closeModal();
  document.getElementById('actFileInput').onchange = (e) => {
    actsManager.handleFilesUpload(e.target.files);
    e.target.value = '';
  };
  document.getElementById('closeViewerBtn').onclick = () => {
    document.getElementById('photoViewer').classList.add('hidden');
  };

  document.getElementById('addTaskBtn').onclick = async () => {
    const input = document.getElementById('taskInput');
    await tasksManager.createFromText(input.value);
    input.value = '';
    await updateTasksNavBadge();
  };

  const refreshTasksBtn = document.getElementById('refreshTasksBtn');
  if (refreshTasksBtn) {
    refreshTasksBtn.onclick = async () => {
      await tasksManager.renderTasks();
      await updateTasksNavBadge();
    };
  }

  const refreshAllActsBtn = document.getElementById('refreshAllActsBtn');
  if (refreshAllActsBtn) {
    refreshAllActsBtn.onclick = () => actsManager.renderAllActsGallery(true);
  }

  const allActsSearchInput = document.getElementById('allActsSearchInput');
  if (allActsSearchInput) {
    allActsSearchInput.oninput = () => actsManager.renderAllActsGallery(false);
  }

  const allActsFilterSelect = document.getElementById('allActsFilterSelect');
  if (allActsFilterSelect) {
    allActsFilterSelect.onchange = () => actsManager.renderAllActsGallery(false);
  }

  document.getElementById('ocrFileInput').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await tasksManager.recognizeScreenshot(file);
      const input = document.getElementById('taskInput');
      input.value = text;
      input.focus();
    } catch (err) {
      alert('Ошибка OCR: ' + err.message);
    }
    e.target.value = '';
  };

    let searchDebounceTimer = null;
  searchInput.oninput = (e) => {
    const val = e.target.value;
    clearTimeout(searchDebounceTimer);
    if (!val.trim()) {
      renderSearchResults('');
    } else {
      searchDebounceTimer = setTimeout(() => renderSearchResults(val), 150);
    }
  };

  searchInput.onfocus = (e) => {
    if (window.innerWidth < 960 && sidebar) sidebar.classList.add('expanded');
    if (e.target.value.trim()) renderSearchResults(e.target.value);
  };

  clearSearchBtn.onclick = () => {
    searchInput.value = '';
    renderSearchResults('');
    searchInput.focus();
  };

  document.getElementById('closeSheetBtn').onclick = () => {
    selectedStore = null;
    renderSidebarStoreList();
    document.getElementById('storeSheet').classList.add('hidden');
  };

  document.getElementById('locateMeBtn').onclick = () => mapController.locateUser();

  document.getElementById('toggleVisitBtn').onclick = async () => {
    if (!selectedStore) return;
    selectedStore.visited = !selectedStore.visited;
    selectedStore.visitedAt = selectedStore.visited ? new Date().toISOString() : null;
    await db.updateStore(selectedStore);
    await cloud.pushVisit(selectedStore);
    searchEngine.setStores(allStores);
    updateCounters();
    renderSidebarStoreList();
    mapController.updateStore(selectedStore);
    mapController.applyFilter(currentFilter);
    const coLocated = mapController.findCoLocatedStores(selectedStore);
    openStoreSheet(selectedStore, coLocated);
  };

  document.querySelectorAll('.chip').forEach(chip => {
    chip.onclick = () => {
      document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentFilter = chip.dataset.filter;
      mapController.applyFilter(currentFilter);
      renderSidebarStoreList();
    };
  });

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.onclick = async () => {
      document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.body.classList.toggle('subtab-open', btn.dataset.target !== 'mapTab');
      document.querySelectorAll('.tab-view').forEach(v => v.classList.add('hidden'));
      document.getElementById(btn.dataset.target).classList.remove('hidden');
      document.getElementById('storeSheet').classList.add('hidden');

      if (btn.dataset.target === 'mapTab') {
        setTimeout(() => mapController.map?.container.fitToViewport(), 50);
      } else if (btn.dataset.target === 'tasksTab') {
        await tasksManager.renderTasks();
        await updateTasksNavBadge();
      } else if (btn.dataset.target === 'allActsTab') {
        await actsManager.renderAllActsGallery(true);
      } else if (btn.dataset.target === 'settingsTab') {
        allStores = await cloud.pullVisits(allStores, db);
        updateCounters();
        renderSidebarStoreList();
        mapController.renderStores(allStores);
      }
    };
  });

    const syncCloudBtn = document.getElementById('syncCloudBtn');
  if (syncCloudBtn) {
    syncCloudBtn.onclick = async () => {
      syncCloudBtn.disabled = true;
      syncCloudBtn.textContent = '⏳ Синхронизация...';
      try {
        allStores = await cloud.pullVisits(allStores, db);
        actsManager.setStores(allStores);
        searchEngine.setStores(allStores);
        updateCounters();
        renderSidebarStoreList();
        mapController.renderStores(allStores);
        mapController.applyFilter(currentFilter);
        await tasksManager.renderTasks();
        await updateTasksNavBadge();
        await actsManager.renderAllActsGallery(true);
        alert('Все данные (посещения, заявки и акты) синхронизированы!');
      } catch (err) {
        alert('Ошибка синхронизации: ' + (err?.message || 'проверьте интернет'));
      } finally {
        syncCloudBtn.disabled = false;
        syncCloudBtn.textContent = '☁️ Синхронизировать с телефоном';
      }
    };
  }


  const openUnassignedBtn = document.getElementById('openUnassignedActsBtn');
  if (openUnassignedBtn) {
    openUnassignedBtn.onclick = () => {
      actsManager.openModal({
        storeCode: 'UNASSIGNED',
        fullAddress: 'Фотографии актов, сохранённые на телефоне без привязки к магазину'
      });
    };
  }

  const resetBtn = document.getElementById('resetDbBtn');
  if (resetBtn) {
    resetBtn.onclick = async () => {
      if (!confirm('Перезагрузить базовый список магазинов из JSON и синхронизировать с облаком?')) return;
      allStores = await db.seedInitialDataIfEmpty(true);
      allStores = await cloud.pullVisits(allStores, db);
      actsManager.setStores(allStores);
      searchEngine.setStores(allStores);
      updateCounters();
      renderSidebarStoreList();
      mapController.renderStores(allStores);
      alert('База синхронизирована');
    };
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bootstrap();
