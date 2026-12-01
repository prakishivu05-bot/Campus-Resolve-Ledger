import { applyPortalAppearance, getPortalAppearancePreference } from '../utils/portalAppearance';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { useComplaints } from '../context/useComplaints';
import api from '../utils/api';

import {
  ShieldCheck,
  LayoutDashboard,
  ClipboardList,
  ClipboardCheck,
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
} from 'lucide-react';

import '../AdminDashboard.css';

import ComplaintVerification from './ComplaintVerification';
import AllComplaints from './AllComplaints';
import AssignComplaints from './AssignComplaints';
import UserManagement from './UserManagement';
import DepartmentManagement from './DepartmentManagement';
import ReportsAnalytics from './ReportsAnalytics';
import AdminNotifications from './AdminNotifications';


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
                    <option>Dashboard</option><option>Complaint Verification</option><option>Notifications</option>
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

  useEffect(() => {
    if (!user?.id) {
      setAnalytics(null);
      return;
    }
    if (activeMenu !== 'Dashboard') return;
    let cancelled = false;
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    api.get('/analytics/admin')
      .then((res) => {
        if (!cancelled) setAnalytics(res?.data || null);
      })
      .catch((err) => {
        if (!cancelled) {
          setAnalytics(null);
          setAnalyticsError(err.message || 'Failed to load analytics.');
        }
      })
      .finally(() => {
        if (!cancelled) setAnalyticsLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeMenu, user?.id]);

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
    { name: 'Complaint Verification', icon: ClipboardCheck },
    { name: 'All Complaints', icon: ClipboardList },
    { name: 'Assign Complaints', icon: UserCheck },
    { name: 'User Management', icon: Users },
    { name: 'Department Management', icon: Building2 },
    { name: 'Reports & Analytics', icon: BarChart3 },
    { name: 'Notifications', icon: Bell },
  ];

  // =====================================
  // DASHBOARD SUMMARY CARDS (live data)
  // =====================================

  const ct = analytics?.complaint_totals || {};
  const uc = analytics?.user_counts || {};

  const summaryCards = [
    {
      title: 'Total Complaints',
      value: analyticsLoading ? '…' : analyticsError ? '—' : String(ct.total ?? 0),
      subtitle: 'Across all departments',
      icon: ClipboardList,
      color: 'purple',
    },
    {
      title: 'Pending Verification',
      value: analyticsLoading
        ? '…'
        : analyticsError
          ? '—'
          : String((Number(ct.by_status?.submitted) || 0) + (Number(ct.by_status?.under_review) || 0)),
      subtitle: 'Awaiting admin review',
      icon: Clock,
      color: 'orange',
    },
    {
      title: 'In Progress',
      value: analyticsLoading ? '…' : analyticsError ? '—' : String(ct.by_status?.in_progress ?? 0),
      subtitle: 'Currently being resolved',
      icon: TrendingUp,
      color: 'blue',
    },
    {
      title: 'Resolved Complaints',
      value: analyticsLoading ? '…' : analyticsError ? '—' : String(ct.resolved_or_closed ?? 0),
      subtitle: 'Successfully completed',
      icon: CheckCircle2,
      color: 'green',
    },
    {
      title: 'High Priority',
      value: analyticsLoading ? '…' : analyticsError ? '—' : String(ct.by_severity?.high ?? 0),
      subtitle: 'Require immediate attention',
      icon: AlertCircle,
      color: 'red',
    },
    {
      title: 'Registered Users',
      value: analyticsLoading ? '…' : analyticsError ? '—' : String(uc.total_users ?? 0),
      subtitle: 'Across all user roles',
      icon: Users,
      color: 'teal',
    },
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
                A
              </div>

              <div className="admin-profile-info">
                <strong>Administrator</strong>
                <span>System Admin</span>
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

              <button
                type="button"
                className="admin-date"
                onClick={() => handleNavigation('Reports & Analytics')}
                aria-label="Open Reports and Analytics"
              >
                <FileText size={17} />
                System Overview
              </button>

            </section>

            {/* SUMMARY CARDS */}

            <section className="admin-summary-grid">

              {summaryCards.map((card) => {
                const Icon = card.icon;

                return (
                  <div
                    className="admin-summary-card"
                    key={card.title}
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

                  </div>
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

          </div>

        ) : activeMenu === 'Complaint Verification' ? (

          /* COMPLAINT VERIFICATION */

          <ComplaintVerification />

        ) : activeMenu === 'All Complaints' ? (

          /* ALL COMPLAINTS */

          <AllComplaints globalSearchQuery={searchQuery} />

        ) : activeMenu === 'Assign Complaints' ? (

          /* ASSIGN COMPLAINTS */

          <AssignComplaints />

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

    </div>
  );
}

export default AdminDashboard;