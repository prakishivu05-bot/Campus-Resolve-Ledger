import { applyPortalAppearance, getPortalAppearancePreference } from '../utils/portalAppearance';
import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { useComplaints } from '../context/useComplaints';
import api from '../utils/api';
import {
  hodVerifyComplaint,
  confirmLifecycleResolution,
  getLifecycleProgress,
  formatLifecycleError,
} from '../utils/lifecycle-api';
import ResolveAIAssistant from '../components/ai/ResolveAIAssistant';
import ThemeToggle from '../components/ui/ThemeToggle';
import IssueDetails from '../components/issues/IssueDetails';
import AssignComplaints from './AssignComplaints';
import { normalizeComplaint } from '../utils/complaint-normalizer.js';
import { summarizeComplaint } from '../utils/ai-api';
import {
  getUserFirstName,
  getUserFullName,
  getUserInitials,
} from '../utils/user-display';
import {
  ADMIN_STATUS_LABELS,
  mapHodComplaintRow,
  filterHodPendingQueue,
} from '../utils/secondary-tabs-helpers.js';
import { isRoleAllowed } from '../utils/auth-roles.js';

import {
  ShieldCheck,
  LayoutDashboard,
  PlusCircle,
  ClipboardList,
  ClipboardCheck,
  Bell,
  UserRound,
  Settings as SettingsIcon,
  LogOut,
  Menu,
  X,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileText,
  ChevronDown,
  Hash,
  Mail,
  Phone,
  Building2,
  BriefcaseBusiness,
  LockKeyhole,
  CircleCheck,
  Sun,
  Moon,
  Monitor,
  Upload,
  Tag,
  MapPin,
  Send,
  Eye,
  EyeOff,
  Save,
  UserCheck,
} from 'lucide-react';

import '../HODDashboard.css';

