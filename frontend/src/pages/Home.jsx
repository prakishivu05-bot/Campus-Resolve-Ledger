import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  ArrowRight,
  ClipboardList,
  Clock3,
  CheckCircle2,
  Users,
  Activity,
  Sparkles,
  Building2,
  GitBranch,
  Lock,
  FileCheck2,
  RefreshCw,
  Menu,
  X,
  UserCheck,
  Wrench,
  Eye,
} from 'lucide-react';
import { api } from '../utils/api';
import ResolveOrb3D from '../components/three/ResolveOrb3D';
import TiltCard3D from '../components/common/TiltCard3D';
import ThemeToggle from '../components/ui/ThemeToggle';

import './Home.css';

const LIFECYCLE_OVERVIEW = [
  { step: '01', title: 'Complaint Submission', role: 'Student / Faculty / HOD', desc: 'Submit structured issues with evidence attachments and real-time duplicate detection.' },
  { step: '02', title: 'Genuineness Verification', role: 'Faculty Admin', desc: 'Initial evidence check and mandatory department routing before entering HOD queues.' },
  { step: '03', title: 'HOD Routing Decision', role: 'Head of Department', desc: 'Handle locally within the department or explicitly forward to Management for sanction.' },
  { step: '04', title: 'Management Review', role: 'Management (When Forwarded)', desc: 'Approve, reject with mandatory reason, or request clarification back to HOD.' },
  { step: '05', title: 'Investigation & Evidence', role: 'Assigned Faculty', desc: 'Formal commitments, deadline tracking, progress notes, and resolution evidence upload.' },
  { step: '06', title: 'Dual Confirmation', role: 'HOD + Original Reporter', desc: 'Closes only after both confirm. Any dispute automatically reopens the ledger record.' },
];

const SIX_ROLES = [
  {
    name: 'Student',
    icon: Users,
    accent: 'blue',
    desc: 'Submit complaints with evidence, monitor genuine backend timeline stages, and confirm or dispute resolutions.',
  },
  {
    name: 'Faculty',
    icon: Wrench,
    accent: 'indigo',
    desc: 'Investigate assigned complaints, log progress notes, manage commitments, and submit resolution evidence.',
  },
  {
    name: 'Faculty Admin',
    icon: UserCheck,
    accent: 'cyan',
    desc: 'Verify complaint genuineness and evidence, assign departments, and forward verified cases to HOD.',
  },
  {
    name: 'HOD',
    icon: GitBranch,
    accent: 'emerald',
    desc: 'Triage department cases, decide local handling vs Management forwarding, assign Faculty, and confirm closure.',
  },
  {
    name: 'Management',
    icon: Building2,
    accent: 'violet',
    desc: 'Review explicitly forwarded department requests, sanction resources, reject with reason, or request clarification.',
  },
  {
    name: 'System Admin',
    icon: ShieldCheck,
    accent: 'sky',
    desc: 'Approve privileged registrations, monitor 8 live institutional metrics, audit logs, and system health.',
  },
];

