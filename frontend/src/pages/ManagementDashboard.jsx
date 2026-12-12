import { applyPortalAppearance } from '../utils/portalAppearance';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { api } from '../utils/api';
import { listManagementRequests, decideManagementRequest } from '../utils/lifecycle-api';
import {
  ShieldCheck, LayoutDashboard, ClipboardList, AlertTriangle, History,
  BarChart3, Bell, Settings, LogOut, Menu, X, Search, ChevronRight,
  Clock3, CheckCircle2, TrendingUp, Building2, Eye, Filter,
  CalendarDays, ArrowUpRight, CircleAlert, Download, RefreshCw,
  UserRound, Activity, Check, ClipboardCheck, RotateCcw, MessageSquareText,
} from 'lucide-react';
import { useComplaints } from '../context/useComplaints';
import { UnifiedReportingPanel, RepeatedClustersWidget } from '../components/common/Phase2Panels';
import ThemeToggle from '../components/ui/ThemeToggle';
import './ManagementDashboard.css';

const EMPTY_COMPLAINTS = Object.freeze([]);
// Capture a stable reference time once at module load; never read the clock during render.
const REFERENCE_NOW = Date.now();

const mapManagementRequestRecord = (req) => {
  const decisionState = req.decision || req.status;
  return {
    id: req.complaint_id || req.id,
    requestId: req.id,
    complaintId: req.complaint_id,
    title: req.complaint_title || req.title || `Complaint #${req.complaint_id}`,
    department: req.department_code || req.department_name || req.department || '—',
    submitter: req.requested_by_name || req.reporter_name || 'HOD',
    priority: req.priority_level || req.priority || 'Medium',
    status: req.complaint_status || req.status || 'Escalated to Management',
    category: req.category || 'Management Support Request',
    description: req.support_details || req.request_reason || req.hod_remarks || req.description || '',
    createdAt: req.created_at,
    updatedAt: req.updated_at || req.decided_at || req.created_at,
    escalatedTo: 'Management',
    escalatedToRole: 'Management',
    isEscalatedToManagement: true,
    isEscalated: true,
    managementReviewStatus: decisionState,
    managementDecisionLabel: decisionState === 'approved' ? 'Approved by Management' : decisionState === 'rejected' ? 'Rejected by Management' : decisionState === 'clarification_requested' ? 'Clarification Requested' : '',
    managementDecisionRemarks: req.decision_notes || '',
    managementDecisionAt: req.decided_at || null,
    sanctionedAmount: req.sanctioned_amount ?? '',
    sanctionedResources: req.sanctioned_resources || '',
    releaseDetails: req.release_details || '',
    aiDeadline: req.ai_deadline || req.student_deadline || null,
    hodDeadline: req.hod_deadline || req.commitment_deadline || null,
    assignedDeadline: req.deadline || req.commitment_deadline || req.ai_deadline || null,
    commitmentAssignedBy: req.commitment_assigned_by_name || req.commitment_assigned_by_role || '',
    isDemo: false,
  };
};