function HODDashboard() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const {
    complaints = [],
    fetchComplaints,
    setComplaints,
    updateComplaint,
    fetchExtensionQueue,
    approveDeadlineExtension,
    rejectDeadlineExtension,
    notifications: contextNotifications = [],
    unreadNotificationCount = 0,
    loadingNotifications = false,
    fetchNotifications,
    markNotificationAsRead: contextMarkNotificationAsRead,
    markAllNotificationsAsRead: contextMarkAllNotificationsAsRead,
  } = useComplaints();

  // Extension queue state
  const [extensionRequests, setExtensionRequests] = useState([]);
  const [loadingExtensions, setLoadingExtensions] = useState(false);
  const [extensionError, setExtensionError] = useState(null);
  const [selectedExtension, setSelectedExtension] = useState(null);
  const [extensionReviewRemarks, setExtensionReviewRemarks] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadExtensionQueue = useCallback(async () => {
    if (typeof fetchExtensionQueue !== 'function') return;
    setLoadingExtensions(true);
    setExtensionError(null);
    try {
      const res = await fetchExtensionQueue({ status: 'pending' });
      setExtensionRequests(res.extensions || []);
    } catch (err) {
      setExtensionError(err.message || 'Failed to load deadline extension requests.');
    } finally {
      setLoadingExtensions(false);
    }
  }, [fetchExtensionQueue]);

  useEffect(() => {
    loadExtensionQueue();
  }, [loadExtensionQueue]);

  const handleApproveExtension = async (ext) => {
    setSubmittingReview(true);
    try {
      await approveDeadlineExtension(ext.id, {
        remarks: extensionReviewRemarks.trim() || undefined,
      });
      alert('Deadline extension approved successfully.');
      setSelectedExtension(null);
      setExtensionReviewRemarks('');
      await loadExtensionQueue();
    } catch (err) {
      alert(`Approval failed: ${err.message || 'Server error'}`);
      if (err.status === 409) {
        setSelectedExtension(null);
        await loadExtensionQueue();
      }
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleRejectExtension = async (ext) => {
    if (!extensionReviewRemarks.trim() || extensionReviewRemarks.trim().length < 5) {
      alert('Rejection remarks are mandatory and must be at least 5 characters long.');
      return;
    }
    setSubmittingReview(true);
    try {
      await rejectDeadlineExtension(ext.id, {
        remarks: extensionReviewRemarks.trim(),
      });
      alert('Deadline extension rejected.');
      setSelectedExtension(null);
      setExtensionReviewRemarks('');
      await loadExtensionQueue();
    } catch (err) {
      alert(`Rejection failed: ${err.message || 'Server error'}`);
      if (err.status === 409) {
        setSelectedExtension(null);
        await loadExtensionQueue();
      }
    } finally {
      setSubmittingReview(false);
    }
  };

  const departmentFilterStyle = {
    width: '100%',
    minWidth: 0,
    padding: '11px 12px',
    border: '1px solid #e2e8f0',
    borderRadius: '9px',
    background: '#ffffff',
    color: '#475569',
    fontFamily: 'inherit',
    fontSize: '13px',
    outline: 'none',
  };

  const [activeMenu, setActiveMenu] = useState('Dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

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
    api.get('/analytics/hod')
      .then((res) => {
        if (!cancelled) setAnalytics(res?.data || null);
      })
      .catch((err) => {
        if (!cancelled) {
          setAnalytics(null);
          setAnalyticsError(err.message || 'Failed to load department analytics.');
        }
      })
      .finally(() => {
        if (!cancelled) setAnalyticsLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeMenu, user?.id]);

  // =====================================
  // SETTINGS
  // =====================================

  const [settingsTab, setSettingsTab] = useState('General');
  const [settingsSavedMessage, setSettingsSavedMessage] = useState('');
  const [settings, setSettings] = useState({
    accountNotifications: true,
    emailNotifications: true,
    inAppNotifications: true,
    complaintUpdates: true,
    resolutionUpdates: true,
    profileVisibility: 'Department administrators',
    showContactDetails: false,
    reduceMotion: false,
    compactLayout: false,
    appearanceTheme: getPortalAppearancePreference('HOD').theme,
  });

  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordMessage, setPasswordMessage] = useState('');

  const updateSetting = (name, value) => {
    setSettings((previous) => ({ ...previous, [name]: value }));
    setSettingsSavedMessage('');
  };

  const handleSaveSettings = () => {
    applyPortalAppearance(settings.appearanceTheme, settings.compactLayout, true, 'HOD');
    setSettingsSavedMessage('Your preferences have been saved successfully.');
  };

  const handlePasswordFormChange = (event) => {
    const { name, value } = event.target;
    setPasswordForm((previous) => ({ ...previous, [name]: value }));
    setPasswordMessage('');
  };

  const handlePasswordSubmit = (event) => {
    event.preventDefault();

    if (passwordForm.newPassword.length < 8) {
      setPasswordMessage('Your new password must contain at least 8 characters.');
      return;
    }

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordMessage('The new password and confirmation do not match.');
      return;
    }

    setPasswordMessage(
      'The form is valid. Actual password changes will be enabled after secure backend authentication is connected.'
    );
    setPasswordForm({
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    });
  };

  // =====================================
  // RAISE COMPLAINT FORM
  // =====================================

  const initialComplaintForm = {
    title: '',
    category: '',
    priority: 'Medium',
    location: '',
    description: '',
    attachmentName: '',
    confidential: false,
  };

  const [complaintForm, setComplaintForm] = useState(initialComplaintForm);
  const [raiseComplaintSuccess, setRaiseComplaintSuccess] = useState('');

  // =====================================
  // HOD PROFILE DATA
  // =====================================

  const [profileData, setProfileData] = useState(() => ({
    name: getUserFullName(user, 'Head of Department'),
    hodId: user?.id ? `HOD-${user.id}` : 'HOD',
    designation: 'Head of Department',
    department: user?.department_name || 'Department',
    email: user?.email || '',
    phone: '',
  }));

  useEffect(() => {
    if (!user) return;
    const synced = {
      name: getUserFullName(user, 'Head of Department'),
      hodId: user?.id ? `HOD-${user.id}` : 'HOD',
      designation: 'Head of Department',
      department: user?.department_name || 'Department',
      email: user?.email || '',
      phone: '',
    };
    setProfileData(synced);
    setProfileForm(synced);
  }, [user]);

  const hodDepartmentCode = (() => {
    const department = profileData.department.toLowerCase();
    if (department.includes('computer science') || department === 'cse') return 'CSE';
    if (department.includes('electronics') || department === 'ece') return 'ECE';
    if (department.includes('information science') || department === 'ise') return 'ISE';
    if (department.includes('electrical') || department === 'eee') return 'EEE';
    if (department.includes('mechanical') || department === 'me') return 'ME';
    return profileData.department.toUpperCase();
  })();

  // Normalize department names even when the form stores a code and
  // full department name together, e.g. "CSE - Computer Science".
  const normalizeDepartment = (value = '') => {
    const normalized = String(value)
      .toLowerCase()
      .replace(/[^a-z]/g, '');

    if (!normalized) return '';
    if (normalized.includes('cse') || normalized.includes('computerscience')) return 'CSE';
    if (normalized.includes('ece') || normalized.includes('electronics')) return 'ECE';
    if (normalized.includes('ise') || normalized.includes('informationscience')) return 'ISE';
    if (normalized.includes('eee') || normalized.includes('electrical')) return 'EEE';
    if (normalized === 'me' || normalized.includes('mechanical')) return 'ME';

    return normalized.toUpperCase();
  };

  const [profileForm, setProfileForm] = useState(profileData);
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  const handleProfileChange = (event) => {
    const { name, value } = event.target;

    setProfileForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleProfileSave = (event) => {
    event.preventDefault();

    setProfileData(profileForm);
    setIsEditingProfile(false);

    window.alert('Profile updated successfully!');
  };

  const handleProfileCancel = () => {
    setProfileForm(profileData);
    setIsEditingProfile(false);
  };

  // Selected complaint in the shared Admin-to-HOD verification workflow.
  const [selectedComplaint, setSelectedComplaint] = useState(null);
  const [hodAiSummary, setHodAiSummary] = useState(null);
  const [hodAiSummaryLoading, setHodAiSummaryLoading] = useState(false);

  const openPendingComplaintModal = (complaint) => {
    setSelectedComplaint(complaint);
    setHodAiSummary(null);
    const numericId = complaint?.numericId || (Number.isInteger(Number(complaint?.id)) ? Number(complaint.id) : null);
    if (!numericId) return;

    if (!complaint?.description) {
      api.get(`/complaints/${numericId}`)
        .then((res) => {
          const full = res?.data?.complaint || res?.data;
          if (full?.description) {
            setSelectedComplaint((prev) =>
              prev && (prev.numericId === numericId || prev.id === complaint.id)
                ? { ...prev, description: full.description }
                : prev
            );
          }
        })
        .catch(() => {});
    }

    setHodAiSummaryLoading(true);
    summarizeComplaint(numericId)
      .then((res) => {
        setHodAiSummary(res?.analysis || null);
      })
      .catch(() => {
        setHodAiSummary(null);
      })
      .finally(() => {
        setHodAiSummaryLoading(false);
      });
  };

  // =====================================
  // DEPARTMENT COMPLAINTS DATA (LIVE API)
  // =====================================

  const [deptComplaintsList, setDeptComplaintsList] = useState([]);
  const [deptComplaintsPagination, setDeptComplaintsPagination] = useState({
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [deptComplaintsPage, setDeptComplaintsPage] = useState(1);
  const [deptComplaintsLoading, setDeptComplaintsLoading] = useState(false);
  const [deptComplaintsError, setDeptComplaintsError] = useState(null);
  const [deptDetailLoading, setDeptDetailLoading] = useState(false);

  const [selectedDepartmentComplaint, setSelectedDepartmentComplaint] =
    useState(null);
  const [detailedComplaint, setDetailedComplaint] = useState(null);

  const openFullIssueDetails = async (complaint) => {
    const numericId = complaint?.numericId || (Number.isInteger(Number(complaint?.id)) ? Number(complaint.id) : null);
    if (!numericId) {
      setDetailedComplaint(normalizeComplaint(complaint) || complaint);
      return;
    }
    try {
      const res = await api.get(`/complaints/${numericId}`);
      const full = res?.data?.complaint || res?.data;
      setDetailedComplaint(full ? normalizeComplaint(full) : (normalizeComplaint(complaint) || complaint));
    } catch {
      setDetailedComplaint(normalizeComplaint(complaint) || complaint);
    }
  };

  const [departmentSearch, setDepartmentSearch] = useState('');
  const [departmentStatusFilter, setDepartmentStatusFilter] = useState('All');

  const fetchDepartmentComplaints = useCallback(async () => {
    if (!isRoleAllowed(user?.role, ['HOD'])) {
      setDeptComplaintsList([]);
      setDeptComplaintsError('Access denied. Department Head authorization required.');
      return;
    }

    setDeptComplaintsLoading(true);
    setDeptComplaintsError(null);
    try {
      const params = new URLSearchParams({
        page: String(deptComplaintsPage),
        limit: '10',
      });
      if (departmentSearch.trim()) {
        params.set('search', departmentSearch.trim());
      }
      if (departmentStatusFilter !== 'All') {
        params.set('status', departmentStatusFilter);
      }

      const res = await api.get(`/complaints?${params.toString()}`);
      const rows = Array.isArray(res?.data) ? res.data : [];
      setDeptComplaintsList(rows.map(mapHodComplaintRow).filter(Boolean));
      if (res?.pagination) {
        setDeptComplaintsPagination(res.pagination);
      } else {
        setDeptComplaintsPagination({
          total: rows.length,
          page: deptComplaintsPage,
          limit: 10,
          totalPages: 1,
          hasNextPage: false,
          hasPrevPage: deptComplaintsPage > 1,
        });
      }
    } catch (err) {
      setDeptComplaintsError(err?.message || 'Failed to load department complaints.');
      setDeptComplaintsList([]);
    } finally {
      setDeptComplaintsLoading(false);
    }
  }, [user?.role, deptComplaintsPage, departmentSearch, departmentStatusFilter]);

  useEffect(() => {
    fetchDepartmentComplaints();
  }, [fetchDepartmentComplaints]);

  useEffect(() => {
    setDeptComplaintsPage(1);
  }, [departmentSearch, departmentStatusFilter]);

  const handleViewDepartmentComplaint = async (complaint) => {
    await openFullIssueDetails(complaint);
  };

  const [departmentCategoryFilter, setDepartmentCategoryFilter] =
    useState('All');

  const [departmentPriorityFilter, setDepartmentPriorityFilter] =
    useState('All');

  // =====================================
  // NOTIFICATIONS DATA (Real Backend Integration)
  // =====================================

  const [dismissedNotificationIds, setDismissedNotificationIds] = useState(new Set());
  const notifications = contextNotifications.filter((n) => !dismissedNotificationIds.has(n.id));
  const [notificationFilter, setNotificationFilter] = useState('All');

  useEffect(() => {
    if (activeMenu === 'Notifications' && typeof fetchNotifications === 'function') {
      fetchNotifications().catch(() => {});
    }
  }, [activeMenu, fetchNotifications]);

  // Filter notifications
  const filteredNotifications = notifications.filter((notification) => {
    if (notificationFilter === 'Unread') {
      return !notification.read;
    }

    if (notificationFilter === 'Read') {
      return notification.read;
    }

    return true;
  });

  // Mark individual notification as read
  const markNotificationAsRead = async (notificationId) => {
    try {
      await contextMarkNotificationAsRead(notificationId);
    } catch (err) {
      console.warn('Failed to mark notification as read:', err);
    }
  };

  // Mark all notifications as read
  const markAllNotificationsAsRead = async () => {
    try {
      await contextMarkAllNotificationsAsRead();
    } catch (err) {
      console.warn('Failed to mark all notifications as read:', err);
    }
  };

  // =====================================
  // SIDEBAR MENU ITEMS
  // =====================================

  const menuItems = [
    { name: 'Dashboard', icon: LayoutDashboard },
    { name: 'Raise Complaint', icon: PlusCircle },
    { name: 'Pending Verification', icon: Search },
    { name: 'Department Complaints', icon: ClipboardList },
    { name: 'Assign Complaints', icon: UserCheck },
    { name: 'Notifications', icon: Bell },
  ];

  // =====================================
  // DASHBOARD SUMMARY CARDS (live data)
  // =====================================

  const hodByStatus = analytics?.by_status || {};
  const formatHodVal = (val) =>
    analyticsLoading ? '…' : analyticsError ? '—' : String(val ?? 0).padStart(2, '0');

  const summaryCards = [
    {
      title: 'Total Complaints',
      value: formatHodVal(analytics?.total),
      description: 'Complaints reported in your department',
      icon: ClipboardList,
      color: 'blue',
    },
    {
      title: 'Pending Approvals',
      value: formatHodVal(
        (hodByStatus.admin_verified || 0) +
          (hodByStatus.reopened || 0) +
          (hodByStatus.submitted || 0) +
          (hodByStatus.under_review || 0)
      ),
      description: 'Require your verification',
      icon: Clock,
      color: 'orange',
    },
    {
      title: 'Approved Complaints',
      value: formatHodVal(hodByStatus.approved),
      description: 'Successfully approved',
      icon: CheckCircle2,
      color: 'green',
    },
    {
      title: 'Rejected Complaints',
      value: formatHodVal(hodByStatus.rejected),
      description: 'Returned with remarks',
      icon: AlertCircle,
      color: 'red',
    },
    {
      title: 'Pending Resolution Verification',
      value: formatHodVal(hodByStatus.awaiting_verification),
      description: 'Resolution evidence needs review',
      icon: FileText,
      color: 'purple',
    },
    {
      title: 'Resolved Complaints',
      value: formatHodVal(analytics?.resolved_or_closed),
      description: 'Successfully completed',
      icon: CheckCircle2,
      color: 'teal',
    },
  ];

  // =====================================
  // RECENT COMPLAINTS (live from ComplaintContext)
  // =====================================

  const recentComplaints = (complaints || []).slice(0, 5).map((c) => {
    const masked = Boolean(c.reporterIdentityMasked || c.reporter_identity_masked || c.isConfidential || c.is_confidential);
    return {
      id: c.complaint_code || c.id || '',
      title: c.title || '',
      submittedBy: masked ? 'Confidential Reporter' : (c.submittedBy || c.student || c.submitterName || 'N/A'),
      category: c.category || 'General',
      status: c.status || '',
    };
  });

  // =====================================
  // RAISE COMPLAINT HANDLERS
  // =====================================

  const handleComplaintFormChange = (event) => {
    const { name, value } = event.target;

    setComplaintForm((previous) => ({
      ...previous,
      [name]: value,
    }));

    if (raiseComplaintSuccess) {
      setRaiseComplaintSuccess('');
    }
  };

  const handleComplaintAttachment = (event) => {
    const file = event.target.files?.[0];

    setComplaintForm((previous) => ({
      ...previous,
      attachmentName: file ? file.name : '',
    }));
  };

  const handleRaiseComplaintSubmit = (event) => {
    event.preventDefault();

    const nextNumber = complaints.reduce((highest, item) => {
      const match = String(item.id || '').match(/^CLR-(\d+)$/);
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0) + 1;

    const newComplaint = {
      id: `CLR-${String(nextNumber).padStart(4, '0')}`,
      title: complaintForm.title.trim(),
      submittedBy: profileData.name,
      student: profileData.name,
      submitterName: profileData.name,
      submitterRole: 'HOD',
      submitterId: profileData.hodId,
      department: hodDepartmentCode,
      category: complaintForm.category,
      priority: complaintForm.priority,
      date: new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
      status: 'Pending Verification',
      assignedTo: 'Awaiting Admin Review',
      description: complaintForm.description.trim(),
      location: complaintForm.location.trim(),
      attachment: complaintForm.attachmentName,
      confidential: complaintForm.confidential,
      remarks: 'Submitted by HOD. Awaiting Admin review.',
      adminRemarks: 'Awaiting Admin review.',
      hodRemarks: 'Submitted by HOD.',
      verificationRoute: 'HOD Verification Not Required',
      adminVerification: 'Pending',
      hodVerification: 'Not Required',
      history: [
        {
          action: 'Complaint Submitted',
          description: 'HOD submitted a complaint for Admin review.',
          performedBy: profileData.name,
          role: 'HOD',
          date: new Date().toISOString(),
        },
      ],
    };

    setComplaints((previous) => [newComplaint, ...previous]);
    setComplaintForm(initialComplaintForm);
    setRaiseComplaintSuccess(
      `Complaint ${newComplaint.id} has been submitted successfully.`
    );

    // Clear the native file input after successful submission.
    const fileInput = document.getElementById('hod-complaint-attachment');
    if (fileInput) fileInput.value = '';
  };

  // =====================================
  // NAVIGATION
  // =====================================

  const handleNavigation = (menuName) => {
    setActiveMenu(menuName);
    setSidebarOpen(false);
    setSelectedComplaint(null);
    setSelectedDepartmentComplaint(null);
  };

  // =====================================
  // STATUS CLASS
  // =====================================

  const getStatusClass = (status) => {
    switch (status) {
      case 'Pending Approval':
        return 'hod-status-pending';

      case 'Approved':
      case 'Approved – Awaiting Assignment':
        return 'hod-status-approved';

      case 'Rejected':
        return 'hod-status-rejected';

      case 'Resolved':
      case 'Closed':
        return 'hod-status-resolved';

      case 'Pending HOD Verification':
      case 'In Progress':
        return 'hod-status-pending';

      case 'Forwarded to Admin':
        return 'hod-status-approved';

      case 'Returned to Faculty':
        return 'hod-status-rejected';

      default:
        return '';
    }
  };

  // =====================================
  // APPROVE COMPLAINT
  // =====================================

  const handleApprove = async (complaintId) => {
    const remarks = window.prompt(
      'Enter your approval remarks (optional):'
    );

    if (remarks === null) return;

    const existingComplaint = complaints.find(
      (complaint) => String(complaint.id) === String(complaintId) || String(complaint.numericId) === String(complaintId)
    );
    const targetId = existingComplaint?.numericId || complaintId;

    try {
      const result = await hodVerifyComplaint(targetId, {
        decision: 'approved',
        remarks: remarks.trim(),
      });

      const now = new Date().toISOString();
      const verificationUpdate = {
        status: result?.status || 'hod_verified',
        hodVerification: 'Verified',
        hodRemarks: remarks.trim(),
        hodVerifiedAt: now,
      };

      if (existingComplaint) {
        updateComplaint(existingComplaint.id, verificationUpdate);
      }
      setDetailedComplaint((prev) =>
        prev && (String(prev.id) === String(complaintId) || String(prev.numericId) === String(complaintId))
          ? { ...prev, ...verificationUpdate, rawStatus: result?.status || 'hod_verified' }
          : prev
      );
      fetchComplaints?.();
      fetchDepartmentComplaints();
      setSelectedComplaint(null);
      window.alert('Complaint approved successfully!');
    } catch (err) {
      window.alert(formatLifecycleError(err));
    }
  };

  // =====================================
  // REJECT COMPLAINT
  // =====================================

  const handleReject = async (complaintId) => {
    const remarks = window.prompt(
      'Enter the reason for rejecting this complaint:'
    );

    if (remarks === null) return;

    if (!remarks.trim()) {
      window.alert('Rejection remarks are mandatory.');
      return;
    }

    const existingComplaint = complaints.find(
      (complaint) => String(complaint.id) === String(complaintId) || String(complaint.numericId) === String(complaintId)
    );
    const targetId = existingComplaint?.numericId || complaintId;

    try {
      const result = await hodVerifyComplaint(targetId, {
        decision: 'rejected',
        remarks: remarks.trim(),
      });

      const now = new Date().toISOString();
      const verificationUpdate = {
        status: result?.status || 'Rejected',
        hodVerification: 'Rejected',
        hodRemarks: remarks.trim(),
        hodRejectedAt: now,
      };

      if (existingComplaint) {
        updateComplaint(existingComplaint.id, verificationUpdate);
      }
      setDetailedComplaint(null);
      fetchComplaints?.();
      fetchDepartmentComplaints();
      setSelectedComplaint(null);
      window.alert('Complaint rejected successfully.');
    } catch (err) {
      window.alert(formatLifecycleError(err));
    }
  };

  // =====================================
  // PENDING COMPLAINTS FILTER
  // =====================================

  const livePendingApprovalList = filterHodPendingQueue(complaints, {
    user,
    hodDepartmentCode,
  });

  const pendingApprovalList = livePendingApprovalList;

  // =====================================
  // DEPARTMENT COMPLAINTS FILTERS (LIVE)
  // =====================================

  const departmentCategoryOptions = Array.from(
    new Set(deptComplaintsList.map((c) => c.category).filter(Boolean))
  );

  const filteredDepartmentComplaints = deptComplaintsList.filter(
    (complaint) => {
      const matchesCategory =
        departmentCategoryFilter === 'All' ||
        complaint.category === departmentCategoryFilter;

      const matchesPriority =
        departmentPriorityFilter === 'All' ||
        complaint.priority === departmentPriorityFilter;

      return matchesCategory && matchesPriority;
    }
  );

  // =====================================
  // GLOBAL TOPBAR SEARCH
  // =====================================

  const handleGlobalSearch = (event) => {
    event.preventDefault();
    const query = globalSearch.trim();
    if (!query) return;

    const normalizedQuery = query.toLowerCase();
    const menuMatches = [
      'Dashboard',
      'Raise Complaint',
      'Pending Verification',
      'Department Complaints',
      'Notifications',
      'My Profile',
      'Settings',
    ];
    const matchingMenu = menuMatches.find((menu) =>
      menu.toLowerCase().includes(normalizedQuery)
    );

    if (matchingMenu) {
      handleNavigation(matchingMenu);
      setGlobalSearch('');
      return;
    }

    const complaintRecords = [
      ...complaints,
      ...deptComplaintsList,
    ];
    const matchingComplaint = complaintRecords.some((complaint) => {
      const searchableText = [
        complaint.id,
        complaint.title,
        complaint.submittedBy,
        complaint.student,
        complaint.submitterName,
        complaint.category,
        complaint.priority,
        complaint.status,
        complaint.description,
        complaint.location,
        complaint.assignedTo,
        complaint.department,
        complaint.facultyName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return searchableText.includes(normalizedQuery);
    });

    if (matchingComplaint) {
      setDepartmentSearch(query);
      setDepartmentStatusFilter('All');
      setDepartmentCategoryFilter('All');
      setDepartmentPriorityFilter('All');
      handleNavigation('Department Complaints');
      setGlobalSearch('');
      return;
    }

    const matchingNotification = notifications.some((notification) =>
      `${notification.title} ${notification.message} ${notification.type}`
        .toLowerCase()
        .includes(normalizedQuery)
    );

    if (matchingNotification) {
      handleNavigation('Notifications');
      setGlobalSearch('');
      return;
    }

    // Keep the entered query visible in the department complaint search so
    // the user gets the existing "No complaints found" feedback and can edit it.
    setDepartmentSearch(query);
    setDepartmentStatusFilter('All');
    setDepartmentCategoryFilter('All');
    setDepartmentPriorityFilter('All');
    handleNavigation('Department Complaints');
    setGlobalSearch('');
  };

  // =====================================
  // JSX
  // =====================================

  return (
    <div className="hod-dashboard">

      {/* MOBILE HEADER */}

      <div className="hod-mobile-header">

        <button
          className="hod-mobile-menu-btn"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label="Toggle sidebar"
        >
          {sidebarOpen ? <X size={23} /> : <Menu size={23} />}
        </button>

        <div className="hod-mobile-brand">
          <ShieldCheck size={25} />
          <span>Campus Resolve Ledger</span>
        </div>

      </div>

      {/* SIDEBAR */}

      <aside
        className={`hod-sidebar ${
          sidebarOpen ? 'hod-sidebar-open' : ''
        }`}
      >

        {/* CAMPUS RESOLVE LEDGER LOGO */}

        <div className="hod-sidebar-brand">

          <div className="hod-sidebar-logo">
            <ShieldCheck size={27} />
          </div>

          <div className="hod-brand-text">
            <h2>Campus Resolve</h2>
            <span>Ledger</span>
          </div>

          <button
            className="hod-sidebar-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={20} />
          </button>

        </div>

        {/* NAVIGATION */}

        <nav className="hod-navigation">

          <p className="hod-nav-heading">MAIN MENU</p>

          {menuItems.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.name}
                className={`hod-nav-item ${
                  activeMenu === item.name
                    ? 'hod-nav-active'
                    : ''
                }`}
                onClick={() => handleNavigation(item.name)}
              >
                <Icon size={19} />
                <span>{item.name}</span>
              </button>
            );
          })}

          <p className="hod-nav-heading hod-account-heading">
            ACCOUNT
          </p>

          <button
            className={`hod-nav-item ${
              activeMenu === 'My Profile'
                ? 'hod-nav-active'
                : ''
            }`}
            onClick={() => handleNavigation('My Profile')}
          >
            <UserRound size={19} />
            <span>My Profile</span>
          </button>

          <button
            className={`hod-nav-item ${
              activeMenu === 'Settings'
                ? 'hod-nav-active'
                : ''
            }`}
            onClick={() => handleNavigation('Settings')}
          >
            <SettingsIcon size={19} />
            <span>Settings</span>
          </button>

        </nav>

        {/* LOGOUT */}

        <div className="hod-sidebar-bottom">

          <button
            className="hod-nav-item hod-logout-item"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
          >
            <LogOut size={19} />
            <span>Logout</span>
          </button>

        </div>

      </aside>

      {/* MOBILE OVERLAY */}

      {sidebarOpen && (
        <div
          className="hod-sidebar-overlay"
          onClick={() => setSidebarOpen(false)}
        ></div>
      )}

      {/* MAIN CONTENT */}

      <main className="hod-main">

        {/* TOPBAR */}

        <header className="hod-topbar">

          <div className="hod-topbar-left">
            <h2>{activeMenu}</h2>

            <p>
              Campus Resolve Ledger / HOD Portal
            </p>
          </div>

          <div className="hod-topbar-right">

            {/* SEARCH BAR */}

            <form className="hod-search" onSubmit={handleGlobalSearch} role="search">
              <Search size={17} />

              <input
                type="search"
                value={globalSearch}
                onChange={(event) => setGlobalSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setGlobalSearch('');
                }}
                placeholder="Search complaints, pages, notifications..."
                aria-label="Search HOD portal"
              />
            </form>

            {/* NOTIFICATIONS */}

            <ThemeToggle mode="portal" />

            <button
              className="hod-notification-btn"
              onClick={() => handleNavigation('Notifications')}
              aria-label={`Notifications, ${unreadNotificationCount} unread`}
              style={{ position: 'relative' }}
            >
              <Bell size={22} />

              {unreadNotificationCount > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: '-5px',
                    right: '-7px',
                    minWidth: '17px',
                    height: '17px',
                    padding: '0 4px',
                    borderRadius: '20px',
                    background: '#ef4444',
                    color: '#ffffff',
                    fontSize: '10px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {unreadNotificationCount}
                </span>
              )}
            </button>

            {/* PROFILE */}

            <button
              className="hod-profile-btn"
              onClick={() => handleNavigation('My Profile')}
            >
              <div className="hod-profile-avatar">
                {profileData.name.charAt(0).toUpperCase()}
              </div>

              <span>{profileData.name}</span>

              <ChevronDown size={17} />
            </button>

          </div>

        </header>

        {/* =====================================
            DASHBOARD PAGE
        ===================================== */}

        {detailedComplaint ? (
          <div className="hod-content">
            <IssueDetails
              issue={detailedComplaint}
              role="HOD"
              onBack={() => {
                setDetailedComplaint(null);
                fetchComplaints?.();
                fetchDepartmentComplaints();
              }}
              onHodVerify={(targetIssue) => handleApprove(targetIssue?.numericId || targetIssue?.id)}
              onHodReject={(targetIssue) => handleReject(targetIssue?.numericId || targetIssue?.id)}
              onAssignIssue={() => {
                setDetailedComplaint(null);
                setActiveMenu('Assign Complaints');
              }}
            />
          </div>
        ) : activeMenu === 'Dashboard' ? (

          <div className="hod-content">

            <section className="hod-welcome">

              <div>
                <h1>Welcome back, {getUserFirstName(user, 'HOD')}! 👋</h1>

                <p>
                  Manage your department complaints and monitor
                  verification activities.
                </p>
              </div>

              <button
                className="hod-raise-btn"
                onClick={() =>
                  handleNavigation('Raise Complaint')
                }
              >
                <PlusCircle size={19} />
                <span>Report New Issue</span>
              </button>

            </section>

            {(analyticsError || deptComplaintsError) && (
              <div
                role="alert"
                style={{
                  marginBottom: '16px',
                  padding: '12px 16px',
                  borderRadius: '10px',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: '13px',
                }}
              >
                {analyticsError || deptComplaintsError}
              </div>
            )}

            <section className="hod-summary-section">

              <div className="hod-summary-grid">

                {summaryCards.map((card) => {
                  const Icon = card.icon;

                  return (
                    <div
                      className="hod-summary-card"
                      key={card.title}
                    >

                      <div className="hod-summary-card-heading">

                        <div
                          className={`hod-card-icon hod-${card.color}`}
                        >
                          <Icon size={23} />
                        </div>

                        <span>{card.title}</span>

                      </div>

                      <h2>{card.value}</h2>

                      <p>{card.description}</p>

                    </div>
                  );
                })}

              </div>

            </section>

            {/* RECENT COMPLAINTS */}

            <section className="hod-recent-section">

              <div className="hod-section-heading">

                <div>
                  <h2>Recent Department Complaints</h2>

                  <p>
                    Track the latest complaints reported in your
                    department.
                  </p>
                </div>

                <button
                  className="hod-view-all-btn"
                  onClick={() =>
                    handleNavigation('Department Complaints')
                  }
                >
                  View All
                </button>

              </div>

              <div className="hod-table-container">

                <table className="hod-complaints-table">

                  <thead>
                    <tr>
                      <th>Complaint ID</th>
                      <th>Complaint Title</th>
                      <th>Submitted By</th>
                      <th>Category</th>
                      <th>Status</th>
                    </tr>
                  </thead>

                  <tbody>

                    {recentComplaints.map((complaint) => (

                      <tr key={complaint.id}>

                        <td>{complaint.id}</td>
                        <td>{complaint.title}</td>
                        <td>{complaint.submittedBy}</td>
                        <td>{complaint.category}</td>

                        <td>
                          <span
                            className={`hod-status ${getStatusClass(
                              complaint.status
                            )}`}
                          >
                            {complaint.status}
                          </span>
                        </td>

                      </tr>

                    ))}

                  </tbody>

                </table>

              </div>

            </section>

          </div>

        ) : activeMenu === 'Raise Complaint' ? (

          /* =====================================
             RAISE COMPLAINT PAGE - STUDENT PORTAL STYLE
          ===================================== */

          <div className="hod-content" style={{ paddingBottom: '40px' }}>
            <section className="hod-welcome" style={{ marginBottom: '22px' }}>
              <div>
                <h1>Raise a Complaint</h1>
                <p>Report an issue in your department and submit it to Admin for review.</p>
              </div>
            </section>

            <section
              className="hod-recent-section"
              style={{
                width: '100%',
                maxWidth: 'none',
                margin: '0 auto',
                padding: '28px 30px',
                boxSizing: 'border-box',
                borderRadius: '18px',
              }}
            >
              <div style={{ paddingBottom: '24px', marginBottom: '24px', borderBottom: '1px solid #edf0f5' }}>
                <h2 style={{ margin: '0 0 8px', color: '#17233b', fontSize: '20px' }}>
                  Issue Details
                </h2>
                <p style={{ margin: 0, color: '#8795aa', fontSize: '14px' }}>
                  Fields marked with <span style={{ color: '#ef4444' }}>*</span> are mandatory.
                </p>
              </div>

              {raiseComplaintSuccess && (
                <div
                  role="status"
                  style={{
                    padding: '13px 15px',
                    marginBottom: '22px',
                    border: '1px solid #a7f3d0',
                    borderRadius: '10px',
                    background: '#ecfdf5',
                    color: '#047857',
                    fontSize: '13px',
                    fontWeight: 650,
                  }}
                >
                  <CheckCircle2 size={17} style={{ verticalAlign: 'middle', marginRight: '8px' }} />
                  {raiseComplaintSuccess}
                </div>
              )}

              <form className="hod-raise-complaint-form" onSubmit={handleRaiseComplaintSubmit}>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '22px' }}>
                  {/* ISSUE TITLE */}
                  <div>
                    <label className="hod-complaint-label" htmlFor="hod-complaint-title" style={{ display: 'block', marginBottom: '9px', color: '#34445f', fontSize: '14px', fontWeight: 650 }}>
                      Issue Title <span style={{ color: '#ef4444' }}>*</span>
                    </label>
                    <input
                      id="hod-complaint-title"
                      className="hod-complaint-control"
                      name="title"
                      type="text"
                      value={complaintForm.title}
                      onChange={handleComplaintFormChange}
                      placeholder="Briefly describe your issue"
                      maxLength={100}
                      required
                      style={{ width: '100%', boxSizing: 'border-box', padding: '15px 18px', border: '1px solid #dbe3ef', borderRadius: '11px', outline: 'none', color: '#334155', fontFamily: 'inherit', fontSize: '14px' }}
                    />
                    <p style={{ margin: '6px 0 0', color: '#94a3b8', fontSize: '12px', textAlign: 'right' }}>
                      {complaintForm.title.length}/100 characters
                    </p>
                  </div>

                  {/* ISSUE DESCRIPTION */}
                  <div>
                    <label className="hod-complaint-label" htmlFor="hod-complaint-description" style={{ display: 'block', marginBottom: '9px', color: '#34445f', fontSize: '14px', fontWeight: 650 }}>
                      Issue Description <span style={{ color: '#ef4444' }}>*</span>
                    </label>
                    <textarea
                      id="hod-complaint-description"
                      className="hod-complaint-control"
                      name="description"
                      value={complaintForm.description}
                      onChange={handleComplaintFormChange}
                      placeholder="Explain the issue in detail. Include when it started and how it affects your department..."
                      rows={5}
                      maxLength={1000}
                      required
                      style={{ width: '100%', boxSizing: 'border-box', padding: '15px 18px', border: '1px solid #dbe3ef', borderRadius: '11px', outline: 'none', color: '#334155', fontFamily: 'inherit', fontSize: '14px', lineHeight: 1.6, resize: 'vertical' }}
                    />
                    <p style={{ margin: '6px 0 0', color: '#94a3b8', fontSize: '12px', textAlign: 'right' }}>
                      {complaintForm.description.length}/1000 characters
                    </p>
                  </div>

                  {/* CATEGORY AND LOCATION */}
                  <div className="hod-profile-fields" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '22px' }}>
                    <div>
                      <label className="hod-complaint-label" htmlFor="hod-complaint-category" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '9px', color: '#34445f', fontSize: '14px', fontWeight: 650 }}>
                        <Tag size={18} /> Issue Category <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <select id="hod-complaint-category" className="hod-complaint-control" name="category" value={complaintForm.category} onChange={handleComplaintFormChange} required style={{ ...departmentFilterStyle, padding: '14px 15px', borderRadius: '11px', fontSize: '14px' }}>
                        <option value="">Select a category</option>
                        <option value="Infrastructure">Infrastructure</option>
                        <option value="Equipment">Equipment</option>
                        <option value="Network">Network</option>
                        <option value="Electrical">Electrical</option>
                        <option value="Furniture">Furniture</option>
                        <option value="Cleanliness">Cleanliness</option>
                        <option value="Safety">Safety</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="hod-complaint-label" htmlFor="hod-complaint-location" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '9px', color: '#34445f', fontSize: '14px', fontWeight: 650 }}>
                        <MapPin size={18} /> Location of Issue <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <input id="hod-complaint-location" className="hod-complaint-control" name="location" type="text" value={complaintForm.location} onChange={handleComplaintFormChange} placeholder="Example: Block A, Room 204" maxLength={120} required style={{ width: '100%', boxSizing: 'border-box', padding: '14px 15px', border: '1px solid #dbe3ef', borderRadius: '11px', outline: 'none', color: '#334155', fontFamily: 'inherit', fontSize: '14px' }} />
                    </div>
                  </div>

                  {/* PRIORITY */}
                  <div>
                    <label className="hod-complaint-label" htmlFor="hod-complaint-priority" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '9px', color: '#34445f', fontSize: '14px', fontWeight: 650 }}>
                      <AlertCircle size={18} /> Priority Level
                    </label>
                    <select id="hod-complaint-priority" className="hod-complaint-control" name="priority" value={complaintForm.priority} onChange={handleComplaintFormChange} required style={{ ...departmentFilterStyle, padding: '14px 15px', borderRadius: '11px', fontSize: '14px' }}>
                      <option value="Low">Low - Can be addressed later</option>
                      <option value="Medium">Medium - Needs attention</option>
                      <option value="High">High - Requires urgent attention</option>
                      <option value="Critical">Critical - Immediate action required</option>
                    </select>
                  </div>

                  {/* ATTACHMENT */}
                  <div>
                    <label className="hod-complaint-label" htmlFor="hod-complaint-attachment" style={{ display: 'block', marginBottom: '9px', color: '#34445f', fontSize: '14px', fontWeight: 650 }}>
                      Supporting Photographs / Documents
                    </label>
                    <label
                      htmlFor="hod-complaint-attachment"
                      className="hod-complaint-upload"
                      style={{
                        minHeight: '150px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '10px',
                        padding: '20px',
                        border: '1px dashed #c9c3ff',
                        borderRadius: '13px',
                        background: '#f5f3ff',
                        color: '#6554e8',
                        cursor: 'pointer',
                        textAlign: 'center',
                        boxSizing: 'border-box',
                      }}
                    >
                      <Upload size={30} />
                      <strong style={{ fontSize: '15px' }}>Click to upload files</strong>
                      <span style={{ color: '#ef4444', fontSize: '13px' }}>Images or PDF documents</span>
                      {complaintForm.attachmentName && (
                        <span style={{ color: '#475569', fontSize: '12px' }}>Selected: {complaintForm.attachmentName}</span>
                      )}
                    </label>
                    <input
                      id="hod-complaint-attachment"
                      type="file"
                      accept="image/*,.pdf,.doc,.docx"
                      onChange={handleComplaintAttachment}
                      style={{ display: 'none' }}
                    />
                  </div>

                  {/* CONFIDENTIAL ISSUE */}
                  <div className="hod-confidential-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', padding: '17px 19px', border: '1px solid #dce3ff', borderRadius: '13px', background: '#f7f8ff' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
                      <div className="hod-confidential-icon" style={{ width: '48px', height: '48px', minWidth: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '13px', background: '#e9e8ff', color: '#5948e8' }}>
                        <ShieldCheck size={25} />
                      </div>
                      <div>
                        <strong className="hod-confidential-title" style={{ display: 'block', color: '#25344e', fontSize: '14px' }}>Confidential Issue</strong>
                        <p className="hod-confidential-description" style={{ margin: '6px 0 0', color: '#8795aa', fontSize: '13px', lineHeight: 1.5 }}>
                          Request restricted access to your identity. Authorized staff may still need your details to investigate the issue.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={complaintForm.confidential}
                      aria-label="Mark complaint as confidential"
                      onClick={() => setComplaintForm((previous) => ({ ...previous, confidential: !previous.confidential }))}
                      style={{ width: '52px', height: '29px', minWidth: '52px', padding: '3px', border: 'none', borderRadius: '20px', background: complaintForm.confidential ? '#6554e8' : '#cbd5e1', cursor: 'pointer', display: 'flex', justifyContent: complaintForm.confidential ? 'flex-end' : 'flex-start', alignItems: 'center' }}
                    >
                      <span style={{ width: '23px', height: '23px', borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', flexWrap: 'wrap', marginTop: '28px', paddingTop: '23px', borderTop: '1px solid #edf0f5' }}>
                  <p style={{ margin: 0, color: '#8795aa', fontSize: '13px' }}>Please review your issue before submitting.</p>
                  <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                    <button type="button" className="hod-view-all-btn" onClick={() => {
                      setComplaintForm(initialComplaintForm);
                      setRaiseComplaintSuccess('');
                      const fileInput = document.getElementById('hod-complaint-attachment');
                      if (fileInput) fileInput.value = '';
                    }}>
                      Reset Form
                    </button>
                    <button type="submit" className="hod-raise-btn" style={{ padding: '13px 22px', fontSize: '14px' }}>
                      <Send size={18} /> Submit Issue
                    </button>
                  </div>
                </div>
              </form>
            </section>
          </div>

        ) : activeMenu === 'Pending Verification' ? (

          /* =====================================
             PENDING VERIFICATION PAGE
          ===================================== */

          <div className="hod-content">

            <section className="hod-welcome">

              <div>
                <h1>Pending Verification</h1>

                <p>
                  Review complaints forwarded by the Admin for
                  your approval.
                </p>
              </div>

            </section>

            <section className="hod-recent-section">

              <div className="hod-section-heading">

                <div>
                  <h2>Complaints Awaiting Approval</h2>

                  <p>
                    Review the complaint details and provide
                    your decision.
                  </p>
                </div>

                <span className="hod-pending-count">
                  {pendingApprovalList.length} Pending
                </span>

              </div>

              {pendingApprovalList.length === 0 ? (

                <div className="hod-empty-state">

                  <CheckCircle2 size={40} />

                  <h3>All caught up!</h3>

                  <p>
                    There are no complaints awaiting your approval.
                  </p>

                </div>

              ) : (

                <div className="hod-table-container">

                  <table className="hod-complaints-table">

                    <thead>
                      <tr>
                        <th>Complaint ID</th>
                        <th>Complaint Title</th>
                        <th>Submitted By</th>
                        <th>Category</th>
                        <th>Priority</th>
                        <th>Action</th>
                      </tr>
                    </thead>

                    <tbody>

                      {pendingApprovalList.map((complaint) => (

                        <tr key={complaint.id}>

                          <td>{complaint.id}</td>
                          <td>{complaint.title}</td>
                          <td>{complaint.submittedBy}</td>
                          <td>{complaint.category}</td>

                          <td>
                            <span
                              className={
                                complaint.priority === 'High'
                                  ? 'hod-priority-high'
                                  : 'hod-priority-medium'
                              }
                            >
                              {complaint.priority}
                            </span>
                          </td>

                          <td>
                            <button
                              className="hod-view-all-btn"
                              onClick={() =>
                                openPendingComplaintModal(complaint)
                              }
                            >
                              View Details
                            </button>
                          </td>

                        </tr>

                      ))}

                    </tbody>

                  </table>

                </div>

              )}

            </section>

            {/* COMPLAINT DETAILS MODAL */}

            {selectedComplaint && (

              <div
                className="hod-detail-modal-overlay"
                onClick={() => setSelectedComplaint(null)}
              >

                <div
                  className="hod-detail-modal"
                  onClick={(event) => event.stopPropagation()}
                >

                  <div className="hod-modal-heading">

                    <div>
                      <h2>Complaint Details</h2>
                      <p>{selectedComplaint.id}</p>
                    </div>

                    <button
                      className="hod-modal-close"
                      onClick={() => setSelectedComplaint(null)}
                      aria-label="Close modal"
                    >
                      <X size={21} />
                    </button>

                  </div>

                  <div className="hod-modal-body">

                    <h3>{selectedComplaint.title}</h3>

                    <p className="hod-modal-description">
                      {selectedComplaint.description || 'No description provided.'}
                    </p>

                    <div
                      style={{
                        marginTop: '10px',
                        marginBottom: '12px',
                        padding: '10px 12px',
                        borderRadius: '8px',
                        border: '1px solid #c7d2fe',
                        background: '#eef2ff',
                        fontSize: '13px',
                        color: '#1e1b4b'
                      }}
                    >
                      <strong style={{ display: 'block', marginBottom: '4px', color: '#3730a3' }}>
                        Resolve AI Complete Summary
                      </strong>
                      {hodAiSummaryLoading ? (
                        <span>Generating AI summary...</span>
                      ) : hodAiSummary ? (
                        <div style={{ display: 'grid', gap: '4px' }}>
                          <div>{hodAiSummary.summary}</div>
                          {hodAiSummary.impact && (
                            <div><strong>Impact:</strong> {hodAiSummary.impact}</div>
                          )}
                          {hodAiSummary.requestedAction && (
                            <div><strong>Requested Action:</strong> {hodAiSummary.requestedAction}</div>
                          )}
                        </div>
                      ) : (
                        <span>{selectedComplaint.description || 'AI summary unavailable; review the full description above.'}</span>
                      )}
                    </div>

                    <div className="hod-detail-grid">

                      <div>
                        <span>Submitted By</span>
                        <strong>
                          {selectedComplaint.submittedBy}
                        </strong>
                      </div>

                      <div>
                        <span>Category</span>
                        <strong>
                          {selectedComplaint.category}
                        </strong>
                      </div>

                      <div>
                        <span>Priority</span>
                        <strong>
                          {selectedComplaint.priority}
                        </strong>
                      </div>

                      <div>
                        <span>Submission Date</span>
                        <strong>
                          {selectedComplaint.date}
                        </strong>
                      </div>

                    </div>

                    <div className="hod-admin-remarks">

                      <strong>Admin Remarks</strong>

                      <p>
                        {selectedComplaint.adminRemarks}
                      </p>

                    </div>

                    <div className="hod-modal-actions">

                      <button
                        type="button"
                        className="hod-view-all-btn"
                        onClick={() => {
                          const target = selectedComplaint;
                          setSelectedComplaint(null);
                          openFullIssueDetails(target);
                        }}
                      >
                        <Eye size={17} />
                        Full Details &amp; Routing
                      </button>

                      <button
                        className="hod-approve-btn"
                        onClick={() =>
                          handleApprove(selectedComplaint.id)
                        }
                      >
                        <CheckCircle2 size={17} />
                        {String(selectedComplaint.rawStatus || '').toLowerCase() === 'reopened'
                          ? 'Verify Reopened (Genuine)'
                          : 'Verify & Handle Locally'}
                      </button>

                      <button
                        className="hod-reject-btn"
                        onClick={() =>
                          handleReject(selectedComplaint.id)
                        }
                      >
                        <AlertCircle size={17} />
                        {String(selectedComplaint.rawStatus || '').toLowerCase() === 'reopened'
                          ? 'Reject (Not Genuine)'
                          : 'Reject'}
                      </button>

                    </div>

                  </div>

                </div>

              </div>

            )}

            {/* DEADLINE EXTENSION REQUESTS SECTION */}
            <section className="hod-recent-section" style={{ marginTop: '24px' }}>
              <div className="hod-section-heading">
                <div>
                  <h2>Deadline Extension Requests</h2>
                  <p>Review faculty extension requests awaiting departmental decision.</p>
                </div>
                <span className="hod-pending-count">
                  {extensionRequests.length} Pending
                </span>
              </div>

              {loadingExtensions ? (
                <p style={{ padding: '16px', color: '#64748b' }}>Loading extension requests...</p>
              ) : extensionError ? (
                <p style={{ padding: '16px', color: '#ef4444' }}>{extensionError}</p>
              ) : extensionRequests.length === 0 ? (
                <div className="hod-empty-state">
                  <CheckCircle2 size={40} />
                  <h3>All caught up!</h3>
                  <p>There are no deadline extension requests awaiting review.</p>
                </div>
              ) : (
                <div className="hod-table-container">
                  <table className="hod-complaints-table">
                    <thead>
                      <tr>
                        <th>Complaint</th>
                        <th>Requested By</th>
                        <th>Current Deadline</th>
                        <th>Requested Deadline</th>
                        <th>Reason</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {extensionRequests.map((ext) => (
                        <tr key={ext.id}>
                          <td>
                            <strong>{ext.complaint_code || `CMP-${ext.complaint_id}`}</strong>
                            <div style={{ fontSize: '12px', color: '#64748b' }}>{ext.complaint_title}</div>
                          </td>
                          <td>{ext.requested_by_name || ext.responsible_user_name || 'Staff Member'}</td>
                          <td>{ext.previous_deadline ? new Date(ext.previous_deadline).toLocaleString('en-GB') : 'N/A'}</td>
                          <td style={{ fontWeight: 600, color: '#2563eb' }}>
                            {new Date(ext.requested_deadline).toLocaleString('en-GB')}
                          </td>
                          <td style={{ maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {ext.reason}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="hod-view-all-btn"
                              onClick={() => {
                                setSelectedExtension(ext);
                                setExtensionReviewRemarks('');
                              }}
                            >
                              Review
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* EXTENSION REVIEW MODAL */}
            {selectedExtension && (
              <div
                className="hod-detail-modal-overlay"
                onClick={() => setSelectedExtension(null)}
              >
                <div
                  className="hod-detail-modal"
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="hod-modal-heading">
                    <div>
                      <h2>Deadline Extension Request</h2>
                      <p>{selectedExtension.complaint_code || `CMP-${selectedExtension.complaint_id}`}</p>
                    </div>
                    <button
                      type="button"
                      className="hod-modal-close"
                      onClick={() => setSelectedExtension(null)}
                      aria-label="Close modal"
                    >
                      <X size={21} />
                    </button>
                  </div>

                  <div className="hod-modal-body">
                    <h3>{selectedExtension.complaint_title}</h3>
                    <p className="hod-modal-description" style={{ marginTop: '8px' }}>
                      <strong>Reason for Extension:</strong> {selectedExtension.reason}
                    </p>

                    <div className="hod-detail-grid">
                      <div>
                        <span>Requested By</span>
                        <strong>{selectedExtension.requested_by_name || selectedExtension.responsible_user_name || 'Staff Member'}</strong>
                      </div>
                      <div>
                        <span>Department</span>
                        <strong>{selectedExtension.responsible_department_name || 'Department'}</strong>
                      </div>
                      <div>
                        <span>Current Deadline</span>
                        <strong>{selectedExtension.previous_deadline ? new Date(selectedExtension.previous_deadline).toLocaleString('en-GB') : 'N/A'}</strong>
                      </div>
                      <div>
                        <span>Requested Deadline</span>
                        <strong style={{ color: '#2563eb' }}>{new Date(selectedExtension.requested_deadline).toLocaleString('en-GB')}</strong>
                      </div>
                    </div>

                    <div style={{ marginTop: '16px' }}>
                      <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                        Review Remarks
                      </label>
                      <textarea
                        rows="3"
                        value={extensionReviewRemarks}
                        onChange={(e) => setExtensionReviewRemarks(e.target.value)}
                        placeholder="Enter remarks (optional for approval, minimum 5 characters for rejection)..."
                        style={{ width: '100%', padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box' }}
                      />
                    </div>

                    <div className="hod-modal-actions" style={{ marginTop: '20px' }}>
                      <button
                        type="button"
                        className="hod-approve-btn"
                        disabled={submittingReview}
                        onClick={() => handleApproveExtension(selectedExtension)}
                      >
                        <CheckCircle2 size={17} />
                        {submittingReview ? 'Approving...' : 'Approve Extension'}
                      </button>
                      <button
                        type="button"
                        className="hod-reject-btn"
                        disabled={submittingReview}
                        onClick={() => handleRejectExtension(selectedExtension)}
                      >
                        <AlertCircle size={17} />
                        {submittingReview ? 'Rejecting...' : 'Reject Extension'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

          </div>

        ) : activeMenu === 'Department Complaints' ? (

          /* =====================================
             DEPARTMENT COMPLAINTS PAGE
          ===================================== */

          <div className="hod-content">

            <section className="hod-welcome">

              <div>
                <h1>Department Complaints</h1>

                <p>
                  View and track all complaints reported in your department.
                </p>
              </div>

            </section>

            <section className="hod-recent-section">

              <div className="hod-section-heading">

                <div>
                  <h2>All Department Complaints</h2>

                  <p>
                    Search, filter and review complaint progress.
                  </p>
                </div>

                <span className="hod-pending-count">
                  {deptComplaintsPagination.total} Complaints
                </span>

              </div>

              {/* SEARCH AND FILTERS */}

              <div
                className="hod-department-filters"
                style={{
                  display: 'grid',
                  gridTemplateColumns:
                    'minmax(220px, 2fr) repeat(3, minmax(140px, 1fr))',
                  gap: '12px',
                  padding: '0 24px 20px',
                }}
              >

                <div
                  className="hod-search"
                  style={{ width: '100%', minWidth: 0 }}
                >
                  <Search size={17} />

                  <input
                    type="text"
                    value={departmentSearch}
                    onChange={(event) =>
                      setDepartmentSearch(event.target.value)
                    }
                    placeholder="Search ID, title or student..."
                    aria-label="Search department complaints"
                  />
                </div>

                <select
                  value={departmentStatusFilter}
                  onChange={(event) =>
                    setDepartmentStatusFilter(event.target.value)
                  }
                  aria-label="Filter by status"
                  style={departmentFilterStyle}
                >
                  <option value="All">All Statuses</option>
                  {Object.entries(ADMIN_STATUS_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>

                <select
                  value={departmentCategoryFilter}
                  onChange={(event) =>
                    setDepartmentCategoryFilter(event.target.value)
                  }
                  aria-label="Filter by category"
                  style={departmentFilterStyle}
                >
                  <option value="All">All Categories</option>
                  {departmentCategoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <select
                  value={departmentPriorityFilter}
                  onChange={(event) =>
                    setDepartmentPriorityFilter(event.target.value)
                  }
                  aria-label="Filter by priority"
                  style={departmentFilterStyle}
                >
                  <option value="All">All Priorities</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>

              </div>

              {/* COMPLAINTS TABLE */}

              {deptComplaintsLoading ? (

                <div className="hod-empty-state">

                  <Clock size={40} />

                  <h3>Loading department complaints...</h3>

                  <p>Fetching authorized records for your department.</p>

                </div>

              ) : deptComplaintsError ? (

                <div className="hod-empty-state">

                  <AlertCircle size={40} />

                  <h3>Unable to load department complaints</h3>

                  <p>{deptComplaintsError}</p>

                  {user?.role === 'Department Head' && (
                    <button
                      className="hod-view-all-btn"
                      onClick={fetchDepartmentComplaints}
                    >
                      Retry
                    </button>
                  )}

                </div>

              ) : filteredDepartmentComplaints.length === 0 ? (

                <div className="hod-empty-state">

                  <Search size={40} />

                  <h3>No complaints found</h3>

                  <p>
                    Try changing your search text or filters.
                  </p>

                  <button
                    className="hod-view-all-btn"
                    onClick={() => {
                      setDepartmentSearch('');
                      setDepartmentStatusFilter('All');
                      setDepartmentCategoryFilter('All');
                      setDepartmentPriorityFilter('All');
                    }}
                  >
                    Clear Filters
                  </button>

                </div>

              ) : (

                <div className="hod-table-container">

                  <table className="hod-complaints-table">

                    <thead>
                      <tr>
                        <th>Complaint ID</th>
                        <th>Complaint Title</th>
                        <th>Submitted By</th>
                        <th>Category</th>
                        <th>Priority</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>

                    <tbody>

                      {filteredDepartmentComplaints.map((complaint) => (

                        <tr key={complaint.id}>

                          <td>{complaint.id}</td>
                          <td>{complaint.title}</td>
                          <td>{complaint.submittedBy}</td>
                          <td>{complaint.category}</td>

                          <td>
                            <span
                              className={
                                complaint.priority === 'High'
                                  ? 'hod-priority-high'
                                  : complaint.priority === 'Medium'
                                    ? 'hod-priority-medium'
                                    : 'hod-priority-low'
                              }
                            >
                              {complaint.priority}
                            </span>
                          </td>

                          <td>
                            <span
                              className={`hod-status ${getStatusClass(
                                complaint.status
                              )}`}
                            >
                              {complaint.status}
                            </span>
                          </td>

                          <td>
                            <button
                              className="hod-view-all-btn"
                              onClick={() =>
                                handleViewDepartmentComplaint(complaint)
                              }
                            >
                              View Details
                            </button>
                          </td>

                        </tr>

                      ))}

                    </tbody>

                  </table>

                </div>

              )}

              {!deptComplaintsLoading && !deptComplaintsError && deptComplaintsPagination.totalPages > 1 && (
                <div className="hod-section-header" style={{ marginTop: '14px' }}>
                  <span>
                    Page {deptComplaintsPagination.page} of {deptComplaintsPagination.totalPages}
                  </span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="hod-view-all-btn"
                      disabled={!deptComplaintsPagination.hasPrevPage}
                      onClick={() => setDeptComplaintsPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="hod-view-all-btn"
                      disabled={!deptComplaintsPagination.hasNextPage}
                      onClick={() => setDeptComplaintsPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}

            </section>

            {/* DEPARTMENT COMPLAINT DETAILS MODAL */}

            {selectedDepartmentComplaint && (

              <div
                className="hod-detail-modal-overlay"
                onClick={() => setSelectedDepartmentComplaint(null)}
              >

                <div
                  className="hod-detail-modal"
                  onClick={(event) => event.stopPropagation()}
                >

                  <div className="hod-modal-heading">

                    <div>
                      <h2>Complaint Details</h2>
                      <p>{selectedDepartmentComplaint.id}</p>
                    </div>

                    <button
                      className="hod-modal-close"
                      onClick={() => setSelectedDepartmentComplaint(null)}
                      aria-label="Close modal"
                    >
                      <X size={21} />
                    </button>

                  </div>

                  <div className="hod-modal-body">

                    <h3>{selectedDepartmentComplaint.title}</h3>

                    <p className="hod-modal-description">
                      {deptDetailLoading
                        ? 'Loading full complaint details...'
                        : selectedDepartmentComplaint.description || 'No description provided.'}
                    </p>

                    <div className="hod-detail-grid">

                      <div>
                        <span>Submitted By</span>
                        <strong>
                          {selectedDepartmentComplaint.submittedBy}
                        </strong>
                      </div>

                      <div>
                        <span>Category</span>
                        <strong>
                          {selectedDepartmentComplaint.category}
                        </strong>
                      </div>

                      <div>
                        <span>Priority</span>
                        <strong>
                          {selectedDepartmentComplaint.priority}
                        </strong>
                      </div>

                      <div>
                        <span>Submission Date</span>
                        <strong>
                          {selectedDepartmentComplaint.date}
                        </strong>
                      </div>

                      <div>
                        <span>Assigned To</span>
                        <strong>
                          {selectedDepartmentComplaint.assignedTo}
                        </strong>
                      </div>

                      <div>
                        <span>Current Status</span>
                        <strong>
                          {selectedDepartmentComplaint.status}
                        </strong>
                      </div>

                    </div>

                    {selectedDepartmentComplaint.adminRemarks && (

                      <div className="hod-admin-remarks">

                        <strong>Admin Remarks</strong>

                        <p>
                          {selectedDepartmentComplaint.adminRemarks}
                        </p>

                      </div>

                    )}

                    {selectedDepartmentComplaint.hodRemarks && (

                      <div className="hod-resolution-remarks">

                        <strong>HOD Remarks</strong>

                        <p>
                          {selectedDepartmentComplaint.hodRemarks}
                        </p>

                      </div>

                    )}

                    {selectedDepartmentComplaint.resolutionDescription && (

                      <div className="hod-admin-remarks">

                        <strong>Resolution Description</strong>

                        <p>
                          {selectedDepartmentComplaint.resolutionDescription}
                        </p>

                      </div>

                    )}

                    {selectedDepartmentComplaint.facultyRemarks && (

                      <div className="hod-resolution-remarks">

                        <strong>Faculty Remarks</strong>

                        <p>
                          {selectedDepartmentComplaint.facultyRemarks}
                        </p>

                      </div>

                    )}

                  </div>

                </div>

              </div>

            )}

          </div>

        ) : activeMenu === 'Assign Complaints' ? (
          <AssignComplaints />
        ) : activeMenu === 'Notifications' ? (

          /* =====================================
             NOTIFICATIONS PAGE
          ===================================== */

          <div className="hod-content">

            <section className="hod-welcome">

              <div>
                <h1>Notifications</h1>

                <p>
                  Stay updated with complaint activities and
                  verification requests in your department.
                </p>
              </div>

              <button
                className="hod-view-all-btn"
                onClick={markAllNotificationsAsRead}
                disabled={unreadNotificationCount === 0}
              >
                Mark All as Read
              </button>

            </section>

            <section className="hod-recent-section">

              <div className="hod-section-heading">

                <div>
                  <h2>Recent Notifications</h2>

                  <p>
                    You have {unreadNotificationCount} unread
                    notifications.
                  </p>
                </div>

                <span className="hod-pending-count">
                  {notifications.length} Notifications
                </span>

              </div>

              {/* NOTIFICATION FILTERS */}

              <div
                style={{
                  display: 'flex',
                  gap: '10px',
                  padding: '0 24px 20px',
                  flexWrap: 'wrap',
                }}
              >

                {['All', 'Unread', 'Read'].map((filter) => (

                  <button
                    key={filter}
                    onClick={() => setNotificationFilter(filter)}
                    style={{
                      padding: '9px 18px',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      background:
                        notificationFilter === filter
                          ? '#4f46e5'
                          : '#ffffff',
                      color:
                        notificationFilter === filter
                          ? '#ffffff'
                          : '#475569',
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: '13px',
                    }}
                  >
                    {filter}

                    {filter === 'Unread' &&
                      ` (${unreadNotificationCount})`}

                  </button>

                ))}

              </div>

              {/* NOTIFICATION LIST */}

              <div
                style={{
                  padding: '0 24px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >

                {filteredNotifications.length === 0 ? (

                  <div className="hod-empty-state">

                    <Bell size={40} />

                    <h3>No notifications found</h3>

                    <p>
                      There are no notifications in this category.
                    </p>

                  </div>

                ) : (

                  filteredNotifications.map((notification) => (

                    <div
                      key={notification.id}
                      className={`hod-notification-card ${notification.read ? 'is-read' : 'is-unread'}`}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '15px',
                        padding: '18px',
                        border: '1px solid #e2e8f0',
                        borderRadius: '12px',
                        background: notification.read
                          ? '#ffffff'
                          : '#f5f7ff',
                        borderLeft: notification.read
                          ? '4px solid #e2e8f0'
                          : '4px solid #4f46e5',
                      }}
                    >

                      {/* NOTIFICATION ICON */}

                      <div
                        className="hod-notification-icon"
                        style={{
                          width: '42px',
                          height: '42px',
                          minWidth: '42px',
                          borderRadius: '10px',
                          background: '#eef2ff',
                          color: '#4f46e5',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Bell size={21} />
                      </div>

                      {/* NOTIFICATION DETAILS */}

                      <div style={{ flex: 1 }}>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: '10px',
                            flexWrap: 'wrap',
                          }}
                        >

                          <h3
                            className="hod-notification-title"
                            style={{
                              margin: 0,
                              fontSize: '15px',
                              color: '#1e293b',
                            }}
                          >
                            {notification.title}
                          </h3>

                          {!notification.read && (

                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                color: '#4f46e5',
                                background: '#e0e7ff',
                                padding: '4px 9px',
                                borderRadius: '20px',
                              }}
                            >
                              NEW
                            </span>

                          )}

                        </div>

                        <p
                          className="hod-notification-message"
                          style={{
                            margin: '8px 0',
                            fontSize: '13px',
                            color: '#64748b',
                            lineHeight: 1.6,
                          }}
                        >
                          {notification.message}
                        </p>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                            flexWrap: 'wrap',
                          }}
                        >

                          <span
                            className="hod-notification-date"
                            style={{
                              fontSize: '12px',
                              color: '#94a3b8',
                            }}
                          >
                            {notification.date} • {notification.time}
                          </span>

                          {!notification.read && (

                            <button
                              className="hod-mark-read-btn"
                              onClick={() =>
                                markNotificationAsRead(notification.id)
                              }
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: '#4f46e5',
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Mark as Read
                            </button>

                          )}

                        </div>

                      </div>

                    </div>

                  ))

                )}

              </div>

            </section>

          </div>

        ) : activeMenu === 'My Profile' ? (

          /* =====================================
             MY PROFILE PAGE
          ===================================== */

          <div className="hod-content" style={{ paddingBottom: '40px' }}>

            {/* PROFILE HEADER */}
            <section
              className="hod-profile-hero"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '18px',
                flexWrap: 'wrap',
                padding: '22px 26px',
                marginBottom: '20px',
                border: '1px solid #e9e7ff',
                borderRadius: '16px',
                background: 'linear-gradient(110deg, #ffffff 0%, #f5f3ff 100%)',
                boxShadow: '0 5px 18px rgba(15, 23, 42, 0.035)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
                <div
                  style={{
                    width: '78px',
                    height: '78px',
                    minWidth: '78px',
                    borderRadius: '20px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#ffffff',
                    background: 'linear-gradient(135deg, #7662f5, #5145d9)',
                    boxShadow: '0 8px 18px rgba(99, 82, 230, 0.20)',
                    fontSize: '26px',
                    fontWeight: 750,
                  }}
                >
                  {profileData.name
                    .split(' ')
                    .filter(Boolean)
                    .slice(-2)
                    .map((part) => part[0])
                    .join('')
                    .toUpperCase()}
                </div>

                <div>
                  <h1 className="hod-profile-name" style={{ margin: '0 0 8px', color: 'var(--text, #17233b)', fontSize: '22px' }}>
                    {profileData.name}
                  </h1>
                  <p className="hod-profile-designation" style={{ margin: '0 0 12px', color: 'var(--text-muted, #71809a)', fontSize: '14px' }}>
                    {profileData.designation}
                  </p>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '7px',
                      padding: '6px 10px',
                      borderRadius: '9px',
                      background: '#eeeaff',
                      color: '#6251e8',
                      fontSize: '13px',
                      fontWeight: 700,
                    }}
                  >
                    <Hash size={15} /> {profileData.hodId}
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '9px',
                    padding: '10px 14px',
                    borderRadius: '30px',
                    color: '#07865d',
                    background: '#e5f8f0',
                    fontSize: '13px',
                    fontWeight: 700,
                  }}
                >
                  <ShieldCheck size={19} /> HOD Account
                </div>

                {!isEditingProfile && (
                  <button
                    className="hod-raise-btn"
                    onClick={() => {
                      setProfileForm(profileData);
                      setIsEditingProfile(true);
                    }}
                  >
                    <UserRound size={17} /> Edit Profile
                  </button>
                )}
              </div>
            </section>

            {/* PROFILE DETAILS AND ACCOUNT CARDS */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1.55fr) minmax(280px, 0.9fr)',
                gap: '18px',
                alignItems: 'start',
              }}
              className="hod-profile-layout"
            >
              {/* PERSONAL INFORMATION */}
              <section
                className="hod-profile-card"
                style={{
                  padding: '22px 23px',
                  border: '1px solid #e8edf5',
                  borderRadius: '19px',
                  background: '#ffffff',
                  boxShadow: '0 5px 18px rgba(15, 23, 42, 0.035)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    marginBottom: '22px',
                  }}
                >
                  <div>
                    <h2 className="hod-profile-card-title" style={{ margin: '0 0 8px', color: 'var(--text, #17233b)', fontSize: '18px' }}>
                      Personal Information
                    </h2>
                    <p className="hod-profile-card-subtitle" style={{ margin: 0, color: 'var(--text-muted, #8a98ae)', fontSize: '14px' }}>
                      Your registered HOD details.
                    </p>
                  </div>
                  <UserRound size={23} color="#6858ed" />
                </div>

                <form onSubmit={handleProfileSave}>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: '18px 16px',
                    }}
                    className="hod-profile-fields"
                  >
                    {[
                      { label: 'Full Name', name: 'name', icon: UserRound, editable: true },
                      { label: 'HOD ID', name: 'hodId', icon: Hash, editable: false },
                      { label: 'Department', name: 'department', icon: Building2, editable: false },
                      { label: 'Designation', name: 'designation', icon: BriefcaseBusiness, editable: false },
                      { label: 'Email Address', name: 'email', icon: Mail, type: 'email', editable: true },
                      { label: 'Phone Number', name: 'phone', icon: Phone, type: 'tel', editable: true },
                    ].map((field) => {
                      const FieldIcon = field.icon;
                      const isReadOnly = !isEditingProfile || !field.editable;

                      return (
                        <div key={field.name}>
                          <label
                            htmlFor={`hod-profile-${field.name}`}
                            className="hod-profile-field-label"
                            style={{
                              display: 'block',
                              marginBottom: '7px',
                              color: '#53647f',
                              fontSize: '13px',
                              fontWeight: 650,
                            }}
                          >
                            {field.label}
                          </label>
                          <div
                            className="hod-profile-input-wrap"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '9px',
                              minHeight: '44px',
                              padding: '0 11px',
                              border: '1px solid #e1e8f2',
                              borderRadius: '9px',
                              background: isReadOnly ? '#ffffff' : '#fbfaff',
                            }}
                          >
                            <FieldIcon size={18} color="#97a4ba" />
                            <input
                              id={`hod-profile-${field.name}`}
                              type={field.type || 'text'}
                              name={field.name}
                              className="hod-profile-input"
                              value={isEditingProfile ? profileForm[field.name] : profileData[field.name]}
                              onChange={handleProfileChange}
                              readOnly={isReadOnly}
                              required={isEditingProfile && field.editable}
                              style={{
                                width: '100%',
                                minWidth: 0,
                                border: 'none',
                                outline: 'none',
                                background: 'transparent',
                                color: '#71809a',
                                fontFamily: 'inherit',
                                fontSize: '13px',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {isEditingProfile && (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'flex-end',
                        gap: '12px',
                        marginTop: '22px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <button
                        type="button"
                        onClick={handleProfileCancel}
                        className="hod-view-all-btn"
                      >
                        Cancel
                      </button>
                      <button type="submit" className="hod-raise-btn">
                        Save Changes
                      </button>
                    </div>
                  )}
                </form>
              </section>

              {/* ACCOUNT INFORMATION + SECURITY */}
              <div className="hod-profile-side-cards" style={{ display: 'grid', gap: '24px' }}>
                <section
                  className="hod-profile-card hod-account-info-card"
                  style={{
                    padding: '22px 23px',
                    border: '1px solid #e8edf5',
                    borderRadius: '19px',
                    background: '#ffffff',
                    boxShadow: '0 5px 18px rgba(15, 23, 42, 0.035)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '27px',
                    }}
                  >
                    <div>
                      <h2 className="hod-profile-card-title" style={{ margin: '0 0 8px', color: 'var(--text, #17233b)', fontSize: '18px' }}>
                        Account Information
                      </h2>
                      <p className="hod-profile-card-subtitle" style={{ margin: 0, color: 'var(--text-muted, #8a98ae)', fontSize: '14px' }}>
                        Your account overview.
                      </p>
                    </div>
                    <ShieldCheck size={23} color="#6858ed" />
                  </div>

                  {[
                    ['Account Type', 'HOD'],
                    ['Department', 'CSE'],
                    ['Member Since', 'August 2024'],
                    ['Account Status', 'Active'],
                  ].map(([label, value], index) => (
                    <div
                      key={label}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '12px',
                        padding: '13px 0',
                        borderBottom: index === 3 ? 'none' : '1px solid #edf0f5',
                        fontSize: '13px',
                      }}
                    >
                      <span style={{ color: '#8795aa' }}>{label}</span>
                      {label === 'Account Status' ? (
                        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#079768' }}>
                          <CircleCheck size={16} /> {value}
                        </strong>
                      ) : (
                        <strong style={{ color: '#25344e', textAlign: 'right' }}>{value}</strong>
                      )}
                    </div>
                  ))}
                </section>

                <section
                  className="hod-profile-card hod-security-card"
                  style={{
                    padding: '22px 23px',
                    border: '1px solid #e9e5ff',
                    borderRadius: '19px',
                    background: 'linear-gradient(135deg, #f5f2ff 0%, #ffffff 100%)',
                    boxShadow: '0 5px 18px rgba(15, 23, 42, 0.025)',
                  }}
                >
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '14px',
                      borderRadius: '13px',
                      color: '#6858ed',
                      background: '#e9e4ff',
                    }}
                  >
                    <LockKeyhole size={25} />
                  </div>
                  <h2 style={{ margin: '0 0 10px', color: '#17233b', fontSize: '17px' }}>
                    Account Security
                  </h2>
                  <p style={{ margin: 0, color: '#8190a8', fontSize: '13px', lineHeight: 1.7 }}>
                    Your account information is protected. Keep your login credentials private and never share your password.
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '14px', color: '#079768', fontSize: '13px', fontWeight: 650 }}>
                    <ShieldCheck size={17} /> Your account is protected
                  </div>
                </section>
              </div>
            </div>

          </div>

        ) : activeMenu === 'Settings' ? (

          /* =====================================
             SETTINGS PAGE
          ===================================== */

          <div className="hod-content" style={{ paddingBottom: '40px' }}>
            <section className="hod-welcome" style={{ marginBottom: '24px' }}>
              <div>
                <h1>Settings</h1>
                <p>Manage your account preferences, privacy and security.</p>
              </div>
            </section>

            {settingsSavedMessage && (
              <div
                role="status"
                style={{
                  marginBottom: '18px',
                  padding: '12px 15px',
                  border: '1px solid #a7f3d0',
                  borderRadius: '10px',
                  background: '#ecfdf5',
                  color: '#047857',
                  fontSize: '13px',
                  fontWeight: 600,
                }}
              >
                <CheckCircle2 size={17} style={{ verticalAlign: 'middle', marginRight: '8px' }} />
                {settingsSavedMessage}
              </div>
            )}

            <div
              className="hod-settings-layout"
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(210px, 278px) minmax(0, 1fr)',
                gap: '24px',
                alignItems: 'start',
              }}
            >
              {/* SETTINGS TAB NAVIGATION */}
              <nav
                aria-label="Settings categories"
                style={{
                  padding: '12px',
                  border: '1px solid #e8edf5',
                  borderRadius: '17px',
                  background: '#ffffff',
                  boxShadow: '0 5px 18px rgba(15, 23, 42, 0.035)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '7px',
                }}
              >
                {[
                  { name: 'General', icon: SettingsIcon },
                  { name: 'Notifications', icon: Bell },
                  { name: 'Privacy', icon: ShieldCheck },
                  { name: 'Security', icon: LockKeyhole },
                  { name: 'Appearance', icon: UserRound },
                ].map((tab) => {
                  const TabIcon = tab.icon;
                  const selected = settingsTab === tab.name;

                  return (
                    <button
                      key={tab.name}
                      type="button"
                      onClick={() => {
                        setSettingsTab(tab.name);
                        setSettingsSavedMessage('');
                        setPasswordMessage('');
                      }}
                      aria-pressed={selected}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        width: '100%',
                        padding: '15px 16px',
                        border: 'none',
                        borderRadius: '11px',
                        background: selected ? '#6554e8' : 'transparent',
                        color: selected ? '#ffffff' : '#71809a',
                        fontFamily: 'inherit',
                        fontSize: '14px',
                        fontWeight: 650,
                        textAlign: 'left',
                        cursor: 'pointer',
                        boxShadow: selected ? '0 5px 12px rgba(101, 84, 232, 0.18)' : 'none',
                      }}
                    >
                      <TabIcon size={19} />
                      {tab.name}
                    </button>
                  );
                })}
              </nav>

              {/* SETTINGS CONTENT PANEL */}
              <section
                style={{
                  minWidth: 0,
                  padding: '26px 28px',
                  border: '1px solid #e8edf5',
                  borderRadius: '17px',
                  background: '#ffffff',
                  boxShadow: '0 5px 18px rgba(15, 23, 42, 0.035)',
                }}
              >
                {settingsTab === 'General' && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px', paddingBottom: '25px', borderBottom: '1px solid #edf0f5' }}>
                      <UserRound size={25} color="#6858ed" />
                      <div>
                        <h2 style={{ margin: '0 0 7px', color: '#17233b', fontSize: '19px' }}>General Settings</h2>
                        <p style={{ margin: 0, color: '#8a98ae', fontSize: '13px' }}>Manage your basic account preferences.</p>
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', padding: '22px 0', borderBottom: '1px solid #edf0f5' }}>
                      <div>
                        <strong style={{ color: '#25344e', fontSize: '14px' }}>Account Role</strong>
                        <p style={{ margin: '7px 0 0', color: '#8795aa', fontSize: '13px' }}>Your account is registered as a Head of Department.</p>
                      </div>
                      <span style={{ padding: '9px 16px', borderRadius: '25px', background: '#eeeaff', color: '#6251e8', fontSize: '13px', fontWeight: 700 }}>HOD</span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', padding: '22px 0', borderBottom: '1px solid #edf0f5' }}>
                      <div>
                        <strong style={{ color: '#25344e', fontSize: '14px' }}>Account Notifications</strong>
                        <p style={{ margin: '7px 0 0', color: '#8795aa', fontSize: '13px' }}>Receive important updates about your account.</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.accountNotifications}
                        aria-label="Account notifications"
                        onClick={() => updateSetting('accountNotifications', !settings.accountNotifications)}
                        style={{ width: '48px', height: '27px', padding: '3px', border: 'none', borderRadius: '20px', background: settings.accountNotifications ? '#6554e8' : '#cbd5e1', cursor: 'pointer', display: 'flex', justifyContent: settings.accountNotifications ? 'flex-end' : 'flex-start', alignItems: 'center', flexShrink: 0 }}
                      >
                        <span style={{ width: '21px', height: '21px', borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
                      </button>
                    </div>
                  </>
                )}

                {settingsTab === 'Notifications' && (
                  <>
                    <div style={{ paddingBottom: '22px', borderBottom: '1px solid var(--border, #edf0f5)' }}>
                      <h2 style={{ margin: '0 0 7px', color: '#17233b', fontSize: '19px' }}>Notification Settings</h2>
                      <p style={{ margin: 0, color: '#8a98ae', fontSize: '13px' }}>Choose which updates you would like to receive.</p>
                    </div>
                    {[
                      ['emailNotifications', 'Email Notifications', 'Receive account and complaint updates by email.'],
                      ['inAppNotifications', 'In-app Notifications', 'Show notifications inside the Campus Resolve Ledger portal.'],
                      ['complaintUpdates', 'Complaint Updates', 'Get updates when complaints are submitted, approved or assigned.'],
                      ['resolutionUpdates', 'Resolution Updates', 'Get updates when faculty submit resolution evidence.'],
                    ].map(([key, title, description]) => (
                      <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', padding: '19px 0', borderBottom: '1px solid #edf0f5' }}>
                        <div>
                          <strong style={{ color: '#25344e', fontSize: '14px' }}>{title}</strong>
                          <p style={{ margin: '6px 0 0', color: '#8795aa', fontSize: '13px', lineHeight: 1.5 }}>{description}</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings[key]}
                          aria-label={title}
                          onClick={() => updateSetting(key, !settings[key])}
                          style={{ width: '48px', height: '27px', padding: '3px', border: 'none', borderRadius: '20px', background: settings[key] ? '#6554e8' : '#cbd5e1', cursor: 'pointer', display: 'flex', justifyContent: settings[key] ? 'flex-end' : 'flex-start', alignItems: 'center', flexShrink: 0 }}
                        >
                          <span style={{ width: '21px', height: '21px', borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
                        </button>
                      </div>
                    ))}
                  </>
                )}

                {settingsTab === 'Privacy' && (
                  <>
                    <div style={{ paddingBottom: '22px', borderBottom: '1px solid var(--border, #edf0f5)' }}>
                      <h2 style={{ margin: '0 0 7px', color: '#17233b', fontSize: '19px' }}>Privacy Settings</h2>
                      <p style={{ margin: 0, color: '#8a98ae', fontSize: '13px' }}>Control how your profile information is displayed.</p>
                    </div>
                    <div style={{ padding: '21px 0', borderBottom: '1px solid #edf0f5' }}>
                      <label htmlFor="hod-profile-visibility" style={{ display: 'block', marginBottom: '8px', color: 'var(--text, #25344e)', fontSize: '14px', fontWeight: 650 }}>Profile Visibility</label>
                      <p style={{ margin: '0 0 12px', color: '#8795aa', fontSize: '13px' }}>Choose who can view your HOD profile details.</p>
                      <select id="hod-profile-visibility" value={settings.profileVisibility} onChange={(event) => updateSetting('profileVisibility', event.target.value)} style={{ ...departmentFilterStyle, maxWidth: '420px', padding: '12px' }}>
                        <option>Department administrators</option>
                        <option>All authenticated users</option>
                        <option>Only me</option>
                      </select>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', padding: '20px 0' }}>
                      <div>
                        <strong style={{ color: '#25344e', fontSize: '14px' }}>Show Contact Details</strong>
                        <p style={{ margin: '6px 0 0', color: '#8795aa', fontSize: '13px' }}>Allow authorized users to view your email address and phone number.</p>
                      </div>
                      <button type="button" role="switch" aria-checked={settings.showContactDetails} aria-label="Show contact details" onClick={() => updateSetting('showContactDetails', !settings.showContactDetails)} style={{ width: '48px', height: '27px', padding: '3px', border: 'none', borderRadius: '20px', background: settings.showContactDetails ? '#6554e8' : '#cbd5e1', cursor: 'pointer', display: 'flex', justifyContent: settings.showContactDetails ? 'flex-end' : 'flex-start', alignItems: 'center', flexShrink: 0 }}>
                        <span style={{ width: '21px', height: '21px', borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
                      </button>
                    </div>
                    <p style={{ margin: '2px 0 0', color: '#94a3b8', fontSize: '12px', lineHeight: 1.6 }}>These are currently interface preferences. Enforcing profile visibility requires backend permissions.</p>
                  </>
                )}

                {settingsTab === 'Security' && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px', paddingBottom: '25px', borderBottom: '1px solid #edf0f5' }}>
                      <LockKeyhole size={25} color="#6858ed" />
                      <div>
                        <h2 style={{ margin: '0 0 7px', color: '#17233b', fontSize: '19px' }}>Security Settings</h2>
                        <p style={{ margin: 0, color: '#8a98ae', fontSize: '13px' }}>Keep your HOD account secure.</p>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '15px', margin: '23px 0 27px', padding: '18px 20px', borderRadius: '12px', background: '#eaf8f1', color: '#079768' }}>
                      <ShieldCheck size={23} />
                      <div>
                        <strong style={{ fontSize: '14px' }}>Password Security</strong>
                        <p style={{ margin: '7px 0 0', color: '#718b83', fontSize: '13px' }}>Use a strong password containing at least 8 characters.</p>
                      </div>
                    </div>

                    <form onSubmit={handlePasswordSubmit}>
                      {[
                        ['currentPassword', 'Current Password', 'Enter current password', false],
                        ['newPassword', 'New Password', 'Enter new password', showNewPassword],
                        ['confirmPassword', 'Confirm New Password', 'Confirm new password', showConfirmPassword],
                      ].map(([key, label, placeholder, show]) => (
                        <div key={key} style={{ marginBottom: '24px' }}>
                          <label htmlFor={`hod-${key}`} style={{ display: 'block', marginBottom: '10px', color: '#53647f', fontSize: '14px', fontWeight: 650 }}>{label}</label>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '0 15px', border: '1px solid #dbe3ef', borderRadius: '11px', minHeight: '55px' }}>
                            <LockKeyhole size={19} color="#94a3b8" />
                            <input
                              id={`hod-${key}`}
                              name={key}
                              type={show ? 'text' : 'password'}
                              value={passwordForm[key]}
                              onChange={handlePasswordFormChange}
                              placeholder={placeholder}
                              required
                              minLength={key === 'currentPassword' ? undefined : 8}
                              autoComplete="off"
                              style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontFamily: 'inherit', fontSize: '14px', color: '#334155' }}
                            />
                            {key !== 'currentPassword' && (
                              <button
                                type="button"
                                aria-label={show ? 'Hide password' : 'Show password'}
                                onClick={() => key === 'newPassword' ? setShowNewPassword(!showNewPassword) : setShowConfirmPassword(!showConfirmPassword)}
                                style={{ display: 'flex', border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer', padding: '4px' }}
                              >
                                {show ? <EyeOff size={19} /> : <Eye size={19} />}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                      {passwordMessage && (
                        <p role="status" style={{ margin: '0 0 18px', color: passwordMessage.startsWith('The form is valid') ? '#047857' : '#dc2626', fontSize: '13px', lineHeight: 1.5 }}>
                          {passwordMessage}
                        </p>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '5px' }}>
                        <button type="submit" className="hod-raise-btn" style={{ padding: '14px 22px', fontSize: '14px' }}>
                          <LockKeyhole size={18} /> Update Password
                        </button>
                      </div>
                    </form>
                    <p style={{ margin: '17px 0 0', color: '#94a3b8', fontSize: '12px', lineHeight: 1.6 }}>
                      Password changes will be connected to secure account authentication during backend integration.
                    </p>
                  </>
                )}

                {settingsTab === 'Appearance' && (
                  <>
                    <div style={{ paddingBottom: '22px', borderBottom: '1px solid var(--border, #edf0f5)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '13px' }}>
                        <Sun size={25} color="#6858ed" />
                        <div>
                          <h2 style={{ margin: '0 0 7px', color: 'var(--text, #17233b)', fontSize: '19px' }}>Appearance</h2>
                          <p style={{ margin: 0, color: 'var(--text-muted, #8a98ae)', fontSize: '13px' }}>Choose your preferred dashboard appearance.</p>
                        </div>
                      </div>
                    </div>

                    <div className="hod-theme-options" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '16px', paddingTop: '26px' }}>
                      {[
                        { name: 'Light', icon: Sun, description: 'Clean and bright appearance.' },
                        { name: 'Dark', icon: Moon, description: 'Comfortable dark appearance.' },
                        { name: 'System', icon: Monitor, description: 'Follow your device appearance.' },
                      ].map((theme) => {
                        const ThemeIcon = theme.icon;
                        const selected = settings.appearanceTheme === theme.name;
                        return (
                          <button
                            key={theme.name}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => updateSetting('appearanceTheme', theme.name)}
                            style={{
                              position: 'relative',
                              minHeight: '145px',
                              padding: '19px',
                              border: selected ? '1.5px solid var(--primary, #4f46e5)' : '1px solid var(--border, #e1e8f2)',
                              borderRadius: '14px',
                              background: selected ? 'var(--primary-soft, #f5f3ff)' : 'var(--surface, #ffffff)',
                              color: 'var(--text, #25344e)',
                              textAlign: 'left',
                              cursor: 'pointer',
                              fontFamily: 'inherit',
                            }}
                          >
                            <ThemeIcon size={30} color={selected ? '#6554e8' : '#7d8ba3'} />
                            {selected && <CircleCheck size={21} color="#6554e8" style={{ position: 'absolute', top: '16px', right: '16px' }} />}
                            <strong style={{ display: 'block', marginTop: '16px', fontSize: '14px', color: 'var(--text, #25344e)' }}>{theme.name === 'System' ? 'System Default' : `${theme.name} Mode`}</strong>
                            <span style={{ display: 'block', marginTop: '9px', color: 'var(--text-muted, #8795aa)', fontSize: '12px', lineHeight: 1.5 }}>{theme.description}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div style={{ marginTop: '20px', padding: '16px 18px', borderRadius: '11px', background: 'var(--surface-2, #f6f5ff)', border: '1px solid var(--border, #e2e8f0)', color: 'var(--text-muted, #71809a)', fontSize: '13px' }}>
                      Selected preference: <strong style={{ color: 'var(--primary-text, #6554e8)' }}>{settings.appearanceTheme}</strong>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '28px', paddingTop: '22px', borderTop: '1px solid var(--border, #edf0f5)' }}>
                      <button type="button" className="hod-raise-btn" onClick={handleSaveSettings} style={{ padding: '14px 22px', fontSize: '14px' }}>
                        <Save size={18} /> Save Appearance
                      </button>
                    </div>
                    <p style={{ margin: '14px 0 0', color: '#94a3b8', fontSize: '12px', lineHeight: 1.5 }}>
                      Theme selection is saved as a preference in this page's state. Applying a site-wide dark theme can be connected later.
                    </p>
                  </>
                )}

                {settingsTab !== 'Security' && settingsTab !== 'Appearance' && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '26px', paddingTop: '20px', borderTop: '1px solid #edf0f5' }}>
                    <button type="button" className="hod-raise-btn" onClick={handleSaveSettings}>
                      <CheckCircle2 size={17} /> Save Preferences
                    </button>
                  </div>
                )}
              </section>
            </div>
          </div>

        ) : (

          /* =====================================
             OTHER PLACEHOLDER PAGES
          ===================================== */

          <div className="hod-placeholder">

            <div className="hod-placeholder-icon">
              <ClipboardList size={42} />
            </div>

            <h2>{activeMenu}</h2>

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

export default HODDashboard;