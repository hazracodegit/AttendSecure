async function api(path, options = {}) {
  const token = localStorage.getItem('attendsecure.jwt');
  const response = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    },
    credentials: 'same-origin',
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Request failed');
  }
  return data;
}

const masterDataBus = new EventTarget();

function notifyMasterDataChanged(reason = 'updated') {
  masterDataBus.dispatchEvent(new CustomEvent('changed', { detail: { reason, at: Date.now() } }));
}

function onMasterDataChanged(handler) {
  const listener = (event) => handler(event.detail || {});
  masterDataBus.addEventListener('changed', listener);
  return () => masterDataBus.removeEventListener('changed', listener);
}

window.notifyMasterDataChanged = notifyMasterDataChanged;
window.onMasterDataChanged = onMasterDataChanged;

const masterDataStore = (() => {
  let data = { departments: [], faculty: [], sections: [], subjects: [], students: [] };
  let inflight = null;
  const listeners = new Set();

  function emit(meta = {}) {
    listeners.forEach((listener) => {
      try {
        listener(snapshot(), meta);
      } catch {}
    });
  }

  async function refresh(reason = 'manual') {
    if (inflight) return inflight;
    inflight = api('/api/meta/master-data')
      .then((result) => {
        data = {
          departments: Array.isArray(result.departments) ? result.departments : [],
          faculty: Array.isArray(result.faculty) ? result.faculty : [],
          sections: Array.isArray(result.sections) ? result.sections : [],
          subjects: Array.isArray(result.subjects) ? result.subjects : [],
          students: Array.isArray(result.students) ? result.students : []
        };
        emit({ reason, at: Date.now() });
        return snapshot();
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  function subscribe(listener) {
    listeners.add(listener);
    listener(snapshot(), { reason: 'initial', at: Date.now() });
    return () => listeners.delete(listener);
  }

  function snapshot() {
    return {
      departments: [...data.departments],
      faculty: [...data.faculty],
      sections: [...data.sections],
      subjects: [...data.subjects],
      students: [...data.students]
    };
  }

  return { refresh, subscribe, snapshot };
})();

const departmentStore = {
  refresh(reason = 'manual') {
    return masterDataStore.refresh(reason).then((data) => data.departments);
  },
  subscribe(listener) {
    return masterDataStore.subscribe((data, meta) => listener(data.departments, meta));
  },
  snapshot() {
    return masterDataStore.snapshot().departments;
  }
};

const facultyStore = {
  refresh(reason = 'manual') {
    return masterDataStore.refresh(reason).then((data) => data.faculty);
  },
  subscribe(listener) {
    return masterDataStore.subscribe((data, meta) => listener(data.faculty, meta));
  },
  snapshot() {
    return masterDataStore.snapshot().faculty;
  }
};

window.masterDataStore = masterDataStore;
window.departmentStore = departmentStore;
window.facultyStore = facultyStore;

function qs(selector) {
  return document.querySelector(selector);
}

function setAlert(message, type = '') {
  const alert = qs('#alert');
  if (!alert) return;
  alert.className = `alert ${type}`;
  alert.textContent = message;
  alert.classList.toggle('hidden', !message);
  showToast(message, type);
}

function showToast(message, type = '') {
  if (!message) return;
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.className = `toast ${type}`.trim();
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2600);
}

async function logout() {
  await api('/api/auth/logout', { method: 'POST' });
  localStorage.removeItem('attendsecure.jwt');
  window.location.href = '/';
}

async function requireRole(role) {
  const { user } = await api('/api/auth/me');
  if (!user || user.role !== role) {
    window.location.href = '/';
    return null;
  }
  const name = qs('#userName');
  if (name) name.textContent = user.name;
  const badge = qs('#userBadge');
  if (badge) {
    badge.innerHTML = `<span class="user-email">${user.email}</span>`;
  }
  return user;
}

function formJson(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function percent(part, total) {
  if (!total) return '0%';
  return `${Math.round((Number(part) / Number(total)) * 100)}%`;
}

function normalizeDateInput(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [year, month, day] = text.split('-').map(Number);
    return new Date(year, month - 1, day);
  }
  const parsed = new Date(text.includes('T') ? text : text.replace(' ', 'T'));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatExactDate(value) {
  const date = normalizeDateInput(value);
  if (!date) return value || '-';
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  }).format(date);
}

function formatExactDateTime(value) {
  const date = normalizeDateInput(value);
  if (!date) return value || '-';
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit'
  }).format(date);
}

