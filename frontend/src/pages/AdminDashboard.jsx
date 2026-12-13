import { applyPortalAppearance, getPortalAppearancePreference } from '../utils/portalAppearance';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { useComplaints } from '../context/useComplaints';
import api from '../utils/api';
import { getPendingUserApprovals } from '../utils/lifecycle-api';
import { getInstitutionalInsights, getDeadlinesIntelligence, formatAiErrorMessage } from '../utils/ai-api';
import ResolveAIAssistant from '../components/ai/ResolveAIAssistant';
import ThemeToggle from '../components/ui/ThemeToggle';
import {
  getUserFullName,
  getUserInitials,
} from '../utils/user-display';

import {
  ShieldCheck,
  LayoutDashboard,
  ClipboardList,
  Users,
  Building2,
  UserCheck,
  BarChart3,
  Bell,
  Settings,
  LogOut,
  Menu,
  X,
  Search,
  CheckCircle2,
  Sun,
  Moon,
  Monitor,
  Clock,
  AlertCircle,
  FileText,
  TrendingUp,
  ChevronRight,
  Activity,
  History,
  Server,
} from 'lucide-react';

import '../AdminDashboard.css';

import AllComplaints from './AllComplaints';
import UserManagement from './UserManagement';
import DepartmentManagement from './DepartmentManagement';
import ReportsAnalytics from './ReportsAnalytics';
import AdminNotifications from './AdminNotifications';