function Home() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState(false);
  const [stats, setStats] = useState({
    totalComplaints: null,
    resolvedComplaints: null,
    activeComplaints: null,
    activeDepartments: null,
    resolutionRatePercent: null,
  });

  const fetchPublicStats = useCallback((isCancelled = () => false) => {
    api.get('/analytics/public-stats')
      .then((res) => {
        if (isCancelled()) return;
        const data = res?.data || res || {};
        const total = Number(data.total_complaints ?? 0);
        const resolved = Number(data.resolved_complaints ?? 0);
        const activeCount = Number(data.active_complaints ?? 0);
        const depts = Number(data.active_departments ?? 0);
        const rate = total > 0 ? Math.round((resolved / total) * 100) : 0;
        setStats({
          totalComplaints: total,
          resolvedComplaints: resolved,
          activeComplaints: activeCount,
          activeDepartments: depts,
          resolutionRatePercent: rate,
        });
      })
      .catch(() => {
        if (isCancelled()) return;
        setStatsError(true);
        setStats({
          totalComplaints: null,
          resolvedComplaints: null,
          activeComplaints: null,
          activeDepartments: null,
          resolutionRatePercent: null,
        });
      })
      .finally(() => {
        if (!isCancelled()) setStatsLoading(false);
      });
  }, []);

  const loadPublicStats = useCallback(() => {
    setStatsLoading(true);
    setStatsError(false);
    fetchPublicStats();
  }, [fetchPublicStats]);

  useEffect(() => {
    let cancelled = false;
    fetchPublicStats(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [fetchPublicStats]);

  const formatMetric = (val, suffix = '') => {
    if (statsLoading) return <span className="crl-skeleton crl-stat-skel" aria-label="Loading" />;
    if (statsError || val === null) return '—';
    return `${val}${suffix}`;
  };

  const handleHomePointerMove = useCallback((e) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, []);

  return (
    <div className="home-page" onMouseMove={handleHomePointerMove}>
      {/* STICKY GLASS NAVBAR */}
      <header className="home-navbar-wrap">
        <nav className="home-navbar" aria-label="Primary Navigation">
          <Link to="/" className="brand">
            <div className="brand-icon">
              <ShieldCheck size={23} />
            </div>
            <div>
              <div className="brand-name">Campus Resolve</div>
              <div className="brand-tagline">LEDGER · ACCOUNTABILITY SYSTEM</div>
            </div>
          </Link>

          <div className="nav-links">
            <a href="#home">Overview</a>
            <a href="#lifecycle">Lifecycle</a>
            <a href="#roles">Six Roles</a>
            <a href="#resolve-ai">Resolve AI</a>
            <a href="#transparency">Governance</a>
          </div>

          <div className="nav-cta-group">
            <ThemeToggle mode="public" />
            <Link to="/register" className="nav-register">Register</Link>
            <Link to="/login" className="nav-login">Sign In</Link>
            <button
              type="button"
              className="nav-mobile-toggle"
              aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </nav>

        {mobileNavOpen && (
          <div className="nav-mobile-drawer">
            <a href="#home" onClick={() => setMobileNavOpen(false)}>Overview</a>
            <a href="#lifecycle" onClick={() => setMobileNavOpen(false)}>Complaint Lifecycle</a>
            <a href="#roles" onClick={() => setMobileNavOpen(false)}>Six-Role Matrix</a>
            <a href="#resolve-ai" onClick={() => setMobileNavOpen(false)}>Resolve AI</a>
            <a href="#transparency" onClick={() => setMobileNavOpen(false)}>Governance</a>
            <div className="nav-mobile-actions">
              <Link to="/register" className="nav-register" onClick={() => setMobileNavOpen(false)}>Register</Link>
              <Link to="/login" className="nav-login" onClick={() => setMobileNavOpen(false)}>Sign In</Link>
            </div>
          </div>
        )}
      </header>

      {/* HERO SECTION */}
      <section className="hero-section" id="home">
        <div className="hero-ambient-grid" aria-hidden="true" />
        <div className="hero-inner">
          <div className="hero-content">
            <div className="hero-badge">
              <span className="hero-badge-dot" />
              INSTITUTIONAL ACCOUNTABILITY &amp; VERIFIED GOVERNANCE
            </div>

            <h1 className="hero-title">
              Every Complaint.
              <br />
              Every Commitment.
              <br />
              <span>Verified Resolution.</span>
            </h1>

            <p className="hero-description">
              A transparent, six-role campus accountability ledger that transforms student and faculty
              concerns into auditable verification, trackable commitments, evidence-backed resolutions,
              and dual-party closure.
            </p>

            <div className="hero-actions">
              <Link to="/login" className="primary-button">
                Access Role Portal <ArrowRight size={17} />
              </Link>
              <Link to="/register" className="secondary-button">
                Create Account
              </Link>
            </div>

            {/* LIVE PUBLIC METRICS STRIP */}
            <div className="hero-live-strip" aria-live="polite">
              <div className="hero-live-chip">
                <span className="live-dot" />
                <span>
                  {statsError
                    ? 'Live public metrics unavailable'
                    : statsLoading
                      ? 'Syncing live ledger metrics…'
                      : 'Connected to live institutional ledger'}
                </span>
                {statsError && (
                  <button type="button" className="hero-retry-link" onClick={loadPublicStats}>
                    <RefreshCw size={12} /> Retry
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* LIVE LEDGER SNAPSHOT */}
          <div className="hero-visual">
            <div className="hero-3d-stage">
              <TiltCard3D className="hero-floating-kpi">
                <div className="visual-card-header">
                  <div className="visual-card-title">Live Ledger Snapshot</div>
                  <div className={`live-badge ${statsError ? 'is-error' : ''}`}>
                    {statsError ? 'UNAVAILABLE' : '● LIVE API'}
                  </div>
                </div>

                <div className="visual-kpi-grid">
                  <div className="visual-kpi-item">
                    <ClipboardList size={16} />
                    <div>
                      <small>Total Complaints</small>
                      <strong>{formatMetric(stats.totalComplaints)}</strong>
                    </div>
                  </div>
                  <div className="visual-kpi-item">
                    <CheckCircle2 size={16} />
                    <div>
                      <small>Resolved / Closed</small>
                      <strong>{formatMetric(stats.resolvedComplaints)}</strong>
                    </div>
                  </div>
                  <div className="visual-kpi-item">
                    <Clock3 size={16} />
                    <div>
                      <small>Active Cases</small>
                      <strong>{formatMetric(stats.activeComplaints)}</strong>
                    </div>
                  </div>
                  <div className="visual-kpi-item">
                    <Building2 size={16} />
                    <div>
                      <small>Active Departments</small>
                      <strong>{formatMetric(stats.activeDepartments)}</strong>
                    </div>
                  </div>
                </div>

                <div className="visual-rate-row">
                  <span>Observed Resolution Rate</span>
                  <strong>{formatMetric(stats.resolutionRatePercent, '%')}</strong>
                </div>
              </TiltCard3D>
            </div>
          </div>
        </div>
      </section>

      {/* PUBLIC STATS TRANSPARENCY BAR */}
      <section className="public-stats-section" id="transparency">
        <div className="section-container">
          <div className="section-heading">
            <span className="section-eyebrow">TRANSPARENCY LEDGER</span>
            <h2>Real Institutional Metrics</h2>
            <p>
              All figures below are fetched directly from the public backend statistics API with no
              synthetic numbers or placeholder activity.
            </p>
          </div>

          <div className="public-stats-grid">
            <TiltCard3D className="public-stat-card">
              <div className="public-stat-icon blue"><ClipboardList size={20} /></div>
              <div className="public-stat-value">{formatMetric(stats.totalComplaints)}</div>
              <div className="public-stat-label">Total Complaints Recorded</div>
            </TiltCard3D>
            <TiltCard3D className="public-stat-card">
              <div className="public-stat-icon emerald"><CheckCircle2 size={20} /></div>
              <div className="public-stat-value">{formatMetric(stats.resolvedComplaints)}</div>
              <div className="public-stat-label">Verified &amp; Closed</div>
            </TiltCard3D>
            <TiltCard3D className="public-stat-card">
              <div className="public-stat-icon amber"><Activity size={20} /></div>
              <div className="public-stat-value">{formatMetric(stats.activeComplaints)}</div>
              <div className="public-stat-label">Active in Workflow</div>
            </TiltCard3D>
            <TiltCard3D className="public-stat-card">
              <div className="public-stat-icon cyan"><Building2 size={20} /></div>
              <div className="public-stat-value">{formatMetric(stats.activeDepartments)}</div>
              <div className="public-stat-label">Active Campus Departments</div>
            </TiltCard3D>
          </div>
        </div>
      </section>

      {/* COMPLAINT LIFECYCLE OVERVIEW */}
      <section className="lifecycle-section" id="lifecycle">
        <div className="section-container">
          <div className="section-heading">
            <span className="section-eyebrow">ACCOUNTABLE WORKFLOW</span>
            <h2>End-to-End Complaint Lifecycle</h2>
            <p>
              Every complaint follows an enforced, role-separated verification chain with explicit
              local-handling vs Management-forwarding routing and mandatory two-party closure.
            </p>
          </div>

          <div className="lifecycle-grid">
            {LIFECYCLE_OVERVIEW.map((item) => (
              <TiltCard3D key={item.step} className="lifecycle-card" maxTilt={3.5}>
                <div className="lifecycle-step-badge">{item.step}</div>
                <h3>{item.title}</h3>
                <span className="lifecycle-role-tag">{item.role}</span>
                <p>{item.desc}</p>
              </TiltCard3D>
            ))}
          </div>
        </div>
      </section>

      {/* SIX-ROLE GOVERNANCE MATRIX */}
      <section className="roles-section" id="roles">
        <div className="section-container">
          <div className="section-heading">
            <span className="section-eyebrow">SEPARATION OF DUTIES</span>
            <h2>Six-Role Institutional Architecture</h2>
            <p>
              Backend-enforced role authorization ensures every verification, routing, financial
              sanction, investigation, and system audit stays strictly accountable.
            </p>
          </div>

          <div className="roles-grid">
            {SIX_ROLES.map((role) => {
              const Icon = role.icon;
              return (
                <TiltCard3D key={role.name} className="role-card" maxTilt={4}>
                  <div className={`role-card-icon tone-${role.accent}`}>
                    <Icon size={20} />
                  </div>
                  <h3>{role.name}</h3>
                  <p>{role.desc}</p>
                </TiltCard3D>
              );
            })}
          </div>
        </div>
      </section>

      {/* RESOLVE AI SHOWCASE */}
      <section className="resolve-ai-section" id="resolve-ai">
        <div className="section-container">
          <div className="resolve-ai-banner">
            <div className="resolve-ai-orb-col">
              <div className="resolve-ai-orb-stage">
                <ResolveOrb3D variant="hero" size="lg" active />
              </div>
              <span className="resolve-ai-pill">
                <Sparkles size={13} /> Role-Scoped Intelligence
              </span>
            </div>

            <div className="resolve-ai-copy">
              <span className="section-eyebrow">RESOLVE AI ASSISTANT</span>
              <h2>Intelligent Decision Support — Never Unchecked Automation</h2>
              <p>
                Integrated across all six portals through secure backend endpoints, Resolve AI assists
                with complaint classification, multimodal evidence review, duplicate detection,
                deadline intelligence, and institutional insights—while keeping every approval and
                closure strictly under authorized human control.
              </p>
              <div className="resolve-ai-highlights">
                <span><Lock size={14} /> Zero client-exposed API keys</span>
                <span><Eye size={14} /> Privacy-safe role scoping</span>
                <span><FileCheck2 size={14} /> Human confirmation required</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="home-footer">
        <div className="home-footer-inner">
          <div className="brand">
            <div className="brand-icon">
              <ShieldCheck size={20} />
            </div>
            <div>
              <div className="brand-name">Campus Resolve Ledger</div>
              <div className="brand-tagline">Institutional Complaint &amp; Accountability Platform</div>
            </div>
          </div>
          <div className="home-footer-links">
            <Link to="/login">Sign In</Link>
            <Link to="/register">Register</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default Home;
