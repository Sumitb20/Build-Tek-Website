(function () {
  'use strict';

  const loginView = document.getElementById('login-view');
  const dashboardView = document.getElementById('dashboard-view');
  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');
  const toastEl = document.getElementById('toast');

  let state = {
    overview: null,
    registrations: [],
    chartMode: 'daily',
    activeReportPartnerId: null
  };

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toastEl.classList.add('hidden'), 3200);
  }

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'include',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      },
      ...options
    });
    const text = await res.text();
    let json = {};
    try {
      json = JSON.parse(text);
    } catch {}
    if (!res.ok) {
      const err = new Error(json.message || json.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = json;
      throw err;
    }
    return json;
  }

  function currentFilterParams() {
    const p = new URLSearchParams();
    const ev = document.getElementById('filter-event').value;
    const type = document.getElementById('filter-type').value;
    const status = document.getElementById('filter-status').value;
    const from = document.getElementById('filter-from').value;
    const to = document.getElementById('filter-to').value;
    const search = document.getElementById('filter-search').value.trim();
    const payStatus = document.getElementById('filter-payment-status').value;
    if (ev) p.set('event_id', ev);
    if (type) p.set('partner_type', type);
    if (status) p.set('status', status);
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    if (search) p.set('search', search);
    if (payStatus) p.set('payment_status', payStatus);
    return p;
  }

  async function loadDashboard() {
    const params = currentFilterParams();
    const [overview, regsRes] = await Promise.all([
      apiFetch(`/api/admin/overview?${params.toString()}`),
      apiFetch(`/api/admin/registrations?${params.toString()}`)
    ]);
    state.overview = overview;
    state.registrations = regsRes.registrations || [];
    populateDropdowns(overview);
    renderKpis(overview.kpis);
    renderCharts();
    renderPartnersTable(overview.partners || []);
    renderRegistrationsTable(state.registrations);
  }

  function populateDropdowns(overview) {
    const evSel = document.getElementById('filter-event');
    const pmEvSel = document.getElementById('pm-event');
    const prevEv = evSel.value;
    evSel.innerHTML = '<option value="">All Events</option>';
    pmEvSel.innerHTML = '';
    (overview.events || []).forEach((ev) => {
      const opt1 = document.createElement('option');
      opt1.value = String(ev.id);
      opt1.textContent = `${ev.name} (${ev.event_date})`;
      evSel.appendChild(opt1);

      const opt2 = document.createElement('option');
      opt2.value = String(ev.id);
      opt2.textContent = `${ev.name} (${ev.event_date})`;
      pmEvSel.appendChild(opt2);
    });
    if (prevEv) evSel.value = prevEv;

    const typeSel = document.getElementById('filter-type');
    const pmTypeSel = document.getElementById('pm-type');
    const prevType = typeSel.value;
    typeSel.innerHTML = '<option value="">All Categories</option>';
    pmTypeSel.innerHTML = '';
    (overview.partner_types || []).forEach((t) => {
      const opt1 = document.createElement('option');
      opt1.value = t;
      opt1.textContent = t;
      typeSel.appendChild(opt1);

      const opt2 = document.createElement('option');
      opt2.value = t;
      opt2.textContent = t;
      pmTypeSel.appendChild(opt2);
    });
    if (prevType) typeSel.value = prevType;
  }

  function renderKpis(kpis) {
    document.getElementById('kpi-partners').textContent = String(kpis.total_active_partners || 0);
    document.getElementById('kpi-clicks-sub').textContent = `${kpis.total_referral_clicks || 0} total link clicks`;
    document.getElementById('kpi-visitors').textContent = String(kpis.total_referral_visitors || 0);
    document.getElementById('kpi-registrations').textContent = String(kpis.total_registrations || 0);
    document.getElementById('kpi-comp-sub').textContent = `${kpis.total_complimentary_registrations || 0} complimentary`;
    document.getElementById('kpi-paid').textContent = String(kpis.total_paid_registrations || 0);
    document.getElementById('kpi-refund-sub').textContent = `${kpis.total_cancelled_refunded || 0} cancelled/refunded`;
    document.getElementById('kpi-revenue').textContent = `$${Number(kpis.total_revenue || 0).toFixed(2)}`;
    document.getElementById('kpi-conversion').textContent = `${Number(kpis.overall_conversion_rate || 0).toFixed(2)}%`;
  }

  function renderCharts() {
    const timelineEl = document.getElementById('timeline-chart');
    const compEl = document.getElementById('comparison-chart');
    const series =
      state.chartMode === 'weekly'
        ? state.overview?.charts?.weekly || []
        : state.overview?.charts?.daily || [];

    if (!series.length) {
      timelineEl.innerHTML = '<div style="padding:2.5rem 1rem; text-align:center; color:var(--muted);">No referral activity recorded in this date window yet.</div>';
    } else {
      const w = Math.max(520, series.length * 64);
      const h = 210;
      const padL = 36;
      const padB = 34;
      const padT = 18;
      const maxVal = Math.max(
        1,
        ...series.map((d) => Math.max(d.clicks || 0, d.registrations || 0))
      );
      const barGroupW = (w - padL - 20) / series.length;
      const bars = series
        .map((item, idx) => {
          const x0 = padL + idx * barGroupW + 8;
          const bw = Math.max(10, Math.min(22, (barGroupW - 14) / 2));
          const ch = ((h - padB - padT) * (item.clicks || 0)) / maxVal;
          const rh = ((h - padB - padT) * (item.registrations || 0)) / maxVal;
          const label = (item.day || item.week || '').slice(-5);
          return `
            <g>
              <rect x="${x0}" y="${h - padB - ch}" width="${bw}" height="${Math.max(2, ch)}" fill="#00f0ff" opacity="0.82" rx="3">
                <title>${esc(item.day || item.week)}: ${item.clicks} clicks</title>
              </rect>
              <rect x="${x0 + bw + 3}" y="${h - padB - rh}" width="${bw}" height="${Math.max(2, rh)}" fill="#10b981" rx="3">
                <title>${esc(item.day || item.week)}: ${item.registrations} registrations (${item.paid_registrations || 0} paid)</title>
              </rect>
              <text x="${x0 + bw}" y="${h - 14}" fill="#94a3b8" font-size="10" text-anchor="middle" font-family="monospace">${esc(label)}</text>
            </g>
          `;
        })
        .join('');

      timelineEl.innerHTML = `
        <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">
          <line x1="${padL}" y1="${h - padB}" x2="${w - 10}" y2="${h - padB}" stroke="rgba(148,163,184,0.28)" />
          <text x="6" y="${padT + 8}" fill="#94a3b8" font-size="10" font-family="monospace">${maxVal}</text>
          <text x="6" y="${h - padB}" fill="#94a3b8" font-size="10" font-family="monospace">0</text>
          ${bars}
        </svg>
        <div style="display:flex; gap:1rem; font-size:0.75rem; color:var(--muted); margin-top:0.25rem;">
          <span><span style="display:inline-block;width:10px;height:10px;background:#00f0ff;margin-right:4px;"></span>Clicks</span>
          <span><span style="display:inline-block;width:10px;height:10px;background:#10b981;margin-right:4px;"></span>Registrations</span>
        </div>
      `;
    }

    const partners = state.overview?.partners || [];
    if (!partners.length) {
      compEl.innerHTML = '<div style="padding:2.5rem 1rem; text-align:center; color:var(--muted);">No partners match current filters.</div>';
    } else {
      const maxMetric = Math.max(1, ...partners.map((p) => Math.max(p.unique_visitors, p.registrations, 1)));
      compEl.innerHTML = partners
        .slice(0, 8)
        .map((p) => {
          const visPct = Math.round((p.unique_visitors / maxMetric) * 100);
          const regPct = Math.round((p.registrations / maxMetric) * 100);
          return `
            <div style="margin-bottom:0.85rem;">
              <div style="display:flex; justify-content:space-between; font-size:0.82rem; margin-bottom:0.25rem;">
                <strong>${esc(p.partner_name)}</strong>
                <span class="mono" style="color:var(--muted);">${p.unique_visitors} vis &bull; ${p.registrations} reg &bull; $${p.revenue.toFixed(0)}</span>
              </div>
              <div style="height:8px; background:rgba(148,163,184,0.14); border-radius:4px; overflow:hidden; margin-bottom:3px;">
                <div style="width:${visPct}%; height:100%; background:#00f0ff;"></div>
              </div>
              <div style="height:6px; background:rgba(148,163,184,0.14); border-radius:4px; overflow:hidden;">
                <div style="width:${regPct}%; height:100%; background:#10b981;"></div>
              </div>
            </div>
          `;
        })
        .join('');
    }
  }

  function renderPartnersTable(partners) {
    const tbody = document.getElementById('partners-tbody');
    if (!partners.length) {
      tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; color:var(--muted); padding:2rem;">No partners found.</td></tr>';
      return;
    }

    tbody.innerHTML = partners
      .map((p) => {
        const badgeClass = p.raw_status === 'active' ? 'badge-active' : 'badge-disabled';
        return `
          <tr>
            <td>
              <strong>${esc(p.partner_name)}</strong>
              <div class="mono" style="font-size:0.74rem; color:var(--muted); margin-top:2px;">
                code: ${esc(p.referral_code)} &bull; ${esc(p.event_slug)}
              </div>
              <div class="action-strip">
                <button type="button" class="btn btn-sm" data-action="report" data-id="${p.id}">REPORT &amp; QR</button>
                <button type="button" class="btn btn-sm" data-action="edit" data-id="${p.id}">EDIT</button>
              </div>
            </td>
            <td>
              <div>${esc(p.partner_type)}</div>
              <div class="mono" style="font-size:0.72rem; color:var(--muted);">
                ${esc(p.partnership_type)} (${p.commission_rate}%)
              </div>
            </td>
            <td class="link-cell">
              <div class="mono" style="font-size:0.76rem; color:var(--cyan);">${esc(p.referral_link)}</div>
              <div class="mono" style="font-size:0.72rem; color:var(--muted); margin-top:3px;">Short: ${esc(p.short_link)}</div>
              <div class="action-strip">
                <button type="button" class="btn btn-sm" data-copy="${esc(p.referral_link)}">COPY REF</button>
                <button type="button" class="btn btn-sm" data-copy="${esc(p.short_link)}">COPY /R/</button>
              </div>
            </td>
            <td class="mono">${p.clicks}</td>
            <td class="mono">${p.unique_visitors}</td>
            <td class="mono">${p.registrations}</td>
            <td class="mono">${p.paid_registrations}</td>
            <td class="mono">${p.conversion_rate.toFixed(2)}%</td>
            <td class="mono">$${p.revenue.toFixed(2)}</td>
            <td>
              <span class="badge ${badgeClass}">${esc(p.status)}</span>
              <div class="action-strip">
                <button type="button" class="btn btn-sm" data-action="toggle" data-id="${p.id}" data-status="${p.raw_status}">
                  ${p.raw_status === 'active' ? 'DISABLE' : 'ENABLE'}
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderRegistrationsTable(rows) {
    const tbody = document.getElementById('registrations-tbody');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; color:var(--muted); padding:2rem;">No registrations logged yet.</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map((r) => {
        const badgeCls = `badge-${esc(r.payment_status || 'pending')}`;
        const canComp =
          r.pass_tier === 'standard' &&
          r.payment_status !== 'complimentary' &&
          r.payment_status !== 'paid' &&
          Boolean(r.partner_id);
        return `
          <tr>
            <td class="mono" style="font-size:0.78rem;">${esc(r.id)}</td>
            <td>
              <strong>${esc(r.full_name)}</strong>
              <div class="mono" style="font-size:0.74rem; color:var(--muted);">${esc(r.work_email)}</div>
              <div style="font-size:0.76rem; color:var(--muted);">${esc(r.organization)} &bull; ${esc(r.job_title)}</div>
            </td>
            <td>
              <div>${esc(r.pass_type)}</div>
              <div class="mono" style="font-size:0.76rem; color:var(--cyan);">
                Paid: $${Number(r.amount_paid || 0).toFixed(2)} ${esc(r.currency)}
              </div>
            </td>
            <td>
              ${
                r.partner_name
                  ? `<span class="badge badge-info">${esc(r.partner_name)} (${esc(r.referral_code)})</span>`
                  : '<span style="color:var(--muted);">Direct / Organic</span>'
              }
            </td>
            <td class="mono" style="font-size:0.76rem; color:var(--muted);">
              ${esc(r.first_touch_code || '-')}
            </td>
            <td class="mono" style="font-size:0.74rem;">
              ${esc(r.utm_source || '-')} / ${esc(r.utm_campaign || '-')}
              ${r.utm_content ? `<div style="color:var(--muted);">content: ${esc(r.utm_content)}</div>` : ''}
            </td>
            <td><span class="badge ${badgeCls}">${esc(String(r.payment_status || '').toUpperCase())}</span></td>
            <td class="mono" style="font-size:0.74rem;">${esc(r.transaction_id || '-')}</td>
            <td class="mono" style="font-size:0.74rem;">${esc(String(r.registered_at || '').replace('T', ' ').slice(0, 19))}</td>
            <td>
              <div class="action-strip">
                ${
                  canComp
                    ? `<button type="button" class="btn btn-gold btn-sm" data-reg-comp="${esc(r.id)}">APPROVE COMP</button>`
                    : ''
                }
                <button type="button" class="btn btn-sm" data-reg-status="${esc(r.id)}" data-cur-status="${esc(r.payment_status)}">STATUS</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });

  function openPartnerModal(partner = null) {
    document.getElementById('partner-modal-title').textContent = partner ? `Edit Partner: ${partner.partner_name}` : 'Add New Partner';
    document.getElementById('pm-id').value = partner ? String(partner.id) : '';
    if (partner) document.getElementById('pm-event').value = String(partner.event_id);
    document.getElementById('pm-name').value = partner ? partner.partner_name : '';
    if (partner) document.getElementById('pm-type').value = partner.partner_type;
    document.getElementById('pm-code').value = partner ? partner.referral_code : '';
    document.getElementById('pm-medium').value = partner ? partner.default_utm_medium : 'community_partner';
    document.getElementById('pm-campaign').value = partner ? partner.default_utm_campaign : 'aisec2027';
    document.getElementById('pm-partnership-type').value = partner ? partner.partnership_type : 'Non-financial';
    document.getElementById('pm-commission').value = partner ? String(partner.commission_rate) : '0';
    document.getElementById('pm-target').value = partner ? partner.mandatory_target : 'None';
    document.getElementById('pm-comp-limit').value = partner ? String(partner.complimentary_passes_limit) : '0';
    document.getElementById('pm-status').value = partner ? partner.raw_status : 'active';
    document.getElementById('pm-notes').value = partner ? partner.notes || '' : '';
    openModal('partner-modal');
  }

  document.getElementById('pm-name').addEventListener('input', (e) => {
    if (document.getElementById('pm-id').value) return;
    const slug = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 32);
    document.getElementById('pm-code').value = slug;
  });

  function updateQrPreview(partnerId) {
    const mode = document.getElementById('rm-qr-mode').value;
    const imgUrl = `/api/admin/partners/${partnerId}/qr?format=svg&mode=${encodeURIComponent(mode)}&t=${Date.now()}`;
    document.getElementById('rm-qr-img').src = imgUrl;
    document.getElementById('rm-qr-dl-svg').href = `/api/admin/partners/${partnerId}/qr?format=svg&mode=${encodeURIComponent(mode)}`;
    document.getElementById('rm-qr-dl-png').href = `/api/admin/partners/${partnerId}/qr?format=png&mode=${encodeURIComponent(mode)}`;
  }

  async function openPartnerReport(partnerId) {
    state.activeReportPartnerId = partnerId;
    const data = await apiFetch(`/api/admin/partners/${partnerId}/report`);
    const p = data.partner;

    document.getElementById('rm-title').textContent = `${p.partner_name} — Partner Report`;
    document.getElementById('rm-subtitle').textContent = `${p.partner_type} • ${p.event_name} (${p.event_date}) • Status: ${p.status}`;
    document.getElementById('rm-export-csv').onclick = () => {
      window.location.href = `/api/admin/export/partners/${p.id}.csv`;
    };

    document.getElementById('rm-terms-box').innerHTML = `
      <div class="modal-grid-2" style="font-size:0.84rem;">
        <div><strong>Partnership Model:</strong> ${esc(p.partnership_type)} (${p.commission_rate}% commission)</div>
        <div><strong>Mandatory Target:</strong> ${esc(p.mandatory_target)}</div>
        <div><strong>Complimentary Standard Passes:</strong> <span class="mono">${p.complimentary_passes_approved} / ${p.complimentary_passes_limit}</span> approved (manual review required)</div>
        <div><strong>Delegate PII Access:</strong> Strictly disabled for partners</div>
      </div>
      ${p.notes ? `<div style="font-size:0.8rem; color:var(--muted); margin-top:0.6rem;">${esc(p.notes)}</div>` : ''}
    `;

    renderPartnerLinks(p.links || []);
    updateQrPreview(p.id);

    const channels = (data.channel_breakdown || [])
      .map((c) => `<li><span class="mono">${esc(c.channel)}</span>: ${c.clicks} clicks (${c.unique_visitors} unique)</li>`)
      .join('');

    document.getElementById('rm-metrics-summary').innerHTML = `
      <div class="modal-grid-2" style="font-size:0.85rem; margin-bottom:0.75rem;">
        <div>Clicks: <strong class="mono">${p.clicks}</strong></div>
        <div>Unique Visitors: <strong class="mono">${p.unique_visitors}</strong></div>
        <div>Reg Button Clicks: <strong class="mono">${p.registration_button_clicks}</strong></div>
        <div>Form Starts: <strong class="mono">${p.form_starts}</strong></div>
        <div>Completed Registrations: <strong class="mono">${p.registrations}</strong></div>
        <div>Paid Registrations: <strong class="mono">${p.paid_registrations}</strong></div>
        <div>Complimentary Passes Issued: <strong class="mono">${p.complimentary_registrations}</strong></div>
        <div>Cancelled / Refunded: <strong class="mono">${p.cancelled_refunded}</strong></div>
        <div>Conversion Rate: <strong class="mono">${p.conversion_rate.toFixed(2)}%</strong></div>
        <div>Revenue Generated: <strong class="mono">$${p.revenue.toFixed(2)}</strong></div>
      </div>
      ${channels ? `<div style="font-size:0.82rem;"><strong>Traffic by Channel:</strong><ul style="margin:0.35rem 0 0 1.2rem;">${channels}</ul></div>` : ''}
    `;

    openModal('report-modal');
  }

  function renderPartnerLinks(links) {
    const el = document.getElementById('rm-links-list');
    el.innerHTML = links
      .map(
        (l) => `
      <div style="border-bottom:1px solid rgba(148,163,184,0.12); padding:0.55rem 0; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
        <div style="min-width:240px; flex:1;">
          <div style="font-size:0.82rem; font-weight:600;">${esc(l.label || l.channel)}</div>
          <div class="mono" style="font-size:0.74rem; color:var(--cyan); word-break:break-all;">${esc(l.full_url)}</div>
          <div class="mono" style="font-size:0.72rem; color:var(--muted);">Short: ${esc(l.short_url)}</div>
        </div>
        <div style="display:flex; gap:0.4rem;">
          <button type="button" class="btn btn-sm" data-copy="${esc(l.full_url)}">COPY FULL</button>
          <button type="button" class="btn btn-sm" data-copy="${esc(l.short_url)}">COPY SHORT</button>
        </div>
      </div>
    `
      )
      .join('');
  }

  document.getElementById('rm-qr-mode').addEventListener('change', () => {
    if (state.activeReportPartnerId) updateQrPreview(state.activeReportPartnerId);
  });

  document.getElementById('rm-custom-link-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeReportPartnerId) return;
    const channel = document.getElementById('rm-new-channel').value.trim();
    const utm_content = document.getElementById('rm-new-content').value.trim();
    const res = await apiFetch(`/api/admin/partners/${state.activeReportPartnerId}/links`, {
      method: 'POST',
      body: JSON.stringify({ channel, utm_content })
    });
    renderPartnerLinks(res.links || []);
    document.getElementById('rm-new-channel').value = '';
    document.getElementById('rm-new-content').value = '';
    showToast('Custom channel tracking link generated.');
  });

  // Global delegated click handlers
  document.body.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      const text = copyBtn.getAttribute('data-copy');
      try {
        await navigator.clipboard.writeText(text);
        showToast('Copied link to clipboard.');
      } catch {
        showToast(text);
      }
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      const action = actionBtn.getAttribute('data-action');
      const id = Number(actionBtn.getAttribute('data-id'));
      const partner = (state.overview?.partners || []).find((p) => p.id === id);
      if (action === 'edit' && partner) {
        openPartnerModal(partner);
      } else if (action === 'report') {
        await openPartnerReport(id);
      } else if (action === 'toggle') {
        const cur = actionBtn.getAttribute('data-status');
        const next = cur === 'active' ? 'disabled' : 'active';
        await apiFetch(`/api/admin/partners/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: next })
        });
        await loadDashboard();
        showToast(`Partner ${next === 'active' ? 'enabled' : 'disabled'}.`);
      }
      return;
    }

    const compBtn = e.target.closest('[data-reg-comp]');
    if (compBtn) {
      const regId = compBtn.getAttribute('data-reg-comp');
      const note = window.prompt('Enter verification note confirming partner promotional deliverables were fulfilled:');
      if (!note) return;
      try {
        await apiFetch(`/api/admin/registrations/${encodeURIComponent(regId)}/complimentary`, {
          method: 'POST',
          body: JSON.stringify({ note })
        });
        await loadDashboard();
        showToast('Complimentary Standard Pass manually approved.');
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const statusBtn = e.target.closest('[data-reg-status]');
    if (statusBtn) {
      const regId = statusBtn.getAttribute('data-reg-status');
      const cur = statusBtn.getAttribute('data-cur-status');
      const next = window.prompt(
        `Update payment status for ${regId} (pending, paid, cancelled, refunded, failed):`,
        cur
      );
      if (!next) return;
      const tx = next === 'paid' ? window.prompt('Enter Transaction / Invoice Reference ID (optional):', '') || '' : '';
      try {
        await apiFetch(`/api/admin/registrations/${encodeURIComponent(regId)}/payment-status`, {
          method: 'POST',
          body: JSON.stringify({ payment_status: next.trim().toLowerCase(), transaction_id: tx.trim() })
        });
        await loadDashboard();
        showToast(`Updated ${regId} to ${next}.`);
      } catch (err) {
        showToast(err.message);
      }
    }
  });

  // Topbar & form handlers
  document.getElementById('btn-new-partner').addEventListener('click', () => openPartnerModal(null));
  document.getElementById('btn-new-event').addEventListener('click', () => openModal('event-modal'));
  document.getElementById('btn-apply-filters').addEventListener('click', () => loadDashboard());
  document.getElementById('filter-payment-status').addEventListener('change', () => loadDashboard());

  document.getElementById('btn-chart-daily').addEventListener('click', () => {
    state.chartMode = 'daily';
    document.getElementById('btn-chart-daily').classList.add('btn-primary');
    document.getElementById('btn-chart-weekly').classList.remove('btn-primary');
    renderCharts();
  });

  document.getElementById('btn-chart-weekly').addEventListener('click', () => {
    state.chartMode = 'weekly';
    document.getElementById('btn-chart-weekly').classList.add('btn-primary');
    document.getElementById('btn-chart-daily').classList.remove('btn-primary');
    renderCharts();
  });

  document.getElementById('btn-export-partners-csv').addEventListener('click', () => {
    window.location.href = `/api/admin/export/partners.csv?${currentFilterParams().toString()}`;
  });

  document.getElementById('btn-export-regs-csv').addEventListener('click', () => {
    window.location.href = `/api/admin/export/registrations.csv?${currentFilterParams().toString()}`;
  });

  document.getElementById('partner-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('pm-id').value;
    const body = {
      event_id: Number(document.getElementById('pm-event').value),
      partner_name: document.getElementById('pm-name').value.trim(),
      partner_type: document.getElementById('pm-type').value,
      referral_code: document.getElementById('pm-code').value.trim().toLowerCase(),
      default_utm_medium: document.getElementById('pm-medium').value.trim(),
      default_utm_campaign: document.getElementById('pm-campaign').value.trim(),
      partnership_type: document.getElementById('pm-partnership-type').value.trim(),
      commission_rate: Number(document.getElementById('pm-commission').value || 0),
      mandatory_target: document.getElementById('pm-target').value.trim(),
      complimentary_passes_limit: Number(document.getElementById('pm-comp-limit').value || 0),
      status: document.getElementById('pm-status').value,
      notes: document.getElementById('pm-notes').value.trim()
    };

    try {
      if (id) {
        await apiFetch(`/api/admin/partners/${id}`, { method: 'PUT', body: JSON.stringify(body) });
        showToast('Partner updated.');
      } else {
        await apiFetch('/api/admin/partners', { method: 'POST', body: JSON.stringify(body) });
        showToast('New partner created.');
      }
      closeModal('partner-modal');
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('event-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/events', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('ev-name').value.trim(),
          slug: document.getElementById('ev-slug').value.trim(),
          event_date: document.getElementById('ev-date').value,
          landing_path: document.getElementById('ev-landing').value.trim(),
          default_campaign: document.getElementById('ev-campaign').value.trim()
        })
      });
      closeModal('event-modal');
      await loadDashboard();
      showToast('Event added.');
    } catch (err) {
      showToast(err.message);
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    try {
      await apiFetch('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('login-username').value.trim(),
          password: document.getElementById('login-password').value
        })
      });
      loginView.classList.add('hidden');
      dashboardView.classList.remove('hidden');
      await loadDashboard();
    } catch (err) {
      loginError.textContent =
        err.status === 404
          ? 'Backend API (/api/admin/login) is not connected on this static host yet. Deploy server/ and configure the /api/* rewrite per DEPLOYMENT.md.'
          : err.message || 'Authentication failed.';
      loginError.classList.remove('hidden');
    }
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await apiFetch('/api/admin/logout', { method: 'POST' });
    dashboardView.classList.add('hidden');
    loginView.classList.remove('hidden');
    document.getElementById('login-password').value = '';
  });

  // Boot session check without causing 401 console noise when unauthenticated
  (async function init() {
    try {
      const sess = await apiFetch('/api/admin/session');
      if (sess && sess.authenticated) {
        loginView.classList.add('hidden');
        dashboardView.classList.remove('hidden');
        await loadDashboard();
        return;
      }
    } catch {}
    loginView.classList.remove('hidden');
    dashboardView.classList.add('hidden');
  })();
})();