function AdminAuditLogs() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [unavailableMsg, setUnavailableMsg] = useState('');
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('All');
  const [roleFilter, setRoleFilter] = useState('All');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (search.trim()) params.set('search', search.trim());
    if (actionFilter !== 'All') params.set('action', actionFilter);
    if (roleFilter !== 'All') params.set('role', roleFilter);

    Promise.resolve().then(() => {
      if (!active) return;
      setLoading(true);
      setUnavailableMsg('');
    });

    api.get(`/audit-logs?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res?.data?.logs) ? res.data.logs : [];
        const pag = res?.data?.pagination || {};
        setLogs(list);
        setPagination({
          total: Number(pag.total ?? list.length),
          page: Number(pag.page ?? page),
          limit: Number(pag.limit ?? 20),
          totalPages: Math.max(1, Number(pag.totalPages ?? 1)),
          hasNextPage: Boolean(pag.hasNextPage),
          hasPrevPage: Boolean(pag.hasPrevPage),
        });
      })
      .catch((err) => {
        if (!active) return;
        setLogs([]);
        setPagination({ total: 0, page: 1, limit: 20, totalPages: 1, hasNextPage: false, hasPrevPage: false });
        setUnavailableMsg(
          err?.status === 404
            ? 'Global audit-log listing requires backend endpoint GET /api/audit-logs?search=&action=&role=&page=&limit= (currently not exposed by backend/src/app.js).'
            : err?.message || 'Unable to load audit logs.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [page, search, actionFilter, roleFilter]);

  return (
    <div className="admin-content">
      <section className="admin-welcome">
        <div>
          <h1>Audit Logs</h1>
          <p>Read-only institutional audit trail of administrative, lifecycle, and approval actions.</p>
        </div>
      </section>
      <section className="admin-recent-section">
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <input
            type="text"
            placeholder="Search actor, action, or target..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', minWidth: '240px' }}
          />
          <select value={actionFilter} onChange={(e) => { setActionFilter(e.target.value); setPage(1); }} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1' }}>
            <option value="All">All Actions</option>
            <option value="privileged_account_approved">Privileged Account Approved</option>
            <option value="privileged_account_rejected">Privileged Account Rejected</option>
            <option value="login_success">Login Success</option>
            <option value="login_failed">Login Failed</option>
          </select>
          <select value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1' }}>
            <option value="All">All Roles</option>
            <option value="System Admin">System Admin</option>
            <option value="Faculty Admin">Faculty Admin</option>
            <option value="HOD">HOD</option>
            <option value="Management">Management</option>
            <option value="Faculty">Faculty</option>
            <option value="Student">Student</option>
          </select>
        </div>

        {loading ? (
          <p>Loading audit logs...</p>
        ) : unavailableMsg ? (
          <p style={{ color: 'var(--warning-text, #92400e)', background: 'var(--warning-bg, #fef3c7)', border: '1px solid var(--border, #e2e8f0)', padding: '12px 14px', borderRadius: '8px' }}>{unavailableMsg}</p>
        ) : logs.length === 0 ? (
          <p>No audit log entries match the current filters.</p>
        ) : (
          <div className="admin-table-wrapper">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Timestamp</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.actor_name || entry.actor_email || 'System'}</td>
                    <td>{entry.actor_role || '—'}</td>
                    <td>{entry.action}</td>
                    <td>{entry.entity_type ? `${entry.entity_type} #${entry.entity_id}` : '—'}</td>
                    <td>{entry.created_at ? new Date(entry.created_at).toLocaleString('en-GB') : '—'}</td>
                    <td>{entry.outcome || 'Recorded'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', fontSize: '13px', flexWrap: 'wrap', gap: '8px' }}>
              <span>
                Page {pagination.page} of {pagination.totalPages} · {pagination.total} total entries
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="admin-view-all"
                  disabled={!pagination.hasPrevPage || page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="admin-view-all"
                  disabled={!pagination.hasNextPage || page >= pagination.totalPages || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}


// =====================================
// ADMIN SETTINGS
// =====================================

// Keep this reusable component outside AdminSettings.
// Defining it inside another component causes React to recreate it on every render.
function AdminSettingsToggle({ label, description, checked, onChange }) {
  return (
    <label className="as-toggle-row">
      <span className="as-toggle-copy">
        <strong>{label}</strong>
        <small>{description}</small>
      </span>

      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />

      <span className="as-toggle-switch" aria-hidden="true" />
    </label>
  );
}

function AdminSettings() {
  const [activeTab, setActiveTab] = useState('General');
  const [savedMessage, setSavedMessage] = useState('');
  const [validationMessage, setValidationMessage] = useState('');
  const [settings, setSettings] = useState({
    adminName: 'Administrator',
    email: 'admin@campusresolve.edu',
    phone: '',
    language: 'English',
    timezone: 'Asia/Kolkata',
    landingPage: 'Dashboard',
    emailNotifications: true,
    complaintAlerts: true,
    assignmentAlerts: true,
    resolutionAlerts: true,
    systemAlerts: false,
    profileVisibility: 'Administrators only',
    activityLogs: true,
    twoFactor: false,
    sessionTimeout: '30',
    compactView: false,
    colorTheme: getPortalAppearancePreference('Admin').theme === 'System'
      ? 'System Default'
      : getPortalAppearancePreference('Admin').theme,
  });

  const updateSetting = (key, value) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setSavedMessage('');
    setValidationMessage('');
  };

  const handleSave = () => {
    if (activeTab === 'General') {
      const requiredFields = [
        ['adminName', 'Administrator Name'],
        ['email', 'Email Address'],
        ['phone', 'Phone Number'],
        ['language', 'Language'],
        ['timezone', 'Time Zone'],
        ['landingPage', 'Default Landing Page'],
      ];

      const missingField = requiredFields.find(
        ([key]) => !String(settings[key] ?? '').trim()
      );

      if (missingField) {
        setValidationMessage(`${missingField[1]} is required.`);
        setSavedMessage('');
        return;
      }

      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(settings.email.trim())) {
        setValidationMessage('Please enter a valid email address.');
        setSavedMessage('');
        return;
      }

      const phoneDigits = settings.phone.replace(/\D/g, '');
      if (phoneDigits.length < 10 || phoneDigits.length > 15) {
        setValidationMessage('Enter a valid phone number containing 10 to 15 digits.');
        setSavedMessage('');
        return;
      }
    }

    applyPortalAppearance(settings.colorTheme, settings.compactView, true, 'Admin');
    // Frontend demonstration only. Persist settings after backend integration.
    setValidationMessage('');
    setSavedMessage('Your settings have been saved for this session.');
    window.setTimeout(() => setSavedMessage(''), 3500);
  };

  const handleReset = () => {
    applyPortalAppearance('Light', false, true, 'Admin');
    setSettings({
      adminName: 'Administrator',
      email: 'admin@campusresolve.edu',
      phone: '',
      language: 'English',
      timezone: 'Asia/Kolkata',
      landingPage: 'Dashboard',
      emailNotifications: true,
      complaintAlerts: true,
      assignmentAlerts: true,
      resolutionAlerts: true,
      systemAlerts: false,
      profileVisibility: 'Administrators only',
      activityLogs: true,
      twoFactor: false,
      sessionTimeout: '30',
      compactView: false,
      colorTheme: 'Light',
    });
    setValidationMessage('');
    setSavedMessage('Settings have been reset to their defaults.');
    window.setTimeout(() => setSavedMessage(''), 3500);
  };

  const tabs = [
    { name: 'General', icon: Settings },
    { name: 'Notifications', icon: Bell },
    { name: 'Privacy', icon: ShieldCheck },
    { name: 'Security', icon: UserCheck },
    { name: 'Appearance', icon: LayoutDashboard },
  ];

  return (
    <div className="admin-content as-page">
      <section className="as-heading">
        <div>
          <h1>Settings</h1>
          <p>Manage your administrator account and application preferences.</p>
        </div>
        <div className="as-heading-icon"><Settings size={23} /></div>
      </section>

      <div className="as-layout">
        <aside className="as-tabs" aria-label="Settings categories">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                type="button"
                key={tab.name}
                className={activeTab === tab.name ? 'active' : ''}
                onClick={() => {
                  setActiveTab(tab.name);
                  setValidationMessage('');
                  setSavedMessage('');
                }}
              >
                <Icon size={18} />
                <span>{tab.name}</span>
                <ChevronRight size={15} />
              </button>
            );
          })}
        </aside>

        <section className="as-panel">
          {activeTab === 'General' && (
            <>
              <div className="as-panel-title">
                <div><h2>General Settings</h2><p>Update your administrator profile and basic preferences.</p></div>
              </div>
              <div className="as-form-grid">
                <label className="as-field">
                  <span>Administrator Name <b className="as-required">*</b></span>
                  <input
                    value={settings.adminName}
                    onChange={(e) => updateSetting('adminName', e.target.value)}
                    required
                    aria-required="true"
                  />
                </label>
                <label className="as-field">
                  <span>Email Address <b className="as-required">*</b></span>
                  <input
                    type="email"
                    value={settings.email}
                    onChange={(e) => updateSetting('email', e.target.value)}
                    required
                    aria-required="true"
                  />
                </label>
                <label className="as-field">
                  <span>Phone Number <b className="as-required">*</b></span>
                  <input
                    type="tel"
                    placeholder="Enter phone number"
                    value={settings.phone}
                    onChange={(e) => updateSetting('phone', e.target.value)}
                    required
                    aria-required="true"
                  />
                </label>
                <label className="as-field">
                  <span>Language <b className="as-required">*</b></span>
                  <select value={settings.language} onChange={(e) => updateSetting('language', e.target.value)} required aria-required="true">
                    <option value="">Select language</option>
                    <option>English</option><option>Kannada</option><option>Hindi</option>
                  </select>
                </label>
                <label className="as-field">
                  <span>Time Zone <b className="as-required">*</b></span>
                  <select value={settings.timezone} onChange={(e) => updateSetting('timezone', e.target.value)} required aria-required="true">
                    <option value="">Select time zone</option>
                    <option value="Asia/Kolkata">India Standard Time (IST)</option>
                    <option value="UTC">UTC</option>
                    <option value="Asia/Dubai">Gulf Standard Time</option>
                  </select>
                </label>
                <label className="as-field">
                  <span>Default Landing Page <b className="as-required">*</b></span>
                  <select value={settings.landingPage} onChange={(e) => updateSetting('landingPage', e.target.value)} required aria-required="true">
                    <option value="">Select landing page</option>
                    <option>Dashboard</option><option>Notifications</option>
                  </select>
                </label>
              </div>
              {validationMessage && (
                <div className="as-validation-message" role="alert">
                  {validationMessage}
                </div>
              )}
            </>
          )}

          {activeTab === 'Notifications' && (
            <>
              <div className="as-panel-title"><div><h2>Notification Preferences</h2><p>Choose which system updates you want to receive.</p></div></div>
              <div className="as-setting-list">
                <AdminSettingsToggle label="Email Notifications" description="Receive important updates through email." checked={settings.emailNotifications} onChange={(v) => updateSetting('emailNotifications', v)} />
                <AdminSettingsToggle label="New Complaint Alerts" description="Get notified when a new complaint is submitted." checked={settings.complaintAlerts} onChange={(v) => updateSetting('complaintAlerts', v)} />
                <AdminSettingsToggle label="Assignment Alerts" description="Get notified when complaints are assigned or reassigned." checked={settings.assignmentAlerts} onChange={(v) => updateSetting('assignmentAlerts', v)} />
                <AdminSettingsToggle label="Resolution Alerts" description="Get notified when faculty submit a resolution for review." checked={settings.resolutionAlerts} onChange={(v) => updateSetting('resolutionAlerts', v)} />
                <AdminSettingsToggle label="System Alerts" description="Receive maintenance and system-related announcements." checked={settings.systemAlerts} onChange={(v) => updateSetting('systemAlerts', v)} />
              </div>
            </>
          )}

          {activeTab === 'Privacy' && (
            <>
              <div className="as-panel-title"><div><h2>Privacy Settings</h2><p>Control the visibility of administrator information and activity.</p></div></div>
              <div className="as-form-grid">
                <label className="as-field">
                  <span>Profile Visibility</span>
                  <select value={settings.profileVisibility} onChange={(e) => updateSetting('profileVisibility', e.target.value)}>
                    <option>Administrators only</option><option>All staff members</option>
                  </select>
                </label>
              </div>
              <div className="as-setting-list">
                <AdminSettingsToggle label="Activity Log" description="Keep a record of actions performed in the admin portal." checked={settings.activityLogs} onChange={(v) => updateSetting('activityLogs', v)} />
              </div>
              <div className="as-info-box"><ShieldCheck size={18} /><span>Privacy preferences are currently stored in the frontend session. Access control and audit logging will be enforced by the backend.</span></div>
            </>
          )}

          {activeTab === 'Security' && (
            <>
              <div className="as-panel-title"><div><h2>Security Settings</h2><p>Configure additional safeguards for your administrator account.</p></div></div>
              <div className="as-setting-list">
                <AdminSettingsToggle label="Two-Factor Authentication" description="Enable an additional verification step during sign-in (interface preview)." checked={settings.twoFactor} onChange={(v) => updateSetting('twoFactor', v)} />
              </div>
              <div className="as-form-grid as-security-grid">
                <label className="as-field">
                  <span>Automatic Session Timeout</span>
                  <select value={settings.sessionTimeout} onChange={(e) => updateSetting('sessionTimeout', e.target.value)}>
                    <option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option><option value="120">2 hours</option>
                  </select>
                </label>
              </div>
              <div className="as-info-box"><ShieldCheck size={18} /><span>These controls are UI settings only. Actual authentication, two-factor verification and session expiry require backend implementation.</span></div>
            </>
          )}

          {activeTab === 'Appearance' && (
            <>
              <div className="as-panel-title">
                <div>
                  <h2>Appearance</h2>
                  <p>Choose your preferred admin portal appearance.</p>
                </div>
              </div>

              <div className="as-theme-options">
                {[
                  {
                    value: 'Light',
                    title: 'Light Mode',
                    description: 'Clean and bright appearance.',
                    Icon: Sun,
                  },
                  {
                    value: 'Dark',
                    title: 'Dark Mode',
                    description: 'Comfortable dark appearance.',
                    Icon: Moon,
                  },
                  {
                    value: 'System Default',
                    title: 'System Default',
                    description: 'Follow your device appearance.',
                    Icon: Monitor,
                  },
                ].map(({ value, title, description, Icon }) => (
                  <button
                    type="button"
                    key={value}
                    className={`as-theme-card ${settings.colorTheme === value ? 'selected' : ''}`}
                    onClick={() => updateSetting('colorTheme', value)}
                    aria-pressed={settings.colorTheme === value}
                  >
                    <span className="as-theme-card-icon"><Icon size={27} /></span>
                    {settings.colorTheme === value && (
                      <CheckCircle2 className="as-theme-check" size={19} />
                    )}
                    <strong>{title}</strong>
                    <small>{description}</small>
                  </button>
                ))}
              </div>

              <div className="as-selected-theme">
                Selected preference: <strong>{settings.colorTheme}</strong>
              </div>

              <div className="as-setting-list">
                <AdminSettingsToggle
                  label="Compact View"
                  description="Use a more compact layout for tables and content."
                  checked={settings.compactView}
                  onChange={(v) => updateSetting('compactView', v)}
                />
              </div>

              <div className="as-info-box">
                <LayoutDashboard size={18} />
                <span>Theme preference is saved in this frontend session. Applying a global dark theme across every dashboard can be connected later.</span>
              </div>
            </>
          )}

          <div className="as-footer">
            {savedMessage && <span className="as-save-message" role="status">{savedMessage}</span>}
            <div className="as-footer-actions">
              <button type="button" className="as-reset-button" onClick={handleReset}>Reset Defaults</button>
              <button type="button" className="as-save-button" onClick={handleSave}><CheckCircle2 size={16} /> Save Changes</button>
            </div>
          </div>
        </section>
      </div>
      <div className="as-note">Settings are currently maintained in frontend state and will be persisted to the database after backend integration.</div>
    </div>
  );
}