function renderLiveDashboardDates() {
  const dateNodes = document.querySelectorAll('[data-live-date]');
  if (!dateNodes.length) return;

  const formatter = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  const updateDates = () => {
    const formatted = formatter.format(new Date());
    dateNodes.forEach((node) => {
      node.textContent = formatted;
    });
  };

  updateDates();

  if (window.__liveDashboardDateTimer) {
    window.clearInterval(window.__liveDashboardDateTimer);
  }
  window.__liveDashboardDateTimer = window.setInterval(updateDates, 60000);
}

function applyStoredTheme() {
  const savedTheme = localStorage.getItem('attendsecure.theme');
  document.body.classList.toggle('dark-mode', savedTheme === 'dark');
}

function setupThemeToggle() {
  applyStoredTheme();
  const actionBars = document.querySelectorAll('.topbar-actions');
  actionBars.forEach((bar) => {
    if (bar.querySelector('[data-theme-toggle]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.dataset.themeToggle = 'true';
    const syncLabel = () => {
      button.textContent = document.body.classList.contains('dark-mode') ? 'Light Mode' : 'Dark Mode';
    };
    button.addEventListener('click', () => {
      document.body.classList.toggle('dark-mode');
      localStorage.setItem('attendsecure.theme', document.body.classList.contains('dark-mode') ? 'dark' : 'light');
      syncLabel();
    });
    syncLabel();
    bar.appendChild(button);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', applyStoredTheme);
} else {
  applyStoredTheme();
}

function downloadCsv(filename, rows) {
  const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadExcelTable(filename, headers, rows) {
  const thead = `<tr>${headers.map((header) => `<th>${String(header ?? '')}</th>`).join('')}</tr>`;
  const tbody = rows.map((row) => `<tr>${row.map((cell) => `<td>${String(cell ?? '')}</td>`).join('')}</tr>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><table border="1">${thead}${tbody}</table></body></html>`;
  const blob = new Blob([html], { type: 'application/vnd.ms-excel' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function openPrintableTable(title, headers, rows) {
  const tableRows = rows.map((row) => `<tr>${row.map((cell) => `<td>${String(cell ?? '')}</td>`).join('')}</tr>`).join('');
  const win = window.open('', '_blank', 'width=1100,height=760');
  if (!win) {
    setAlert('Popup blocked. Please allow popups to export PDF.', 'error');
    return null;
  }
  win.document.write(`<!doctype html><html><head><title>${title}</title><style>
    body{font-family:Arial,sans-serif;padding:24px;color:#102033}
    h2{margin:0 0 14px}
    table{border-collapse:collapse;width:100%}
    th,td{border:1px solid #cbd5e1;padding:8px;text-align:left}
    th{background:#eff6ff}
  </style></head><body><h2>${title}</h2><table><thead><tr>${headers.map((header) => `<th>${String(header ?? '')}</th>`).join('')}</tr></thead><tbody>${tableRows}</tbody></table></body></html>`);
  win.document.close();
  win.focus();
  win.print();
  return win;
}

function setupDashboardNav() {
  renderLiveDashboardDates();
  setupThemeToggle();
  const sections = [...document.querySelectorAll('[data-dashboard-section]')];
  const links = [...document.querySelectorAll('[data-dashboard-target]')];
  if (!sections.length || !links.length) return;

  function showSection(id) {
    sections.forEach((section) => {
      section.classList.toggle('hidden', section.id !== id);
    });
    links.forEach((link) => {
      link.classList.toggle('active', link.dataset.dashboardTarget === id);
    });
  }

  links.forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      showSection(link.dataset.dashboardTarget);
    });
  });

  showSection(links[0].dataset.dashboardTarget);
}

function fillCurrentLocation(latInputName, lngInputName) {
  if (!navigator.geolocation) {
    setAlert('Geolocation is not supported on this device', 'error');
    return;
  }

  setAlert('Fetching exact current latitude and longitude...');
  navigator.geolocation.getCurrentPosition((position) => {
    if (position.coords.accuracy > 100) {
      setAlert(`Location accuracy is only ${Math.round(position.coords.accuracy)}m. Please move to a clearer GPS area and retry.`, 'error');
      return;
    }
    const latInput = document.querySelector(`[name="${latInputName}"]`);
    const lngInput = document.querySelector(`[name="${lngInputName}"]`);
    latInput.value = position.coords.latitude.toFixed(7);
    lngInput.value = position.coords.longitude.toFixed(7);
    setAlert(`Location captured with ${Math.round(position.coords.accuracy)}m accuracy`, 'success');
  }, () => {
    setAlert('Location permission denied. Please allow location access.', 'error');
  }, {
    enableHighAccuracy: true,
    timeout: 15000,
    maximumAge: 0
  });
}
