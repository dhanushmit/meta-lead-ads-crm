// ==========================================
// APP STATE & CONSTANTS
// ==========================================
let currentTab = 'dashboard-tab';
let activeSubTab = 'subtab-kanban';
let systemStatus = 'online';
let leadsData = [];
let formsData = [];
let mappingsData = {};
let repsData = [];
let logsData = [];
let selectedFormId = null;
let selectedLead = null;

// Charts
let funnelChartInstance = null;
let platformSplitChartInstance = null;
let campaignChartInstance = null;

// SLA Check Interval
let boardRefreshInterval = null;

// Two-Way Chat Selected ID
let selectedChatLeadId = null;

// ==========================================
// INITIALIZATION & TAB SWITCHING
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  setupTabNavigation();
  setupSubTabNavigation();
  setupFilterListeners();
  initApp();
  
  // Start background auto-refresh every 4 seconds for logs/CRM
  boardRefreshInterval = setInterval(() => {
    fetchLogs();
    fetchLeads();
    updateSlaTimers();
    fetchSystemStatus();

    // Background Reload based on active tab & subtab
    if (currentTab === 'crm-tab') {
      if (activeSubTab === 'subtab-inbox') {
        renderInboxSidebar();
        if (selectedChatLeadId) {
          fetchChatMessages(selectedChatLeadId, false);
        }
        fetchScheduledMessages();
      } else if (activeSubTab === 'subtab-table') {
        renderLeadsTable();
      } else {
        renderCRMBoard();
      }
    }
  }, 4000);
});

function setupTabNavigation() {
  const tabs = document.querySelectorAll('.tab-btn');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      // Toggle Tab Button Active Class
      tabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      // Toggle Content Active Class
      const tabId = tab.getAttribute('data-tab');
      document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
      });
      document.getElementById(tabId).classList.add('active');

      currentTab = tabId;
      onTabSwitch(tabId);
    });
  });
}

function setupSubTabNavigation() {
  const subTabs = document.querySelectorAll('.sub-tab-btn');
  subTabs.forEach(btn => {
    btn.addEventListener('click', () => {
      subTabs.forEach(b => {
        b.classList.remove('active');
      });
      btn.classList.add('active');
      
      const subtabId = btn.getAttribute('data-subtab');
      document.querySelectorAll('.subtab-content').forEach(content => {
        content.style.display = 'none';
      });
      document.getElementById(subtabId).style.display = 'block';
      
      activeSubTab = subtabId;
      onSubTabSwitch(subtabId);
    });
  });
}

function onSubTabSwitch(subtabId) {
  if (subtabId === 'subtab-kanban') {
    renderCRMBoard();
  } else if (subtabId === 'subtab-table') {
    renderLeadsTable();
  } else if (subtabId === 'subtab-inbox') {
    renderInboxSidebar();
    if (selectedChatLeadId) {
      selectLeadChat(selectedChatLeadId);
    }
  }
}

function setupFilterListeners() {
  const searchInput = document.getElementById('leads-search-input');
  const filterPlatform = document.getElementById('leads-filter-platform');
  const filterStatus = document.getElementById('leads-filter-status');
  
  if (searchInput) searchInput.addEventListener('input', renderLeadsTable);
  if (filterPlatform) filterPlatform.addEventListener('change', renderLeadsTable);
  if (filterStatus) filterStatus.addEventListener('change', renderLeadsTable);
}

function onTabSwitch(tabId) {
  if (tabId === 'dashboard-tab') {
    fetchAnalytics();
  } else if (tabId === 'crm-tab') {
    fetchLeads();
    if (activeSubTab === 'subtab-kanban') {
      renderCRMBoard();
    } else if (activeSubTab === 'subtab-table') {
      renderLeadsTable();
    } else if (activeSubTab === 'subtab-inbox') {
      renderInboxSidebar();
    }
  } else if (tabId === 'reports-tab') {
    fetchAnalytics();
  } else if (tabId === 'mapping-tab') {
    fetchFormsAndMappings();
  } else if (tabId === 'config-tab') {
    fetchConfig();
  } else if (tabId === 'monitor-tab') {
    fetchLogs();
    fetchSystemStatus();
    fetchReps();
  }
}

// Global initialization
async function initApp() {
  await fetchSystemStatus();
  await fetchFormsAndMappings();
  await fetchLeads();
  await fetchReps();
  
  // Dashboard default load
  fetchAnalytics();
  
  // Request desktop notification permission
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }

  // Setup other event handlers
  setupEventHandlers();
}

// ==========================================
// API CLIENT CALLS
// ==========================================
async function apiCall(endpoint, method = 'GET', body = null) {
  const options = {
    method,
    headers: { 'Content-Type': 'application/json' }
  };
  if (body) {
    options.body = JSON.stringify(body);
  }
  try {
    const res = await fetch(endpoint, options);
    if (!res.ok) throw new Error(`HTTP Error: ${res.status}`);
    return await res.json();
  } catch (error) {
    console.error(`API Call failed on ${endpoint}:`, error);
    showNotification('System connection lost. Offline mode.', 'danger');
    return null;
  }
}

// Fetch system health
async function fetchSystemStatus() {
  const data = await apiCall('/api/status');
  if (data) {
    const indicator = document.getElementById('status-indicator');
    const text = document.getElementById('status-text');
    indicator.className = 'status-indicator';
    text.textContent = 'System Live';
    
    // Update rate limit gauge state
    updateRateLimitGauge(data.rateLimits);
  } else {
    const indicator = document.getElementById('status-indicator');
    const text = document.getElementById('status-text');
    indicator.className = 'status-indicator offline';
    text.textContent = 'Connection Offline';
  }
}

