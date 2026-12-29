/**
 * AI-SEC GLOBAL SUMMIT 2027 — CORE CLIENT ENGINE & CONVERSION MODULES
 * Modules:
 * 1. Global UTM & Referral Capture
 * 2. Robust Countdown Timer (Timezone-Aware)
 * 3. Dynamic Local Timezone Converter (Intl API)
 * 4. Add to Calendar (Google, Outlook, Apple .ics)
 * 5. Dynamic Staged-Reveal Speaker Grid
 * 6. Confirmed Companies Logo Wall
 * 7. FAQ Accordion Engine (Accessible ARIA)
 * 8. 2-Tier Threat Matrix Lead Magnet Engine
 * 9. Sticky Mobile CTA Bar
 * 10. Lightweight Cookie Consent & Tag Manager
 * 11. Warp Transition & Modal Controls
 * 12. Ambient Cyber Particles Background
 * 13. Metric Counter & Scroll Animations
 */

(function () {
    'use strict';

    // ==========================================================================
    // 01 — GLOBAL UTM & REFERRER CAPTURE (TASK 6.4)
    // ==========================================================================
    function captureTrafficData() {
        try {
            const urlParams = new URLSearchParams(window.location.search);
            const utmKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
            const trafficData = {};

            utmKeys.forEach(key => {
                if (urlParams.has(key)) {
                    trafficData[key] = urlParams.get(key);
                }
            });

            // Store in sessionStorage if new UTMs detected
            if (Object.keys(trafficData).length > 0) {
                sessionStorage.setItem('aisec_utm_params', JSON.stringify(trafficData));
            }

            // Capture referrer if external
            if (document.referrer && !document.referrer.includes(window.location.hostname)) {
                sessionStorage.setItem('aisec_initial_referrer', document.referrer);
            }
        } catch (e) {
            console.warn('Traffic capture error:', e);
        }
    }
    captureTrafficData();

    // ==========================================================================
    // 02 — TRACKING DISPATCHER (TASK 6.4)
    // ==========================================================================
    window.aiSecTrack = function (eventName, eventParams) {
        eventParams = eventParams || {};
        eventParams.page_location = window.location.href;
        eventParams.page_title = document.title;

        // Attach stored UTMs & partner attribution if present
        try {
            const savedUtms = JSON.parse(sessionStorage.getItem('aisec_utm_params') || '{}');
            Object.assign(eventParams, savedUtms);
        } catch (e) { }

        // Enforce strict zero-PII policy before dispatching to GA4/ad pixels
        const piiRegex = /^(email|work_email|name|full_name|phone|phone_number|mobile|linkedin|linkedin_url|password)$/i;
        const safeParams = {};
        Object.keys(eventParams).forEach((key) => {
            if (piiRegex.test(key)) return;
            const val = eventParams[key];
            if (typeof val === 'string' && /@/.test(val) && key !== 'page_location') return;
            if (val !== undefined && val !== null && val !== '') safeParams[key] = val;
        });

        // Google Analytics 4
        if (typeof window.gtag === 'function') {
            window.gtag('event', eventName, safeParams);
        }

        // Meta Pixel (if consent granted and ID configured)
        if (typeof window.fbq === 'function' && window.hasAdConsent) {
            window.fbq('trackCustom', eventName, safeParams);
        }

        // LinkedIn Insight (if consent granted and ID configured)
        if (typeof window.lintrk === 'function' && window.hasAdConsent) {
            window.lintrk('track', { conversion_id: eventName });
        }
    };

    function initSummit() {
        const CFG = window.AI_SEC_CONFIG || {};
        const eventDateTarget = new Date('2027-02-12T13:00:00Z').getTime(); // 08:00 AM ET in UTC

        // ==========================================================================
        // 03 — ROBUST COUNTDOWN TIMER (TASK 6.3)
        // ==========================================================================
        const elDays = document.getElementById('cd-days');
        const elHours = document.getElementById('cd-hours');
        const elMins = document.getElementById('cd-mins');
        const elSecs = document.getElementById('cd-secs');
        const cdLabel = document.querySelector('.countdown-label');

        function updateCountdown() {
            const now = Date.now();
            const distance = eventDateTarget - now;
            const eventEnd = eventDateTarget + (6 * 60 + 5) * 60 * 1000; // 6h 5m duration

            if (distance > 0) {
                const days = Math.floor(distance / (1000 * 60 * 60 * 24));
                const hours = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                const mins = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
                const secs = Math.floor((distance % (1000 * 60)) / 1000);

                if (elDays) elDays.textContent = String(days).padStart(2, '0');
                if (elHours) elHours.textContent = String(hours).padStart(2, '0');
                if (elMins) elMins.textContent = String(mins).padStart(2, '0');
                if (elSecs) elSecs.textContent = String(secs).padStart(2, '0');
            } else if (now <= eventEnd) {
                if (cdLabel) cdLabel.textContent = "SUMMIT IS NOW LIVE // JOIN ONLINE:";
                if (elDays) elDays.textContent = "00";
                if (elHours) elHours.textContent = "00";
                if (elMins) elMins.textContent = "LIVE";
                if (elSecs) elSecs.textContent = "NOW";
            } else {
                if (cdLabel) cdLabel.textContent = "SUMMIT CONCLUDED // ON-DEMAND REPLAY:";
                if (elDays) elDays.textContent = "00";
                if (elHours) elHours.textContent = "00";
                if (elMins) elMins.textContent = "00";
                if (elSecs) elSecs.textContent = "00";
            }
        }
        setInterval(updateCountdown, 1000);
        updateCountdown();

        // ==========================================================================
        // 04 — DYNAMIC GLOBAL TIMEZONE CONVERTER & AGENDA SYNC (TASK 4.4)
        // ==========================================================================
        const localTimeDisplay = document.getElementById('user-local-time');
        const heroTzSelect = document.getElementById('tz-selector');
        const agendaTzSelect = document.getElementById('agenda-tz-selector');
        const agendaTzLabel = document.getElementById('agenda-current-tz-label');
        const factSummitHours = document.getElementById('fact-summit-hours');
        const phase1Hours = document.getElementById('phase-1-hours');
        const phase2Hours = document.getElementById('phase-2-hours');
        const phaseRtHours = document.getElementById('phase-roundtable-hours');
        const breakHours = document.getElementById('agenda-break-hours');

        function formatInTimezone(tzInput) {
            try {
                let targetZone = 'America/New_York';
                let labelText = 'New York (ET)';

                if (!tzInput || tzInput === 'LOCAL') {
                    try {
                        targetZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
                        labelText = targetZone.replace('_', ' ') + ' (Local)';
                    } catch (err) {
                        targetZone = 'America/New_York';
                        labelText = 'New York (ET)';
                    }
                } else if (tzInput === 'America/New_York' || tzInput === 'ET') {
                    targetZone = 'America/New_York';
                    labelText = 'New York (ET)';
                } else if (tzInput === 'America/Los_Angeles' || tzInput === 'PT') {
                    targetZone = 'America/Los_Angeles';
                    labelText = 'San Francisco (PT)';
                } else if (tzInput === 'Europe/London' || tzInput === 'GMT' || tzInput === 'BST') {
                    targetZone = 'Europe/London';
                    labelText = 'London (GMT)';
                } else if (tzInput === 'Europe/Paris' || tzInput === 'CET') {
                    targetZone = 'Europe/Paris';
                    labelText = 'Paris / Berlin (CET)';
                } else if (tzInput === 'Asia/Kolkata' || tzInput === 'IST') {
                    targetZone = 'Asia/Kolkata';
                    labelText = 'India (IST)';
                } else if (tzInput === 'Asia/Singapore' || tzInput === 'SGT') {
                    targetZone = 'Asia/Singapore';
                    labelText = 'Singapore / HK (SGT)';
                } else if (tzInput === 'Australia/Sydney' || tzInput === 'AEDT') {
                    targetZone = 'Australia/Sydney';
                    labelText = 'Sydney (AEDT)';
                } else if (tzInput === 'UTC') {
                    targetZone = 'UTC';
                    labelText = 'UTC / Coordinated';
                } else {
                    targetZone = tzInput;
                    labelText = tzInput;
                }

                // Formatters
                const timeFormatterWithTz = new Intl.DateTimeFormat('en-US', {
                    timeZone: targetZone,
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true,
                    timeZoneName: 'short'
                });

                const timeFormatter = new Intl.DateTimeFormat('en-US', {
                    timeZone: targetZone,
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true
                });

                const dateFormatter = new Intl.DateTimeFormat('en-US', {
                    timeZone: targetZone,
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric'
                });

                // Summit Overall Times (13:00 UTC - 19:05 UTC)
                const startDate = new Date('2027-02-12T13:00:00Z');
                const endDate = new Date('2027-02-12T19:05:00Z');
                const startStr = timeFormatter.format(startDate);
                const endStr = timeFormatterWithTz.format(endDate);
                const dateStr = dateFormatter.format(startDate);

                // 1. Hero local time badge
                if (localTimeDisplay) {
                    localTimeDisplay.innerHTML = `<span class="tz-date">${dateStr}</span> &nbsp;·&nbsp; <strong class="tz-hours" style="color:#00f0ff;">${startStr} – ${endStr}</strong>`;
                }

                // 2. Agenda current timezone indicator
                if (agendaTzLabel) {
                    agendaTzLabel.textContent = labelText;
                }

                // 3. Hero Fact Card (Summit Hours)
                if (factSummitHours) {
                    factSummitHours.textContent = `${startStr} - ${endStr}`;
                }

                // 4. Agenda Phase I (13:00 UTC - 15:45 UTC)
                if (phase1Hours) {
                    const p1End = new Date('2027-02-12T15:45:00Z');
                    phase1Hours.textContent = `${startStr} – ${timeFormatterWithTz.format(p1End)}`;
                }

                // 5. Agenda Phase II (15:45 UTC - 18:25 UTC)
                if (phase2Hours) {
                    const p2Start = new Date('2027-02-12T15:45:00Z');
                    const p2End = new Date('2027-02-12T18:25:00Z');
                    phase2Hours.textContent = `${timeFormatter.format(p2Start)} – ${timeFormatterWithTz.format(p2End)}`;
                }

                // 6. Agenda Roundtable (18:25 UTC - 19:05 UTC)
                if (phaseRtHours) {
                    const rtStart = new Date('2027-02-12T18:25:00Z');
                    phaseRtHours.textContent = `${timeFormatter.format(rtStart)} – ${endStr}`;
                }

                // 7. Networking Break (14:45 UTC - 14:55 UTC)
                if (breakHours) {
                    const bStart = new Date('2027-02-12T14:45:00Z');
                    const bEnd = new Date('2027-02-12T14:55:00Z');
                    breakHours.textContent = `${timeFormatter.format(bStart)} – ${timeFormatterWithTz.format(bEnd)} (10 Mins):`;
                }

                // 8. Individual Session Cards with [data-start] and [data-end]
                document.querySelectorAll('.agenda-card[data-start][data-end]').forEach(card => {
                    const sStart = new Date(card.getAttribute('data-start'));
                    const sEnd = new Date(card.getAttribute('data-end'));
                    const timeSpan = card.querySelector('.agenda-time-val');
                    if (timeSpan && !isNaN(sStart.getTime()) && !isNaN(sEnd.getTime())) {
                        const svgIcon = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
                        timeSpan.innerHTML = `${svgIcon} ${timeFormatter.format(sStart)} – ${timeFormatter.format(sEnd)}`;
                    }
                });

            } catch (e) {
                console.warn('Timezone conversion error:', e);
            }
        }

        function syncTimezoneSelectors(selectedVal) {
            if (heroTzSelect && heroTzSelect.value !== selectedVal) {
                heroTzSelect.value = selectedVal;
            }
            if (agendaTzSelect && agendaTzSelect.value !== selectedVal) {
                agendaTzSelect.value = selectedVal;
            }
            formatInTimezone(selectedVal);
        }

        // Initialize with auto-detected local timezone
        formatInTimezone('LOCAL');

        // Setup dropdown listeners
        [heroTzSelect, agendaTzSelect].forEach(selectEl => {
            if (!selectEl) return;
            try {
                const detected = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
                for (let opt of selectEl.options) {
                    if (opt.value === detected || (detected.includes('Calcutta') && opt.value === 'Asia/Kolkata')) {
                        opt.selected = true;
                        break;
                    }
                }
            } catch (e) { }

            selectEl.addEventListener('change', (e) => {
                syncTimezoneSelectors(e.target.value);
                if (typeof window.aiSecTrack === 'function') {
                    window.aiSecTrack('timezone_changed', { selected_timezone: e.target.value });
                }
            });
        });

        // ==========================================================================
        // 05 — ADD TO CALENDAR CONTROL (TASK 4.4)
        // ==========================================================================
        const calTitle = encodeURIComponent("AI-Sec Global Summit 2027");
        const calDesc = encodeURIComponent("AI-Sec Global Summit 2027 — Premier virtual summit for CISOs and security architects examining adversarial AI exploitation, LLM red teaming, and autonomous SOC defense.\n\nVirtual Summit Portal: https://buildtekevents.com/aisecsummit.html\nAccess Credentials: Sent upon registration verification.");
        const calLoc = encodeURIComponent("Virtual Global Broadcast (https://buildtekevents.com/aisecsummit.html)");

        // 2027-02-12 13:00:00 UTC to 2027-02-12 19:05:00 UTC
        const calStartISO = "20270212T130000Z";
        const calEndISO = "20270212T190500Z";

        const btnGoogleCal = document.querySelectorAll('.cal-link-google');
        btnGoogleCal.forEach(btn => {
            btn.href = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${calTitle}&dates=${calStartISO}/${calEndISO}&details=${calDesc}&location=${calLoc}`;
            btn.target = "_blank";
            btn.rel = "noopener noreferrer";
            btn.addEventListener('click', () => {
                window.aiSecTrack('add_to_calendar_click', { calendar_type: 'google' });
            });
        });

        const btnOutlookCal = document.querySelectorAll('.cal-link-outlook');
        btnOutlookCal.forEach(btn => {
            btn.href = `https://outlook.live.com/calendar/0/deeplink/compose?subject=${calTitle}&startdt=2027-02-12T13:00:00Z&enddt=2027-02-12T19:05:00Z&body=${calDesc}&location=${calLoc}`;
            btn.target = "_blank";
            btn.rel = "noopener noreferrer";
            btn.addEventListener('click', () => {
                window.aiSecTrack('add_to_calendar_click', { calendar_type: 'outlook' });
            });
        });

        const btnIcsCal = document.querySelectorAll('.cal-link-ics');
        btnIcsCal.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                window.aiSecTrack('add_to_calendar_click', { calendar_type: 'ics_download' });

                const icsContent = [
                    'BEGIN:VCALENDAR',
                    'VERSION:2.0',
                    'PRODID:-//BuildTek Events//AI-Sec Global Summit 2027//EN',
                    'CALSCALE:GREGORIAN',
                    'METHOD:PUBLISH',
                    'BEGIN:VEVENT',
                    'UID:aisec2027-' + Date.now() + '@buildtekevents.com',
                    'DTSTAMP:' + calStartISO,
                    'DTSTART:' + calStartISO,
                    'DTEND:' + calEndISO,
                    'SUMMARY:AI-Sec Global Summit 2027',
                    'DESCRIPTION:Premier virtual summit for CISOs and cybersecurity leaders examining adversarial AI, prompt injection defenses, LLM firewalls, and model governance.\\n\\nPortal: https://buildtekevents.com/aisecsummit.html',
                    'LOCATION:Virtual Global Broadcast (https://buildtekevents.com/aisecsummit.html)',
                    'STATUS:CONFIRMED',
                    'END:VEVENT',
                    'END:VCALENDAR'
                ].join('\r\n');

                const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
                const link = document.createElement('a');
                link.href = window.URL.createObjectURL(blob);
                link.setAttribute('download', 'AI-Sec-Global-Summit-2027.ics');
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            });
        });

        // ==========================================================================
        // 06 — STAGED-REVEAL SPEAKER GRID (TASK 1.3)
        // ==========================================================================
        const speakersContainer = document.getElementById('speakers-dynamic-grid');
        const SPEAKER_THEMES = {
            keynote: {
                tagStyle: 'background: rgba(239, 68, 68, 0.15); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4);',
                roleColor: '#00f0ff'
            },
            speaker: {
                tagStyle: 'background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.4);',
                roleColor: '#a78bfa'
            },
            panel: {
                tagStyle: 'background: rgba(0, 240, 255, 0.15); color: #00f0ff; border: 1px solid rgba(0, 240, 255, 0.4);',
                roleColor: '#fbbf24'
            }
        };
        function escapeHtml(str) {
            return String(str || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
        }
        const speakerModal = document.getElementById('speaker-bio-modal');
        function openSpeakerModal(spId) {
            if (!speakerModal || !CFG.speakers) return;
            const sp = CFG.speakers.find(item => item.id === spId);
            if (!sp) return;
            const elPhoto = document.getElementById('speaker-modal-photo');
            const elTag = document.getElementById('speaker-modal-tag');
            const elName = document.getElementById('speaker-modal-name');
            const elRole = document.getElementById('speaker-modal-role');
            const elTopicWrap = document.getElementById('speaker-modal-topic-wrap');
            const elTopicTitle = document.getElementById('speaker-modal-topic-title');
            const elAbstract = document.getElementById('speaker-modal-abstract');
            const elBioWrap = document.getElementById('speaker-modal-bio-wrap');
            const elBio = document.getElementById('speaker-modal-bio');
            const elLi = document.getElementById('speaker-modal-linkedin');
            const elCoLi = document.getElementById('speaker-modal-company-li');
            const elPoster = document.getElementById('speaker-modal-poster');

            if (elPhoto) {
                elPhoto.src = sp.photo || '';
                elPhoto.alt = sp.name || '';
                elPhoto.style.display = sp.photo ? 'block' : 'none';
            }
            if (elTag) elTag.textContent = sp.sessionRole || 'CONFIRMED FACULTY';
            if (elName) elName.textContent = sp.name || '';
            if (elRole) elRole.textContent = `${sp.title || ''}${sp.organization ? ', ' + sp.organization : ''}`;
            if (elTopicTitle) elTopicTitle.textContent = sp.topic || '';
            if (elAbstract) {
                elAbstract.textContent = sp.sessionAbstract || '';
                elAbstract.style.display = sp.sessionAbstract ? 'block' : 'none';
            }
            if (elTopicWrap) elTopicWrap.style.display = (sp.topic || sp.sessionAbstract) ? 'block' : 'none';
            if (elBio && elBioWrap) {
                elBio.textContent = sp.bio || '';
                elBioWrap.style.display = sp.bio ? 'block' : 'none';
            }
            if (elLi) {
                elLi.href = sp.linkedin || '#';
                elLi.style.display = sp.linkedin ? 'inline-flex' : 'none';
            }
            if (elCoLi) {
                elCoLi.href = sp.companyLinkedin || '#';
                elCoLi.textContent = `${sp.organization || 'Company'} LinkedIn`;
                elCoLi.style.display = sp.companyLinkedin ? 'inline-flex' : 'none';
            }
            if (elPoster) {
                elPoster.href = sp.banner || '#';
                elPoster.style.display = sp.banner ? 'inline-flex' : 'none';
            }
            speakerModal.classList.add('active');
            speakerModal.setAttribute('aria-hidden', 'false');
            window.aiSecTrack('speaker_bio_opened', { speaker_name: sp.name });
        }
        if (speakerModal) {
            const closeBtn = document.getElementById('close-speaker-bio-modal');
            const closeModal = () => {
                if (document.activeElement && speakerModal.contains(document.activeElement)) {
                    document.activeElement.blur();
                }
                speakerModal.classList.remove('active');
                speakerModal.setAttribute('aria-hidden', 'true');
            };
            if (closeBtn) closeBtn.addEventListener('click', closeModal);
            speakerModal.addEventListener('click', (e) => {
                if (e.target === speakerModal) closeModal();
            });
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && speakerModal.classList.contains('active')) closeModal();
            });
        }
        if (speakersContainer && CFG.speakers && CFG.speakers.length > 0) {
            speakersContainer.innerHTML = CFG.speakers.map(sp => {
                if (sp.status === 'announced' && sp.name) {
                    const theme = SPEAKER_THEMES[sp.variant] || SPEAKER_THEMES.panel;
                    const safeName = escapeHtml(sp.name);
                    const safeTitle = escapeHtml(sp.title);
                    const safeOrg = escapeHtml(sp.organization);
                    const safeTopic = escapeHtml(sp.topic);
                    const safeRoleTag = escapeHtml(sp.sessionRole || 'CONFIRMED FACULTY');
                    const topicLabel = sp.variant === 'keynote' ? 'Keynote Session' : (sp.variant === 'panel' ? 'Executive Panel' : 'Speaker Session');
                    const hasProfileDetails = Boolean(sp.bio || sp.sessionAbstract || sp.banner);
                    return `
                        <div class="speaker-card speaker-announced">
                            <div class="speaker-avatar">
                                ${sp.photo ? `<img src="${escapeHtml(sp.photo)}" alt="${safeName} - ${safeTitle} ${safeOrg}" width="104" height="104" loading="lazy" decoding="async">` : `<div class="avatar-placeholder">${safeName.charAt(0)}</div>`}
                            </div>
                            <span class="speaker-announced-tag" style="${theme.tagStyle}">${safeRoleTag}</span>
                            <h3>${safeName}</h3>
                            <span class="speaker-role" style="color: ${theme.roleColor}; font-weight: 500;">${safeTitle}, <strong>${safeOrg}</strong></span>
                            <p class="speaker-topic"><strong>${topicLabel}:</strong> ${safeTopic}</p>
                            <div class="speaker-card-actions">
                                ${hasProfileDetails ? `<button type="button" class="speaker-bio-btn" data-speaker-id="${escapeHtml(sp.id)}">Profile &amp; Bio</button>` : ''}
                                ${sp.linkedin ? `
                                    <a href="${escapeHtml(sp.linkedin)}" target="_blank" rel="noopener noreferrer" class="speaker-li-link" aria-label="${safeName} LinkedIn Profile">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/></svg>
                                        <span>LinkedIn</span>
                                    </a>` : ''}
                            </div>
                        </div>
                    `;
                } else {
                    return `
                        <div class="speaker-card speaker-tba">
                            <div class="speaker-avatar avatar-silhouette">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                            </div>
                            <span class="speaker-tba-tag">CONFIRMATION PENDING</span>
                            <h4>${escapeHtml(sp.sessionRole)}</h4>
                            <span class="speaker-role">Speaker announcing soon</span>
                            <p class="speaker-topic"><em>${escapeHtml(sp.topic)}</em></p>
                        </div>
                    `;
                }
            }).join('');
            speakersContainer.addEventListener('click', (e) => {
                const btn = e.target.closest('.speaker-bio-btn');
                if (btn && btn.dataset.speakerId) {
                    openSpeakerModal(btn.dataset.speakerId);
                }
            });
        }

        // ==========================================================================
        // 07 — CONFIRMED ATTENDEE COMPANIES LOGO WALL (TASK 1.1)
        // ==========================================================================
        const logoWallContainer = document.getElementById('confirmed-logos-grid');
        const logoWallSection = document.getElementById('delegates-logo-section');
        if (logoWallContainer && CFG.attendeeCompanies) {
            const confirmedCompanies = CFG.attendeeCompanies.filter(c => c.confirmed === true);

            if (confirmedCompanies.length > 0) {
                logoWallContainer.innerHTML = confirmedCompanies.map(c => `
                    <div class="company-logo-card" title="${c.name}" style="padding: 12px 24px; background: rgba(255,255,255,0.04); border: 1px solid rgba(0,240,255,0.25); border-radius: 8px; display: inline-flex; align-items: center; gap: 10px;">
                        ${c.logoKey ? `<img src="./assets/ai-sec/brands/${c.logoKey}.png" alt="${c.name}" style="height: 22px; width: auto; object-fit: contain; filter: brightness(0) invert(1);" onerror="this.style.display='none'">` : ''}
                        <span class="logo-name" style="font-weight: 600; color: #fff; font-size: 0.95rem;">${c.name}</span>
                    </div>
                `).join('');
                if (logoWallSection) logoWallSection.style.display = 'block';
            } else {
                // If zero companies confirmed with written permission, hide wall or show honest invitation note
                if (logoWallSection) {
                    logoWallSection.innerHTML = `
                        <div class="container text-center py-3">
                            <div class="section-tag" style="justify-content:center;">// TARGET PARTICIPATION</div>
                            <h3 class="section-heading" style="font-size:1.4rem;">Confirmed Attendees Include Teams From</h3>
                            <p class="section-sub" style="max-width:640px; margin:0.5rem auto 1.5rem;">Security delegations from leading cloud, financial, and enterprise infrastructures are currently confirming attendance. Organization names will appear here once written permissions are confirmed.</p>
                            <a href="ai-sec-register.html" class="btn-cyber-cyan">APPLY FOR VETTED DELEGATE SEAT</a>
                        </div>
                    `;
                }
            }
        }

        // ==========================================================================
        // 08 — METRIC CLAIMS HONESTY ADAPTATION (TASK 1.2)
        // ==========================================================================
        const cisoMetricVal = document.getElementById('metric-ciso-val');
        const cisoMetricLbl = document.getElementById('metric-ciso-lbl');
        const cisoMetricDesc = document.getElementById('metric-ciso-desc');

        if (CFG.claims) {
            if (CFG.claims.cisoConfirmedCount) {
                if (cisoMetricVal) cisoMetricVal.textContent = CFG.claims.cisoConfirmedCount;
                if (cisoMetricLbl) cisoMetricLbl.textContent = "CONFIRMED SPEAKERS & FACULTY";
                if (cisoMetricDesc) cisoMetricDesc.textContent = "Confirmed enterprise CISOs, cybersecurity architects, and security advisors.";
            } else {
                if (cisoMetricVal) cisoMetricVal.textContent = (CFG.claims.targetCISOs || 50) + "+";
                if (cisoMetricLbl) cisoMetricLbl.textContent = "TARGET CISO ATTENDANCE";
                if (cisoMetricDesc) cisoMetricDesc.textContent = "Targeted executive quorum across banking, tech, and healthcare.";
            }
        }

        // ==========================================================================
        // 09 — 2-TIER THREAT MATRIX LEAD MAGNET (TASK 4.5)
        // ==========================================================================
        const magnetModal = document.getElementById('threat-matrix-modal');
        const triggerMagnet = document.querySelectorAll('.trigger-threat-matrix-download');
        const closeMagnet = document.getElementById('close-threat-matrix-modal');
        const magnetForm = document.getElementById('threat-matrix-download-form');
        const magnetSuccess = document.getElementById('threat-matrix-success');

        if (triggerMagnet.length > 0 && magnetModal) {
            triggerMagnet.forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.preventDefault();
                    magnetModal.classList.add('active');
                    window.aiSecTrack('report_download_modal_opened');
                });
            });
        }

        if (closeMagnet && magnetModal) {
            closeMagnet.addEventListener('click', () => {
                magnetModal.classList.remove('active');
            });
        }

        if (magnetForm) {
            magnetForm.addEventListener('submit', async (e) => {
                e.preventDefault();

                if (!magnetForm.checkValidity()) {
                    magnetForm.reportValidity();
                    return;
                }

                const submitBtn = magnetForm.querySelector('button[type="submit"]');
                const origText = submitBtn ? submitBtn.textContent : '';
                if (submitBtn) {
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'VERIFYING EMAIL & NUMBER...';
                }

                const isVerified = await window.aiSecVerifyLead.verifyFormInputs(magnetForm);
                if (!isVerified) {
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        submitBtn.textContent = origText;
                    }
                    return;
                }

                const emailInput = magnetForm.querySelector('input[type="email"]');
                const workEmail = emailInput ? emailInput.value.trim() : '';

                window.aiSecTrack('report_download', {
                    report_tier: 'free_summary',
                    email: workEmail
                });

                // Submit verified lead to endpoint
                const endpoint = (CFG.forms && CFG.forms.leadMagnetEndpoint) || 'https://formsubmit.co/sumit@buildtekevents.com';
                const formData = new FormData(magnetForm);
                formData.append('Lead_Magnet', '2027 AI Threat Matrix Executive Summary');
                formData.append('Verification_Status', 'Work Email MX + Phone Verified');

                fetch(endpoint, {
                    method: 'POST',
                    body: formData,
                    headers: { 'Accept': 'application/json' }
                }).catch(() => { });

                if (magnetSuccess) {
                    magnetForm.style.display = 'none';
                    magnetSuccess.style.display = 'block';
                }
            });
        }

        // ==========================================================================
        // 09B — PARTNER FORM VERIFICATION (#partner-portal-form)
        // ==========================================================================
        const partnerForm = document.getElementById('partner-portal-form');
        if (partnerForm) {
            let partnerVerifiedSubmitting = false;
            partnerForm.addEventListener('submit', async (e) => {
                if (partnerVerifiedSubmitting) return;
                e.preventDefault();

                if (!partnerForm.checkValidity()) {
                    partnerForm.reportValidity();
                    return;
                }

                const submitBtn = partnerForm.querySelector('button[type="submit"]');
                const origText = submitBtn ? submitBtn.textContent : '';
                if (submitBtn) {
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'VERIFYING EMAIL & NUMBER...';
                }

                const isVerified = await window.aiSecVerifyLead.verifyFormInputs(partnerForm);
                if (!isVerified) {
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        submitBtn.textContent = origText;
                    }
                    return;
                }

                partnerVerifiedSubmitting = true;
                partnerForm.submit();
            });
        }

        // ==========================================================================
        // 10 — STICKY MOBILE CTA BAR (TASK 4.7) — ZERO SCROLL LAYOUT THRASHING
        // ==========================================================================
        const mobileStickyBar = document.getElementById('mobile-sticky-cta');
        const heroSection = document.querySelector('.event-hero');
        const footerSection = document.querySelector('.event-footer');

        if (mobileStickyBar && heroSection) {
            let heroPast = false;
            let footerVisible = false;
            const updateStickyVisibility = () => {
                if (heroPast && !footerVisible) {
                    mobileStickyBar.classList.add('visible');
                } else {
                    mobileStickyBar.classList.remove('visible');
                }
            };
            if ('IntersectionObserver' in window) {
                new IntersectionObserver((entries) => {
                    heroPast = !entries[0].isIntersecting && entries[0].boundingClientRect.top < 0;
                    updateStickyVisibility();
                }, { threshold: 0 }).observe(heroSection);
                if (footerSection) {
                    new IntersectionObserver((entries) => {
                        footerVisible = entries[0].isIntersecting;
                        updateStickyVisibility();
                    }, { threshold: 0 }).observe(footerSection);
                }
            } else {
                let stickyTick = false;
                window.addEventListener('scroll', () => {
                    if (stickyTick) return;
                    stickyTick = true;
                    requestAnimationFrame(() => {
                        stickyTick = false;
                        const heroBottom = heroSection.getBoundingClientRect().bottom;
                        const footerTop = footerSection ? footerSection.getBoundingClientRect().top : Infinity;
                        heroPast = heroBottom < 0;
                        footerVisible = footerTop <= window.innerHeight;
                        updateStickyVisibility();
                    });
                }, { passive: true });
            }
        }

        // ==========================================================================
        // 11 — LIGHTWEIGHT COOKIE / TRACKING CONSENT BANNER (TASK 5)
        // ==========================================================================
        const consentBanner = document.getElementById('cookie-consent-banner');
        const btnAcceptConsent = document.getElementById('btn-consent-accept');
        const btnDeclineConsent = document.getElementById('btn-consent-decline');
        const consentKey = (CFG.tracking && CFG.tracking.cookieConsentCookieName) || 'aisec_cookie_consent_v1';

        function checkConsent() {
            try {
                const consent = localStorage.getItem(consentKey);
                if (!consent) {
                    if (consentBanner) consentBanner.style.display = 'flex';
                } else if (consent === 'granted') {
                    activatePixels();
                }
            } catch (e) { }
        }

        function activatePixels() {
            window.hasAdConsent = true;
            // Activate Meta Pixel if ID provided
            if (CFG.tracking && CFG.tracking.metaPixelId && !window.metaPixelActive) {
                window.metaPixelActive = true;
                /* Meta Pixel Snippet */
                !function (f, b, e, v, n, t, s) {
                    if (f.fbq) return; n = f.fbq = function () {
                        n.callMethod ?
                            n.callMethod.apply(n, arguments) : n.queue.push(arguments)
                    }; if (!f._fbq) f._fbq = n;
                    n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0;
                    t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s)
                }(window,
                    document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
                window.fbq('init', CFG.tracking.metaPixelId);
                window.fbq('track', 'PageView');
            }
            // Activate LinkedIn Insight if ID provided
            if (CFG.tracking && CFG.tracking.linkedInPartnerId && !window.liPixelActive) {
                window.liPixelActive = true;
                window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
                window._linkedin_data_partner_ids.push(CFG.tracking.linkedInPartnerId);
                (function (l) {
                    if (!l) {
                        window.lintrk = function (a, b) { window.lintrk.q.push([a, b]) };
                        window.lintrk.q = []
                    }
                    var s = document.getElementsByTagName("script")[0];
                    var b = document.createElement("script");
                    b.type = "text/javascript"; b.async = true;
                    b.src = "https://snap.licdn.com/li.lms-analytics/insight.min.js";
                    s.parentNode.insertBefore(b, s);
                })(window.lintrk);
            }
        }

        if (btnAcceptConsent) {
            btnAcceptConsent.addEventListener('click', () => {
                try { localStorage.setItem(consentKey, 'granted'); } catch (e) { }
                if (consentBanner) consentBanner.style.display = 'none';
                activatePixels();
                if (window.aiSecReferral && window.aiSecReferral.applyConsentChange) {
                    window.aiSecReferral.applyConsentChange('granted');
                }
                window.aiSecTrack('cookie_consent_granted');
            });
        }

        if (btnDeclineConsent) {
            btnDeclineConsent.addEventListener('click', () => {
                try { localStorage.setItem(consentKey, 'declined'); } catch (e) { }
                if (consentBanner) consentBanner.style.display = 'none';
                window.hasAdConsent = false;
                if (window.aiSecReferral && window.aiSecReferral.applyConsentChange) {
                    window.aiSecReferral.applyConsentChange('declined');
                }
                window.aiSecTrack('cookie_consent_declined');
            });
        }

        checkConsent();

        // ==========================================================================
        // 12 — SCROLL DEPTH TRACKING (TASK 6.4)
        // ==========================================================================
        let tracked50 = false;
        let tracked90 = false;
        let depthTicking = false;

        function onDepthScroll() {
            if (tracked50 && tracked90) {
                window.removeEventListener('scroll', onDepthScroll);
                return;
            }
            if (depthTicking) return;
            depthTicking = true;
            requestAnimationFrame(() => {
                depthTicking = false;
                const scrollTotal = document.documentElement.scrollHeight - window.innerHeight;
                if (scrollTotal <= 0) return;
                const scrollPct = (window.scrollY / scrollTotal) * 100;

                if (scrollPct >= 50 && !tracked50) {
                    tracked50 = true;
                    window.aiSecTrack('scroll_depth_50');
                }
                if (scrollPct >= 90 && !tracked90) {
                    tracked90 = true;
                    window.aiSecTrack('scroll_depth_90');
                    window.removeEventListener('scroll', onDepthScroll);
                }
            });
        }
        window.addEventListener('scroll', onDepthScroll, { passive: true });

        // ==========================================================================
        // 13 — OUTBOUND & CTA CLICKS TRACKING (TASK 6.4)
        // ==========================================================================
        document.querySelectorAll('a[href*="wa.me"]').forEach(link => {
            link.addEventListener('click', () => {
                window.aiSecTrack('whatsapp_click');
            });
        });

        document.querySelectorAll('a[href*="mailto:"]').forEach(link => {
            if (link.href.includes('Speaker')) {
                link.addEventListener('click', () => {
                    window.aiSecTrack('speaker_apply_click');
                });
            }
        });

        document.querySelectorAll('a[href*="ai-sec-register.html"]').forEach(link => {
            link.addEventListener('click', () => {
                let passParam = 'general';
                if (link.href.includes('pass=standard')) passParam = 'standard';
                else if (link.href.includes('pass=executive')) passParam = 'executive';
                else if (link.href.includes('pass=provider')) passParam = 'provider';
                if (window.aiSecReferral && window.aiSecReferral.trackRegistrationClick) {
                    window.aiSecReferral.trackRegistrationClick({ pass_type: passParam });
                } else {
                    window.aiSecTrack('registration_click', { pass_type: passParam });
                }
            });
        });

        // ==========================================================================
        // 14 — FAQ ACCORDION ENGINE (ACCESSIBLE ARIA)
        // ==========================================================================
        const faqItems = document.querySelectorAll('.faq-item');
        faqItems.forEach(item => {
            const question = item.querySelector('.faq-question');
            const answer = item.querySelector('.faq-answer');

            if (question && answer) {
                question.setAttribute('aria-expanded', 'false');
                answer.setAttribute('role', 'region');

                question.addEventListener('click', () => {
                    const isActive = item.classList.contains('active');

                    // Close other items
                    faqItems.forEach(i => {
                        i.classList.remove('active');
                        const q = i.querySelector('.faq-question');
                        const a = i.querySelector('.faq-answer');
                        if (q) q.setAttribute('aria-expanded', 'false');
                        if (a) a.style.maxHeight = null;
                    });

                    if (!isActive) {
                        item.classList.add('active');
                        question.setAttribute('aria-expanded', 'true');
                        answer.style.maxHeight = answer.scrollHeight + 'px';
                    }
                });
            }
        });

        // ==========================================================================
        // 15 — NUMBER COUNT-UP ANIMATION
        // ==========================================================================
        const countElements = document.querySelectorAll('.d-val, .fact-num');
        const countObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    const target = entry.target;
                    // Skip time elements or non-numeric cards
                    if (target.id === 'fact-summit-hours' || target.innerText.includes(':') || target.innerText.includes('AM') || target.innerText.includes('PM') || target.innerText.includes('FEB')) {
                        observer.unobserve(target);
                        return;
                    }
                    const finalValueText = target.innerText;
                    const isPlus = finalValueText.includes('+');
                    const finalValue = parseInt(finalValueText.replace(/[^0-9]/g, ''), 10);

                    if (!isNaN(finalValue)) {
                        let startValue = 0;
                        const duration = 1600;
                        const startTime = performance.now();

                        function updateCounter(currentTime) {
                            const elapsed = currentTime - startTime;
                            const progress = Math.min(elapsed / duration, 1);
                            const easeProgress = progress * (2 - progress);
                            const currentVal = Math.floor(easeProgress * finalValue);
                            target.innerText = currentVal + (isPlus ? '+' : '');

                            if (progress < 1) {
                                requestAnimationFrame(updateCounter);
                            } else {
                                target.innerText = finalValueText;
                            }
                        }
                        requestAnimationFrame(updateCounter);
                    }
                    observer.unobserve(target);
                }
            });
        }, { threshold: 0.5 });
        countElements.forEach(el => countObserver.observe(el));

        // ==========================================================================
        // 16 — SMOOTH ANCHOR NAVIGATION
        // ==========================================================================
        document.querySelectorAll('a[href^="#"]').forEach(anchor => {
            anchor.addEventListener('click', function (e) {
                const href = this.getAttribute('href');
                if (!href || href === '#') return;
                const target = document.querySelector(href);
                if (target) {
                    e.preventDefault();
                    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            });
        });

        // ==========================================================================
        // 17 — CANVAS PARTICLES AMBIENT BACKGROUND
        // ==========================================================================
        const canvas = document.getElementById('cyber-bg-canvas');
        if (canvas && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            const ctx = canvas.getContext('2d');
            const isMobilePerf = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || (window.innerWidth <= 960);
            let width, height, lastWidth = 0;

            function resize(force) {
                const nw = window.innerWidth;
                if (!force && isMobilePerf && nw === lastWidth) return;
                lastWidth = nw;
                width = canvas.width = nw;
                height = canvas.height = window.innerHeight;
            }
            window.addEventListener('resize', () => resize(false));
            resize(true);

            class Particle {
                constructor() { this.reset(); }
                reset() {
                    this.x = Math.random() * width;
                    this.y = Math.random() * height;
                    this.vx = (Math.random() - 0.5) * 0.25;
                    this.vy = (Math.random() - 0.5) * 0.25;
                    this.size = Math.random() * 1.4 + 0.6;
                    this.alpha = Math.random() * 0.35 + 0.1;
                    this.color = Math.random() > 0.4 ? '#00f0ff' : '#ff3333';
                }
                update() {
                    this.x += this.vx;
                    this.y += this.vy;
                    if (this.x < 0 || this.x > width || this.y < 0 || this.y > height) this.reset();
                }
                draw() {
                    ctx.globalAlpha = this.alpha;
                    ctx.fillStyle = this.color;
                    ctx.beginPath();
                    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            const particleCount = isMobilePerf ? 20 : 70;
            const particleList = Array.from({ length: particleCount }, () => new Particle());
            let animId = null;
            let lastFrameTime = 0;

            function render(now) {
                if (document.hidden) { animId = null; return; }
                animId = requestAnimationFrame(render);
                if (isMobilePerf && now && (now - lastFrameTime < 40)) return;
                lastFrameTime = now || 0;
                ctx.clearRect(0, 0, width, height);
                for (let i = 0; i < particleList.length; i++) {
                    particleList[i].update();
                    particleList[i].draw();
                }
                ctx.globalAlpha = 1;
            }
            animId = requestAnimationFrame(render);

            document.addEventListener('visibilitychange', () => {
                if (document.hidden && animId) {
                    cancelAnimationFrame(animId);
                    animId = null;
                } else if (!animId) {
                    lastFrameTime = 0;
                    animId = requestAnimationFrame(render);
                }
            });
        }
    }

    // ==========================================================================
    // LEAD VERIFICATION ENGINE (VERIFIED WORK EMAIL + MX + PHONE NUMBER)
    // ==========================================================================
    window.aiSecVerifyLead = (function () {
        const BLOCKED_DOMAINS = new Set([
            'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'yahoo.co.uk',
            'ymail.com', 'rocketmail.com', 'hotmail.com', 'outlook.com', 'live.com',
            'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me',
            'protonmail.com', 'pm.me', 'tutanota.com', 'zoho.com', 'yandex.com',
            'yandex.ru', 'rediffmail.com', 'mail.com', 'gmx.com', 'gmx.net',
            'mailinator.com', 'guerrillamail.com', 'tempmail.com', 'temp-mail.org',
            '10minutemail.com', 'yopmail.com', 'sharklasers.com', 'throwawaymail.com',
            'trashmail.com', 'getnada.com', 'dispostable.com', 'fakeinbox.com',
            'maildrop.cc', 'example.com', 'test.com'
        ]);

        function showError(input, message) {
            if (!input) return;
            clearError(input);
            input.dataset.origBorder = input.style.borderColor || '';
            input.style.borderColor = '#ef4444';
            const err = document.createElement('div');
            err.className = 'aisec-field-error';
            err.setAttribute('role', 'alert');
            err.style.cssText = 'color:#f87171;font-size:0.78rem;margin-top:0.35rem;font-family:var(--font-mono,monospace);line-height:1.35;';
            err.textContent = '⚠ ' + message;
            input.parentNode.appendChild(err);
            input.addEventListener('input', () => clearError(input), { once: true });
        }

        function clearError(input) {
            if (!input || !input.parentNode) return;
            if (input.dataset.origBorder !== undefined) {
                input.style.borderColor = input.dataset.origBorder;
            }
            const existing = input.parentNode.querySelector('.aisec-field-error');
            if (existing) existing.remove();
        }

        function validateEmailFormat(email) {
            const val = (email || '').trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) {
                return { valid: false, reason: 'Please enter a valid email address.' };
            }
            const domain = val.split('@')[1];
            if (BLOCKED_DOMAINS.has(domain)) {
                return { valid: false, reason: 'Please use a verified corporate/work email (personal or temporary emails like Gmail/Yahoo/Mailinator are not accepted).' };
            }
            return { valid: true, domain };
        }

        async function verifyEmailMX(domain) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 2500);
            try {
                const resp = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=MX`, {
                    headers: { 'Accept': 'application/dns-json' },
                    signal: controller.signal
                });
                clearTimeout(timer);
                if (!resp.ok) return { valid: true, skipped: true };
                const data = await resp.json();
                if (data.Status !== 0 || !Array.isArray(data.Answer) || data.Answer.length === 0) {
                    return { valid: false, reason: `Domain "${domain}" has no active mail server (MX record). Please enter a real corporate email.` };
                }
                return { valid: true };
            } catch (_) {
                clearTimeout(timer);
                return { valid: true, skipped: true };
            }
        }

        function validatePhone(raw) {
            const val = (raw || '').trim();
            if (!val) return { valid: false, reason: 'Phone / WhatsApp number is required.' };
            if (/[a-zA-Z]/.test(val)) {
                return { valid: false, reason: 'Phone number must contain digits only (with optional + country code).' };
            }
            const cleaned = val.replace(/[\s\-().]/g, '');
            const hasPlus = cleaned.startsWith('+');
            const digits = hasPlus ? cleaned.slice(1) : cleaned;

            if (!/^\d{8,15}$/.test(digits)) {
                return { valid: false, reason: 'Enter a valid phone number with country code (8–15 digits, e.g. +91 98765 43210).' };
            }
            // Reject repeated single digit (e.g. 0000000000, 9999999999)
            if (/^(\d)\1+$/.test(digits)) {
                return { valid: false, reason: 'Please enter a real, reachable phone number.' };
            }
            // Reject repeated 2-digit patterns (e.g. 1212121212)
            if (/^(\d{2})\1{3,}$/.test(digits)) {
                return { valid: false, reason: 'Please enter a real, reachable phone number.' };
            }
            // Reject sequential fake runs
            const seq = '01234567890123456789';
            const revSeq = '98765432109876543210';
            if (seq.includes(digits.slice(0, 8)) || revSeq.includes(digits.slice(0, 8))) {
                return { valid: false, reason: 'Sequential numbers like 1234567890 are not allowed. Enter a valid phone number.' };
            }
            // India (+91 or 10-digit local starting 0-5)
            if ((digits.startsWith('91') && digits.length === 12 && !/^[6-9]/.test(digits.slice(2))) ||
                (!hasPlus && digits.length === 10 && /^[0-5]/.test(digits))) {
                return { valid: false, reason: 'Please enter a valid mobile number (or include your international + country code).' };
            }
            // US/CA (+1) 555-01xx fake range
            if (digits.startsWith('1') && digits.length === 11 && /^1\d{3}55501/.test(digits)) {
                return { valid: false, reason: 'Please enter a real phone number.' };
            }
            return { valid: true };
        }

        async function verifyFormInputs(form) {
            const emailInput = form.querySelector('input[type="email"]');
            const phoneInput = form.querySelector('input[type="tel"]');

            if (emailInput) {
                clearError(emailInput);
                const fmt = validateEmailFormat(emailInput.value);
                if (!fmt.valid) {
                    showError(emailInput, fmt.reason);
                    emailInput.focus();
                    return false;
                }
                const mx = await verifyEmailMX(fmt.domain);
                if (!mx.valid) {
                    showError(emailInput, mx.reason);
                    emailInput.focus();
                    return false;
                }
            }

            if (phoneInput) {
                clearError(phoneInput);
                const ph = validatePhone(phoneInput.value);
                if (!ph.valid) {
                    showError(phoneInput, ph.reason);
                    phoneInput.focus();
                    return false;
                }
            }

            return true;
        }

        return { validateEmailFormat, verifyEmailMX, validatePhone, showError, clearError, verifyFormInputs };
    })();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSummit);
    } else {
        initSummit();
    }
})();