const getText = (...values) => values.find((value) => value !== undefined && value !== null && String(value).trim() !== '') ?? '';
const roleIsManagement = (value) => String(value || '').toLowerCase().includes('management');
const isManagementAssigned = (item) => {
  const roles = [item.assignedToRole, item.assigneeRole, item.assignedRole, item.currentOwnerRole];
  const names = [item.assignedTo, item.assignee, item.assignedToName, item.currentOwner];
  return roles.some(roleIsManagement) || names.some((name) => String(name || '').toLowerCase() === 'management');
};
const isManagementEscalated = (item) => {
  const roles = [item.escalatedToRole, item.escalationRole];
  const names = [item.escalatedTo, item.escalatedToName];
  const text = `${item.escalation || ''} ${item.route || ''} ${item.assignmentType || ''}`.toLowerCase();
  return roles.some(roleIsManagement) || names.some((name) => String(name || '').toLowerCase() === 'management') ||
    item.isEscalatedToManagement === true || (item.isEscalated === true && text.includes('management')) ||
    (String(item.status || '').toLowerCase().includes('escalat') && !item.escalatedToRole && !item.escalatedTo && !item.escalatedToName);
};
const statusTone = (status = '') => {
  const value = status.toLowerCase();
  if (value.includes('resolved') || value.includes('closed') || value.includes('completed')) return 'success';
  if (value.includes('progress') || value.includes('working')) return 'info';
  if (value.includes('escalat') || value.includes('reject') || value.includes('overdue')) return 'danger';
  if (value.includes('pending') || value.includes('verification') || value.includes('review')) return 'warning';
  return 'neutral';
};
const priorityTone = (priority = '') => String(priority).toLowerCase() === 'high' ? 'danger' : String(priority).toLowerCase() === 'medium' ? 'warning' : 'success';
const formatDate = (date) => {
  if (!date) return '—';
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? String(date) : parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};
const formatDateTime = (date) => {
  if (!date) return '—';
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? String(date) : parsed.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const latestHistoryEvent = (item) => {
  const events = Array.isArray(item.history) ? [...item.history] : [];
  events.sort((a, b) => new Date(b.date || b.timestamp || 0) - new Date(a.date || a.timestamp || 0));
  return events[0] || (item.managementDecisionLabel ? { action: item.managementDecisionLabel, description: item.managementDecisionRemarks, date: item.managementDecisionAt } : null);
};
const getComplaintTimeline = (item) => {
  const events = Array.isArray(item.history) ? [...item.history] : [];
  if (!events.length && item.managementDecisionLabel) events.push({ action: item.managementDecisionLabel, description: item.managementDecisionRemarks, performedBy: 'Management', date: item.managementDecisionAt });
  if (!events.length) events.push({ action: 'Complaint Submitted', description: `Complaint submitted by ${getText(item.submitter, item.student, item.studentName, item.submittedBy, 'the complainant')}.`, date: item.createdAt || item.submittedAt || item.submissionDate });
  return events.sort((a, b) => new Date(b.date || b.timestamp || 0) - new Date(a.date || a.timestamp || 0));
};

function ManagementSettings() {
  const defaults = {
    name: 'Management Officer', email: 'management@campusresolve.edu', phone: '', language: 'English', timezone: 'Asia/Kolkata',
    emailNotifications: true, complaintAlerts: true, escalationAlerts: true, resolutionAlerts: true, weeklySummary: false,
    profileVisibility: 'Management and administrators', activityLog: true, twoFactor: false, sessionTimeout: '30',
    theme: 'Light', compactView: false,
  };
  const [tab, setTab] = useState('General');
  const [values, setValues] = useState(() => {
    try { return { ...defaults, ...JSON.parse(localStorage.getItem('campusResolveManagementSettings') || '{}') }; }
    catch { return defaults; }
  });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const update = (key, value) => { setValues((current) => ({ ...current, [key]: value })); setMessage(''); setError(''); };
  const tabs = [
    { name: 'General', icon: UserRound }, { name: 'Notifications', icon: Bell },
    { name: 'Privacy', icon: ShieldCheck }, { name: 'Security', icon: ShieldCheck }, { name: 'Appearance', icon: LayoutDashboard },
  ];
  const save = () => {
    if (tab === 'General') {
      if (!values.name.trim() || !values.email.trim() || !values.language || !values.timezone) { setError('Please complete all required fields marked with *.'); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) { setError('Please enter a valid email address.'); return; }
      const digits = values.phone.replace(/\D/g, '');
      if (values.phone.trim() && (digits.length < 10 || digits.length > 15)) { setError('If provided, the phone number must contain 10 to 15 digits.'); return; }
    }
    try { localStorage.setItem('campusResolveManagementSettings', JSON.stringify(values)); } catch { /* session-only fallback */ }
    applyPortalAppearance(values.theme, values.compactView);
    setError(''); setMessage('Your Management preferences have been saved on this device.');
  };
  const reset = () => { applyPortalAppearance('Light', false); setValues(defaults); try { localStorage.removeItem('campusResolveManagementSettings'); } catch { /* ignore storage errors */ } setError(''); setMessage('Settings have been reset to their defaults.'); };
  const toggle = (key, title, desc) => <div className="mg-setting-row" key={key}><div><strong>{title}</strong><p>{desc}</p></div><button type="button" role="switch" aria-checked={values[key]} className={`mg-switch ${values[key] ? 'on' : ''}`} onClick={() => update(key, !values[key])}><span /></button></div>;
  const field = (label, key, type = 'text') => <label className="mg-field" key={key}><span>{label.replace(' *', '')}{label.includes('*') && <b className="mg-required"> *</b>}</span><input type={type} required={label.includes('*')} value={values[key]} onChange={(e) => update(key, e.target.value)} /></label>;
  return <div className="mg-content mg-settings-page">
    <div className="mg-page-heading"><div><h1>Settings</h1><p>Manage your Management account, notifications and preferences.</p></div><div className="mg-heading-icon"><Settings size={22} /></div></div>
    {message && <div className="mg-message"><CheckCircle2 size={17} />{message}<button onClick={() => setMessage('')} aria-label="Dismiss">×</button></div>}
    {error && <div className="mg-error">{error}</div>}
    <div className="mg-settings-layout">
      <aside className="mg-settings-tabs">{tabs.map(({ name, icon: Icon }) => <button type="button" key={name} className={tab === name ? 'active' : ''} onClick={() => { setTab(name); setMessage(''); setError(''); }}><Icon size={17} />{name}<ChevronRight size={15} /></button>)}</aside>
      <section className="mg-settings-panel">
        {tab === 'General' && <><div className="mg-panel-title"><h2>General Settings</h2><p>Update your Management profile and regional preferences.</p></div><div className="mg-form-grid">{field('Management Name *', 'name')}{field('Email Address *', 'email', 'email')}{field('Phone Number (Optional)', 'phone', 'tel')}<label className="mg-field"><span>Language <b className="mg-required">*</b></span><select value={values.language} onChange={(e) => update('language', e.target.value)}><option>English</option><option>Kannada</option><option>Hindi</option></select></label><label className="mg-field"><span>Time Zone <b className="mg-required">*</b></span><select value={values.timezone} onChange={(e) => update('timezone', e.target.value)}><option value="Asia/Kolkata">India Standard Time (IST)</option><option value="UTC">UTC</option><option value="Asia/Dubai">Gulf Standard Time</option></select></label></div><div className="mg-role-info"><ShieldCheck size={18} /><span>Account role: <strong>Management</strong></span></div></>}
        {tab === 'Notifications' && <><div className="mg-panel-title"><h2>Notification Preferences</h2><p>Choose the updates you want to receive.</p></div>{toggle('emailNotifications', 'Email Notifications', 'Receive important system updates by email.')}{toggle('complaintAlerts', 'Assigned Complaint Alerts', 'Get notified when a complaint is assigned to Management.')}{toggle('escalationAlerts', 'Escalation Alerts', 'Receive alerts when a complaint is escalated to Management.')}{toggle('resolutionAlerts', 'Resolution Updates', 'Get notified when resolution progress changes.')}{toggle('weeklySummary', 'Weekly Summary', 'Receive a weekly overview of complaint activity.')}</>}
        {tab === 'Privacy' && <><div className="mg-panel-title"><h2>Privacy Settings</h2><p>Control the visibility of your account activity.</p></div><label className="mg-field"><span>Profile Visibility</span><select value={values.profileVisibility} onChange={(e) => update('profileVisibility', e.target.value)}><option>Management and administrators</option><option>All staff members</option></select></label>{toggle('activityLog', 'Activity Log', 'Keep a record of actions performed in the Management portal.')}<div className="mg-note"><ShieldCheck size={18} /><p>Complaint access is determined by assignment and escalation permissions. These preferences do not grant access to other complaints.</p></div></>}
        {tab === 'Security' && <><div className="mg-panel-title"><h2>Security Settings</h2><p>Configure additional safeguards for your account.</p></div>{toggle('twoFactor', 'Two-Factor Authentication', 'Enable an additional sign-in verification step (interface preview).')}<label className="mg-field mg-short-field"><span>Automatic Session Timeout</span><select value={values.sessionTimeout} onChange={(e) => update('sessionTimeout', e.target.value)}><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option><option value="120">2 hours</option></select></label><div className="mg-note"><ShieldCheck size={18} /><p>Actual password changes, two-factor verification and session expiry require backend authentication.</p></div></>}
        {tab === 'Appearance' && <><div className="mg-panel-title"><h2>Appearance</h2><p>Choose your preferred portal appearance.</p></div><div className="mg-theme-grid">{['Light', 'Dark', 'System Default'].map((theme) => <button type="button" key={theme} className={values.theme === theme ? 'selected' : ''} onClick={() => update('theme', theme)}><span>{theme === 'Light' ? '☀' : theme === 'Dark' ? '☾' : '◐'}</span><strong>{theme}</strong><small>{theme === 'Light' ? 'Clean and bright' : theme === 'Dark' ? 'Comfortable dark appearance' : 'Follow device preference'}</small>{values.theme === theme && <CheckCircle2 size={17} />}</button>)}</div>{toggle('compactView', 'Compact View', 'Use a more compact layout for tables and content.')}</>}
        <div className="mg-settings-actions"><button type="button" className="mg-btn secondary" onClick={reset}>Reset Defaults</button><button type="button" className="mg-btn primary" onClick={save}><CheckCircle2 size={16} />Save Changes</button></div>
      </section>
    </div>
    <p className="mg-settings-footnote">Settings are currently stored on this device for prototype purposes. Account-wide persistence can be connected with the backend.</p>
  </div>;
}

function ManagementDashboard() {
  const navigate = useNavigate();
  const context = useComplaints();
  const liveComplaints = Array.isArray(context?.complaints) ? context.complaints : EMPTY_COMPLAINTS;
  const updateComplaint = context?.updateComplaint;
  const [activeMenu, setActiveMenu] = useState('Dashboard');
  const [managementRequests, setManagementRequests] = useState([]);
  const [managementStats, setManagementStats] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [listSearch, setListSearch] = useState('');
  const [reportDepartmentFilter, setReportDepartmentFilter] = useState('All Departments');
  const [reportPeriodFilter, setReportPeriodFilter] = useState('All Time');
  const [selected, setSelected] = useState(null);
  const [selectedMode, setSelectedMode] = useState('view');
  const [historyFilter, setHistoryFilter] = useState('All Activity');
  const [statusFilter, setStatusFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [searchFocused, setSearchFocused] = useState(false);
  const [managementRemark, setManagementRemark] = useState('');
  const [escalationDecision, setEscalationDecision] = useState('');
  const [sanctionedAmount, setSanctionedAmount] = useState('');
  const [sanctionedResources, setSanctionedResources] = useState('');
  const [releaseDetails, setReleaseDetails] = useState('');
  const [targetReleaseDate, setTargetReleaseDate] = useState('');
  const [progressStatus, setProgressStatus] = useState('In Progress');
  const [notificationView, setNotificationView] = useState('All');
  const [readNotifications, setReadNotifications] = useState(() => {
    try { return JSON.parse(localStorage.getItem('campusResolveManagementReadNotifications') || '[]'); }
    catch { return []; }
  });
  const [toast, setToast] = useState('');

  const loadManagementData = async () => {
    try {
      const [reqs, stats] = await Promise.all([
        listManagementRequests().catch(() => []),
        api.get('/analytics/management').then((r) => r?.data || r).catch(() => null),
      ]);
      if (Array.isArray(reqs)) {
        setManagementRequests(reqs.map(mapManagementRequestRecord));
      }
      if (stats) {
        setManagementStats(stats);
      }
    } catch {
      // ignore load errors when offline/unauthenticated
    }
  };

  useEffect(() => {
    loadManagementData();
  }, []);

  const allRecords = useMemo(() => {
    const byId = new Map();
    liveComplaints.forEach((item) => byId.set(String(item.id), { ...item, isDemo: false }));
    managementRequests.forEach((req) => {
      const existing = byId.get(String(req.id));
      byId.set(String(req.id), existing ? { ...existing, ...req } : req);
    });
    return Array.from(byId.values());
  }, [liveComplaints, managementRequests]);
  const assigned = allRecords.filter((item) => isManagementAssigned(item) && !isManagementEscalated(item));
  const escalated = allRecords.filter(isManagementEscalated);
  const hasManagementActivity = (item) => {
    const events = Array.isArray(item.history) ? item.history : [];
    return isManagementAssigned(item) || isManagementEscalated(item) || Boolean(item.managementDecisionType || item.managementDecisionLabel || item.managementReviewStatus) || events.some((event) => /management|escalat|assigned to management/i.test(`${event.action || ''} ${event.description || ''} ${event.role || ''} ${event.performedBy || ''}`));
  };
  const historyRecords = allRecords.filter(hasManagementActivity).sort((a, b) => {
    const aEvent = latestHistoryEvent(a); const bEvent = latestHistoryEvent(b);
    return new Date(bEvent?.date || bEvent?.timestamp || b.updatedAt || b.createdAt || 0) - new Date(aEvent?.date || aEvent?.timestamp || a.updatedAt || a.createdAt || 0);
  });
  const historyMatches = (item) => {
    const status = String(item.status || '').toLowerCase(); const events = Array.isArray(item.history) ? item.history : [];
    if (historyFilter === 'Assigned') return isManagementAssigned(item) || events.some((event) => /assign/i.test(`${event.action || ''} ${event.description || ''}`));
    if (historyFilter === 'Escalated') return isManagementEscalated(item) || events.some((event) => /escalat/i.test(`${event.action || ''} ${event.description || ''}`));
    if (historyFilter === 'Decisions') return Boolean(item.managementDecisionType || item.managementDecisionLabel) || events.some((event) => /decision|approv|reject|resource|fund/i.test(`${event.action || ''} ${event.description || ''}`));
    if (historyFilter === 'Progress Updates') return events.some((event) => /progress|status updated|in progress/i.test(`${event.action || ''} ${event.description || ''}`));
    if (historyFilter === 'Resolved') return status.includes('resolved') || status.includes('completed') || events.some((event) => /resolv/i.test(`${event.action || ''} ${event.description || ''}`));
    if (historyFilter === 'Closed') return status.includes('closed') || events.some((event) => /closed|complaint closed/i.test(`${event.action || ''} ${event.description || ''}`));
    return true;
  };
  const managementRecords = allRecords.filter((item) => isManagementAssigned(item) || isManagementEscalated(item));
  const resolutionRecords = allRecords.filter((item) => {
    const status = String(item.status || '').toLowerCase();
    return status.includes('resolved') && !status.includes('closed') && item.resolutionVerified !== true;
  });
  const progressRecords = managementRecords.filter((item) => !['resolved', 'closed', 'completed'].some((term) => String(item.status || '').toLowerCase().includes(term)));
  const overdueProgressRecords = progressRecords.filter((item) => { const due = item.expectedResolutionDate || item.dueDate || item.targetDate; return due && !Number.isNaN(new Date(due).getTime()) && new Date(due).getTime() < REFERENCE_NOW; });
  const awaitingProgressRecords = progressRecords.filter((item) => { const latest = latestHistoryEvent(item); const stamp = latest?.date || latest?.timestamp || item.updatedAt || item.createdAt; return !stamp || (REFERENCE_NOW - new Date(stamp).getTime()) > 7 * 24 * 60 * 60 * 1000; });
  const visibleRecords = activeMenu === 'Escalated Complaints' ? escalated : activeMenu === 'Complaint History' ? historyRecords.filter(historyMatches) : activeMenu === 'Progress Tracking' ? progressRecords : activeMenu === 'Resolution' ? resolutionRecords : assigned;
  const filtered = visibleRecords.filter((item) => {
    const historyText = (Array.isArray(item.history) ? item.history : []).map((event) => `${event.action || ''} ${event.description || ''} ${event.remarks || ''} ${event.performedBy || ''}`).join(' ');
    const haystack = [item.id, item.title, item.subject, item.department, item.submitter, item.student, item.studentName, item.submittedBy, item.raisedBy, item.status, item.priority, item.category, item.location, item.description, item.managementDecisionLabel, item.managementDecisionRemarks, historyText].join(' ').toLowerCase();
    const matchesSearch = haystack.includes(listSearch.toLowerCase().trim());
    const matchesStatus = statusFilter === 'All' || String(item.status || '').toLowerCase().includes(statusFilter.toLowerCase());
    const matchesPriority = priorityFilter === 'All' || String(item.priority || '').toLowerCase() === priorityFilter.toLowerCase();
    return matchesSearch && matchesStatus && matchesPriority;
  });
  const combinedTotal = allRecords.length;
  const countStatus = (terms, records = allRecords) => records.filter((item) => terms.some((term) => String(item.status || '').toLowerCase().includes(term))).length;
  const resolvedCount = countStatus(['resolved', 'closed', 'completed'], managementRecords);
  const inProgressCount = countStatus(['progress', 'working'], managementRecords);
  const pendingCount = managementRecords.filter((item) => !['resolved', 'closed', 'completed', 'progress', 'working'].some((term) => String(item.status || '').toLowerCase().includes(term))).length;
  const highPriorityCount = managementRecords.filter((item) => String(item.priority || '').toLowerCase() === 'high').length;
  const departments = ['CSE', 'ISE', 'ECE', 'EEE', 'ME', 'CIVIL', 'OTHER'];
  const departmentStats = departments.map((department) => ({ department, count: allRecords.filter((item) => String(item.department || '').toUpperCase() === department).length })).filter((item) => item.count > 0);

  // Reports use the institution-wide record set, not only Management-assigned complaints.
  const reportRecords = allRecords.filter((item) => {
    const department = String(item.department || '').toUpperCase();
    if (reportDepartmentFilter !== 'All Departments' && department !== reportDepartmentFilter) return false;
    if (reportPeriodFilter === 'All Time') return true;
    const rawDate = item.createdAt || item.submittedAt || item.submissionDate || item.created_at || item.submitted_at;
    const submitted = rawDate ? new Date(rawDate) : null;
    if (!submitted || Number.isNaN(submitted.getTime())) return false;
    const months = Number(reportPeriodFilter);
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    return submitted >= cutoff;
  });
  const getReportStatus = (item) => {
    const status = String(item.status || '').toLowerCase();
    if (status.includes('escalat') || item.isEscalated === true || item.isEscalatedToManagement === true) return 'Escalated';
    if (status.includes('resolved') || status.includes('closed') || status.includes('completed')) return 'Resolved';
    if (status.includes('progress') || status.includes('working')) return 'In Progress';
    if (status.includes('pending') || status.includes('verification') || status.includes('review') || !status) return 'Pending';
    return 'Other';
  };
  const reportTotal = reportRecords.length;
  const reportPendingCount = reportRecords.filter((item) => getReportStatus(item) === 'Pending').length;
  const reportInProgressCount = reportRecords.filter((item) => getReportStatus(item) === 'In Progress').length;
  const reportResolvedCount = reportRecords.filter((item) => getReportStatus(item) === 'Resolved').length;
  const reportEscalatedCount = reportRecords.filter((item) => getReportStatus(item) === 'Escalated').length;
  const reportHighPriorityCount = reportRecords.filter((item) => String(item.priority || '').toLowerCase() === 'high').length;
  const reportResolutionRate = reportTotal ? Math.round((reportResolvedCount / reportTotal) * 100) : 0;
  const reportDepartmentStats = departments.map((department) => ({
    department,
    count: reportRecords.filter((item) => String(item.department || '').toUpperCase() === department).length,
  })).filter((item) => item.count > 0);
  const reportStatusStats = [
    { name: 'Pending', count: reportPendingCount, className: 'pending' },
    { name: 'In Progress', count: reportInProgressCount, className: 'progress' },
    { name: 'Resolved', count: reportResolvedCount, className: 'resolved' },
    { name: 'Escalated', count: reportEscalatedCount, className: 'escalated' },
    { name: 'Other', count: reportRecords.filter((item) => getReportStatus(item) === 'Other').length, className: 'other' },
  ];
  const resetReportFilters = () => {
    setReportDepartmentFilter('All Departments');
    setReportPeriodFilter('All Time');
  };
  const managementNotifications = [
    ...escalated.map((item) => ({ id: `escalated-${item.id}`, complaint: item, title: `Escalated complaint: ${getText(item.title, item.subject, item.id)}`, message: `Priority: ${getText(item.priority, 'Not specified')}. Review the escalation and decide the next action.`, priority: item.priority || 'Medium', kind: 'Escalated', date: item.updatedAt || item.createdAt || item.submittedAt })),
    ...assigned.filter((item) => !['resolved', 'closed', 'completed'].some((word) => String(item.status || '').toLowerCase().includes(word))).map((item) => ({ id: `assigned-${item.id}`, complaint: item, title: `Assigned complaint: ${getText(item.title, item.subject, item.id)}`, message: `Current status: ${getText(item.status, 'Pending')}. Track progress and add management remarks.`, priority: item.priority || 'Medium', kind: 'Assigned', date: item.updatedAt || item.createdAt || item.submittedAt })),
  ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  const visibleNotifications = managementNotifications.filter((item) => {
    const isRead = readNotifications.includes(item.id);
    if (notificationView === 'Unread' && isRead) return false;
    if (notificationView === 'Read' && !isRead) return false;
    if (['High', 'Medium', 'Low'].includes(notificationView) && String(item.priority).toLowerCase() !== notificationView.toLowerCase()) return false;
    return true;
  });
  const markNotificationRead = (id) => {
    const next = [...new Set([...readNotifications, id])];
    setReadNotifications(next);
    try { localStorage.setItem('campusResolveManagementReadNotifications', JSON.stringify(next)); } catch { /* local session fallback */ }
  };
  const toggleNotificationRead = (id) => {
    const next = readNotifications.includes(id)
      ? readNotifications.filter((notificationId) => notificationId !== id)
      : [...readNotifications, id];
    setReadNotifications(next);
    try { localStorage.setItem('campusResolveManagementReadNotifications', JSON.stringify(next)); } catch { /* local session fallback */ }
  };
  const markAllNotificationsRead = () => {
    const next = [...new Set([...readNotifications, ...managementNotifications.map((item) => item.id)])];
    setReadNotifications(next);
    try { localStorage.setItem('campusResolveManagementReadNotifications', JSON.stringify(next)); } catch { /* local session fallback */ }
  };
  const menuItems = [
    { name: 'Dashboard', icon: LayoutDashboard }, { name: 'Assigned Complaints', icon: ClipboardList },
    { name: 'Escalated Complaints', icon: AlertTriangle }, { name: 'Progress Tracking', icon: Activity }, { name: 'Resolution', icon: ClipboardCheck }, { name: 'Complaint History', icon: History },
    { name: 'Reports & Analytics', icon: BarChart3 }, { name: 'Notifications', icon: Bell },
  ];
  const go = (name) => { setActiveMenu(name); setSidebarOpen(false); setSearch(''); setListSearch(''); setStatusFilter('All'); setPriorityFilter('All'); setSelected(null); setSearchFocused(false); };
  const { logout: authLogout } = useAuth();
  const logout = async () => {
    await authLogout();
    navigate('/login', { replace: true });
  };
  const openDetails = (item) => { setManagementRemark(''); setEscalationDecision(''); setSelectedMode('view'); setSelected(item); };
  const openManagementActions = (item) => { setManagementRemark(''); setEscalationDecision(''); setSelectedMode('action'); setSelected(item); };
  const openProgressUpdate = (item) => { setManagementRemark(''); setProgressStatus(item.managementProgressStatus || 'In Progress'); setSelectedMode('progress'); setSelected(item); };
  const openResolutionReview = (item) => { setManagementRemark(''); setSelectedMode('resolution'); setSelected(item); };
  const showToast = (message) => { setToast(message); window.setTimeout(() => setToast(''), 3000); };
  const applyManagementAction = (item, action) => {
    if (!item.isDemo && typeof updateComplaint !== 'function') { showToast('Complaint update is unavailable.'); return; }

    const now = new Date().toISOString();
    const actionConfig = {
      acknowledge: { label: 'Escalation Acknowledged', status: 'Under Review', managementReviewStatus: 'Acknowledged by Management' },
      acknowledgeAssignment: { label: 'Management Assignment Acknowledged', status: 'Under Review', managementReviewStatus: 'Acknowledged by Management' },
      returnToAdmin: { label: 'Returned to Admin', status: 'Pending Admin Action', managementReviewStatus: 'Returned to Admin' },
      inProgress: { label: 'Management Progress Updated', status: 'In Progress', managementReviewStatus: 'Action in Progress' },
      underReview: { label: 'Management Review Updated', status: 'Under Review', managementReviewStatus: 'Under Review' },
    };
    const config = actionConfig[action];
    if (!config) return;
    const note = managementRemark.trim();
    const description = [note, config.label + (config.status ? ` — complaint status changed to ${config.status}.` : '.')].filter(Boolean).join(' ');
    const historyEntry = { action: config.label, description, remarks: note, performedBy: 'Management', role: 'Management', date: now };
    const updates = {
      status: config.status,
      managementReviewStatus: config.managementReviewStatus,
      managementUpdatedAt: now,
      managementRemarks: note || item.managementRemarks || '',
      history: [...(Array.isArray(item.history) ? item.history : []), historyEntry],
      ...(action === 'returnToAdmin' ? { escalatedTo: 'Admin', escalatedToRole: 'Admin', isEscalatedToManagement: false, isEscalated: false, managementReturnedToAdminAt: now } : {}),
    };
    updateComplaint(item.id, updates);
    setManagementRemark('');
    setSelected(null);
    showToast(action === 'acknowledge' ? 'Escalation acknowledged and moved to review.' : action === 'acknowledgeAssignment' ? 'Management assignment acknowledged.' : action === 'returnToAdmin' ? 'Complaint returned to Admin for further action.' : 'Management action saved successfully.');
  };
  const submitEscalationDecision = async (item) => {
    const note = managementRemark.trim();
    if (!escalationDecision) { showToast('Select a management decision before submitting.'); return; }
    if ((escalationDecision === 'reject_resource' || escalationDecision === 'request_information' || escalationDecision === 'further_review') && !note) {
      showToast('Add remarks explaining the management decision.');
      return;
    }

    const decisionLabels = {
      approve_resource: 'Approved by Management',
      reject_resource: 'Rejected by Management',
      request_information: 'Clarification Requested',
      instructions_admin: 'Instructions issued to Admin',
      further_review: 'Returned for further review',
    };
    const apiDecisionMap = {
      approve_resource: 'approved',
      reject_resource: 'rejected',
      request_information: 'clarification_requested',
    };
    const label = decisionLabels[escalationDecision];
    if (!label) return;
    const confirmed = window.confirm(`Submit this decision?\n\n${label}`);
    if (!confirmed) return;

    if (item.requestId && apiDecisionMap[escalationDecision]) {
      try {
        const parsedAmount = sanctionedAmount.trim() ? Number(sanctionedAmount.trim()) : null;
        const combinedRelease = [
          releaseDetails.trim(),
          targetReleaseDate ? `Target Date: ${targetReleaseDate}` : '',
        ].filter(Boolean).join(' | ');
        await decideManagementRequest(item.requestId, {
          decision: apiDecisionMap[escalationDecision],
          decision_notes: note || undefined,
          sanctioned_amount: Number.isFinite(parsedAmount) ? parsedAmount : null,
          sanctioned_resources: sanctionedResources.trim() || undefined,
          release_details: combinedRelease || undefined,
          target_deadline:
            escalationDecision === 'approve_resource' && targetReleaseDate
              ? new Date(`${targetReleaseDate}T18:00:00`).toISOString()
              : undefined,
        });
        await loadManagementData();
        setManagementRemark('');
        setEscalationDecision('');
        setSanctionedAmount('');
        setSanctionedResources('');
        setReleaseDetails('');
        setTargetReleaseDate('');
        setSelected(null);
        showToast(`${label}.`);
        return;
      } catch (err) {
        showToast(err?.message || 'Unable to submit Management decision.');
        return;
      }
    }

    if (typeof updateComplaint !== 'function') { showToast('Complaint update is unavailable.'); return; }
    const now = new Date().toISOString();
    const sendBackToAdmin = ['approve_resource', 'reject_resource', 'instructions_admin', 'further_review'].includes(escalationDecision);
    const historyEntry = {
      action: label,
      description: `${label}. ${note}`,
      remarks: note,
      decisionType: escalationDecision,
      performedBy: 'Management',
      role: 'Management',
      date: now,
    };
    const updates = {
      managementDecisionType: escalationDecision,
      managementDecisionLabel: label,
      managementDecisionRemarks: note,
      managementDecisionAt: now,
      managementReviewStatus: escalationDecision === 'request_information' ? 'Awaiting Additional Information' : 'Decision Submitted to Admin',
      managementUpdatedAt: now,
      managementRemarks: note,
      status: item.status || 'Escalated',
      escalatedTo: 'Admin',
      escalatedToRole: 'Admin',
      isEscalatedToManagement: true,
      isEscalated: true,
      managementDecisionPendingAdmin: true,
      managementReturnedToAdminAt: now,
      history: [...(Array.isArray(item.history) ? item.history : []), historyEntry],
    };

    updateComplaint(item.id, updates);
    setManagementRemark('');
    setEscalationDecision('');
    setSelected(null);
    showToast(sendBackToAdmin ? 'Decision submitted to Admin for continued tracking.' : 'Additional information requested.');
  };

  const saveProgressUpdate = (item) => {
    const note = managementRemark.trim();
    if (!note) { showToast('Add a progress note before saving the update.'); return; }
    if (typeof updateComplaint !== 'function') { showToast('Complaint update is unavailable.'); return; }
    const now = new Date().toISOString();
    const entry = { action: 'Management Progress Update', description: `${progressStatus}: ${note}`, remarks: note, progressStatus, performedBy: 'Management', role: 'Management', date: now };
    const updates = { managementProgressStatus: progressStatus, managementProgressUpdatedAt: now, managementProgressRemarks: note, managementUpdatedAt: now, history: [...(Array.isArray(item.history) ? item.history : []), entry] };
    updateComplaint(item.id, updates);
    setManagementRemark(''); setSelected(null);
    showToast('Progress update saved and added to Complaint History.');
  };

  const saveResolutionFeedback = (item) => {
    const note = managementRemark.trim();
    if (!note) { showToast('Add feedback before sending it to Admin.'); return; }
    if (typeof updateComplaint !== 'function') { showToast('Complaint update is unavailable.'); return; }
    const now = new Date().toISOString();
    const entry = { action: 'Management Resolution Feedback Sent to Admin', description: note, remarks: note, performedBy: 'Management', role: 'Management', date: now };
    const updates = {
      managementResolutionFeedback: note,
      managementResolutionFeedbackAt: now,
      managementResolutionReviewStatus: 'Feedback Sent to Admin',
      managementUpdatedAt: now,
      history: [...(Array.isArray(item.history) ? item.history : []), entry],
    };
    updateComplaint(item.id, updates);
    setManagementRemark(''); setSelected(null);
    showToast('Resolution feedback sent to Admin and added to Complaint History.');
  };

  const saveManagementNote = (item) => {
    const note = managementRemark.trim();
    if (!note) { showToast('Enter a remark before saving.'); return; }
    if (typeof updateComplaint !== 'function') return;
    const now = new Date().toISOString();
    const historyEntry = { action: 'Management Remark Added', description: note, remarks: note, performedBy: 'Management', role: 'Management', date: now };
    const updates = { managementRemarks: note, managementUpdatedAt: now, history: [...(Array.isArray(item.history) ? item.history : []), historyEntry] };
    updateComplaint(item.id, updates);
    setManagementRemark('');
    setSelected(null);
    showToast('Management remark saved to complaint history.');
  };
  const recent = [...allRecords].sort((a, b) => new Date(b.createdAt || b.submittedAt || 0) - new Date(a.createdAt || a.submittedAt || 0)).slice(0, 5);
  const title = activeMenu === 'Dashboard' ? 'Dashboard' : activeMenu;
  const renderTable = (records, emptyText, historyView = false) => <div className="mg-table-wrap"><table className="mg-table"><thead><tr>{historyView ? <><th>Complaint</th><th>Department</th><th>Priority</th><th>Current Status</th><th>Last Activity</th><th>Activity Date</th><th>Action</th></> : <><th>Complaint</th><th>Department</th><th>Submitted By</th><th>Priority</th><th>Status</th><th>Source</th><th>Action</th></>}</tr></thead><tbody>{records.length ? records.map((item) => { const lastEvent = latestHistoryEvent(item); return <tr key={`live-${item.id}`}><td><strong className="mg-id">{item.id}</strong><span className="mg-cell-title">{getText(item.title, item.subject, 'Untitled complaint')}</span></td><td>{getText(item.department, '—')}</td>{!historyView && <td>{getText(item.submitter, item.student, item.studentName, item.submittedBy, item.raisedBy, '—')}</td>}<td><span className={`mg-badge ${priorityTone(item.priority)}`}>{getText(item.priority, 'Normal')}</span></td><td><span className={`mg-badge ${statusTone(item.status)}`}>{getText(item.status, 'Unknown')}</span></td>{historyView ? <><td><strong className="mg-history-last-action">{getText(lastEvent?.action, item.managementDecisionLabel, 'Complaint submitted')}</strong><small className="mg-history-last-description">{getText(lastEvent?.description, lastEvent?.remarks, item.managementDecisionRemarks, 'No additional activity details.')}</small></td><td>{formatDateTime(lastEvent?.date || lastEvent?.timestamp || item.updatedAt || item.createdAt || item.submittedAt)}</td></> : <td><span className="mg-source live">Live</span></td>}<td><div className="mg-row-actions"><button type="button" className="mg-icon-btn" onClick={() => openDetails(item)} aria-label={`View ${item.id}`} title="View details"><Eye size={16} /></button>{!historyView && <button type="button" className="mg-btn mg-row-action-btn" onClick={() => openManagementActions(item)}><ClipboardCheck size={14} />{isManagementEscalated(item) ? 'Review Escalation' : 'Take Action'}</button>}</div></td></tr>; }) : <tr><td colSpan={7} className="mg-empty">{emptyText}</td></tr>}</tbody></table></div>;

  const metrics = [
    { label: 'Total Complaints', value: managementStats?.totalRequests ?? combinedTotal, note: 'Management-routed & tracked', icon: ClipboardList, color: 'purple' },
    { label: 'Pending Management Action', value: managementStats?.pendingRequests ?? pendingCount, note: 'Awaiting management review', icon: Clock3, color: 'orange' },
    { label: 'In Progress', value: inProgressCount, note: 'Currently being handled', icon: TrendingUp, color: 'blue' },
    { label: 'Approved / Resolved', value: managementStats?.approvedRequests ?? resolvedCount, note: 'Management-related records', icon: CheckCircle2, color: 'green' },
  ];
  const exportCsv = (records = allRecords) => {
    const rows = [['ID', 'Title', 'Department', 'Submitted By', 'Priority', 'Status', 'Source'], ...records.map((item) => [item.id, getText(item.title, item.subject), item.department, getText(item.submitter, item.student, item.studentName, item.submittedBy), item.priority, item.status, 'Live'])];
    const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a'); link.href = url; link.download = 'management-complaint-report.csv'; link.click(); URL.revokeObjectURL(url);
  };

  return <div className="mg-dashboard">
    {sidebarOpen && <button type="button" className="mg-overlay" onClick={() => setSidebarOpen(false)} aria-label="Close navigation" />}
    <aside className={`mg-sidebar ${sidebarOpen ? 'open' : ''}`}>
      <div className="mg-brand"><div className="mg-brand-icon"><ShieldCheck size={25} /></div><div><h2>Campus Resolve</h2><span>MANAGEMENT PORTAL</span></div><button className="mg-mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu"><X size={20} /></button></div>
      <p className="mg-sidebar-label">MANAGEMENT PANEL</p>
      <nav className="mg-nav">{menuItems.map(({ name, icon: Icon }) => <button type="button" key={name} className={`mg-nav-item ${activeMenu === name ? 'active' : ''}`} onClick={() => go(name)}><Icon size={19} /><span>{name}</span>{activeMenu === name && <ChevronRight size={16} />}</button>)}</nav>
      <div className="mg-sidebar-bottom"><button type="button" className={`mg-nav-item ${activeMenu === 'Settings' ? 'active' : ''}`} onClick={() => go('Settings')}><Settings size={19} /><span>Settings</span></button><button type="button" className="mg-nav-item mg-logout" onClick={logout}><LogOut size={19} /><span>Logout</span></button></div>
    </aside>
    <main className="mg-main">
      <header className="mg-topbar"><div className="mg-topbar-left"><button type="button" className="mg-mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Open menu"><Menu size={22} /></button><div><h2>{title}</h2><p>Campus Resolve / {title}</p></div></div><div className="mg-topbar-right"><label className="mg-search"><Search size={17} /><input value={search} onFocus={() => setSearchFocused(true)} onChange={(e) => setSearch(e.target.value)} placeholder="Search complaints..." /></label><ThemeToggle mode="portal" /><button type="button" className="mg-top-icon" onClick={() => go('Notifications')} aria-label="Notifications"><Bell size={20} /><i /></button><div className="mg-user"><div className="mg-avatar">M</div><div><strong>Management</strong><span>Management Officer</span></div></div></div></header>
      {searchFocused && search.trim() && <div className="mg-search-results">{allRecords.filter((item) => [item.id, item.title, item.subject, item.department, item.submitter, item.student, item.studentName, item.submittedBy].join(' ').toLowerCase().includes(search.toLowerCase().trim())).slice(0, 7).map((item) => <button type="button" key={`${item.isDemo ? 'demo' : 'live'}-${item.id}`} onClick={() => { setSelected(item); setSearchFocused(false); }}><strong>{item.id}</strong><span>{getText(item.title, item.subject, 'Complaint')}</span><small>{getText(item.department, '—')} · {getText(item.status, 'Unknown')}</small></button>)}{!allRecords.some((item) => [item.id, item.title, item.subject, item.department, item.submitter, item.student, item.studentName, item.submittedBy].join(' ').toLowerCase().includes(search.toLowerCase().trim())) && <p>No matching complaints found.</p>}</div>}
      {toast && <div className="mg-toast"><CheckCircle2 size={17} />{toast}</div>}
      {activeMenu === 'Dashboard' && <div className="mg-content">
        <section className="mg-welcome"><div><h1>Management Dashboard</h1><p>Monitor institution-wide complaint activity and manage escalated matters.</p></div><div className="mg-welcome-actions"><button type="button" className="mg-overview-chip" onClick={() => go('Reports & Analytics')}><CalendarDays size={16} />System Overview <ArrowUpRight size={14} /></button></div></section>
        <section className="mg-metrics">{metrics.map(({ label, value, note, icon: Icon, color }) => <article className="mg-metric" key={label}><div className={`mg-metric-icon ${color}`}><Icon size={20} /></div><h3>{label}</h3><strong>{value}</strong><p>{note}</p></article>)}</section>
        <section className="mg-panel mg-recent"><div className="mg-section-head"><div><h2>Recent Complaints</h2><p>Latest live complaint records.</p></div><button type="button" className="mg-btn subtle" onClick={() => go('Assigned Complaints')}>View Assigned <ChevronRight size={16} /></button></div>{renderTable(recent, 'No complaint records are currently routed to Management.')}</section>
        <section className="mg-bottom-grid"><article className="mg-panel mg-dept-panel"><div className="mg-section-head"><div><h2>Department Overview</h2><p>Complaint distribution by department.</p></div><Building2 size={19} /></div>{departmentStats.length ? departmentStats.map(({ department, count }) => <div className="mg-dept-row" key={department}><span>{department}</span><div><i style={{ width: `${Math.max(5, (count / Math.max(combinedTotal, 1)) * 100)}%` }} /></div><strong>{count}</strong></div>) : <p className="mg-empty-text">No department data available.</p>}</article><article className="mg-panel mg-quick-panel"><div className="mg-section-head"><div><h2>Management Activity</h2><p>At-a-glance workload.</p></div><Activity size={19} /></div><div className="mg-quick-stat"><span>Assigned to Management</span><strong>{assigned.length}</strong></div><div className="mg-quick-stat"><span>Escalated to Management</span><strong>{escalated.length}</strong></div><div className="mg-quick-stat"><span>High priority items</span><strong>{highPriorityCount}</strong></div><div className="mg-quick-stat"><span>Resolved management records</span><strong>{resolvedCount}</strong></div><button type="button" className="mg-link-btn" onClick={() => go('Escalated Complaints')}>Review escalations <ArrowUpRight size={15} /></button></article></section>
      </div>}
      {(activeMenu === 'Assigned Complaints' || activeMenu === 'Escalated Complaints' || activeMenu === 'Complaint History') && <div className="mg-content"><div className="mg-page-heading"><div><h1>{activeMenu}</h1><p>{activeMenu === 'Assigned Complaints' ? 'Complaints assigned to Management for action.' : activeMenu === 'Escalated Complaints' ? 'Complaints escalated to Management for attention.' : 'Audit trail of complaints assigned, escalated or acted on by Management.'}</p></div><div className="mg-heading-icon"><ClipboardList size={22} /></div></div>{activeMenu === 'Complaint History' && <div className="mg-history-filters">{['All Activity', 'Assigned', 'Escalated', 'Decisions', 'Progress Updates', 'Resolved', 'Closed'].map((filter) => <button type="button" key={filter} className={historyFilter === filter ? 'active' : ''} onClick={() => { setHistoryFilter(filter); setListSearch(''); setStatusFilter('All'); setPriorityFilter('All'); }}>{filter}</button>)}</div>}<div className="mg-list-toolbar"><div><span className="mg-list-count">{filtered.length}</span> records</div><div className="mg-list-controls"><label className="mg-list-search"><Search size={16} /><input type="search" value={listSearch} onChange={(e) => setListSearch(e.target.value)} placeholder={`Search ${activeMenu.toLowerCase()} by ID, title, department...`} aria-label={`Search ${activeMenu}`} />{listSearch && <button type="button" onClick={() => setListSearch('')} aria-label="Clear search">×</button>}</label><div className="mg-filter-group"><label><Filter size={15} /><select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}><option value="All">All priorities</option><option value="High">High priority</option><option value="Medium">Medium priority</option><option value="Low">Low priority</option></select></label><label><Filter size={15} /><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="All">All statuses</option><option value="Pending">Pending</option><option value="Progress">In Progress</option><option value="Resolved">Resolved</option><option value="Escalated">Escalated</option></select></label></div></div></div><section className="mg-panel">{renderTable(filtered, `No ${activeMenu.toLowerCase()} found for the selected filters.`, activeMenu === 'Complaint History')}</section></div>}

      {activeMenu === 'Progress Tracking' && <div className="mg-content">
        <div className="mg-page-heading"><div><h1>Progress Tracking</h1><p>Monitor ongoing management-related complaints, follow-ups and delays. Admin retains overall lifecycle ownership.</p></div><div className="mg-heading-icon"><Activity size={22} /></div></div>
        <section className="mg-metrics mg-progress-metrics">
          <article className="mg-metric"><div className="mg-metric-icon blue"><Activity size={20} /></div><h3>Ongoing Complaints</h3><strong>{progressRecords.length}</strong><p>Not yet resolved or closed</p></article>
          <article className="mg-metric"><div className="mg-metric-icon orange"><Clock3 size={20} /></div><h3>Awaiting Recent Update</h3><strong>{awaitingProgressRecords.length}</strong><p>No activity recorded in 7 days</p></article>
          <article className="mg-metric"><div className="mg-metric-icon red"><CircleAlert size={20} /></div><h3>Past Target Date</h3><strong>{overdueProgressRecords.length}</strong><p>Based on a recorded due/target date</p></article>
          <article className="mg-metric"><div className="mg-metric-icon green"><CheckCircle2 size={20} /></div><h3>Completed / Resolved</h3><strong>{managementRecords.filter((item) => ['resolved', 'closed', 'completed'].some((term) => String(item.status || '').toLowerCase().includes(term))).length}</strong><p>Admin-controlled closure remains separate</p></article>
        </section>
        <div className="mg-progress-guidance"><strong>Management role:</strong> record follow-up notes and monitor progress. Do not use this page to close complaints; Admin verifies resolution and controls closure.</div>
        <div className="mg-list-toolbar"><div><span className="mg-list-count">{filtered.length}</span> ongoing records</div><div className="mg-list-controls"><label className="mg-list-search"><Search size={16} /><input type="search" value={listSearch} onChange={(e) => setListSearch(e.target.value)} placeholder="Search by ID, title, department, assignee..." aria-label="Search progress records" />{listSearch && <button type="button" onClick={() => setListSearch('')} aria-label="Clear search">×</button>}</label><div className="mg-filter-group"><label><Filter size={15} /><select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}><option value="All">All priorities</option><option value="High">High priority</option><option value="Medium">Medium priority</option><option value="Low">Low priority</option></select></label><label><Filter size={15} /><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="All">All statuses</option><option value="Pending">Pending</option><option value="Progress">In Progress</option><option value="Review">Under Review</option><option value="On Hold">On Hold</option><option value="Escalated">Escalated</option></select></label></div></div></div>
        <section className="mg-panel"><div className="mg-table-wrap"><table className="mg-table"><thead><tr><th>Complaint</th><th>Department</th><th>Assigned To</th><th>Priority</th><th>Current Status</th><th>Last Update</th><th>Action</th></tr></thead><tbody>{filtered.length ? filtered.map((item) => { const last = latestHistoryEvent(item); return <tr key={`${item.isDemo ? 'demo' : 'live'}-${item.id}`}><td><strong className="mg-id">{item.id}</strong><span className="mg-cell-title">{getText(item.title, item.subject, 'Untitled complaint')}</span></td><td>{getText(item.department, '—')}</td><td>{getText(item.assignedToName, item.assignee, item.assignedTo, item.hodName, item.facultyName, item.escalatedTo, 'Not specified')}</td><td><span className={`mg-badge ${priorityTone(item.priority)}`}>{getText(item.priority, 'Normal')}</span></td><td><span className={`mg-badge ${statusTone(item.status)}`}>{getText(item.status, 'Unknown')}</span>{item.managementProgressStatus && <small className="mg-progress-substatus">Management follow-up: {item.managementProgressStatus}</small>}</td><td><strong className="mg-history-last-action">{getText(last?.action, 'Complaint submitted')}</strong><small className="mg-history-last-description">{formatDateTime(last?.date || last?.timestamp || item.updatedAt || item.createdAt)}</small></td><td><div className="mg-row-actions"><button type="button" className="mg-icon-btn" onClick={() => openDetails(item)} title="View complaint"><Eye size={16} /></button><button type="button" className="mg-btn mg-row-action-btn" onClick={() => openProgressUpdate(item)}><Activity size={14} />Update Progress</button></div></td></tr>; }) : <tr><td colSpan="7" className="mg-empty">No ongoing complaints match the selected filters.</td></tr>}</tbody></table></div></section>
      </div>}
      {activeMenu === 'Resolution' && <div className="mg-content">
        <div className="mg-page-heading"><div><h1>Resolution Review</h1><p>Review work marked as resolved by Faculty or HOD and send observations to Admin. Admin retains final verification and closure.</p></div><div className="mg-heading-icon"><ClipboardCheck size={22} /></div></div>
        <section className="mg-metrics mg-progress-metrics">
          <article className="mg-metric"><div className="mg-metric-icon orange"><Clock3 size={20} /></div><h3>Awaiting Admin Verification</h3><strong>{resolutionRecords.filter((item) => item.resolutionVerified !== true).length}</strong><p>Submitted as resolved, not yet verified</p></article>
          <article className="mg-metric"><div className="mg-metric-icon blue"><ClipboardList size={20} /></div><h3>With Evidence</h3><strong>{resolutionRecords.filter((item) => Array.isArray(item.resolutionEvidence) && item.resolutionEvidence.length > 0).length}</strong><p>Contains attached resolution evidence</p></article>
          <article className="mg-metric"><div className="mg-metric-icon purple"><MessageSquareText size={20} /></div><h3>Management Feedback Sent</h3><strong>{resolutionRecords.filter((item) => Boolean(item.managementResolutionFeedbackAt)).length}</strong><p>Observations forwarded to Admin</p></article>
          <article className="mg-metric"><div className="mg-metric-icon green"><CheckCircle2 size={20} /></div><h3>Verified by Admin</h3><strong>{allRecords.filter((item) => item.resolutionVerified === true).length}</strong><p>Final verification remains Admin-owned</p></article>
        </section>
        <div className="mg-progress-guidance"><strong>Management role:</strong> review submitted work and evidence, then send observations to Admin. Management cannot approve/reject the final resolution or close the complaint.</div>
        <div className="mg-list-toolbar"><div><span className="mg-list-count">{filtered.length}</span> resolution records</div><div className="mg-list-controls"><label className="mg-list-search"><Search size={16} /><input type="search" value={listSearch} onChange={(e) => setListSearch(e.target.value)} placeholder="Search by ID, title, department..." aria-label="Search resolution records" />{listSearch && <button type="button" onClick={() => setListSearch('')} aria-label="Clear search">×</button>}</label><div className="mg-filter-group"><label><Filter size={15} /><select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}><option value="All">All priorities</option><option value="High">High priority</option><option value="Medium">Medium priority</option><option value="Low">Low priority</option></select></label></div></div></div>
        <section className="mg-panel"><div className="mg-table-wrap"><table className="mg-table"><thead><tr><th>Complaint</th><th>Department</th><th>Submitted By</th><th>Priority</th><th>Resolution Status</th><th>Evidence</th><th>Action</th></tr></thead><tbody>{filtered.length ? filtered.map((item) => <tr key={`${item.isDemo ? 'demo' : 'live'}-${item.id}`}><td><strong className="mg-id">{item.id}</strong><span className="mg-cell-title">{getText(item.title, item.subject, 'Untitled complaint')}</span></td><td>{getText(item.department, '—')}</td><td>{getText(item.submitter, item.student, item.studentName, item.submittedBy, item.raisedBy, '—')}</td><td><span className={`mg-badge ${priorityTone(item.priority)}`}>{getText(item.priority, 'Normal')}</span></td><td><span className={`mg-badge ${item.resolutionVerified ? 'success' : 'warning'}`}>{item.resolutionVerified ? 'Admin Verified' : 'Awaiting Admin Verification'}</span>{item.managementResolutionReviewStatus && <small className="mg-progress-substatus">{item.managementResolutionReviewStatus}</small>}</td><td>{Array.isArray(item.resolutionEvidence) ? item.resolutionEvidence.length : 0} file(s)</td><td><button type="button" className="mg-btn mg-row-action-btn" onClick={() => openResolutionReview(item)}><Eye size={14} />Review Resolution</button></td></tr>) : <tr><td colSpan="7" className="mg-empty">No complaints are currently awaiting resolution review.</td></tr>}</tbody></table></div></section>
      </div>}
      {activeMenu === 'Reports & Analytics' && <div className="mg-content mg-reports-page">
        <div style={{ display: 'grid', gap: '16px', marginBottom: '18px' }}>
          <UnifiedReportingPanel />
          <RepeatedClustersWidget />
        </div>
        <div className="mg-page-heading"><div><h1>Reports &amp; Analytics</h1><p>Institution-wide complaint trends across all departments and handling teams.</p></div><button type="button" className="mg-btn primary" onClick={() => exportCsv(reportRecords)}><Download size={16} />Export Filtered CSV</button></div>
        <section className="mg-report-filters">
          <label><span>Department</span><select value={reportDepartmentFilter} onChange={(e) => setReportDepartmentFilter(e.target.value)}><option value="All Departments">All Departments</option>{departments.map((department) => <option key={department} value={department}>{department}</option>)}</select></label>
          <label><span>Time period</span><select value={reportPeriodFilter} onChange={(e) => setReportPeriodFilter(e.target.value)}><option value="All Time">All Time</option><option value="3">Last 3 Months</option><option value="6">Last 6 Months</option></select></label>
          <p>Showing <strong>{reportTotal}</strong> of {allRecords.length} records</p><button type="button" className="mg-btn secondary" onClick={resetReportFilters}>Reset Filters</button>
        </section>
        <section className="mg-report-summary">
          {[
            { label: 'Total Complaints', value: reportTotal, note: 'Across selected departments', icon: ClipboardList, color: 'purple' },
            { label: 'Pending', value: reportPendingCount, note: 'Awaiting action or review', icon: Clock3, color: 'orange' },
            { label: 'In Progress', value: reportInProgressCount, note: 'Currently being handled', icon: Activity, color: 'blue' },
            { label: 'Resolved', value: reportResolvedCount, note: `${reportResolutionRate}% resolution rate`, icon: CheckCircle2, color: 'green' },
          ].map(({ label, value, note, icon: Icon, color }) => <article className="mg-report-summary-card" key={label}><div className={`mg-report-summary-icon ${color}`}><Icon size={21} /></div><p>{label}</p><strong>{value}</strong><span>{note}</span></article>)}
        </section>
        <section className="mg-report-performance">
          <div className="mg-report-card-heading"><div><h2>Complaint Performance</h2><p>Overview of complaint resolution performance.</p></div><TrendingUp size={22} /></div>
          <div className="mg-report-performance-content">
            <div className="mg-report-resolution"><div className="mg-report-rate-circle" style={{ '--resolution-rate': `${reportResolutionRate}%` }} role="img" aria-label={`Resolution rate: ${reportResolutionRate}%`}><div><strong>{reportResolutionRate}%</strong><span>Resolved</span></div></div><div><h3>Resolution Rate</h3><p>Percentage of complaints successfully resolved.</p></div></div>
            <div className="mg-report-performance-stats"><div><span>High Priority Complaints</span><strong>{reportHighPriorityCount}</strong></div><div><span>Pending Complaints</span><strong>{reportPendingCount}</strong></div><div><span>Resolved Complaints</span><strong>{reportResolvedCount}</strong></div></div>
          </div>
        </section>
        <section className="mg-report-charts">
          <article className="mg-report-chart-card"><div className="mg-report-card-heading"><div><h2>Department-wise Complaints</h2><p>Complaint distribution across departments.</p></div><Building2 size={20} /></div>
            <div className="mg-report-department-chart">{reportDepartmentStats.length ? reportDepartmentStats.map(({ department, count }) => <div className="mg-report-department-row" key={department}><div className="mg-report-department-label"><strong>{department}</strong><span>{count}</span></div><div className="mg-report-bar-track"><i style={{ width: `${(count / Math.max(1, ...reportDepartmentStats.map((item) => item.count))) * 100}%` }} /></div></div>) : <p className="mg-empty-text">No department data available for these filters.</p>}</div>
          </article>
          <article className="mg-report-chart-card"><div className="mg-report-card-heading"><div><h2>Complaint Status</h2><p>Distribution by current complaint status.</p></div><Activity size={20} /></div>
            <div className="mg-report-status-chart">{reportStatusStats.map((status) => <div className="mg-report-status-item" key={status.name}><div className="mg-report-status-info"><span className={`mg-report-status-dot ${status.className}`} /><span>{status.name}</span><strong>{status.count}</strong></div><div className="mg-report-status-track"><i className={status.className} style={{ width: `${reportTotal ? (status.count / reportTotal) * 100 : 0}%` }} /></div></div>)}</div>
            <div className="mg-report-status-total"><span>Total Complaints</span><strong>{reportTotal}</strong></div>
          </article>
        </section>
        <p className="mg-report-note">Reports include all available live ComplaintContext records and sample records according to the Dashboard data-source selector. Records without a valid submission date appear only in All Time reports.</p>
      </div>}
      {activeMenu === 'Notifications' && <div className="mg-content"><div className="mg-page-heading"><div><h1>Notifications</h1><p>Live updates for complaints assigned or escalated to Management.</p></div><div className="mg-heading-icon"><Bell size={22} /></div></div><div className="mg-notification-toolbar"><div className="mg-notification-filters">{['All', 'Unread', 'Read', 'High', 'Medium', 'Low'].map((filter) => <button type="button" key={filter} className={notificationView === filter ? 'active' : ''} onClick={() => setNotificationView(filter)}>{filter}</button>)}</div><button type="button" className="mg-btn secondary" onClick={markAllNotificationsRead}>Mark all as read</button></div><section className="mg-panel mg-notifications">{visibleNotifications.length ? visibleNotifications.map((item) => { const isRead = readNotifications.includes(item.id); return <article className={`mg-notification-item ${isRead ? 'read' : 'unread'}`} key={item.id}><span className={`mg-notification-icon ${item.kind === 'Escalated' ? 'orange' : 'blue'}`}>{item.kind === 'Escalated' ? <AlertTriangle size={18} /> : <ClipboardList size={18} />}</span><div className="mg-notification-body"><div className="mg-notification-title"><strong>{item.title}</strong><span className={`mg-badge ${priorityTone(item.priority)}`}>{item.priority}</span>{!isRead && <i className="mg-unread-dot" />}</div><p>{item.message}</p><small>{formatDate(item.date)} · {item.complaint.id}</small><div className="mg-notification-actions"><button type="button" className="mg-btn mg-notification-view" onClick={() => { openDetails(item.complaint); markNotificationRead(item.id); }}><Eye size={14} />View complaint</button><button type="button" className={`mg-btn ${isRead ? 'mg-mark-unread' : 'mg-mark-read'}`} onClick={() => toggleNotificationRead(item.id)}>{isRead ? <RotateCcw size={14} /> : <Check size={14} />}{isRead ? 'Mark unread' : 'Mark as read'}</button></div></div></article>; }) : <p className="mg-empty-text">No notifications in this category.</p>}</section></div>}
      {activeMenu === 'Settings' && <ManagementSettings />}
    </main>
    {selected && <div className="mg-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}><section className="mg-modal"><div className="mg-modal-head"><div><span className="mg-id">{selected.id}</span><h2>{getText(selected.title, selected.subject, 'Complaint details')}</h2></div><button type="button" className="mg-icon-btn" onClick={() => setSelected(null)} aria-label="Close details"><X size={19} /></button></div><div className="mg-modal-badges"><span className={`mg-badge ${statusTone(selected.status)}`}>{getText(selected.status, 'Unknown')}</span><span className={`mg-badge ${priorityTone(selected.priority)}`}>{getText(selected.priority, 'Normal')} priority</span><span className="mg-source live">Live record</span></div><div className="mg-detail-grid"><div><small>Department</small><strong>{getText(selected.department, '—')}</strong></div><div><small>Submitted By</small><strong>{getText(selected.submitter, selected.student, selected.studentName, selected.submittedBy, '—')}</strong></div><div><small>Submitted On</small><strong>{formatDate(selected.createdAt || selected.submittedAt)}</strong></div><div><small>Category</small><strong>{getText(selected.category, '—')}</strong></div><div><small>Assigned Deadline</small><strong>{formatDate(selected.assignedDeadline || selected.rawDeadline || (selected.deadline !== 'Not assigned yet' ? selected.deadline : null))}</strong></div><div><small>AI-Assigned Deadline</small><strong>{formatDate(selected.aiDeadline || selected.studentDeadline)}</strong></div><div><small>HOD-Assigned Deadline</small><strong>{formatDate(selected.hodDeadline || selected.commitment_deadline)}</strong></div></div><div className="mg-detail-description"><small>Description</small><p>{getText(selected.description, selected.details, selected.complaint, 'No additional description was provided.')}</p></div>{selected.managementDecisionLabel && <div className="mg-decision-summary"><strong>Latest Management Decision: {selected.managementDecisionLabel}</strong><p>{getText(selected.managementDecisionRemarks, 'No decision remarks recorded.')}</p><small>{formatDate(selected.managementDecisionAt)}</small></div>}<div className="mg-history"><h3>Complete Activity Timeline</h3>{getComplaintTimeline(selected).map((entry, index) => <div key={`${entry.action || 'event'}-${index}`}><span /><div><strong>{getText(entry.action, 'Update')}</strong><p>{getText(entry.description, entry.remarks, entry.performedBy, 'Complaint activity recorded.')}</p><small>{formatDate(entry.date || entry.timestamp)}</small></div></div>)}</div> {selectedMode === 'resolution' ? <div className="mg-management-actions">
      <div className="mg-action-heading"><div><h3>Submitted Resolution</h3><p>Review the work description and evidence. Send observations to Admin if follow-up is needed.</p></div><span className={`mg-review-state ${selected.managementResolutionReviewStatus ? 'has-state' : ''}`}>{getText(selected.managementResolutionReviewStatus, 'Awaiting Management Review')}</span></div>
      <div className="mg-resolution-summary"><small>Resolution description</small><p>{getText(selected.resolutionDescription, selected.resolutionRemarks, selected.workCompleted, selected.resolutionSummary, 'No separate resolution description was recorded. Review the activity timeline and evidence below.')}</p><small>Submitted on: {formatDate(selected.resolvedDate || selected.resolutionSubmittedAt || selected.updatedAt)}</small></div>
      <div className="mg-resolution-evidence"><h4>Resolution Evidence</h4>{Array.isArray(selected.resolutionEvidence) && selected.resolutionEvidence.length ? <ul>{selected.resolutionEvidence.map((file, index) => { const fileName = getText(file?.name, file?.fileName, `Attachment ${index + 1}`); const fileUrl = getText(file?.dataUrl, file?.url, file?.contentUrl); return <li key={`${fileName}-${index}`}><span><strong>{fileName}</strong><small>{file?.size ? `${Math.max(1, Math.round(file.size / 1024))} KB` : getText(file?.type, 'File attachment')}</small></span>{fileUrl ? <a href={fileUrl} target="_blank" rel="noreferrer">Open evidence</a> : <small>File preview is unavailable in this saved record.</small>}</li>; })}</ul> : <p>No resolution evidence is attached to this complaint.</p>}</div>
      <label className="mg-field"><span>Management observations / feedback to Admin <b className="mg-required">*</b></span><textarea value={managementRemark} onChange={(e) => setManagementRemark(e.target.value)} placeholder="Record observations about the submitted work, missing evidence or any follow-up Admin should consider..." rows="3" /></label>
      {selected.managementResolutionFeedback && <div className="mg-decision-summary"><strong>Previous Management Feedback</strong><p>{selected.managementResolutionFeedback}</p><small>{formatDateTime(selected.managementResolutionFeedbackAt)}</small></div>}
      <div className="mg-modal-actions"><button type="button" className="mg-btn secondary" onClick={() => setSelectedMode('view')}>Cancel</button><button type="button" className="mg-btn primary" onClick={() => saveResolutionFeedback(selected)}><MessageSquareText size={15} />Send Feedback to Admin</button></div>
    </div> : selectedMode === 'progress' ? <div className="mg-management-actions"><div className="mg-action-heading"><div><h3>Record Progress Update</h3><p>Add a management follow-up note. This does not resolve or close the complaint.</p></div><span className="mg-review-state has-state">Progress monitoring</span></div><label className="mg-field"><span>Follow-up status</span><select value={progressStatus} onChange={(e) => setProgressStatus(e.target.value)}><option>Pending</option><option>In Progress</option><option>On Hold</option><option>Awaiting External Action</option><option>Work Completed — Admin Verification Required</option></select></label><label className="mg-field"><span>Progress remarks <b className="mg-required">*</b></span><textarea value={managementRemark} onChange={(e) => setManagementRemark(e.target.value)} placeholder="Record what was checked, who was contacted, blockers, next steps or expected follow-up..." rows="3" /></label><div className="mg-modal-actions"><button type="button" className="mg-btn secondary" onClick={() => setSelectedMode('view')}>Cancel</button><button type="button" className="mg-btn primary" onClick={() => saveProgressUpdate(selected)}><CheckCircle2 size={15} />Save Progress Update</button></div></div> : selectedMode === 'action' ? <div className="mg-management-actions"><div className="mg-action-heading"><div><h3>{isManagementEscalated(selected) ? 'Escalation review actions' : 'Management actions'}</h3><p>{isManagementEscalated(selected) ? 'Record a formal decision. HOD and Faculty will receive the decision and continue resolution.' : 'Record progress, instructions or the outcome of Management handling.'}</p></div><span className={`mg-review-state ${selected.managementReviewStatus ? 'has-state' : ''}`}>{getText(selected.managementReviewStatus, 'Awaiting review')}</span></div>{isManagementEscalated(selected) && <label className="mg-field"><span>Management Decision <b className="mg-required">*</b></span><select value={escalationDecision} onChange={(e) => setEscalationDecision(e.target.value)}><option value="">Select a decision</option><option value="approve_resource">Approve resource / fund request</option><option value="reject_resource">Reject resource / fund request</option><option value="request_information">Request clarification</option><option value="instructions_admin">Issue instructions to Admin</option><option value="further_review">Return for further review</option></select></label>}{isManagementEscalated(selected) && escalationDecision === 'approve_resource' && <div className="mg-form-grid"><label className="mg-field"><span>Sanctioned Amount (Optional)</span><input type="text" value={sanctionedAmount} onChange={(e) => setSanctionedAmount(e.target.value)} placeholder="e.g., INR 25,000" /></label><label className="mg-field"><span>Sanctioned Resources (Optional)</span><input type="text" value={sanctionedResources} onChange={(e) => setSanctionedResources(e.target.value)} placeholder="e.g., 2 replacement projectors" /></label><label className="mg-field"><span>Release / Dispatch Details (Optional)</span><input type="text" value={releaseDetails} onChange={(e) => setReleaseDetails(e.target.value)} placeholder="e.g., Store voucher #402" /></label><label className="mg-field"><span>Target / Release Date (Optional)</span><input type="date" value={targetReleaseDate} onChange={(e) => setTargetReleaseDate(e.target.value)} /></label></div>}<label className="mg-field"><span>{isManagementEscalated(selected) ? 'Decision Remarks' : 'Management remarks / action notes'}{isManagementEscalated(selected) && escalationDecision !== 'approve_resource' && <b className="mg-required"> *</b>}</span><textarea value={managementRemark} onChange={(e) => setManagementRemark(e.target.value)} placeholder={isManagementEscalated(selected) ? 'Explain the reason for this decision and any conditions or next steps...' : 'Record the decision, instructions, resource requirements or progress update...'} rows="3" /></label><div className="mg-modal-actions">{isManagementEscalated(selected) ? <><button type="button" className="mg-btn secondary" onClick={() => saveManagementNote(selected)}><MessageSquareText size={15} />Save Remark Only</button><button type="button" className="mg-btn primary" onClick={() => submitEscalationDecision(selected)}><CheckCircle2 size={15} />Submit Decision</button></> : <><button type="button" className="mg-btn secondary" onClick={() => saveManagementNote(selected)}><MessageSquareText size={15} />Save Remark</button><button type="button" className="mg-btn secondary" onClick={() => applyManagementAction(selected, 'acknowledgeAssignment')}><ClipboardCheck size={15} />Acknowledge Assignment</button><button type="button" className="mg-btn secondary" onClick={() => applyManagementAction(selected, 'inProgress')}><RefreshCw size={15} />Mark In Progress</button><button type="button" className="mg-btn secondary" onClick={() => applyManagementAction(selected, 'returnToAdmin')}><RotateCcw size={15} />Return to Admin</button></>}</div></div> : <div className="mg-view-modal-footer"><p>Review the complaint information and its history. Select Take Action to record a management decision or progress update.</p><button type="button" className="mg-btn mg-row-action-btn" onClick={() => { setManagementRemark(''); setSelectedMode('action'); }}><ClipboardCheck size={15} />{isManagementEscalated(selected) ? 'Review Escalation' : 'Take Action'}</button></div>}<p className="mg-modal-footnote">Live record: decisions, remarks and status updates are saved to the backend and complaint activity history.</p></section></div>}
  </div>;
}

export default ManagementDashboard;