// Fetch available leads
async function fetchLeads() {
  const data = await apiCall('/api/leads');
  if (data) {
    // If it's a background fetch and we already have some leads, check for new leads
    if (leadsData.length > 0 && data.length > leadsData.length) {
      const existingIds = new Set(leadsData.map(l => l.id));
      const newLeads = data.filter(l => !existingIds.has(l.id));
      newLeads.forEach(lead => {
        const msg = `${lead.fullName} (${lead.platform || 'Instagram'}) lead captured!`;
        showNotification(`New Lead: ${msg}`, 'success');
        showDesktopNotification(`New Lead Captured! 🚀`, `${lead.fullName} has been assigned to ${lead.assignedRep ? JSON.parse(lead.assignedRep).name : 'a sales rep'}.`);
        fetchAnalytics();
      });
    }

    leadsData = data;
    if (currentTab === 'crm-tab') {
      if (activeSubTab === 'subtab-kanban') {
        renderCRMBoard();
      } else if (activeSubTab === 'subtab-table') {
        renderLeadsTable();
      } else if (activeSubTab === 'subtab-inbox') {
        renderInboxSidebar();
      }
    }
  }
}

// Show desktop notifications
function showDesktopNotification(title, body) {
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body: body,
        tag: 'lead-notification',
        silent: false
      });
    } catch (e) {
      console.warn('Desktop notification failed:', e);
    }
  }
}

// Fetch active sales reps
async function fetchReps() {
  const data = await apiCall('/api/reps');
  if (data) {
    repsData = data;
    renderRepsTable();
  }
}

// Fetch config credentials
async function fetchConfig() {
  const data = await apiCall('/api/config');
  if (data) {
    document.getElementById('meta-app-id').value = data.appId || '';
    document.getElementById('meta-app-secret').value = data.appSecret || '';
    document.getElementById('meta-verify-token').value = data.verifyToken || '';
    renderConnectedPages(data.connectedPages);
  }
}

// Fetch system logs
async function fetchLogs() {
  const data = await apiCall('/api/logs');
  if (data) {
    logsData = data;
    renderLogsConsole();
  }
}

// Fetch aggregated stats & update charts
async function fetchAnalytics() {
  const data = await apiCall('/api/analytics');
  if (data) {
    // KPIs
    document.getElementById('kpi-total-leads').textContent = data.totalLeads;
    document.getElementById('kpi-fb-leads').textContent = data.sourceBreakdown.facebook;
    document.getElementById('kpi-ig-leads').textContent = data.sourceBreakdown.instagram;
    document.getElementById('kpi-conversion').textContent = `${data.conversionRate}%`;

    const total = data.totalLeads || 1;
    document.getElementById('kpi-fb-percent').textContent = `${((data.sourceBreakdown.facebook / total) * 100).toFixed(0)}% of total volume`;
    document.getElementById('kpi-ig-percent').textContent = `${((data.sourceBreakdown.instagram / total) * 100).toFixed(0)}% of total volume`;

    // Render reps queue on dashboard
    renderRepsDashboard(data.repsPerformance);

    // Render Chart.js visual graphs
    renderDashboardCharts(data.statusCounts, data.sourceBreakdown);
  }
}

// Fetch forms and mappings
async function fetchFormsAndMappings() {
  const forms = await apiCall('/api/forms');
  const mappings = await apiCall('/api/mappings');
  if (forms && mappings) {
    formsData = forms;
    mappingsData = mappings;
    renderFormsList();
  }
}

// ==========================================
// RENDERING ENGINES
// ==========================================

function updateRateLimitGauge(limits) {
  if (!limits) return;
  const fill = document.getElementById('gauge-fill-circle');
  const percentText = document.getElementById('gauge-percent');
  const bodyText = document.getElementById('gauge-text');

  // Math for stroke dashoffset
  // radius = 40, circumference = 2 * PI * r = 251.2
  const offset = 251.2 - (251.2 * limits.percent) / 100;
  fill.style.strokeDashoffset = offset;
  percentText.textContent = `${limits.percent}%`;
  bodyText.innerHTML = `<strong>${limits.callsCount}</strong> / ${limits.limit} daily API calls logged`;
}

function renderRepsDashboard(reps) {
  const container = document.getElementById('reps-dash-grid');
  if (!container) return;
  if (!reps || reps.length === 0) {
    container.innerHTML = `<div style="grid-column: span 4; text-align:center; color:var(--text-muted);">No sales reps registered. Connect one in Settings.</div>`;
    return;
  }

  container.innerHTML = reps.map(r => `
    <div class="rep-dash-card">
      <div class="rep-dash-info">
        <h4>${r.name}</h4>
        <span>Round Robin active</span>
      </div>
      <div class="rep-active-indicator">${r.activeLeads} Leads</div>
    </div>
  `).join('');
}

