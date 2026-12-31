/**
 * AI-SEC GLOBAL SUMMIT 2027 — CENTRAL CONFIGURATION ENGINE
 * 
 * Non-developer editable configuration block for all event parameters,
 * dates, speaker data, attendance claims, partner tiers, and tracking.
 * Edit this file to update event details across the site.
 */

window.AI_SEC_CONFIG = {
    // --------------------------------------------------------------------------
    // 1. EVENT CORE METADATA
    // --------------------------------------------------------------------------
    event: {
        name: "AI-Sec Global Summit 2027",
        edition: "Inaugural Global Virtual Assembly",
        dateISO: "2027-02-12",
        startDateTimeISO: "2027-02-12T08:00:00-05:00",
        endDateTimeISO: "2027-02-12T14:05:00-05:00",
        dateDisplay: "12 February 2027",
        timeDisplayET: "08:00 AM – 02:05 PM ET",
        durationHours: 6,
        format: "100% Virtual / Global Live Stream & Replay",
        locationUrl: "https://buildtekevents.com/aisecsummit.html",
        organizerName: "Build Tek Events",
        organizerUrl: "https://buildtekevents.com/",
        contactEmail: "delegates@buildtekevents.com",
        partnersEmail: "partners@buildtekevents.com", // [TO BE CONFIRMED: Dedicated partners email or info@buildtekevents.com]
        whatsappNumber: "+91 9226348550",
        whatsappLink: "https://wa.me/919226348550?text=Hi%20BuildTek!%20I'm%20inquiring%20about%20the%20AI-Sec%20Global%20Summit%202027.",
        linkedinUrl: "https://www.linkedin.com/company/build-tek-events/"
    },

    // --------------------------------------------------------------------------
    // 2. CREDIBILITY & ATTENDANCE CLAIMS (TASK 1.2)
    // --------------------------------------------------------------------------
    claims: {
        targetCapacity: 200, // True capacity cap
        targetCISOs: 50,     // Target CISO attendance
        
        // Confirmed speakers & participating faculty
        cisoConfirmedCount: "7 Confirmed Faculty",
        seatsRegistered: null,
        
        // Set to true only when Fortune 500 company permissions are signed
        showFortune500Claim: true,
        
        // CPE accreditation status (Task 2.3)
        // Set to true once official accreditation body confirms 6 CPE credits
        cpeApproved: false,
        
        // Proof & testimonials visibility (Task 1.4)
        showProof: true
    },

    // --------------------------------------------------------------------------
    // 3. PRICING & EARLY-BIRD CONFIG (TASK 4.6)
    // --------------------------------------------------------------------------
    pricing: {
        currency: "USD",
        passes: {
            standard: {
                id: "standard",
                name: "Standard Virtual Pass",
                tagline: "For security analysts, architects, engineers & researchers",
                regularPrice: 199,
                earlyBirdPrice: 149, // Active only when earlyBird.active = true
                popular: false,
                recommendedFor: "Practitioners & Technical Leads"
            },
            executive: {
                id: "executive",
                name: "Executive Delegate Pass",
                tagline: "For enterprise CISOs, CIOs, CTOs, VPs & Security Heads",
                regularPrice: 399,
                earlyBirdPrice: 299,
                popular: true,
                recommendedFor: "CISOs & Security Executives"
            },
            provider: {
                id: "provider",
                name: "Solution Provider Pass",
                tagline: "For cybersecurity vendors, technology providers & consultants",
                regularPrice: 999,
                earlyBirdPrice: 799,
                popular: false,
                recommendedFor: "Vendors & Solution Providers"
            }
        },
        earlyBird: {
            active: false, // Set to true to activate early-bird pricing
            endDateISO: "2026-12-31T23:59:59-05:00", // [TO BE CONFIRMED: Early bird deadline]
            label: "Early-Bird Registration Window"
        }
    },

    // --------------------------------------------------------------------------
    // 4. CONFIRMED ATTENDEE COMPANIES LOGO WALL (TASK 1.1)
    // --------------------------------------------------------------------------
    // IMPORTANT: Per legal guidelines, ensure written permission (email is enough)
    // before setting confirmed: true for any third-party logo.
    // Flip confirmed: true once permission is secured.
    attendeeCompanies: [
        { name: "Microsoft", logoKey: "microsoft", confirmed: true },
        { name: "Amazon AWS", logoKey: "amazon-aws", confirmed: true },
        { name: "Google Cloud", logoKey: "google-cloud", confirmed: false },
        { name: "CrowdStrike", logoKey: "crowdstrike", confirmed: false },
        { name: "Palo Alto Networks", logoKey: "palo-alto-networks", confirmed: false },
        { name: "Cisco", logoKey: "cisco", confirmed: false },
        { name: "Fortinet", logoKey: "fortinet", confirmed: false },
        { name: "Cloudflare", logoKey: "cloudflare", confirmed: false },
        { name: "SentinelOne", logoKey: "sentinelone", confirmed: false },
        { name: "Snowflake", logoKey: "snowflake", confirmed: false },
        { name: "Datadog", logoKey: "datadog", confirmed: false },
        { name: "IBM", logoKey: "ibm", confirmed: false },
        { name: "JPMorgan Chase", logoKey: "jpmorgan-chase", confirmed: false },
        { name: "Goldman Sachs", logoKey: "goldman-sachs", confirmed: false },
        { name: "Deloitte", logoKey: "deloitte", confirmed: false },
        { name: "Okta", logoKey: "okta", confirmed: false }
    ],

    // --------------------------------------------------------------------------
    // 5. STAGED-REVEAL SPEAKERS GRID (TASK 1.3)
    // --------------------------------------------------------------------------
    // status: "announced" | "tba"
    // When "announced": supply name, title, organization, photo, linkedin, topic
    // When "tba": displays honest session role and silhouette
    speakers: [
        {
            id: "sp-1",
            status: "announced",
            variant: "keynote",
            sessionRole: "FEATURED KEYNOTE SPEAKER",
            topic: "Securing the Agentic Enterprise: Identity, Data, and Runtime Controls for AI Agents",
            name: "Siva Sundaramoorthy",
            title: "Field CISO / Security Cloud Solutions Architect",
            organization: "Microsoft",
            photo: "./assets/ai-sec/siva_sundaramoorthy.jpg",
            banner: "./assets/ai-sec/siva_sundaramoorthy_poster.jpg",
            linkedin: "https://www.linkedin.com/in/siva-sundaramoorthy/",
            sessionAbstract: "Opening executive keynote examining autonomous AI agents in production, model context boundaries, automated identity delegation, and architectural runtime enforcement across multi-cloud ecosystems."
        },
        {
            id: "sp-2",
            status: "announced",
            variant: "keynote",
            sessionRole: "KEYNOTE SPEAKER",
            topic: "Securing Enterprise AI Agents and MCP: From Tool Access to Audit Evidence",
            name: "Amber Hart",
            title: "AVP, GenAI Cybersecurity Architect",
            organization: "Regions Bank",
            photo: "./assets/ai-sec/amber_hart.jpg",
            banner: "./assets/ai-sec/amber_hart_poster.jpg",
            linkedin: "https://www.linkedin.com/in/amber-s-hart/",
            bio: "Amber Hart is AVP, GenAI Cybersecurity Architect at Regions Bank, where she leads security architecture for enterprise generative AI. She works across business and technology teams to translate AI risk into architecture decisions and guide the secure adoption of generative AI and agentic systems. Her career spans security architecture, engineering, consulting, and IT audit across financial services, energy and utilities, higher education, healthcare, and technology. She has led multicloud security initiatives, developed application security and DevSecOps practices for blockchain products, and assessed organizational readiness for post-quantum cryptography and helped shape the transition strategy. Her experience designing, implementing, and assessing security controls informs how she approaches emerging technologies. Amber holds an MBA, a graduate certificate in AI Business Innovation, and a master’s degree in Information Systems Audit and Control, all from Georgia State University. She is a Certified Information Systems Auditor (CISA).",
            sessionAbstract: "When an enterprise AI agent tries to take action, whose authority does it use, and how can the security team verify what happened? This keynote follows a fictional security assistant as it retrieves an internal policy and attempts to create a ticket through a tool connected via the Model Context Protocol (MCP). Using one allowed request and one denied request, Amber will show how MCP server governance, agent authorization, and audit logging work together, and what evidence teams can use to verify that their controls worked."
        },
        {
            id: "sp-3",
            status: "announced",
            variant: "speaker",
            sessionRole: "FEATURED SPEAKER",
            topic: "AI-Driven Social Engineering: The Next Generation of Impersonation and Phishing Attacks",
            name: "Joey Rachid",
            title: "Chief Security Advisor",
            organization: "Doppel",
            photo: "./assets/ai-sec/joey_rachid.jpg",
            banner: "./assets/ai-sec/joey_rachid_poster.jpg",
            linkedin: "https://www.linkedin.com/in/joeyrachid/",
            companyLinkedin: "https://www.linkedin.com/company/78473786/",
            bio: "A four-time CISO, Joey brings more than 20 years of cybersecurity and risk leadership across global enterprises, high-growth companies, and critical infrastructure. He most recently served as Global Chief Information Security Officer and Chief Security Officer at Xerox, where he led a global security organization of more than 100 people.",
            sessionAbstract: "Examining how threat actors combine generative AI, deepfake impersonation, and automated phishing infrastructure to defeat traditional human and technical defenses across enterprise communication channels."
        },
        {
            id: "sp-4",
            status: "announced",
            variant: "panel",
            sessionRole: "PANEL 1 SPEAKER",
            topic: "Fraud at Machine Speed: Threat Intelligence from the Frontlines of Financial Crime & Digital Commerce",
            name: "James Daniel Ferguson",
            title: "Executive Security Engagement Leader",
            organization: "AWS (Amazon Web Services)",
            photo: "./assets/ai-sec/james_daniel_ferguson.jpg",
            banner: "./assets/ai-sec/james_daniel_ferguson_poster.jpg",
            linkedin: "https://www.linkedin.com/in/james-daniel-ferguson/",
            sessionAbstract: "Cross-industry Panel 1 examining machine-speed fraud syndicates, automated synthetic identity abuse, and real-time threat intelligence across cloud-scale financial and digital commerce ecosystems."
        },
        {
            id: "sp-5",
            status: "announced",
            variant: "panel",
            sessionRole: "PANEL 1 SPEAKER",
            topic: "Panel 1 — Fraud at Machine Speed: Threat Intelligence",
            name: "Rahul Anand",
            title: "Head of Information Security",
            organization: "Trilegal",
            photo: "./assets/ai-sec/rahul_anand.jpg",
            banner: "./assets/ai-sec/rahul_anand_poster.jpg",
            linkedin: "https://www.linkedin.com/in/rahul-anand-cism-caiso-caigo-819764b/",
            bio: "Enterprise security executive and CISO with 18+ years of experience shaping digital trust, cyber risk appetite, and operational resilience across global financial, legal, technology, and professional services institutions. Trusted advisor to Boards, Executive Committees, Managing Partners, and senior leadership on safeguarding revenue, regulatory posture, client confidentiality, and brand equity against systemic cyber threats. Pioneer in Artificial Intelligence and Generative AI security governance, designing practical risk frameworks that enable responsible adoption of emerging technologies in highly confidential environments. Proven record of owning P&L and multi-million-dollar budgets, scaling international delivery hubs, and integrating cyber, operational, and physical resilience into business strategy.",
            sessionAbstract: "Executive Panel #1 addressing automated synthetic identity fraud, AI-driven threat intelligence, regulatory posture, and enterprise risk resilience against machine-speed adversaries."
        },
        {
            id: "sp-6",
            status: "announced",
            variant: "panel",
            sessionRole: "PANEL 2 SPEAKER",
            topic: "Panel 2 — Governing AI Risk Without Slowing Innovation: Compliance, Board Reporting & Regulatory Frameworks",
            name: "Richard Nana Adu",
            title: "Head, IT Systems & Cyber Security Audit",
            organization: "Consolidated Bank Ghana",
            photo: "./assets/ai-sec/richard_nana_adu.jpg",
            banner: "./assets/ai-sec/richard_nana_adu_poster.jpg",
            linkedin: "https://www.linkedin.com/in/richard-nana-adu-1950bb6a/",
            sessionAbstract: "Executive Panel #2 examining practical AI risk governance, audit and compliance readiness across regulatory frameworks (EU AI Act, NIST AI RMF, SEC mandates), board-level reporting, and balancing enterprise innovation with shadow AI controls."
        },
        {
            id: "sp-7",
            status: "announced",
            variant: "panel",
            sessionRole: "PANEL 2 SPEAKER",
            topic: "Panel 2 — Governing AI Risk Without Slowing Innovation: Compliance, Board Reporting & Regulatory Frameworks",
            name: "Luis M. Cifuentes",
            title: "Chief Compliance Officer (CAMS, CCRP)",
            organization: "Banco Bradesco S.A.",
            photo: "./assets/ai-sec/luis_m_cifuentes.jpg",
            banner: "./assets/ai-sec/luis_m_cifuentes_poster.jpg",
            linkedin: "https://www.linkedin.com/in/luis-m-cifuentes-larrain-cams-ccrp-19679013/",
            bio: "Multilingual and multicultural executive with broad experience in the global financial industry across the Americas, the Caribbean, and Europe, currently serving as Chief Compliance Officer at Banco Bradesco S.A. Completed the Risk Management for Corporate Leaders program at Harvard Business School and holds Certified Compliance and Regulatory Professional (CCRP) from Pace University Lubin School of Business and Certified Anti-Money Laundering Specialist (CAMS) credentials. Previously served as Chief Compliance Officer at Bladex New York Agency, VP Head of AML Transaction Surveillance Unit at Sumitomo Mitsui Banking Corporation (SMBC), and First VP Compliance Officer at Banco de Chile, bringing deep expertise in enterprise risk governance, compliance and IT controls, and regulatory engagement.",
            sessionAbstract: "Executive Panel #2 examining enterprise AI risk governance, banking compliance, IT and model controls, board-level regulatory reporting (EU AI Act, NIST AI RMF, SEC mandates), and scaling compliant AI innovation."
        }
    ],

    // --------------------------------------------------------------------------
    // 6. AGENDA STRATEGIC PARTNER SLOTS (TASK 1.5)
    // --------------------------------------------------------------------------
    agendaPartnerSlots: {
        slot1: {
            time: "08:30 – 08:50 AM ET",
            title: "How Adversaries Exploit Identity at Scale",
            confirmed: false,
            partnerName: "Reserved for Strategic / Platinum Partner",
            speakerName: "Speaker to be announced"
        },
        marqueeFounding: {
            time: "10:45 – 11:05 AM ET",
            title: "From Detection to Trust: Rethinking Identity Verification for the AI Era",
            confirmed: false,
            partnerName: "Reserved for Founding Partner",
            speakerName: "Speaker to be announced"
        },
        slot3: {
            time: "12:00 – 12:20 PM ET",
            title: "Operationalizing AI Governance: Lessons from the Field",
            confirmed: false,
            partnerName: "Reserved for Strategic / Platinum Partner",
            speakerName: "Speaker to be announced"
        }
    },

    // --------------------------------------------------------------------------
    // 7. INTERNAL PAYMENT LINKS (TASK 3)
    // --------------------------------------------------------------------------
    // NOTE: Executive and Solution Provider links are for internal manual emailing only.
    // They are NOT printed on public landing pages.
    paymentLinks: {
        standard: "https://rzp.io/rzp/i0saXC2M",
        executive: "https://rzp.io/rzp/0WlrjSCw",
        provider: "https://rzp.io/rzp/lsBnDSki"
    },

    // --------------------------------------------------------------------------
    // 8. FORM ENDPOINTS (TASK 3.2)
    // --------------------------------------------------------------------------
    forms: {
        // [TO BE CONFIRMED: Backend form handler URL (e.g. FormSubmit, Formspree, Google Apps Script, CRM Webhook)]
        registrationEndpoint: "https://formsubmit.co/sumit@buildtekevents.com",
        partnerEndpoint: "https://formsubmit.co/sumit@buildtekevents.com",
        leadMagnetEndpoint: "https://formsubmit.co/sumit@buildtekevents.com"
    },

    // --------------------------------------------------------------------------
    // 9. LEAD MAGNET FILES (TASK 4.5)
    // --------------------------------------------------------------------------
    leadMagnets: {
        // [TO BE CONFIRMED: Upload actual PDF files to /assets/ai-sec/docs/]
        freeSummaryPdf: "assets/ai-sec/docs/AI-Threat-Matrix-2027-Executive-Summary.pdf",
        fullReportPdf: "assets/ai-sec/docs/AI-Threat-Matrix-2027-Full-Benchmark-Report.pdf",
        prospectusPdf: "assets/ai-sec/AI-Sec-2027-Sponsor-Prospectus.pdf"
    },

    // --------------------------------------------------------------------------
    // 10. TRACKING & ANALYTICS CONFIG (TASK 6.4)
    // --------------------------------------------------------------------------
    tracking: {
        ga4Id: "G-HJL88YELRT",
        // [TO BE CONFIRMED: Supply Meta Pixel ID and LinkedIn Partner ID]
        metaPixelId: "",        // e.g. "123456789012345"
        linkedInPartnerId: "",  // e.g. "5432109"
        cookieConsentCookieName: "aisec_cookie_consent_v1"
    },

    // --------------------------------------------------------------------------
    // 11. REFERRAL & PARTNER ATTRIBUTION ENGINE
    // --------------------------------------------------------------------------
    referral: {
        eventSlug: "ai-sec-2027",
        attributionWindowDays: 30,
        storageKey: "aisec_ref_attr_v1",
        cookieName: "aisec_ref_attr",
        visitorCookieName: "aisec_vid",
        // Automatically uses same-origin API on localhost/127.0.0.1.
        // Set sameOriginApiEnabled: true once AWS Amplify rewrites (/api/*, /r/*) proxy to your backend,
        // or set apiBaseUrl: "https://your-referral-backend.example.com".
        apiBaseUrl: "",
        sameOriginApiEnabled: false,
        staticPartners: {
            nuoecurity: {
                partner_id: 1,
                partner_name: "NUOecurity",
                partner_type: "Community Partner",
                referral_code: "nuoecurity",
                utm_source_alias: "nuoecurity",
                default_utm_medium: "community_partner",
                default_utm_campaign: "aisec2027",
                status: "active"
            },
            wiredbusiness: {
                partner_id: 2,
                partner_name: "WiredBusiness",
                partner_type: "Media Partner",
                referral_code: "wiredbusiness",
                utm_source_alias: "wiredbusiness",
                default_utm_medium: "media_partner",
                default_utm_campaign: "aisec2027",
                status: "active"
            }
        }
    }
};