function AdminDashboard() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { complaints = [], unreadNotificationCount = 0 } = useComplaints() || {};

  const [activeMenu, setActiveMenu] = useState('Dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // =====================================
  // LIVE ANALYTICS STATE
  // =====================================

  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState(null);
  const [trendDateFrom, setTrendDateFrom] = useState('');
  const [trendDateTo, setTrendDateTo] = useState('');
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [pendingApprovalsError, setPendingApprovalsError] = useState(false);
  const [roleDistribution, setRoleDistribution] = useState([]);
  const [escalatedCount, setEscalatedCount] = useState(null);
  const [recentNotifications, setRecentNotifications] = useState([]);
  const [healthChecks, setHealthChecks] = useState({
    api: 'checking',
    database: 'checking',
    auth: 'checking',
    scheduler: 'checking',
    storage: 'checking',
    ai: 'checking',
  });
  const [aiInsights, setAiInsights] = useState(null);
  const [aiInsightsLoading, setAiInsightsLoading] = useState(false);
  const [aiInsightsError, setAiInsightsError] = useState('');

  const handleLoadAiInsights = async () => {
    if (aiInsightsLoading) return;
    setAiInsightsLoading(true);
    setAiInsightsError('');
    try {
      const [insightsRes, deadlinesRes] = await Promise.all([
        getInstitutionalInsights(),
        getDeadlinesIntelligence().catch(() => null),
      ]);
      setAiInsights({
        insights: insightsRes?.ai_interpretation || null,
        deadlines: deadlinesRes?.ai_interpretation || null,
      });
    } catch (err) {
      setAiInsights(null);
      setAiInsightsError(formatAiErrorMessage(err));
    } finally {
      setAiInsightsLoading(false);
    }
  };

  useEffect(() => {
    if (!user?.id) {
      setAnalytics(null);
      return;
    }
    if (activeMenu !== 'Dashboard') return;
    let cancelled = false;
    setAnalyticsLoading(true);
    setAnalyticsError(null);

    const qs = new URLSearchParams();
    if (trendDateFrom) qs.set('date_from', trendDateFrom);
    if (trendDateTo) qs.set('date_to', trendDateTo);

    Promise.allSettled([
      qs.toString() ? api.get(`/analytics/admin?${qs.toString()}`) : api.get('/analytics/admin'),
      getPendingUserApprovals(),
      api.get('/escalations'),
      api.get('/health/system'),
      api.get('/notifications?limit=6'),
    ]).then(([analyticsRes, pendingRes, escRes, sysHealthRes, notifRes]) => {
      if (cancelled) return;

      if (analyticsRes.status === 'fulfilled') {
        const analyticsData = analyticsRes.value?.data || null;
        setAnalytics(analyticsData);
        const byRole = analyticsData?.user_counts?.by_role;
        if (byRole && typeof byRole === 'object') {
          setRoleDistribution(
            Object.entries(byRole).map(([role, count]) => ({ role, count: Number(count) || 0 }))
          );
        }
      } else {
        setAnalytics(null);
        setAnalyticsError(analyticsRes.reason?.message || 'Failed to load analytics.');
      }

      if (pendingRes.status === 'fulfilled') {
        setPendingApprovals(Array.isArray(pendingRes.value) ? pendingRes.value : []);
        setPendingApprovalsError(false);
      } else {
        setPendingApprovals([]);
        setPendingApprovalsError(true);
      }

      if (escRes.status === 'fulfilled') {
        const escs = escRes.value?.data?.escalations || escRes.value?.data || [];
        setEscalatedCount(Array.isArray(escs) ? escs.length : 0);
      }

      if (notifRes.status === 'fulfilled') {
        const notifs = notifRes.value?.data?.notifications || notifRes.value?.data || [];
        setRecentNotifications(Array.isArray(notifs) ? notifs.slice(0, 6) : []);
      }

      if (sysHealthRes.status === 'fulfilled' && sysHealthRes.value?.data) {
        const h = sysHealthRes.value.data;
        setHealthChecks({
          api: h.api === 'healthy' ? 'Healthy' : 'Unavailable',
          database: h.database === 'connected' ? 'Connected' : 'Error',
          auth: h.authentication === 'verified' ? 'Verified' : 'Error',
          scheduler: h.scheduler === 'active' ? 'Active' : 'Stopped',
          storage: h.storage === 'configured' ? 'Configured' : 'Unavailable',
          ai: h.ai?.enabled ? 'Enabled' : 'Disabled',
        });
      } else {
        setHealthChecks({
          api: 'Unavailable',
          database: 'Unavailable',
          auth: 'Unavailable',
          scheduler: 'Unavailable',
          storage: 'Unavailable',
          ai: 'Unavailable',
        });
      }
    }).finally(() => {
      if (!cancelled) setAnalyticsLoading(false);
    });

    return () => { cancelled = true; };
  }, [activeMenu, user?.id, trendDateFrom, trendDateTo]);

  const handleViewComplaint = (complaintId) => {
    if (complaintId) {
      setSearchQuery(complaintId);
    }
    handleNavigation('All Complaints');
  };

  // =====================================
  // SIDEBAR MENU ITEMS
  // =====================================

  const menuItems = [
    { name: 'Dashboard', icon: LayoutDashboard },
    { name: 'All Complaints', icon: ClipboardList },
    { name: 'User Management', icon: Users },
    { name: 'Department Management', icon: Building2 },
    { name: 'Reports & Analytics', icon: BarChart3 },
    { name: 'Notifications', icon: Bell },
    { name: 'Audit Logs', icon: History },
  ];

  // =====================================
  // DASHBOARD SUMMARY CARDS (8 live cards)
  // =====================================

  const ct = analytics?.complaint_totals || {};
  const bs = ct.by_status || {};
  const uc = analytics?.user_counts || {};
  const valOrState = (v) => (analyticsLoading ? '…' : analyticsError ? '—' : String(v ?? 0));

  const pendingVerificationCount = (Number(bs.submitted) || 0) + (Number(bs.clarification_requested) || 0);
  const activeComplaintsCount =
    (Number(bs.admin_verified) || 0) +
    (Number(bs.hod_verified) || 0) +
    (Number(bs.management_pending) || 0) +
    (Number(bs.management_approved) || 0) +
    (Number(bs.under_review) || 0) +
    (Number(bs.assigned) || 0) +
    (Number(bs.in_progress) || 0) +
    (Number(bs.reopened) || 0);
  const awaitingConfirmationCount = Number(bs.awaiting_verification) || 0;
  const closedComplaintsCount = (Number(bs.closed) || 0) + (Number(bs.resolved) || 0);

  const summaryCards = [
    {
      title: 'Total Complaints',
      value: valOrState(ct.total),
      subtitle: 'Across all departments',
      icon: ClipboardList,
      color: 'purple',
      targetMenu: 'All Complaints',
    },
    {
      title: 'Pending Complaint Verification',
      value: valOrState(pendingVerificationCount),
      subtitle: 'Submitted / awaiting triage',
      icon: Clock,
      color: 'orange',
      targetMenu: 'All Complaints',
    },
    {
      title: 'Active Complaints',
      value: valOrState(activeComplaintsCount),
      subtitle: 'In verification or investigation',
      icon: TrendingUp,
      color: 'blue',
      targetMenu: 'All Complaints',
    },
    {
      title: 'Awaiting Confirmation',
      value: valOrState(awaitingConfirmationCount),
      subtitle: 'Reporter & HOD confirmation',
      icon: UserCheck,
      color: 'teal',
      targetMenu: 'All Complaints',
    },
    {
      title: 'Closed Complaints',
      value: valOrState(closedComplaintsCount),
      subtitle: 'Completed & verified',
      icon: CheckCircle2,
      color: 'green',
      targetMenu: 'All Complaints',
    },
    {
      title: 'Escalated Complaints',
      value: analyticsLoading ? '…' : escalatedCount === null ? '—' : String(escalatedCount),
      subtitle: 'Escalated commitments',
      icon: AlertCircle,
      color: 'red',
      targetMenu: 'All Complaints',
    },
    {
      title: 'Total Registered Users',
      value: valOrState(uc.total_users),
      subtitle: 'Across all 6 roles',
      icon: Users,
      color: 'purple',
      targetMenu: 'User Management',
    },
    {
      title: 'Pending Privileged Account Approvals',
      value: analyticsLoading ? '…' : pendingApprovalsError ? '—' : String(pendingApprovals.length),
      subtitle: 'Faculty Admin, HOD & Management',
      icon: ShieldCheck,
      color: 'orange',
      targetMenu: 'User Management',
      highlight: true,
    },
  ];

  const lifecycleStages = [
    { label: 'Submitted', count: Number(bs.submitted) || 0 },
    { label: 'Faculty Admin Verification', count: Number(bs.clarification_requested) || 0 },
    { label: 'HOD Review', count: Number(bs.admin_verified) || 0 },
    { label: 'Management Review', count: (Number(bs.management_pending) || 0) + (Number(bs.management_approved) || 0) + (Number(bs.management_rejected) || 0) + (Number(bs.management_clarification) || 0) },
    { label: 'Faculty Assignment', count: (Number(bs.hod_verified) || 0) + (Number(bs.assigned) || 0) },
    { label: 'Investigation', count: Number(bs.in_progress) || 0 },
    { label: 'Resolution Submitted', count: Number(analytics?.resolution_performance?.submitted) || 0 },
    { label: 'Awaiting Confirmation', count: Number(bs.awaiting_verification) || 0 },
    { label: 'Closed', count: Number(bs.closed) || 0 },
    { label: 'Reopened', count: Number(bs.reopened) || 0 },
    { label: 'Escalated', count: escalatedCount ?? 0 },
  ];

  // =====================================
  // RECENT COMPLAINTS (live from ComplaintContext)
  // =====================================

  const recentComplaints = (complaints || []).slice(0, 5).map((c) => ({
    id: c.complaint_code || c.id || '',
    title: c.title || '',
    department: c.department || c.department_name || 'N/A',
    submittedBy: c.submittedBy || c.student || c.submitterName || 'N/A',
    priority: c.priority || 'Medium',
    status: c.status || '',
  }));

  // =====================================
  // NAVIGATION
  // =====================================

  const handleNavigation = (menuName) => {
    setActiveMenu(menuName);
    setSidebarOpen(false);
    setSearchQuery('');
  };

  // =====================================
  // LOGOUT
  // =====================================

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  // =====================================
  // SEARCH FILTER
  // =====================================

  const filteredComplaints = recentComplaints.filter((complaint) => {
    const search = searchQuery.toLowerCase().trim();

    return (
      complaint.id.toLowerCase().includes(search) ||
      complaint.title.toLowerCase().includes(search) ||
      complaint.department.toLowerCase().includes(search) ||
      complaint.submittedBy.toLowerCase().includes(search) ||
      complaint.priority.toLowerCase().includes(search) ||
      complaint.status.toLowerCase().includes(search)
    );
  });

  // =====================================
  // STATUS STYLING
  // =====================================

  const getStatusClass = (status) => {
    if (status === 'Pending Verification') {
      return 'admin-status-pending';
    }

    if (status === 'In Progress') {
      return 'admin-status-progress';
    }

    if (status === 'Resolved') {
      return 'admin-status-resolved';
    }

    return '';
  };

  // =====================================
  // PRIORITY STYLING
  // =====================================

  const getPriorityClass = (priority) => {
    if (priority === 'High') {
      return 'admin-priority-high';
    }

    if (priority === 'Medium') {
      return 'admin-priority-medium';
    }

    if (priority === 'Low') {
      return 'admin-priority-low';
    }

    return '';
  };

  // =====================================
  // JSX
  // =====================================

  return (
    <div className="admin-dashboard">

      {/* MOBILE SIDEBAR OVERLAY */}

      {sidebarOpen && (
        <div
          className="admin-sidebar-overlay"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* SIDEBAR */}

      <aside
        className={`admin-sidebar ${
          sidebarOpen ? 'admin-sidebar-open' : ''
        }`}
      >

        {/* BRAND / LOGO */}

        <div className="admin-brand">

          <div className="admin-brand-icon">
            <ShieldCheck size={25} />
          </div>

          <div>
            <h2>Campus Resolve</h2>
            <span>ADMIN PORTAL</span>
          </div>

          <button
            type="button"
            className="admin-mobile-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={21} />
          </button>

        </div>

        {/* SIDEBAR LABEL */}

        <div className="admin-sidebar-label">
          ADMIN PANEL
        </div>

        {/* SIDEBAR NAVIGATION */}

        <nav className="admin-sidebar-menu">

          {menuItems.map((item) => {
            const Icon = item.icon;

            return (
              <button
                type="button"
                key={item.name}
                className={`admin-menu-item ${
                  activeMenu === item.name
                    ? 'admin-menu-active'
                    : ''
                }`}
                onClick={() => handleNavigation(item.name)}
              >

                <Icon size={19} />

                <span>{item.name}</span>

                {activeMenu === item.name && (
                  <ChevronRight
                    size={16}
                    className="admin-menu-arrow"
                  />
                )}

              </button>
            );
          })}

        </nav>

        {/* SIDEBAR BOTTOM */}

        <div className="admin-sidebar-bottom">

          {/* SETTINGS */}

          <button
            type="button"
            className={`admin-menu-item ${
              activeMenu === 'Settings'
                ? 'admin-menu-active'
                : ''
            }`}
            onClick={() => handleNavigation('Settings')}
          >
            <Settings size={19} />
            <span>Settings</span>
          </button>

          {/* LOGOUT */}

          <button
            type="button"
            className="admin-menu-item admin-logout"
            onClick={handleLogout}
          >
            <LogOut size={19} />
            <span>Logout</span>
          </button>

        </div>

      </aside>

      {/* MAIN AREA */}

      <main className="admin-main">

        {/* TOPBAR */}

        <header className="admin-topbar">

          {/* PAGE TITLE AND BREADCRUMB */}

          <div className="admin-header-title">

            <h2>
              {activeMenu === 'Dashboard'
                ? 'Dashboard'
                : activeMenu}
            </h2>

            <p>
              Campus Resolve / {activeMenu}
            </p>

          </div>

          {/* TOPBAR RIGHT */}

          <div className="admin-topbar-right">

            {/* MOBILE MENU BUTTON */}

            <button
              type="button"
              className="admin-mobile-menu"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              <Menu size={22} />
            </button>

            {/* SEARCH BAR */}

            <div className="admin-search">

              <Search size={18} />

              <input
                type="text"
                placeholder="Search anything..."
                value={searchQuery}
                onChange={(e) => {
                  const value = e.target.value;
                  setSearchQuery(value);
                  if (value.trim()) {
                    setActiveMenu('All Complaints');
                  }
                }}
                aria-label="Search complaints"
              />

            </div>

            {/* NOTIFICATIONS */}

            <ThemeToggle mode="portal" />

            <button
              type="button"
              className="admin-notification-btn"
              onClick={() => handleNavigation('Notifications')}
              aria-label={`Notifications${unreadNotificationCount > 0 ? `, ${unreadNotificationCount} unread` : ''}`}
            >
              <Bell size={20} />

              {unreadNotificationCount > 0 && <span className="admin-notification-dot" />}

            </button>

            {/* ADMIN PROFILE */}

            <div className="admin-profile">

              <div className="admin-profile-avatar">
                {getUserInitials(user, 'A', 1)}
              </div>

              <div className="admin-profile-info">
                <strong>{getUserFullName(user, 'Administrator')}</strong>
                <span>{user?.role || 'System Admin'}</span>
              </div>

            </div>

          </div>

        </header>

        {/* =====================================
            PAGE CONTENT
        ===================================== */}

        {activeMenu === 'Dashboard' ? (

          /* DASHBOARD */

          <div className="admin-content">

            {/* WELCOME SECTION */}

            <section className="admin-welcome">

              <div>

                <h1>
                  Admin Dashboard
                </h1>

                <p>
                  Welcome back! Here's an overview of the entire
                  complaint management system.
                </p>

              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="admin-date"
                  onClick={() => handleNavigation('User Management')}
                  aria-label="Open Pending Approvals"
                >
                  <Users size={17} />
                  Pending Approvals
                </button>
                <button
                  type="button"
                  className="admin-date"
                  onClick={() => handleNavigation('Reports & Analytics')}
                  aria-label="Open Reports and Analytics"
                >
                  <FileText size={17} />
                  System Overview
                </button>
              </div>

            </section>

            {/* SUMMARY CARDS */}

            <section className="admin-summary-grid">

              {summaryCards.map((card) => {
                const Icon = card.icon;

                return (
                  <button
                    type="button"
                    className="admin-summary-card"
                    key={card.title}
                    onClick={() => card.targetMenu && handleNavigation(card.targetMenu)}
                    style={{
                      textAlign: 'left',
                      cursor: card.targetMenu ? 'pointer' : 'default',
                      border: card.highlight ? '2px solid #f59e0b' : undefined,
                    }}
                  >

                    <div className="admin-card-top">

                      <div
                        className={`admin-card-icon ${card.color}`}
                      >
                        <Icon size={21} />
                      </div>

                    </div>

                    <h3>
                      {card.title}
                    </h3>

                    <div className="admin-card-value">
                      {card.value}
                    </div>

                    <p>
                      {card.subtitle}
                    </p>

                  </button>
                );
              })}

            </section>

            {/* RECENT COMPLAINTS */}

            <section className="admin-recent-section">

              <div className="admin-section-header">

                <div>

                  <h2>
                    Recent Complaints
                  </h2>

                  <p>
                    Latest complaints submitted across all departments.
                  </p>

                </div>

                <button
                  type="button"
                  className="admin-view-all"
                  onClick={() => handleNavigation('All Complaints')}
                >
                  View All
                  <ChevronRight size={17} />
                </button>

              </div>

              {/* COMPLAINT TABLE */}

              <div className="admin-table-wrapper">

                <table className="admin-table">

                  <thead>

                    <tr>
                      <th>Complaint ID</th>
                      <th>Complaint Title</th>
                      <th>Department</th>
                      <th>Submitted By</th>
                      <th>Priority</th>
                      <th>Status</th>
                    </tr>

                  </thead>

                  <tbody>

                    {filteredComplaints.length > 0 ? (

                      filteredComplaints.map((complaint) => (

                        <tr key={complaint.id}>

                          <td className="admin-complaint-id">
                            {complaint.id}
                          </td>

                          <td>
                            {complaint.title}
                          </td>

                          <td>
                            {complaint.department}
                          </td>

                          <td>
                            {complaint.submittedBy}
                          </td>

                          <td>

                            <span
                              className={getPriorityClass(
                                complaint.priority
                              )}
                            >
                              {complaint.priority}
                            </span>

                          </td>

                          <td>

                            <span
                              className={getStatusClass(
                                complaint.status
                              )}
                            >
                              {complaint.status}
                            </span>

                          </td>

                        </tr>

                      ))

                    ) : (

                      <tr>
                        <td
                          colSpan="6"
                          style={{ textAlign: 'center' }}
                        >
                          No complaints found.
                        </td>
                      </tr>

                    )}

                  </tbody>

                </table>

              </div>

            </section>

            {/* READ-ONLY COMPLAINT LIFECYCLE OVERVIEW */}
            <section className="admin-recent-section">
              <div className="admin-section-header">
                <div>
                  <h2>Complaint Lifecycle Overview</h2>
                  <p>Read-only institutional stage breakdown across the six-role workflow.</p>
                </div>
                <button type="button" className="admin-view-all" onClick={() => handleNavigation('All Complaints')}>
                  Drill Down <ChevronRight size={17} />
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
                {lifecycleStages.map((stage) => (
                  <button
                    type="button"
                    key={stage.label}
                    onClick={() => handleNavigation('All Complaints')}
                    style={{
                      background: 'var(--surface-2, #f8fafc)',
                      border: '1px solid var(--border, #e2e8f0)',
                      borderRadius: '8px',
                      padding: '12px',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontSize: '12px', color: 'var(--text-muted, #64748b)' }}>{stage.label}</div>
                    <strong style={{ fontSize: '20px', color: 'var(--text, #0f172a)' }}>{analyticsLoading ? '…' : stage.count}</strong>
                  </button>
                ))}
              </div>
            </section>

            {/* FOUR ANALYTICS CHARTS */}
            <section className="admin-recent-section">
              <div className="admin-section-header">
                <div>
                  <h2>Institutional Analytics Charts</h2>
                  <p>Live complaint trends, department comparison, status distribution, and six-role user breakdown.</p>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input type="date" aria-label="Trend start date" value={trendDateFrom} onChange={(e) => setTrendDateFrom(e.target.value)} style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
                  <input type="date" aria-label="Trend end date" value={trendDateTo} onChange={(e) => setTrendDateTo(e.target.value)} style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
                {/* Chart A: Complaint Trends */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
                  <h3 style={{ marginBottom: '10px' }}>A. Complaint Trends</h3>
                  {analyticsLoading ? <p>Loading...</p> : (analytics?.monthly_trend || []).length === 0 ? <p>No monthly trend data available.</p> : (
                    (analytics.monthly_trend || []).map((m) => {
                      const maxVal = Math.max(1, ...(analytics.monthly_trend || []).map((x) => Number(x.submitted || x.total || 0)));
                      const sub = Number(m.submitted || m.total || 0);
                      const cls = Number(m.closed || m.resolved_or_closed || 0);
                      return (
                        <div key={m.month} style={{ marginBottom: '8px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                            <span>{m.month}</span>
                            <span>Submitted: {sub} · Closed: {cls}</span>
                          </div>
                          <div style={{ background: 'var(--surface-2, #e2e8f0)', height: '8px', borderRadius: '4px', overflow: 'hidden', display: 'flex' }}>
                            <div style={{ width: `${(sub / maxVal) * 100}%`, background: '#4f46e5' }} />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Chart B: Department Comparison */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
                  <h3 style={{ marginBottom: '10px' }}>B. Department Comparison</h3>
                  {analyticsLoading ? <p>Loading...</p> : (analytics?.department_breakdown || []).length === 0 ? <p>No department comparison data available.</p> : (
                    (analytics.department_breakdown || []).map((d) => {
                      const totalD = Number(d.total || 0);
                      const resolvedD = Number(d.resolved_or_closed || d.resolved || 0);
                      const unresolvedD = Math.max(0, totalD - resolvedD);
                      const maxD = Math.max(1, ...(analytics.department_breakdown || []).map((x) => Number(x.total || 0)));
                      return (
                        <div key={d.department_name || d.department_code} style={{ marginBottom: '8px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                            <span>{d.department_code || d.department_name}</span>
                            <span>Total: {totalD} (Resolved: {resolvedD}, Open: {unresolvedD})</span>
                          </div>
                          <div style={{ background: 'var(--surface-2, #e2e8f0)', height: '8px', borderRadius: '4px', overflow: 'hidden' }}>
                            <div style={{ width: `${(totalD / maxD) * 100}%`, height: '100%', background: '#0ea5e9' }} />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Chart C: Complaint Status Distribution */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
                  <h3 style={{ marginBottom: '10px' }}>C. Complaint Status Distribution</h3>
                  {Object.entries(bs).filter(([, cnt]) => Number(cnt) > 0).length === 0 ? (
                    <p>No status distribution data available.</p>
                  ) : (
                    Object.entries(bs)
                      .filter(([, cnt]) => Number(cnt) > 0)
                      .map(([st, cnt]) => {
                        const denom = Math.max(1, Number(ct.total) || 1);
                        return (
                          <div key={st} style={{ marginBottom: '8px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                              <span>{st}</span>
                              <strong>{cnt}</strong>
                            </div>
                            <div style={{ background: 'var(--surface-2, #e2e8f0)', height: '8px', borderRadius: '4px', overflow: 'hidden' }}>
                              <div style={{ width: `${(Number(cnt) / denom) * 100}%`, height: '100%', background: '#10b981' }} />
                            </div>
                          </div>
                        );
                      })
                  )}
                </div>

                {/* Chart D: User Role Distribution */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
                  <h3 style={{ marginBottom: '10px' }}>D. User Role Distribution</h3>
                  {roleDistribution.length === 0 ? (
                    <p>Loading role distribution...</p>
                  ) : (
                    roleDistribution.map((r) => {
                      const maxR = Math.max(1, ...roleDistribution.map((x) => x.count));
                      return (
                        <div key={r.role} style={{ marginBottom: '8px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                            <span>{r.role}</span>
                            <strong>{r.count}</strong>
                          </div>
                          <div style={{ background: 'var(--surface-2, #e2e8f0)', height: '8px', borderRadius: '4px', overflow: 'hidden' }}>
                            <div style={{ width: `${(r.count / maxR) * 100}%`, height: '100%', background: '#8b5cf6' }} />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </section>

            {/* RECENT SYSTEM ACTIVITY & SYSTEM HEALTH */}
            <section className="admin-recent-section">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
                <div>
                  <h2 style={{ marginBottom: '8px' }}>Recent System Activity</h2>
                  {recentNotifications.length === 0 && pendingApprovals.length === 0 ? (
                    <p>No recent system activity recorded.</p>
                  ) : (
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '8px' }}>
                      {pendingApprovals.slice(0, 3).map((p) => (
                        <li key={`pending-${p.id}`} style={{ padding: '8px 10px', background: 'var(--warning-bg, #fffbeb)', border: '1px solid var(--warning, #fde68a)', color: 'var(--text, #172033)', borderRadius: '6px', fontSize: '13px' }}>
                          <strong>{p.full_name}</strong> ({p.role}) registered — pending approval · {p.created_at ? new Date(p.created_at).toLocaleString('en-GB') : ''}
                        </li>
                      ))}
                      {recentNotifications.map((n) => (
                        <li key={`notif-${n.id}`} style={{ padding: '8px 10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)', color: 'var(--text, #172033)', borderRadius: '6px', fontSize: '13px' }}>
                          <strong>{n.title || n.notification_type}</strong> — {n.message} · {n.created_at ? new Date(n.created_at).toLocaleString('en-GB') : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h2 style={{ marginBottom: '8px' }}>System Health</h2>
                  <div style={{ display: 'grid', gap: '8px' }}>
                    {[
                      ['Backend API', healthChecks.api],
                      ['Database', healthChecks.database],
                      ['Authentication', healthChecks.auth],
                      ['Background Scheduler', healthChecks.scheduler],
                      ['File Storage', healthChecks.storage],
                      ['Resolve AI', healthChecks.ai],
                    ].map(([svc, state]) => {
                      const ok = ['Healthy', 'Connected', 'Verified', 'Active', 'Configured', 'Enabled'].includes(state);
                      const isDisabled = state === 'Disabled';
                      return (
                        <div key={svc} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)', borderRadius: '6px', fontSize: '13px', color: 'var(--text, #172033)' }}>
                          <span><Server size={14} style={{ marginRight: '6px', verticalAlign: 'middle' }} />{svc}</span>
                          <strong style={{ color: ok ? 'var(--success-text, #166534)' : isDisabled ? 'var(--text-muted, #475569)' : 'var(--danger-text, #991b1b)' }}>{state}</strong>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* RESOLVE AI INSTITUTIONAL INSIGHTS & DEADLINE INTELLIGENCE */}
            <section className="admin-recent-section">
              <div className="admin-section-header">
                <div>
                  <h2>Resolve AI Institutional Insights</h2>
                  <p>Advisory interpretation of real database analytics, overdue commitments, and escalation patterns.</p>
                </div>
                <button
                  type="button"
                  className="admin-view-all"
                  onClick={handleLoadAiInsights}
                  disabled={aiInsightsLoading}
                >
                  {aiInsightsLoading ? 'Analyzing...' : 'Generate AI Insights'}
                </button>
              </div>
              {aiInsightsError && (
                <p style={{ color: 'var(--warning-text, #92400e)', background: 'var(--warning-bg, #fef3c7)', border: '1px solid var(--border, #e2e8f0)', padding: '10px 12px', borderRadius: '8px', fontSize: '13px' }}>
                  {aiInsightsError}
                </p>
              )}
              {aiInsights?.insights && (
                <div style={{ display: 'grid', gap: '8px', fontSize: '13px', background: 'var(--surface-2, #f8fafc)', color: 'var(--text, #172033)', padding: '12px', borderRadius: '8px', border: '1px solid var(--border, #e2e8f0)' }}>
                  <div><strong>Resolution-Time Patterns:</strong> {aiInsights.insights.resolutionTimePatterns}</div>
                  {aiInsights.insights.recurringCategories?.length > 0 && (
                    <div><strong>Recurring Categories:</strong> {aiInsights.insights.recurringCategories.join('; ')}</div>
                  )}
                  {aiInsights.insights.attentionAreas?.length > 0 && (
                    <div><strong>Attention Areas:</strong> {aiInsights.insights.attentionAreas.join('; ')}</div>
                  )}
                  {aiInsights.deadlines?.overdueSummary && (
                    <div><strong>Deadline &amp; Escalation Summary:</strong> {aiInsights.deadlines.overdueSummary}</div>
                  )}
                </div>
              )}
            </section>

          </div>

        ) : activeMenu === 'All Complaints' ? (

          /* ALL COMPLAINTS */

          <AllComplaints globalSearchQuery={searchQuery} />

        ) : activeMenu === 'Audit Logs' ? (

          /* AUDIT LOGS */

          <AdminAuditLogs />

        ) : activeMenu === 'User Management' ? (

          /* USER MANAGEMENT */

          <UserManagement />

        ) : activeMenu === 'Department Management' ? (

          /* DEPARTMENT MANAGEMENT */

          <DepartmentManagement />

        ) : activeMenu === 'Reports & Analytics' ? (

          /* REPORTS & ANALYTICS */

          <ReportsAnalytics />

        ) : activeMenu === 'Notifications' ? (

          /* NOTIFICATIONS */

          <AdminNotifications onViewComplaint={handleViewComplaint} />

        ) : activeMenu === 'Settings' ? (

          /* SETTINGS */

          <AdminSettings />

        ) : (

          /* OTHER ADMIN SECTIONS */

          <div className="admin-placeholder">

            <div className="admin-placeholder-icon">
              <ClipboardList size={40} />
            </div>

            <h2>
              {activeMenu}
            </h2>

            <p>
              This section will be implemented in the upcoming
              development steps.
            </p>

          </div>

        )}

      </main>

      <ResolveAIAssistant />
    </div>
  );
}

export default AdminDashboard;