// Leads center Kanban board
function renderCRMBoard() {
  const colNew = document.getElementById('col-new');
  const colContacted = document.getElementById('col-contacted');
  const colQualified = document.getElementById('col-qualified');

  if (!colNew) return;

  colNew.innerHTML = '';
  colContacted.innerHTML = '';
  colQualified.innerHTML = '';

  let countNew = 0, countContacted = 0, countQualified = 0;

  leadsData.forEach(lead => {
    const card = document.createElement('div');
    card.className = 'lead-card';
    card.addEventListener('click', () => openLeadDetailsModal(lead));

    let phoneDisplay = lead.phone || 'No Phone';
    let emailDisplay = lead.email || 'No Email';
    
    // SLA indicator logic
    let slaIndicator = '';
    if (lead.status === 'New') {
      const now = new Date();
      const expires = new Date(lead.slaExpiresAt);
      const diffMs = expires - now;
      if (diffMs <= 0) {
        slaIndicator = `<span class="sla-tag sla-breached" id="timer-${lead.id}">SLA BREACHED</span>`;
      } else {
        const diffMins = Math.floor(diffMs / 1000 / 60);
        const hours = Math.floor(diffMins / 60);
        const mins = diffMins % 60;
        const displayTime = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
        slaIndicator = `<span class="sla-tag sla-active" id="timer-${lead.id}">⏰ ${displayTime}</span>`;
      }
    } else {
      if (lead.responseTimeMs) {
        const durationMins = (lead.responseTimeMs / 1000 / 60).toFixed(1);
        slaIndicator = `<span style="color: var(--color-success); font-weight: 600; font-size: 11px;">⚡ Response: ${durationMins}m</span>`;
      } else {
        slaIndicator = `<span style="color: var(--text-muted); font-size: 11px;">SLA Met</span>`;
      }
    }

    const platformClass = lead.platform === 'Facebook' ? 'plat-facebook' : 'plat-instagram';
    const platformLabel = lead.platform === 'Facebook' ? 'FB' : 'IG';

    card.innerHTML = `
      <div class="lead-card-header">
        <div class="lead-name">${lead.fullName}</div>
        <div style="display: flex; gap: 4px; align-items: center;">
          <span class="platform-badge ${platformClass}">${platformLabel}</span>
          <span class="lead-tag">${lead.tags[0] || 'Lead'}</span>
        </div>
      </div>
      <div class="lead-contact">
        <span>📧 ${emailDisplay}</span>
        <span>📞 ${phoneDisplay}</span>
      </div>
      <div class="lead-card-footer">
        <span class="lead-rep">👤 ${lead.assignedRep.name}</span>
        ${slaIndicator}
      </div>
    `;

    if (lead.status === 'New') {
      colNew.appendChild(card);
      countNew++;
    } else if (lead.status === 'Contacted') {
      colContacted.appendChild(card);
      countContacted++;
    } else if (lead.status === 'Qualified' || lead.status === 'Lost') {
      colQualified.appendChild(card);
      countQualified++;
    }
  });

  // Set counts
  document.getElementById('count-new').textContent = countNew;
  document.getElementById('count-contacted').textContent = countContacted;
  document.getElementById('count-qualified').textContent = countQualified;
}

