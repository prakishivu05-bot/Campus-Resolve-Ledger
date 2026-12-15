import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { useComplaints } from '../context/useComplaints';
import api from '../utils/api';
import ResolveAIAssistant from '../components/ai/ResolveAIAssistant';
import ThemeToggle from '../components/ui/ThemeToggle';
import {
  getUserFirstName,
  getUserFullName,
  getUserInitials,
} from '../utils/user-display';

import {
  ShieldCheck,
  LayoutDashboard,
  PlusCircle,
  ClipboardList,
  History,
  Bell,
  UserRound,
  Settings as SettingsIcon,
  LogOut,
  Menu,
  X,
  Search,
  ChevronDown,
  CheckCircle2,
} from 'lucide-react';

import './StudentDashboard.css';

import SubmitComplaint from './SubmitComplaint';
import MyComplaints from './MyComplaints';
import IssueDetails from '../components/issues/IssueDetails';
import ComplaintHistory from './ComplaintHistory';
import Notifications from './Notifications';
import MyProfile from './MyProfile';
import SettingsPage from './Settings';

function StudentDashboard() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const {
    complaints = [],
    loading,
    error,
    fetchComplaints,
    unreadNotificationCount = 0,
  } = useComplaints();

  const [activeMenu, setActiveMenu] = useState('Dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedComplaint, setSelectedComplaint] = useState(null);
  const [globalSearchTerm, setGlobalSearchTerm] = useState('');
  const [studentAnalytics, setStudentAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState(null);

  useEffect(() => {
    if (!user?.id) {
      setStudentAnalytics(null);
      return;
    }
    if (activeMenu !== 'Dashboard') return;
    let cancelled = false;
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    api.get('/analytics/student')
      .then((res) => {
        if (!cancelled) setStudentAnalytics(res?.data || null);
      })
      .catch((err) => {
        if (!cancelled) {
          setStudentAnalytics(null);
          setAnalyticsError(err.message || 'Failed to load student analytics.');
        }
      })
      .finally(() => {
        if (!cancelled) setAnalyticsLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeMenu, user?.id]);

  // Keep selected complaint synchronized with backend complaint state
  useEffect(() => {
    if (selectedComplaint && complaints) {
      const updated = complaints.find(
        (c) => c.id === selectedComplaint.id || c.numericId === selectedComplaint.numericId
      );
      if (updated && (updated.rawStatus !== selectedComplaint.rawStatus || updated.status !== selectedComplaint.status)) {
        setSelectedComplaint(updated);
      }
    }
  }, [complaints]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  // Sidebar menu items
  const menuItems = [
    { name: 'Dashboard', icon: LayoutDashboard },
    { name: 'Submit Complaint', icon: PlusCircle },
    { name: 'My Complaints', icon: ClipboardList },
    { name: 'Complaint History', icon: History },
    { name: 'Notifications', icon: Bell },
  ];

  // Dynamic status counts from live /analytics/student
  const formatStuVal = (val) =>
    analyticsLoading ? '…' : analyticsError ? '—' : String(val ?? 0).padStart(2, '0');

  const totalCount = studentAnalytics?.total;

  const pendingCount = studentAnalytics?.by_status
    ? (studentAnalytics.by_status.submitted || 0) +
      (studentAnalytics.by_status.under_review || 0) +
      (studentAnalytics.by_status.clarification_requested || 0) +
      (studentAnalytics.by_status.admin_verified || 0)
    : undefined;

  const progressCount = studentAnalytics?.by_status
    ? (studentAnalytics.by_status.hod_verified || 0) +
      (studentAnalytics.by_status.management_pending || 0) +
      (studentAnalytics.by_status.management_approved || 0) +
      (studentAnalytics.by_status.management_clarification || 0) +
      (studentAnalytics.by_status.assigned || 0) +
      (studentAnalytics.by_status.in_progress || 0) +
      (studentAnalytics.by_status.awaiting_verification || 0) +
      (studentAnalytics.by_status.reopened || 0)
    : undefined;

  const resolvedCount = studentAnalytics?.resolved_or_closed;

  // Dashboard statistics
  const statistics = [
    {
      title: 'Total Complaints',
      count: formatStuVal(totalCount),
      description: 'Complaints submitted so far',
      icon: ClipboardList,
      type: 'total-icon',
    },
    {
      title: 'Pending',
      count: formatStuVal(pendingCount),
      description: 'Awaiting action',
      icon: History,
      type: 'pending-icon',
    },
    {
      title: 'In Progress',
      count: formatStuVal(progressCount),
      description: 'Currently being addressed',
      icon: SettingsIcon,
      type: 'progress-icon',
    },
    {
      title: 'Resolved',
      count: formatStuVal(resolvedCount),
      description: 'Successfully resolved',
      icon: CheckCircle2,
      type: 'resolved-icon',
    },
  ];

  // Handle sidebar navigation
  const handleNavigation = (menuName) => {
    setActiveMenu(menuName);
    setSidebarOpen(false);
  };

  // Open selected complaint details
  const handleViewDetails = (complaint) => {
    setSelectedComplaint(complaint);
    setActiveMenu('Complaint Details');
    setSidebarOpen(false);
  };

  // Global header search: search complaint ID, title, or category.
  const handleGlobalSearch = (event) => {
    if (event.key === 'Enter') {
      const query = globalSearchTerm.trim();
      if (!query) return;
      setActiveMenu('My Complaints');
      setSidebarOpen(false);
    }
  };

  // Status badge styling
  const getStatusClass = (status) => {
    if (!status) return '';
    const s = String(status).toLowerCase();
    if (s.includes('pending') || s.includes('submitted') || s.includes('review')) return 'status-pending';
    if (s.includes('progress') || s.includes('assigned') || s.includes('verification') || s.includes('reopen')) return 'status-progress';
    if (s.includes('resolved') || s.includes('closed')) return 'status-resolved';
    return '';
  };

  return (
    <div className="student-dashboard">

      {/* SIDEBAR */}
      <aside
        className={`student-sidebar ${
          sidebarOpen ? 'sidebar-open' : ''
        }`}
      >

        {/* BRAND */}
        <div className="student-sidebar-brand">

          <div className="student-brand-icon">
            <ShieldCheck size={24} />
          </div>

          <div>
            <h2>Campus Resolve</h2>
            <span>STUDENT PORTAL</span>
          </div>

          <button
            className="sidebar-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={20} />
          </button>

        </div>

        {/* NAVIGATION LABEL */}
        <div className="student-nav-label">
          WORKSPACE
        </div>

        {/* SIDEBAR NAVIGATION */}
        <nav className="student-navigation">

          {menuItems.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.name}
                className={`student-nav-item ${
                  activeMenu === item.name ||
                  (activeMenu === 'Complaint Details' &&
                    item.name === 'My Complaints')
                    ? 'active'
                    : ''
                }`}
                onClick={() => handleNavigation(item.name)}
              >
                <Icon size={19} />
                <span>{item.name}</span>
              </button>
            );
          })}

        </nav>

        {/* BOTTOM NAVIGATION */}
        <div className="student-sidebar-bottom">

          {/* MY PROFILE */}
          <button
            className={`student-nav-item ${
              activeMenu === 'Profile' ? 'active' : ''
            }`}
            onClick={() => handleNavigation('Profile')}
          >
            <UserRound size={19} />
            <span>My Profile</span>
          </button>

          {/* SETTINGS */}
          <button
            className={`student-nav-item ${
              activeMenu === 'Settings' ? 'active' : ''
            }`}
            onClick={() => handleNavigation('Settings')}
          >
            <SettingsIcon size={19} />
            <span>Settings</span>
          </button>

          {/* LOGOUT */}
          <button
            className="student-nav-item logout-item"
            onClick={handleLogout}
          >
            <LogOut size={19} />
            <span>Logout</span>
          </button>

        </div>

        {/* USER PROFILE */}
        <div className="student-sidebar-profile">

          <div className="student-avatar">
            {getUserInitials(user, 'S')}
          </div>

          <div className="student-profile-info">
            <strong>{getUserFullName(user, 'Student')}</strong>
            <span>{user?.student_identifier || user?.role || 'Student'}</span>
          </div>

          <ChevronDown size={17} />

        </div>

      </aside>

      {/* MAIN CONTENT */}
      <main className="student-main">

        {/* TOP HEADER */}
        <header className="student-topbar">

          <div className="student-topbar-left">

            <button
              className="mobile-menu-button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              <Menu size={22} />
            </button>

            <div>
              <h2>
                {activeMenu === 'Profile'
                  ? 'My Profile'
                  : activeMenu}
              </h2>

              <p>
                Campus Resolve / {activeMenu === 'Profile'
                  ? 'My Profile'
                  : activeMenu}
              </p>
            </div>

          </div>

          <div className="student-topbar-right">

            <div className="student-search">
              <Search size={17} />

              <input
                type="search"
                placeholder="Search complaints by title, ID or category..."
                value={globalSearchTerm}
                onChange={(event) => setGlobalSearchTerm(event.target.value)}
                onKeyDown={handleGlobalSearch}
                aria-label="Search student complaints"
              />
            </div>

            <ThemeToggle mode="portal" />

            <button
              className="student-notification-button"
              onClick={() => handleNavigation('Notifications')}
              aria-label={`Notifications, ${unreadNotificationCount} unread`}
            >
              <Bell size={20} />
              {unreadNotificationCount > 0 && <span />}
            </button>

            <button
               type="button"
                className="student-topbar-avatar"
                  onClick={() => handleNavigation('Profile')}
                  aria-label="Open student profile"
                    title="My Profile"
>
  {getUserInitials(user, 'S')}
</button>

          </div>

        </header>

        {/* PAGE CONTENT */}
        <div className="student-content">

          {/* SUBMIT COMPLAINT */}
          {activeMenu === 'Submit Complaint' ? (

            <SubmitComplaint onSuccess={() => setActiveMenu('My Complaints')} />

          ) : activeMenu === 'My Complaints' ? (

            /* MY COMPLAINTS */
            <MyComplaints
              onViewDetails={handleViewDetails}
              initialSearchTerm={globalSearchTerm}
            />

          ) : activeMenu === 'Complaint History' ? (

            /* COMPLAINT HISTORY */
            <ComplaintHistory
              onViewDetails={handleViewDetails}
            />

          ) : activeMenu === 'Notifications' ? (

            /* NOTIFICATIONS */
            <Notifications
              onViewComplaint={(codeOrId) => {
                const found = complaints.find(
                  (c) => c.id === codeOrId || c.complaint_code === codeOrId || c.numericId === Number(codeOrId)
                );
                if (found) {
                  handleViewDetails(found);
                }
              }}
            />

          ) : activeMenu === 'Profile' ? (

            /* MY PROFILE */
            <MyProfile />

          ) : activeMenu === 'Settings' ? (

            /* SETTINGS */
            <SettingsPage />

          ) : activeMenu === 'Complaint Details' ? (

            /* REUSABLE ISSUE DETAILS */
            <IssueDetails
              issue={selectedComplaint}
              role="Student"
              onBack={() => handleNavigation('My Complaints')}
              onVerifyResolution={async () => {
                await fetchComplaints();
              }}
              onReopenIssue={async (updatedIssue) => {
                if (updatedIssue) {
                  setSelectedComplaint((prev) =>
                    prev ? { ...prev, ...updatedIssue } : prev
                  );
                }
                await fetchComplaints();
              }}
            />

          ) : activeMenu === 'Dashboard' ? (

            /* DASHBOARD HOME */
            <>

              {/* WELCOME SECTION */}
              <div className="student-welcome">

                <div>
                  <h1>Welcome back, {getUserFirstName(user, 'Student')}! 👋</h1>

                  <p>
                    Here's what's happening with your campus concerns today.
                  </p>
                </div>

                <button
                  className="new-complaint-btn"
                  onClick={() => handleNavigation('Submit Complaint')}
                >
                  <PlusCircle size={17} />
                  New Complaint
                </button>

              </div>

              {/* STATISTICS CARDS */}
              {analyticsError && (
                <div role="alert" className="crl-inline-alert">
                  <span>{analyticsError}</span>
                  <button
                    type="button"
                    className="view-all-btn"
                    onClick={() => {
                      setAnalyticsError(null);
                      fetchComplaints?.();
                    }}
                  >
                    Retry
                  </button>
                </div>
              )}

              <div className="student-stats-grid">

                {statistics.map((stat) => {
                  const Icon = stat.icon;

                  return (
                    <div
                      className="student-stat-card"
                      key={stat.title}
                    >

                      <div className="stat-card-top">

                        <span className={`stat-icon ${stat.type}`}>
                          <Icon size={21} />
                        </span>

                        <span className="stat-label">
                          {stat.title}
                        </span>

                      </div>

                      <h2>{stat.count}</h2>

                      <p>{stat.description}</p>

                    </div>
                  );
                })}

              </div>

              {/* COMPLAINT ANALYSIS */}
              <div className="student-section" style={{ marginBottom: '20px' }}>
                <div className="student-section-heading">
                  <div>
                    <h2>Complaint Analysis</h2>
                    <p>Live severity distribution, resolution speed, and reopening metrics from your ledger.</p>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                  <div style={{ padding: '14px', borderRadius: '10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)' }}>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted, #64748b)' }}>High / Critical Severity</span>
                    <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--danger-text, #dc2626)', marginTop: '4px' }}>
                      {analyticsLoading ? '…' : (studentAnalytics?.by_severity?.high ?? 0)}
                    </div>
                  </div>
                  <div style={{ padding: '14px', borderRadius: '10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)' }}>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted, #64748b)' }}>Medium Severity</span>
                    <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--warning-text, #d97706)', marginTop: '4px' }}>
                      {analyticsLoading ? '…' : (studentAnalytics?.by_severity?.medium ?? 0)}
                    </div>
                  </div>
                  <div style={{ padding: '14px', borderRadius: '10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)' }}>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted, #64748b)' }}>Low Severity</span>
                    <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--success-text, #16a34a)', marginTop: '4px' }}>
                      {analyticsLoading ? '…' : (studentAnalytics?.by_severity?.low ?? 0)}
                    </div>
                  </div>
                  <div style={{ padding: '14px', borderRadius: '10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)' }}>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted, #64748b)' }}>Avg Resolution Time</span>
                    <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text, #0f172a)', marginTop: '4px' }}>
                      {analyticsLoading
                        ? '…'
                        : studentAnalytics?.avg_resolution_hours !== null && studentAnalytics?.avg_resolution_hours !== undefined
                          ? `${studentAnalytics.avg_resolution_hours}h`
                          : 'N/A'}
                    </div>
                  </div>
                  <div style={{ padding: '14px', borderRadius: '10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)' }}>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted, #64748b)' }}>Reopened (Current / Total)</span>
                    <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--primary-text, #4f46e5)', marginTop: '4px' }}>
                      {analyticsLoading
                        ? '…'
                        : `${studentAnalytics?.reopen_metrics?.currently_reopened ?? 0} / ${studentAnalytics?.reopen_metrics?.ever_reopened ?? 0}`}
                    </div>
                  </div>
                </div>
              </div>

              {/* RECENT COMPLAINTS */}
              <div className="student-section">

                <div className="student-section-heading">

                  <div>
                    <h2>Recent Complaints</h2>

                    <p>
                      Keep track of your recently submitted concerns.
                    </p>
                  </div>

                  <button
                    className="view-all-btn"
                    onClick={() => handleNavigation('My Complaints')}
                  >
                    View All
                  </button>

                </div>

                <div className="student-table-container">

                  <table className="student-complaints-table">

                    <thead>
                      <tr>
                        <th>Complaint ID</th>
                        <th>Complaint</th>
                        <th>Category</th>
                        <th>Date Submitted</th>
                        <th>Status</th>
                      </tr>
                    </thead>

                    <tbody>

                      {loading && complaints.length === 0 ? (
                        <tr>
                          <td colSpan="5" style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                            Loading complaints from ledger...
                          </td>
                        </tr>
                      ) : error && complaints.length === 0 ? (
                        <tr>
                          <td colSpan="5" style={{ textAlign: 'center', padding: '24px', color: '#dc2626' }}>
                            {error}
                          </td>
                        </tr>
                      ) : complaints.length === 0 ? (
                        <tr>
                          <td colSpan="5" style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                            No complaints submitted yet. Use "Submit Complaint" to report an issue.
                          </td>
                        </tr>
                      ) : (
                        complaints.slice(0, 5).map((complaint) => (
                          <tr
                            key={complaint.id}
                            onClick={() => handleViewDetails(complaint)}
                            style={{ cursor: 'pointer' }}
                          >
                            <td className="complaint-id">
                              {complaint.id}
                            </td>

                            <td>{complaint.title}</td>

                            <td>{complaint.category}</td>

                            <td>{complaint.date || complaint.submittedDate}</td>

                            <td>
                              <span
                                className={`status-badge ${getStatusClass(
                                  complaint.status
                                )}`}
                              >
                                {String(complaint.rawStatus || '').toLowerCase() === 'awaiting_verification'
                                  ? 'Solved — Confirm Now'
                                  : String(complaint.rawStatus || '').toLowerCase() === 'reopened'
                                    ? 'Reopened — In Progress'
                                    : complaint.status}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}

                    </tbody>

                  </table>

                </div>

              </div>

              {/* INFORMATION CARDS */}
              <div className="student-bottom-grid">

                <div className="student-info-card">

                  <div className="info-card-icon">
                    <ShieldCheck size={23} />
                  </div>

                  <h3>Your Voice Matters</h3>

                  <p>
                    Every complaint you submit helps us build a
                    more transparent and accountable campus.
                  </p>

                </div>

                <div className="student-info-card">

                  <div className="info-card-icon notification-info-icon">
                    <Bell size={23} />
                  </div>

                  <h3>Stay Updated</h3>

                  <p>
                    Keep checking your notifications for updates
                    about your submitted complaints.
                  </p>

                </div>

              </div>

            </>

          ) : (

            /* OTHER SECTIONS PLACEHOLDER */
            <div className="student-placeholder">

              <ShieldCheck size={42} />

              <h2>{activeMenu}</h2>

              <p>
                Your {activeMenu.toLowerCase()} section will appear here.
                We're building your dashboard step by step.
              </p>

            </div>

          )}

        </div>

      </main>

      {/* MOBILE SIDEBAR OVERLAY */}
      {sidebarOpen && (

        <div
          className="student-sidebar-overlay"
          onClick={() => setSidebarOpen(false)}
        ></div>

      )}

      <ResolveAIAssistant complaintId={activeMenu === 'Complaint Details' ? selectedComplaint?.numericId || selectedComplaint?.id : null} />
    </div>
  );
}

export default StudentDashboard;