function renderLeadsTable() {
  const tbody = document.getElementById('leads-table-body');
  if (!tbody) return;
  
  const searchQuery = document.getElementById('leads-search-input').value.toLowerCase().trim();
  const platformFilter = document.getElementById('leads-filter-platform').value;
  const statusFilter = document.getElementById('leads-filter-status').value;
  
  // Filter leads
  const filteredLeads = leadsData.filter(lead => {
    // Search match
    const matchSearch = !searchQuery || 
      lead.fullName.toLowerCase().includes(searchQuery) ||
      (lead.email && lead.email.toLowerCase().includes(searchQuery)) ||
      (lead.phone && lead.phone.toLowerCase().includes(searchQuery)) ||
      (lead.attribution && lead.attribution[0] && lead.attribution[0].campaignId && lead.attribution[0].campaignId.toLowerCase().includes(searchQuery));
       
    // Platform match
    const matchPlatform = platformFilter === 'all' || lead.platform === platformFilter;
    
    // Status match
    const matchStatus = statusFilter === 'all' || lead.status === statusFilter;
    
    return matchSearch && matchPlatform && matchStatus;
  });
  
  if (filteredLeads.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 20px;">No matching leads found.</td></tr>`;
    return;
  }
  
  tbody.innerHTML = filteredLeads.map(lead => {
    const isDuplicate = leadsData.some(l => l.id !== lead.id && ((l.email && l.email === lead.email) || (l.phone && l.phone === lead.phone)));
    const duplicateBadge = (lead.is_duplicate || isDuplicate) ? `<span class="badge" style="background: rgba(255, 23, 68, 0.15); color: var(--color-danger); border: 1px solid rgba(255,23,68,0.3); font-size: 10px; margin-left: 5px;">⚠️ Duplicate</span>` : '';
    
    const platformClass = lead.platform === 'Facebook' ? 'plat-facebook' : 'plat-instagram';
    const platformLabel = lead.platform === 'Facebook' ? 'FB' : 'IG';
    
    const attr = lead.attribution[0] || {};
    const campObj = formsData.find(f => f.id === attr.formId) || { name: attr.formId || 'Lead Ad Form' };
    const campaignInfo = `${campObj.name}<br><span style="font-size:10px; color:var(--text-muted);">${attr.campaignId || 'direct'}</span>`;
    
    const statusColor = lead.status === 'New' ? 'var(--color-accent)' : 
                        lead.status === 'Contacted' ? 'var(--color-warning)' : 'var(--color-success)';
    const statusBg = lead.status === 'New' ? 'rgba(0, 242, 254, 0.1)' : 
                      lead.status === 'Contacted' ? 'rgba(255, 179, 0, 0.1)' : 'rgba(0, 230, 118, 0.1)';
    
    return `
      <tr>
        <td>
          <div style="font-weight: 600; cursor: pointer; color: var(--color-accent);" onclick="openLeadDetailsModalById('${lead.id}')">
            ${lead.fullName} ${duplicateBadge}
          </div>
        </td>
        <td>
          <div style="font-size:13px;">📧 ${lead.email || '-'}</div>
          <div style="font-size:13px; color:var(--text-secondary);">📞 ${lead.phone || '-'}</div>
        </td>
        <td>
          <span class="platform-badge ${platformClass}">${platformLabel}</span>
        </td>
        <td>
          <div style="font-size:13px;">${campaignInfo}</div>
        </td>
        <td>
          <div style="font-size:13px;">👤 ${lead.assignedRep.name}</div>
        </td>
        <td>
          <span class="badge" style="background: ${statusBg}; color: ${statusColor}; border: 1px solid ${statusColor}33;">${lead.status}</span>
        </td>
        <td style="text-align: center;">
          <div style="display: flex; gap: 6px; justify-content: center;">
            <button class="btn btn-secondary" style="padding: 4px 8px; font-size: 11px;" onclick="goToInboxChat('${lead.id}')">💬 DM</button>
            <button class="btn btn-secondary" style="padding: 4px 8px; font-size: 11px;" onclick="openLeadDetailsModalById('${lead.id}')">✏️ View</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function openLeadDetailsModalById(leadId) {
  const lead = leadsData.find(l => l.id === leadId);
  if (lead) {
    openLeadDetailsModal(lead);
  }
}

function goToInboxChat(leadId) {
  // Switch to leads tab
  document.querySelector('[data-tab=crm-tab]').click();
  // Switch to sub-tab inbox
  document.querySelector('[data-subtab=subtab-inbox]').click();
  // Select the lead chat
  selectLeadChat(leadId);
}

// Live Countdown updating for SLA timers
function updateSlaTimers() {
  leadsData.forEach(lead => {
    if (lead.status === 'New') {
      const timerEl = document.getElementById(`timer-${lead.id}`);
      if (timerEl) {
        const now = new Date();
        const expires = new Date(lead.slaExpiresAt);
        const diffMs = expires - now;
        if (diffMs <= 0) {
          timerEl.className = 'sla-tag sla-breached';
          timerEl.textContent = 'SLA BREACHED';
        } else {
          const diffMins = Math.floor(diffMs / 1000 / 60);
          const hours = Math.floor(diffMins / 60);
          const mins = diffMins % 60;
          timerEl.className = 'sla-tag sla-active';
          timerEl.textContent = `⏰ ${hours > 0 ? hours + 'h ' : ''}${mins}m`;
        }
      }
    }
  });
}

// Render reps table inside Settings
function renderRepsTable() {
  const tbody = document.getElementById('inline-reps-table-body');
  if (!tbody) return;
  if (repsData.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" style="text-align:center; color:var(--text-muted); padding: 15px;">No sales reps registered.</td></tr>`;
    return;
  }
  tbody.innerHTML = repsData.map(rep => `
    <tr>
      <td style="padding: 10px;"><strong>${rep.name}</strong></td>
      <td style="padding: 10px; color: var(--text-secondary);">${rep.email}</td>
      <td style="padding: 10px; text-align: center; font-weight: bold; color: var(--color-accent);">${rep.activeLeads}</td>
    </tr>
  `).join('');
}

// Render terminal logs list
function renderLogsConsole() {
  const container = document.getElementById('system-logs-container');
  if (!logsData || logsData.length === 0) {
    container.innerHTML = `<div style="color: var(--text-muted); text-align: center; padding: 20px 0;">Console silent. Ready for webhooks.</div>`;
    return;
  }

  container.innerHTML = logsData.map(log => {
    const time = new Date(log.timestamp).toLocaleTimeString();
    let detailStr = '';
    if (log.details) {
      detailStr = `<div style="font-size:10px; color:var(--text-secondary); margin-left: 15px;">↳ ${log.details}</div>`;
    }
    return `
      <div class="log-entry ${log.type}">
        <span class="log-time">[${time}]</span>
        <strong>[${log.type}]</strong> ${log.message}
        ${detailStr}
      </div>
    `;
  }).join('');
}

// Render connected accounts list
function renderConnectedPages(pages) {
  const container = document.getElementById('connected-pages-list');
  if (!container || !pages || pages.length === 0) {
    container.innerHTML = `<div style="color:var(--text-muted); text-align:center; padding: 10px;">No Meta Pages connected. Add one below.</div>`;
    return;
  }

  container.innerHTML = pages.map(p => {
    const badge = p.platform === 'Facebook' ? 'plat-facebook' : 'plat-instagram';
    const maskedToken = p.accessToken ? '••••' + p.accessToken.slice(-4) : 'No Token';
    return `
      <div class="connected-page-item" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; padding:10px; background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:8px;">
        <div>
          <h4 style="margin:0; font-size:14px; color:#fff;">${p.name}</h4>
          <span style="font-size:11px; color:var(--text-muted);">ID: ${p.id} | Token: ${maskedToken}</span>
        </div>
        <div style="display:flex; align-items:center; gap:10px;">
          <span class="platform-badge ${badge}">${p.platform}</span>
          <button class="btn btn-secondary" style="padding: 4px 8px; font-size: 11px; background: rgba(255,23,68,0.1); border-color: rgba(255,23,68,0.2); color: var(--color-danger);" onclick="deleteConnectedPage('${p.id}')">Remove</button>
        </div>
      </div>
    `;
  }).join('');
}

// Global function to delete a connected page
window.deleteConnectedPage = async function(pageId) {
  if (!confirm('Are you sure you want to remove this connected page?')) return;
  
  const config = await apiCall('/api/config');
  if (config && config.connectedPages) {
    const updatedPages = config.connectedPages.filter(p => p.id !== pageId);
    const data = await apiCall('/api/config/pages', 'POST', { pages: updatedPages });
    if (data && data.status === 'success') {
      showNotification('Connected page removed.', 'warning');
      fetchConfig();
      fetchLogs();
    }
  }
};


// Render list of Forms inside Mapper Sidebar
function renderFormsList() {
  const container = document.getElementById('mapping-forms-list');
  if (!container) return;

  container.innerHTML = formsData.map(f => {
    const activeClass = selectedFormId === f.id ? 'active' : '';
    const badge = f.platform === 'Facebook' ? 'FB' : 'IG';
    const badgeClass = f.platform === 'Facebook' ? 'plat-facebook' : 'plat-instagram';
    return `
      <div class="form-cell ${activeClass}" onclick="selectMappingForm('${f.id}')">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>${f.name}</strong>
          <span class="platform-badge ${badgeClass}" style="font-size:8px;">${badge}</span>
        </div>
        <span style="font-size:10px; color:var(--text-muted);">ID: ${f.id}</span>
      </div>
    `;
  }).join('');
}

// Select a form to map in Field Mapper
function selectMappingForm(formId) {
  selectedFormId = formId;
  renderFormsList();

  const emptyView = document.getElementById('mapping-empty-view');
  const activeView = document.getElementById('mapping-active-view');
  emptyView.style.display = 'none';
  activeView.style.display = 'block';

  const form = formsData.find(f => f.id === formId);
  document.getElementById('mapping-form-title').textContent = `${form.name} Mappings`;

  const rowsContainer = document.getElementById('mapping-fields-rows');
  const mappings = mappingsData[formId] || {};

  rowsContainer.innerHTML = form.fields.map(field => {
    const currentVal = Object.keys(mappings).find(key => mappings[key] === field.id) || 
                       Object.keys(mappings.custom || {}).find(key => mappings.custom[key] === field.id) || '';

    return `
      <div class="mapping-row">
        <label>❓ "${field.label}"</label>
        <select class="mapping-select" data-field-id="${field.id}">
          <option value="">-- Ignore / Skip --</option>
          <option value="fullName" ${currentVal === 'fullName' ? 'selected' : ''}>CRM: Full Name</option>
          <option value="email" ${currentVal === 'email' ? 'selected' : ''}>CRM: Email</option>
          <option value="phone" ${currentVal === 'phone' ? 'selected' : ''}>CRM: Phone Number</option>
          <option value="custom" ${currentVal && currentVal !== 'fullName' && currentVal !== 'email' && currentVal !== 'phone' ? 'selected' : ''}>CRM: Custom field</option>
        </select>
      </div>
    `;
  }).join('');
}

// ==========================================
// TWO-WAY CHAT INBOX RENDERING
// ==========================================
function renderInboxSidebar() {
  const container = document.getElementById('active-chats-list');
  if (!container) return;

  // Filter leads that have messages or are contacted
  const chatLeads = leadsData.filter(l => l.messages && (l.messages.length > 0 || l.status === 'Contacted'));

  if (chatLeads.length === 0) {
    container.innerHTML = `<div style="text-align:center; color:var(--text-muted); padding: 20px 0;">No active DMs. Send DMs to leads.</div>`;
    return;
  }

  container.innerHTML = chatLeads.map(l => {
    const activeClass = selectedChatLeadId === l.id ? 'active' : '';
    const initials = l.fullName.split(' ').map(n => n[0]).join('').substring(0, 2);
    const lastMsg = l.messages[l.messages.length - 1];
    const preview = lastMsg ? lastMsg.text : 'Direct conversation started';

    return `
      <div class="chat-cell ${activeClass}" onclick="selectLeadChat('${l.id}')">
        <div class="chat-cell-avatar">${initials}</div>
        <div class="chat-cell-info">
          <span class="chat-cell-name">${l.fullName}</span>
          <span class="chat-cell-preview">${preview}</span>
        </div>
      </div>
    `;
  }).join('');
}

function selectLeadChat(leadId) {
  selectedChatLeadId = leadId;
  renderInboxSidebar();

  const emptyView = document.getElementById('chat-window-empty');
  const activeView = document.getElementById('chat-window-active');
  emptyView.style.display = 'none';
  activeView.style.display = 'flex';

  const lead = leadsData.find(l => l.id === leadId);
  document.getElementById('chat-lead-name').textContent = lead.fullName;
  document.getElementById('chat-avatar').textContent = lead.fullName.split(' ').map(n => n[0]).join('').substring(0, 2);

  const platLabel = lead.platform === 'Facebook' ? 'Facebook Messenger' : 'Instagram Direct';
  document.getElementById('chat-platform-label').textContent = platLabel;
  document.getElementById('chat-rep-assignment').textContent = `Assigned rep: ${lead.assignedRep.name}`;

  // Fetch and render messages
  fetchChatMessages(leadId, true);
  fetchScheduledMessages();
}

async function fetchChatMessages(leadId, scroll = false) {
  const container = document.getElementById('chat-messages-container');
  const lead = leadsData.find(l => l.id === leadId);
  if (!lead) return;

  container.innerHTML = lead.messages.map(m => {
    const bubbleClass = m.direction === 'incoming' ? 'incoming' : 'outgoing';
    const timestampStr = new Date(m.timestamp).toLocaleTimeString();
    return `
      <div class="message-bubble ${bubbleClass}">
        ${m.text}
        <span class="message-time">${timestampStr}</span>
      </div>
    `;
  }).join('');

  if (scroll) {
    container.scrollTop = container.scrollHeight;
  }
}

// ==========================================
// CHARTS & AGGREGATE GRAPHICS (CHART.JS)
// ==========================================
function renderDashboardCharts(statusCounts, sourceBreakdown) {
  // 1. Funnel Chart
  const funnelCtx = document.getElementById('funnelChart');
  if (funnelCtx) {
    if (funnelChartInstance) funnelChartInstance.destroy();
    funnelChartInstance = new Chart(funnelCtx, {
      type: 'bar',
      data: {
        labels: ['New Leads', 'Contacted', 'Qualified/Closed'],
        datasets: [{
          label: 'Contacts count',
          data: [statusCounts.New, statusCounts.Contacted, statusCounts.Qualified],
          backgroundColor: ['rgba(0, 242, 254, 0.45)', 'rgba(255, 179, 0, 0.45)', 'rgba(0, 230, 118, 0.45)'],
          borderColor: ['#00f2fe', '#ffb300', '#00e676'],
          borderWidth: 1.5,
          borderRadius: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.03)' }, ticks: { color: '#cbd5e1' } },
          y: { grid: { color: 'rgba(255,255,255,0.03)' }, ticks: { precision: 0, color: '#cbd5e1' } }
        }
      }
    });
  }

  // 2. Platform Split Chart (Reports)
  const splitCtx = document.getElementById('platformSplitChart');
  if (splitCtx) {
    if (platformSplitChartInstance) platformSplitChartInstance.destroy();
    platformSplitChartInstance = new Chart(splitCtx, {
      type: 'doughnut',
      data: {
        labels: ['Facebook Ads', 'Instagram Ads'],
        datasets: [{
          data: [sourceBreakdown.facebook, sourceBreakdown.instagram],
          backgroundColor: ['rgba(79, 172, 254, 0.65)', 'rgba(242, 0, 254, 0.65)'],
          borderColor: ['#4facfe', '#f200fe'],
          borderWidth: 1
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: '#cbd5e1' } } }
      }
    });
  }

  // 3. Campaign Performance (Reports)
  const campaignCtx = document.getElementById('campaignChart');
  if (campaignCtx) {
    if (campaignChartInstance) campaignChartInstance.destroy();
    campaignChartInstance = new Chart(campaignCtx, {
      type: 'polarArea',
      data: {
        labels: ['VIP Condos Promo', 'Summer Shred Challenge'],
        datasets: [{
          data: [statusCounts.New + statusCounts.Contacted, statusCounts.Qualified],
          backgroundColor: ['rgba(0, 242, 254, 0.4)', 'rgba(0, 230, 118, 0.4)'],
          borderColor: ['#00f2fe', '#00e676'],
          borderWidth: 1
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: '#cbd5e1' } } }
      }
    });
  }
}

// ==========================================
// EVENT HANDLERS
// ==========================================
function setupEventHandlers() {
  // Seed demo leads
  const btnSeed = document.getElementById('btn-seed-crm');
  if (btnSeed) {
    btnSeed.addEventListener('click', async () => {
      const data = await apiCall('/api/leads/seed', 'POST');
      if (data && data.status === 'success') {
        showNotification('Seeded demo database with mock CRM leads.', 'success');
        await fetchLeads();
        fetchLogs();
        fetchAnalytics();
      }
    });
  }

  // Dashboard Reps configure button redirect
  const btnManageDash = document.getElementById('btn-manage-reps-dash');
  if (btnManageDash) {
    btnManageDash.addEventListener('click', () => {
      document.querySelector('[data-tab=monitor-tab]').click();
    });
  }

  // Save Meta Configuration settings
  const btnSaveMeta = document.getElementById('btn-save-meta-config');
  if (btnSaveMeta) {
    btnSaveMeta.addEventListener('click', async () => {
      const appId = document.getElementById('meta-app-id').value;
      const appSecret = document.getElementById('meta-app-secret').value;
      const verifyToken = document.getElementById('meta-verify-token').value;

      const data = await apiCall('/api/config', 'POST', { appId, appSecret, verifyToken });
      if (data && data.status === 'success') {
        showNotification('Meta App configuration saved.', 'success');
        fetchLogs();
      }
    });
  }

  // Link new Facebook/Instagram page
  const btnAddPage = document.getElementById('btn-add-page');
  if (btnAddPage) {
    btnAddPage.addEventListener('click', async () => {
      const name = document.getElementById('new-page-name').value.trim();
      const id = document.getElementById('new-page-id').value.trim();
      const platform = document.getElementById('new-page-platform').value;
      const accessToken = document.getElementById('new-page-token').value.trim();

      if (!name || !id) {
        showNotification('Page Name and ID are required.', 'danger');
        return;
      }

      // Fetch current config to append to the list
      const config = await apiCall('/api/config');
      if (config) {
        const pages = config.connectedPages || [];
        // Check if page already exists
        if (pages.some(p => p.id === id)) {
          showNotification('Page ID is already connected.', 'warning');
          return;
        }

        pages.push({
          id,
          name,
          platform,
          connectedAt: new Date().toISOString(),
          accessToken: accessToken || ''
        });

        const data = await apiCall('/api/config/pages', 'POST', { pages });
        if (data && data.status === 'success') {
          showNotification(`Linked ${platform} Account: ${name}`, 'success');
          // Reset form fields
          document.getElementById('new-page-name').value = '';
          document.getElementById('new-page-id').value = '';
          document.getElementById('new-page-token').value = '';
          fetchConfig();
          fetchLogs();
        }
      }
    });
  }

  // Save mapping engine
  const btnSaveMap = document.getElementById('btn-save-mapping');
  if (btnSaveMap) {
    btnSaveMap.addEventListener('click', async () => {
      if (!selectedFormId) return;

      const mappingSelects = document.querySelectorAll('.mapping-select');
      const mappings = { fullName: '', email: '', phone: '', custom: {} };

      mappingSelects.forEach(sel => {
        const dest = sel.value;
        const fieldId = sel.getAttribute('data-field-id');
        if (dest === 'fullName') mappings.fullName = fieldId;
        else if (dest === 'email') mappings.email = fieldId;
        else if (dest === 'phone') mappings.phone = fieldId;
        else if (dest === 'custom') {
          const form = formsData.find(f => f.id === selectedFormId);
          const field = form.fields.find(fi => fi.id === fieldId);
          // Slugify label to use as key
          const key = field.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/(^_+|_+$)/g, '');
          mappings.custom[key] = fieldId;
        }
      });

      const data = await apiCall('/api/mappings', 'POST', { formId: selectedFormId, mappings });
      if (data && data.status === 'success') {
        showNotification('Field mapping template saved.', 'success');
        await fetchFormsAndMappings();
        fetchLogs();
      }
    });
  }

  // Trigger webhooks simulator trigger
  const btnTrigger = document.getElementById('btn-trigger-webhook');
  if (btnTrigger) {
    btnTrigger.addEventListener('click', async () => {
      const formId = document.getElementById('sim-form-select').value;
      const fullName = document.getElementById('sim-lead-name').value;
      const email = document.getElementById('sim-lead-email').value;
      const phone = document.getElementById('sim-lead-phone').value;

      // Construct Mock Webhook POST payload
      const mockPayload = {
        object: "page",
        entry: [{
          id: "page_entry_1",
          time: Math.floor(Date.now() / 1000),
          changes: [{
            field: "leadgen",
            value: {
              leadgen_id: 'leadgen_' + Math.random().toString(36).substr(2, 9),
              form_id: formId,
              page_id: formId === 'f_101' ? 'p_1' : 'p_2',
              created_time: Math.floor(Date.now() / 1000),
              firstName: fullName.split(' ')[0] || '',
              lastName: fullName.split(' ').slice(1).join(' ') || '',
              fullName,
              email,
              phone,
              buyTimeframe: '1-3 Months',
              fitnessGoal: 'Gain Muscle & Strength'
            }
          }]
        }]
      };

      const data = await apiCall('/webhooks/meta/leadgen', 'POST', mockPayload);
      if (data && data.status === 'success') {
        showNotification('Meta Lead Webhook captured in real-time!', 'success');
        await fetchLeads();
        fetchLogs();
        fetchAnalytics();
      }
    });
  }

  // Save Modal lead status & details
  document.getElementById('btn-save-modal-status').addEventListener('click', async () => {
    if (!selectedLead) return;
    const fullName = document.getElementById('modal-lead-name-input').value.trim();
    const email = document.getElementById('modal-lead-email-input').value.trim();
    const phone = document.getElementById('modal-lead-phone-input').value.trim();
    const status = document.getElementById('modal-lead-status-select').value;
    
    if (!fullName) {
      showNotification('Full Name is required', 'danger');
      return;
    }

    const data = await apiCall(`/api/leads/${selectedLead.id}/update`, 'POST', { fullName, email, phone, status });
    if (data && data.status === 'success') {
      showNotification('CRM Lead record updated successfully!', 'success');
      closeLeadDetailsModal();
      await fetchLeads();
      fetchLogs();
      fetchAnalytics();
    }
  });

  // Manage Reps Button -> Switch to Settings
  document.getElementById('btn-add-rep').addEventListener('click', () => {
    document.querySelector('[data-tab=monitor-tab]').click();
    const nameInput = document.getElementById('inline-new-rep-name');
    if (nameInput) nameInput.focus();
  });

  // Inline Add rep form submit inside Settings
  const inlineAddRepForm = document.getElementById('inline-add-rep-form');
  if (inlineAddRepForm) {
    inlineAddRepForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('inline-new-rep-name').value;
      const email = document.getElementById('inline-new-rep-email').value;

      const data = await apiCall('/api/reps', 'POST', { name, email });
      if (data && data.status === 'success') {
        showNotification(`Sales Rep ${name} added to round-robin queues.`, 'success');
        inlineAddRepForm.reset();
        fetchReps();
        fetchLogs();
      }
    });
  }

  // Clear / Reset Simulation Database
  document.getElementById('btn-reset-simulation').addEventListener('click', async () => {
    if (confirm('Are you sure you want to purge all leads, rate counters, and system logs to reset?')) {
      const data = await apiCall('/api/leads/clear', 'POST');
      if (data && data.status === 'success') {
        showNotification('Simulation database reset complete.', 'warning');
        await fetchLeads();
        await fetchLogs();
        await fetchAnalytics();
        fetchReps();
      }
    }
  });

  // Modal close buttons
  document.getElementById('btn-close-modal').addEventListener('click', closeLeadDetailsModal);
  
  // Close modal when clicking backdrop
  document.getElementById('lead-details-modal').addEventListener('click', (e) => {
    if (e.target.id === 'lead-details-modal') closeLeadDetailsModal();
  });

  // DM Inbox Actions
  const btnSendMsg = document.getElementById('btn-send-message');
  if (btnSendMsg) {
    btnSendMsg.addEventListener('click', sendInboxMessage);
  }

  // Schedule reply action prompt
  const btnSchedPrompt = document.getElementById('btn-schedule-prompt');
  if (btnSchedPrompt) {
    btnSchedPrompt.addEventListener('click', () => {
      document.getElementById('schedule-dialog').classList.add('open');
    });
  }

  // Confirm schedule reply
  const btnConfirmSched = document.getElementById('btn-confirm-schedule');
  if (btnConfirmSched) {
    btnConfirmSched.addEventListener('click', async () => {
      const text = document.getElementById('chat-input-text').value.trim();
      const delay = parseInt(document.getElementById('sched-delay-seconds').value) || 20;

      if (!text) {
        showNotification('Please enter message text first.', 'warning');
        return;
      }

      const data = await apiCall('/api/messages/schedule', 'POST', {
        leadId: selectedChatLeadId,
        text,
        delaySeconds: delay
      });

      if (data && data.status === 'success') {
        showNotification(`Message scheduled in ${delay}s.`, 'success');
        document.getElementById('chat-input-text').value = '';
        document.getElementById('schedule-dialog').classList.remove('open');
        fetchScheduledMessages();
      }
    });
  }
}

// ==========================================
// MODALS LOGIC
// ==========================================
function openLeadDetailsModal(lead) {
  selectedLead = lead;
  
  document.getElementById('modal-lead-name-input').value = lead.fullName;
  document.getElementById('modal-lead-email-input').value = lead.email || '';
  document.getElementById('modal-lead-phone-input').value = lead.phone || '';
  document.getElementById('modal-lead-status-select').value = lead.status;
  document.getElementById('modal-lead-rep').textContent = `${lead.assignedRep.name} (${lead.assignedRep.email})`;

  // Duplicate warning alert
  const isDuplicate = leadsData.some(l => l.id !== lead.id && ((l.email && l.email === lead.email) || (l.phone && l.phone === lead.phone)));
  if (lead.is_duplicate || isDuplicate) {
    document.getElementById('modal-lead-duplicate-alert').style.display = 'block';
  } else {
    document.getElementById('modal-lead-duplicate-alert').style.display = 'none';
  }

  // Custom mapped answers display
  const customContainer = document.getElementById('modal-lead-custom-answers');
  if (lead.customFields && Object.keys(lead.customFields).length > 0) {
    customContainer.innerHTML = Object.entries(lead.customFields).map(([key, val]) => `
      <div style="margin-bottom:6px;">
        <span style="font-weight:600; color:var(--color-accent); text-transform:capitalize;">${key}:</span> 
        <span>${val}</span>
      </div>
    `).join('');
  } else {
    customContainer.textContent = 'No custom answers mapped.';
  }

  // Attribution
  const attr = lead.attribution[0] || {};
  const attrContainer = document.getElementById('modal-lead-attribution');
  const campObj = formsData.find(f => f.id === attr.formId) || { name: attr.formId };
  attrContainer.innerHTML = `
    <div><span class="lead-detail-label">Campaign ID</span><div style="font-size:12px;">${attr.campaignId || '-'}</div></div>
    <div><span class="lead-detail-label">Ad Set ID</span><div style="font-size:12px;">${attr.adsetId || '-'}</div></div>
    <div><span class="lead-detail-label">Ad ID</span><div style="font-size:12px;">${attr.adId || '-'}</div></div>
    <div><span class="lead-detail-label">Form Template</span><div style="font-size:12px;">${campObj.name || attr.formId || '-'}</div></div>
  `;

  // Notes/Logs audit trail
  const notesContainer = document.getElementById('modal-lead-notes');
  if (lead.notes && lead.notes.length > 0) {
    notesContainer.innerHTML = lead.notes.map(note => `
      <div class="note-item">
        <span class="note-time">${new Date(note.timestamp).toLocaleString()}</span>
        <span>${note.text}</span>
      </div>
    `).join('');
  } else {
    notesContainer.textContent = 'No audit notes registered.';
  }

  document.getElementById('lead-details-modal').classList.add('open');
}

function closeLeadDetailsModal() {
  document.getElementById('lead-details-modal').classList.remove('open');
  selectedLead = null;
}

// ==========================================
// MESSAGE LOGIC
// ==========================================
async function sendInboxMessage() {
  const inputEl = document.getElementById('chat-input-text');
  const text = inputEl.value.trim();
  if (!text) return;

  inputEl.value = '';
  const data = await apiCall(`/api/leads/${selectedChatLeadId}/messages/send`, 'POST', { text });
  if (data && data.status === 'success') {
    await fetchChatMessages(selectedChatLeadId, true);
    fetchLeads();
    fetchLogs();
    
    // Auto simulate receive reply in 2 seconds
    setTimeout(simulateReceiveDM, 2000);
  }
}

async function simulateReceiveDM() {
  if (!selectedChatLeadId) return;

  const mockReplies = [
    "Thank you! When can I expect a call?",
    "Sounds interesting. Let's schedule a site visit.",
    "Can you share the pricing brochure?",
    "What is the starting budget range?"
  ];
  const text = mockReplies[Math.floor(Math.random() * mockReplies.length)];

  await apiCall(`/api/leads/${selectedChatLeadId}/messages/receive`, 'POST', { text });
  
  if (currentTab === 'crm-tab' && activeSubTab === 'subtab-inbox') {
    await fetchChatMessages(selectedChatLeadId, true);
    renderInboxSidebar();
    showNotification('Received mock direct message response.', 'success');
  }
  fetchLeads();
  fetchLogs();
}

async function fetchScheduledMessages() {
  const data = await apiCall('/api/messages/scheduled');
  if (!data) return;

  const peekEl = document.getElementById('chat-scheduled-peek');

  // Filter messages for currently selected lead
  const leadScheds = data.filter(s => s.leadId === selectedChatLeadId);
  if (leadScheds.length === 0) {
    peekEl.style.display = 'none';
    peekEl.innerHTML = '';
    return;
  }

  peekEl.style.display = 'block';
  peekEl.innerHTML = leadScheds.map(s => {
    const sendTime = new Date(s.sendAt);
    const secsLeft = Math.max(Math.ceil((sendTime - Date.now()) / 1000), 0);
    return `⏱️ Scheduled: "${s.text}" sending in <strong>${secsLeft}s</strong>`;
  }).join('<br>');
}

// ==========================================
// TOAST NOTIFICATIONS WIDGET
// ==========================================
function showNotification(message, type = 'success') {
  // Check if there is already a container, otherwise create one
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.style.position = 'fixed';
    container.style.bottom = '20px';
    container.style.right = '20px';
    container.style.zIndex = '99999';
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.gap = '10px';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.style.padding = '12px 24px';
  toast.style.borderRadius = '8px';
  toast.style.fontFamily = 'var(--font-display)';
  toast.style.fontSize = '13px';
  toast.style.fontWeight = '600';
  toast.style.color = '#fff';
  toast.style.boxShadow = '0 10px 25px rgba(0,0,0,0.5)';
  toast.style.display = 'flex';
  toast.style.alignItems = 'center';
  toast.style.gap = '8px';
  toast.style.transform = 'translateY(20px)';
  toast.style.opacity = '0';
  toast.style.transition = 'all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)';

  if (type === 'success') {
    toast.style.background = 'linear-gradient(135deg, var(--color-success) 0%, #00b0ff 100%)';
    toast.innerHTML = '🎉 ' + message;
  } else if (type === 'warning') {
    toast.style.background = 'linear-gradient(135deg, var(--color-warning) 0%, #ff8f00 100%)';
    toast.innerHTML = '⚠️ ' + message;
  } else {
    toast.style.background = 'linear-gradient(135deg, var(--color-danger) 0%, #c2185b 100%)';
    toast.innerHTML = '❌ ' + message;
  }

  container.appendChild(toast);

  // Trigger entrance transition
  setTimeout(() => {
    toast.style.transform = 'translateY(0)';
    toast.style.opacity = '1';
  }, 10);

  // Auto remove after 4 seconds
  setTimeout(() => {
    toast.style.transform = 'translateY(-20px)';
    toast.style.opacity = '0';
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 4000);
}
