import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadPortalAppearance } from '../utils/portalAppearance';
import { useAuth } from '../context/useAuth';
import { useComplaints } from '../context/useComplaints';
import api from '../utils/api';
import {
  startLifecycleInvestigation,
  submitLifecycleResolution,
  addLifecycleProgressNote,
  formatLifecycleError
} from '../utils/lifecycle-api';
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
  ClipboardCheck,
  Bell,
  UserRound,
  Settings as SettingsIcon,
  LogOut,
  Menu,
  X,
  Search,
  ChevronDown,
  CheckCircle2,
  Clock,
  AlertCircle,
  Filter,
  FileText,
} from 'lucide-react';

import './StudentDashboard.css';
import './SubmitComplaint.css';
import './FacultyDashboard.css';

import IssueForm from '../components/issues/IssueForm';
import IssueCard from '../components/issues/IssueCard';
import IssueDetails from '../components/issues/IssueDetails';
import ComplaintLifecycleTimeline from '../components/common/ComplaintLifecycleTimeline';
import FacultyNotifications from './FacultyNotifications';
import FacultyMyProfile from './FacultyMyProfile';
import FacultySettings from './FacultySettings';

function FacultyDashboard() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const {
    complaints = [],
    loading,
    error,
    fetchComplaints,
    addComplaint,
    updateComplaint,
    fetchCommitmentsForComplaint,
    createCommitment,
    updateCommitmentStatus,
    requestDeadlineExtension,
    fetchCommitmentExtensions,
    submitResolution,
    fetchResolutionsForComplaint,
    downloadEvidenceAttachment,
    unreadNotificationCount = 0,
  } = useComplaints();
  const [activeMenu, setActiveMenu] = useState('Dashboard');
  const [globalSearchTerm, setGlobalSearchTerm] = useState('');

  // Load the Faculty portal's own saved appearance when this portal mounts.
  useEffect(() => {
    loadPortalAppearance('Faculty');
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedIssueId, setSelectedIssueId] = useState(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [submittingIssue, setSubmittingIssue] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState(null);

  // Live complaints submitted by this Faculty user from backend
  const reportedIssues = complaints.filter((complaint) => {
    const reporterId = Number(
      complaint.reporterUserId || complaint.reporter_user_id || complaint.studentId || complaint.student_id
    );
    if (user?.id && reporterId === Number(user.id)) return true;
    const role = String(complaint.submitterRole || complaint.reporter_role || '').toLowerCase();
    return (role === 'faculty' || role === 'staff') && (!reporterId || reporterId === Number(user?.id));
  });

  // Derive the selected issue from the latest shared data instead of
  // copying it into state. This keeps the details panel current without
  // calling setState from an effect.
  const selectedIssue = reportedIssues.find(
    (issue) => String(issue.id) === String(selectedIssueId)
  ) || null;

  // ISSUES ASSIGNED TO FACULTY (from real backend complaints)
  const [assignedIssues, setAssignedIssues] = useState([]);

  useEffect(() => {
    if (complaints) {
      const onlyAssignedToMe = complaints.filter((c) => {
        if (!user?.id) return false;
        if (c.current_assigned_to !== undefined && c.current_assigned_to !== null) {
          return Number(c.current_assigned_to) === Number(user.id);
        }
        const reporterId = Number(c.reporterUserId || c.reporter_user_id || c.studentId || c.student_id);
        return !reporterId || reporterId !== Number(user.id);
      });
      setAssignedIssues(
        onlyAssignedToMe.map((c) => ({
          ...c,
          assignedPerson: c.assignedTo || 'Assigned to Me',
          deadline: c.deadline || 'Not assigned yet',
          progressNotes: c.progressNotes || [],
          resolutionEvidence: c.resolutionEvidence || [],
        }))
      );
    }
  }, [complaints, user?.id]);

  // ASSIGNED ISSUE PAGE STATE
  const [assignedSearchTerm, setAssignedSearchTerm] = useState('');
  const [assignedStatusFilter, setAssignedStatusFilter] = useState('All');
  const [selectedAssignedIssue, setSelectedAssignedIssue] = useState(null);
  const [progressNote, setProgressNote] = useState('');

  // COMMITMENTS STATE
  const [allAssignedCommitments, setAllAssignedCommitments] = useState([]);
  const [issueCommitments, setIssueCommitments] = useState([]);
  const [loadingCommitments, setLoadingCommitments] = useState(false);
  const [commitmentError, setCommitmentError] = useState(null);

  // New commitment form state
  const [commitmentAction, setCommitmentAction] = useState('');
  const [commitmentOutcome, setCommitmentOutcome] = useState('');
  const [commitmentDeadline, setCommitmentDeadline] = useState('');
  const [submittingCommitment, setSubmittingCommitment] = useState(false);

  // Extension request state
  const [commitmentExtensions, setCommitmentExtensions] = useState({});
  const [requestingExtensionCommitmentId, setRequestingExtensionCommitmentId] = useState(null);
  const [extensionDeadline, setExtensionDeadline] = useState('');
  const [extensionReason, setExtensionReason] = useState('');
  const [submittingExtension, setSubmittingExtension] = useState(false);

  // RESOLUTION STATE
  const [issueResolutions, setIssueResolutions] = useState([]);
  const [loadingResolutions, setLoadingResolutions] = useState(false);
  const [resolutionDescription, setResolutionDescription] = useState('');
  const [selectedCommitmentId, setSelectedCommitmentId] = useState('');
  const [evidenceFiles, setEvidenceFiles] = useState([]);
  const [submittingResolution, setSubmittingResolution] = useState(false);
  const [resolutionFeedback, setResolutionFeedback] = useState(null);
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState(null);

  // Load all commitments across assigned issues for dashboard metrics
  useEffect(() => {
    let isMounted = true;
    async function loadAll() {
      if (!complaints || complaints.length === 0 || typeof fetchCommitmentsForComplaint !== 'function') return;
      try {
        const promises = complaints.map((c) =>
          fetchCommitmentsForComplaint(c).catch(() => [])
        );
        const results = await Promise.all(promises);
        if (isMounted) {
          const map = new Map();
          results.flat().forEach((comm) => {
            if (comm && comm.id) {
              map.set(comm.id, comm);
            }
          });
          setAllAssignedCommitments(Array.from(map.values()));
        }
      } catch (err) {
        console.warn('Could not load all commitments:', err);
      }
    }

    loadAll();
    return () => {
      isMounted = false;
    };
  }, [complaints]);

  // Load commitments and extensions for the actively selected assigned issue
  useEffect(() => {
    let isMounted = true;
    if (selectedAssignedIssue && typeof fetchCommitmentsForComplaint === 'function') {
      setLoadingCommitments(true);
      setCommitmentError(null);
      fetchCommitmentsForComplaint(selectedAssignedIssue)
        .then(async (list) => {
          if (!isMounted) return;
          const commList = list || [];
          setIssueCommitments(commList);

          if (commList.length > 0 && typeof fetchCommitmentExtensions === 'function') {
            const extPairs = await Promise.all(
              commList.map(async (c) => {
                try {
                  const exts = await fetchCommitmentExtensions(c.id);
                  return [c.id, exts || []];
                } catch (e) {
                  return [c.id, []];
                }
              })
            );
            if (isMounted) {
              setCommitmentExtensions(Object.fromEntries(extPairs));
            }
          }
        })
        .catch((err) => {
          if (isMounted) setCommitmentError(err.message || 'Failed to load commitments');
        })
        .finally(() => {
          if (isMounted) setLoadingCommitments(false);
        });
    } else {
      setIssueCommitments([]);
      setCommitmentExtensions({});
    }
    return () => {
      isMounted = false;
    };
  }, [selectedAssignedIssue?.id, selectedAssignedIssue?.numericId]);

  // Load resolutions for the actively selected assigned issue
  useEffect(() => {
    let isMounted = true;
    if (selectedAssignedIssue && typeof fetchResolutionsForComplaint === 'function') {
      setLoadingResolutions(true);
      fetchResolutionsForComplaint(selectedAssignedIssue)
        .then((list) => {
          if (isMounted) setIssueResolutions(list || []);
        })
        .catch((err) => {
          console.warn('Failed to load resolutions for issue:', err);
          if (isMounted) setIssueResolutions([]);
        })
        .finally(() => {
          if (isMounted) setLoadingResolutions(false);
        });
    } else {
      setIssueResolutions([]);
    }
    return () => {
      isMounted = false;
    };
  }, [selectedAssignedIssue?.id, selectedAssignedIssue?.numericId]);

  // Sync selectedAssignedIssue with updated complaint records
  useEffect(() => {
    if (selectedAssignedIssue && complaints) {
      const updated = complaints.find(
        (c) => c.id === selectedAssignedIssue.id || c.numericId === selectedAssignedIssue.numericId
      );
      if (updated && (updated.rawStatus !== selectedAssignedIssue.rawStatus || updated.status !== selectedAssignedIssue.status)) {
        setSelectedAssignedIssue((prev) => ({ ...prev, ...updated }));
      }
    }
  }, [complaints]);

  const activeCommitmentsCount = allAssignedCommitments.filter(
    (c) => c.status === 'active' && new Date(c.current_deadline).getTime() >= Date.now()
  ).length;

  const fulfilledCommitmentsCount = allAssignedCommitments.filter(
    (c) => c.status === 'fulfilled'
  ).length;

  const overdueCommitmentsCount = allAssignedCommitments.filter(
    (c) => c.status === 'overdue' || (c.status === 'active' && new Date(c.current_deadline).getTime() < Date.now())
  ).length;

  const handleCreateCommitment = async (e) => {
    e.preventDefault();
    if (!commitmentAction.trim() || commitmentAction.trim().length < 5) {
      alert('Action statement must be at least 5 characters.');
      return;
    }
    if (!commitmentOutcome.trim() || commitmentOutcome.trim().length < 5) {
      alert('Expected outcome must be at least 5 characters.');
      return;
    }
    if (!commitmentDeadline) {
      alert('Please specify a target deadline.');
      return;
    }
    const deadlineTime = new Date(commitmentDeadline).getTime();
    if (isNaN(deadlineTime) || deadlineTime <= Date.now()) {
      alert('Commitment deadline must be a future date and time.');
      return;
    }
    const hodCommitment = (issueCommitments || []).find(
      (c) =>
        ['active', 'overdue'].includes(String(c?.status || '').toLowerCase()) &&
        c?.created_by &&
        Number(c.created_by) !== Number(user?.id)
    );
    const rawHodDeadline = hodCommitment?.current_deadline || selectedAssignedIssue?.rawDeadline || null;
    if (rawHodDeadline && rawHodDeadline !== 'Not assigned yet') {
      const hodDeadlineTime = new Date(rawHodDeadline).getTime();
      if (!Number.isNaN(hodDeadlineTime) && deadlineTime > hodDeadlineTime) {
        alert(
          `Commitment deadline cannot exceed the HOD-assigned deadline (${new Date(hodDeadlineTime).toLocaleString('en-GB')}).`
        );
        return;
      }
    }

    setSubmittingCommitment(true);
    try {
      await createCommitment(selectedAssignedIssue, {
        required_action: commitmentAction.trim(),
        expected_outcome: commitmentOutcome.trim(),
        deadline: new Date(commitmentDeadline).toISOString(),
      });
      setCommitmentAction('');
      setCommitmentOutcome('');
      setCommitmentDeadline('');
      alert('Formal commitment created successfully!');
      const updatedList = await fetchCommitmentsForComplaint(selectedAssignedIssue);
      setIssueCommitments(updatedList || []);
      setAllAssignedCommitments((prev) => {
        const map = new Map(prev.map((c) => [c.id, c]));
        (updatedList || []).forEach((c) => map.set(c.id, c));
        return Array.from(map.values());
      });
    } catch (err) {
      alert(`Failed to create commitment: ${err.message || 'Server error'}`);
    } finally {
      setSubmittingCommitment(false);
    }
  };

  const handleFulfillCommitment = async (commitmentId) => {
    if (!window.confirm('Are you sure you want to mark this commitment as fulfilled? Note: Fulfilling a commitment does not automatically resolve or close the complaint.')) {
      return;
    }
    try {
      await updateCommitmentStatus(commitmentId, { status: 'fulfilled' });
      alert('Commitment marked as fulfilled!');
      const updatedList = await fetchCommitmentsForComplaint(selectedAssignedIssue);
      setIssueCommitments(updatedList || []);
      setAllAssignedCommitments((prev) => {
        const map = new Map(prev.map((c) => [c.id, c]));
        (updatedList || []).forEach((c) => map.set(c.id, c));
        return Array.from(map.values());
      });
    } catch (err) {
      alert(`Failed to fulfill commitment: ${err.message || 'Server error'}`);
    }
  };

  const handleRequestExtension = async (e, commitment) => {
    e.preventDefault();
    if (!extensionDeadline) {
      alert('Please specify a requested deadline.');
      return;
    }
    const requestedTime = new Date(extensionDeadline).getTime();
    const currentDeadlineTime = new Date(commitment.current_deadline).getTime();
    if (isNaN(requestedTime) || requestedTime <= Date.now()) {
      alert('Requested deadline must be a future date and time.');
      return;
    }
    if (requestedTime <= currentDeadlineTime) {
      alert('Requested deadline must be later than the current deadline.');
      return;
    }
    if (!extensionReason.trim() || extensionReason.trim().length < 10) {
      alert('Extension reason must be at least 10 characters.');
      return;
    }

    setSubmittingExtension(true);
    try {
      await requestDeadlineExtension(commitment.id, {
        requested_deadline: new Date(extensionDeadline).toISOString(),
        reason: extensionReason.trim(),
      });
      alert('Deadline extension requested successfully.');
      setRequestingExtensionCommitmentId(null);
      setExtensionDeadline('');
      setExtensionReason('');
      const updatedList = await fetchCommitmentsForComplaint(selectedAssignedIssue);
      setIssueCommitments(updatedList || []);
      const exts = await fetchCommitmentExtensions(commitment.id);
      setCommitmentExtensions((prev) => ({ ...prev, [commitment.id]: exts || [] }));
    } catch (err) {
      alert(`Failed to request deadline extension: ${err.message || 'Server error'}`);
    } finally {
      setSubmittingExtension(false);
    }
  };

  // LIVE ANALYTICS STATE
  const [staffAnalytics, setStaffAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState(null);

  useEffect(() => {
    if (!user?.id) {
      setStaffAnalytics(null);
      return;
    }
    if (activeMenu !== 'Dashboard') return;
    let cancelled = false;
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    api.get('/analytics/staff')
      .then((res) => {
        if (!cancelled) setStaffAnalytics(res?.data || null);
      })
      .catch((err) => {
        if (!cancelled) {
          setStaffAnalytics(null);
          setAnalyticsError(err.message || 'Failed to load staff analytics.');
        }
      })
      .finally(() => {
        if (!cancelled) setAnalyticsLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeMenu, user?.id]);

  // DASHBOARD STATISTICS
  const formatStaffVal = (val) =>
    analyticsLoading ? '…' : analyticsError ? '—' : String(val ?? 0).padStart(2, '0');

  const statistics = [
    {
      title: 'Reported Issues',
      count: String(reportedIssues.length).padStart(2, '0'),
      description: 'Issues reported by you',
      icon: ClipboardList,
      type: 'total-icon',
    },
    {
      title: 'Assigned to Me',
      count: formatStaffVal(staffAnalytics?.assigned_complaints?.currently_assigned),
      description: 'Issues requiring your attention',
      icon: ClipboardCheck,
      type: 'pending-icon',
    },
    {
      title: 'In Progress',
      count: formatStaffVal(staffAnalytics?.assigned_complaints?.in_progress),
      description: 'Currently being addressed',
      icon: Clock,
      type: 'progress-icon',
    },
    {
      title: 'Resolved',
      count: formatStaffVal(staffAnalytics?.assigned_complaints?.resolved_or_closed),
      description: 'Successfully completed',
      icon: CheckCircle2,
      type: 'resolved-icon',
    },
  ];

  // FACULTY SIDEBAR NAVIGATION
  const menuItems = [
    { name: 'Dashboard', icon: LayoutDashboard },
    { name: 'Submit Issue', icon: PlusCircle },
    { name: 'My Reported Issues', icon: ClipboardList },
    { name: 'Assigned to Me', icon: ClipboardCheck },
    { name: 'Notifications', icon: Bell },
  ];

  // HANDLE ISSUE SUBMISSION (persists via POST /api/complaints)
  const handleIssueSubmit = async (issueData) => {
    if (submittingIssue) return;
    setSubmittingIssue(true);
    setSubmitFeedback(null);
    try {
      const created = await addComplaint(issueData);
      if (typeof fetchComplaints === 'function') {
        await fetchComplaints().catch((refreshErr) => {
          console.warn('Could not refresh complaints after submission:', refreshErr);
        });
      }
      const createdCode = created?.complaint_code || created?.id || 'Submitted';
      setSubmitFeedback({
        type: 'success',
        message: `Your complaint has been submitted successfully. Complaint ID: ${createdCode}`,
      });
      setActiveMenu('My Reported Issues');
    } catch (err) {
      const message = err?.message || 'Unable to submit complaint. Please verify all fields and try again.';
      setSubmitFeedback({ type: 'error', message });
      throw err;
    } finally {
      setSubmittingIssue(false);
    }
  };

  // HANDLE NAVIGATION
  const handleNavigation = (menuName) => {
    setActiveMenu(menuName);
    setSidebarOpen(false);
  };

  // GLOBAL FACULTY SEARCH: searches portal sections and reported/assigned issues.
  const handleGlobalSearch = (event) => {
    if (event) event.preventDefault();
    const query = globalSearchTerm.trim().toLowerCase();
    if (!query) return;

    const sectionMatches = [
      { label: 'Dashboard', terms: ['dashboard', 'home', 'overview'] },
      { label: 'Submit Issue', terms: ['submit issue', 'raise issue', 'report issue', 'new issue'] },
      { label: 'My Reported Issues', terms: ['my reported issues', 'reported issues', 'my complaints'] },
      { label: 'Assigned to Me', terms: ['assigned to me', 'assigned issues', 'assignments'] },
      { label: 'Notifications', terms: ['notifications', 'alerts'] },
      { label: 'My Profile', terms: ['my profile', 'profile', 'account'] },
      { label: 'Settings', terms: ['settings', 'preferences', 'appearance', 'theme'] },
    ].find((section) => section.label.toLowerCase().includes(query) ||
      section.terms.some((term) => term.includes(query) || query.includes(term)));

    const searchable = (issue) => [
      issue.id, issue.title, issue.description, issue.category,
      issue.location, issue.status, issue.priority, issue.department,
      issue.assignedDepartment, issue.assignedPerson,
    ].filter(Boolean).join(' ').toLowerCase().includes(query);

    const reportedMatch = reportedIssues.find(searchable);
    const assignedMatch = assignedIssues.find(searchable);

    if (reportedMatch) {
      setSelectedIssueId(reportedMatch.id);
      setActiveMenu('Issue Details');
    } else if (assignedMatch) {
      setAssignedSearchTerm(globalSearchTerm.trim());
      setActiveMenu('Assigned to Me');
    } else if (sectionMatches) {
      setActiveMenu(sectionMatches.label);
    } else {
      // If it is not a section name, show the reported-issues search results.
      setSearchTerm(globalSearchTerm.trim());
      setActiveMenu('My Reported Issues');
    }

    setGlobalSearchTerm('');
    setSidebarOpen(false);
  };

  // OPEN REPORTED ISSUE DETAILS
  const handleViewDetails = (issue) => {
    setSelectedIssueId(issue.id);
    setActiveMenu('Issue Details');
    setSidebarOpen(false);
  };

  // UPDATE REPORTED ISSUE IN THE SHARED STORE
  const updateReportedIssue = (issueId, updates) => {
    updateComplaint(issueId, updates);
  };

  // FACULTY VERIFIES RESOLUTION
  const handleVerifyResolution = (issue) => {
    if (!issue || !issue.id) {
      alert('Unable to identify this issue. Please open it again.');
      return;
    }

    const currentIssue = reportedIssues.find(
      (item) => String(item.id) === String(issue.id)
    );

    if (!currentIssue) {
      alert('Issue not found in your reported issues.');
      return;
    }

    if (currentIssue.status !== 'Resolved') {
      alert('Only resolved issues can be verified.');
      return;
    }

    const confirmed = window.confirm(
      'Confirm that this issue has been resolved successfully?'
    );

    if (!confirmed) return;

    updateReportedIssue(issue.id, {
      status: 'Closed',
      resolutionVerified: true,
      resolutionVerifiedDate: new Date().toLocaleDateString('en-GB'),
    });

    alert('Resolution verified successfully. Issue status is now Closed.');
  };

  // FACULTY REOPENS ISSUE
  const handleReopenIssue = (issue) => {
    if (!issue || !issue.id) {
      alert('Unable to identify this issue. Please open it again.');
      return;
    }

    const currentIssue = reportedIssues.find(
      (item) => String(item.id) === String(issue.id)
    );

    if (!currentIssue) {
      alert('Issue not found in your reported issues.');
      return;
    }

    if (currentIssue.status !== 'Resolved') {
      alert('Only resolved issues can be reopened.');
      return;
    }

    const confirmed = window.confirm(
      'Is the issue still unresolved? Do you want to reopen it?'
    );

    if (!confirmed) return;

    updateReportedIssue(issue.id, {
      status: 'In Progress',
      resolutionVerified: false,
      resolutionVerifiedDate: null,
    });

    alert('Issue reopened successfully. Status is now In Progress.');
  };

  // UPDATE AN ISSUE ASSIGNED TO THIS FACULTY MEMBER
  const updateAssignedIssue = (issueId, updates) => {
    setAssignedIssues((previousIssues) =>
      previousIssues.map((item) =>
        String(item.id) === String(issueId)
          ? { ...item, ...updates }
          : item
      )
    );

    setSelectedAssignedIssue((previousIssue) =>
      previousIssue && String(previousIssue.id) === String(issueId)
        ? { ...previousIssue, ...updates }
        : previousIssue
    );
  };

  // OPEN ASSIGNED ISSUE DETAILS
  const handleAssignedIssueDetails = (issue) => {
    setSelectedAssignedIssue(issue);
    setProgressNote('');
    setActiveMenu('Assigned Issue Details');
    setSidebarOpen(false);
  };

  // START INVESTIGATION (Distinct one-time transition: assigned -> in_progress)
  const handleStartInvestigation = async (remarks = '') => {
    if (submittingResolution || !selectedAssignedIssue) return;
    const targetId = selectedAssignedIssue.numericId || selectedAssignedIssue.id;
    try {
      setSubmittingResolution(true);
      const res = await startLifecycleInvestigation(targetId, { remarks: String(remarks || '').trim() });
      updateAssignedIssue(selectedAssignedIssue.id, {
        status: res?.status || 'In Progress',
        rawStatus: 'in_progress',
      });
      alert('Investigation started.');
    } catch (err) {
      alert(formatLifecycleError(err));
    } finally {
      setSubmittingResolution(false);
    }
  };

  // ADD PROGRESS UPDATE (Real Task 71 backend persistence)
  const handleAddProgressNote = async () => {
    if (!selectedAssignedIssue) return;
    const note = progressNote.trim();

    if (!note) {
      alert('Please enter a progress update first.');
      return;
    }

    const targetId = selectedAssignedIssue.numericId || selectedAssignedIssue.complaintId || selectedAssignedIssue.id;
    try {
      setSubmittingResolution(true);
      await addLifecycleProgressNote(targetId, { note_text: note });
      updateAssignedIssue(selectedAssignedIssue.id, {
        lastProgressNote: note,
        updatedAt: new Date().toISOString(),
      });
      setProgressNote('');
      alert('Progress update saved.');
    } catch (err) {
      alert(formatLifecycleError(err));
    } finally {
      setSubmittingResolution(false);
    }
  };

  // RESOLUTION SUBMISSION & EVIDENCE UPLOAD (Real Backend Integration)
  const handleEvidenceFileChange = (event) => {
    const input = event.target;
    const files = Array.from(input.files || []);
    if (!files.length || !selectedAssignedIssue) return;

    const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB per backend limit
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

    if (files.length > 5) {
      alert('You can upload a maximum of 5 evidence files per resolution.');
      input.value = '';
      return;
    }

    const oversized = files.filter((file) => file.size > MAX_FILE_SIZE);
    if (oversized.length) {
      alert(`Each evidence file must be 10 MB or smaller. The following files exceed the limit: ${oversized.map((f) => f.name).join(', ')}`);
      input.value = '';
      return;
    }

    const invalidType = files.filter((file) => !allowedTypes.includes(file.type));
    if (invalidType.length) {
      alert(`Allowed file types are JPEG, PNG, WebP, and PDF. The following files are invalid: ${invalidType.map((f) => f.name).join(', ')}`);
      input.value = '';
      return;
    }

    setEvidenceFiles(files);
  };

  const handleSubmitResolution = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!selectedAssignedIssue || submittingResolution) return;

    const trimmedDesc = (resolutionDescription || '').trim();
    if (trimmedDesc.length < 20) {
      setResolutionFeedback({
        type: 'error',
        message: 'Resolution description must contain at least 20 non-whitespace characters detailing work done and outcome.',
      });
      return;
    }
    if (trimmedDesc.length > 5000) {
      setResolutionFeedback({
        type: 'error',
        message: 'Resolution description cannot exceed 5000 characters.',
      });
      return;
    }

    setResolutionFeedback(null);
    setSubmittingResolution(true);
    try {
      const targetId = selectedAssignedIssue.numericId || selectedAssignedIssue.id;
      if (String(selectedAssignedIssue.rawStatus || '').toLowerCase() === 'assigned') {
        await startLifecycleInvestigation(targetId, {
          remarks: 'Investigation started upon resolution submission.',
        }).catch((investigateErr) => {
          console.warn('Could not auto-start investigation:', investigateErr);
        });
      }
      await submitLifecycleResolution(targetId, {
        resolution_description: trimmedDesc,
        commitment_id: selectedCommitmentId ? Number(selectedCommitmentId) : null,
        files: evidenceFiles,
      });
      setResolutionFeedback({
        type: 'success',
        message: 'Resolution proposal submitted. Awaiting HOD and original reporter confirmation.',
      });
      setResolutionDescription('');
      setEvidenceFiles([]);
      setSelectedCommitmentId('');

      const updatedList = await fetchResolutionsForComplaint(selectedAssignedIssue);
      setIssueResolutions(updatedList || []);
      setSelectedAssignedIssue((prev) =>
        prev
          ? {
              ...prev,
              rawStatus: 'awaiting_verification',
              status: 'In Progress',
            }
          : prev
      );
      await fetchComplaints?.().catch((refreshErr) => {
        console.warn('Could not refresh complaints after resolution submission:', refreshErr);
      });
    } catch (err) {
      setResolutionFeedback({
        type: 'error',
        message: formatLifecycleError(err),
      });
    } finally {
      setSubmittingResolution(false);
    }
  };

  const handleDownloadEvidence = async (resolutionId, attachment) => {
    setDownloadingAttachmentId(attachment.id);
    try {
      const blob = await downloadEvidenceAttachment(resolutionId, attachment.id);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = attachment.original_filename || 'evidence-file';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert(`Failed to download evidence: ${err.message || 'Server error'}`);
    } finally {
      setDownloadingAttachmentId(null);
    }
  };

  // STATUS CSS CLASS
  const getStatusClass = (status) => {
    switch (status) {
      case 'Pending':
        return 'status-pending';
      case 'In Progress':
        return 'status-progress';
      case 'Resolved':
        return 'status-resolved';
      case 'Closed':
        return 'status-closed';
      default:
        return '';
    }
  };

  // PRIORITY CSS CLASS
  const getPriorityClass = (priority) => {
    switch (priority) {
      case 'High':
        return 'priority-high';
      case 'Medium':
        return 'priority-medium';
      case 'Low':
        return 'priority-low';
      default:
        return '';
    }
  };

  // FILTER REPORTED ISSUES
  const filteredReportedIssues = reportedIssues.filter((issue) => {
    const matchesSearch =
      issue.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      issue.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      issue.category.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === 'All' || issue.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  // FILTER ASSIGNED ISSUES
  const filteredAssignedIssues = assignedIssues.filter((issue) => {
    const matchesSearch =
      issue.title.toLowerCase().includes(assignedSearchTerm.toLowerCase()) ||
      issue.id.toLowerCase().includes(assignedSearchTerm.toLowerCase()) ||
      issue.category.toLowerCase().includes(assignedSearchTerm.toLowerCase());

    const matchesStatus =
      assignedStatusFilter === 'All' ||
      issue.status === assignedStatusFilter;

    return matchesSearch && matchesStatus;
  });

  return (
    <div className="student-dashboard faculty-dashboard">

      {/* MOBILE TOP BAR */}
      <div className="student-mobile-header">
        <button
          className="mobile-menu-btn"
          onClick={() => setSidebarOpen(!sidebarOpen)}
        >
          {sidebarOpen ? <X size={23} /> : <Menu size={23} />}
        </button>

        <div className="student-mobile-brand">
          <ShieldCheck size={25} />
          <span>Campus Resolve Ledger</span>
        </div>
      </div>

      {/* SIDEBAR */}
      <aside className={`student-sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="student-sidebar-brand">
          <div className="sidebar-logo">
            <ShieldCheck size={27} />
          </div>

          <div>
            <h2>Campus Resolve</h2>
            <span>Ledger</span>
          </div>

          <button
            className="sidebar-close-btn"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={20} />
          </button>
        </div>

        {/* NAVIGATION */}
        <nav className="student-navigation">
          <p className="sidebar-section-title">MAIN MENU</p>

          {menuItems.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.name}
                className={`student-nav-item ${
                  activeMenu === item.name ? 'active' : ''
                }`}
                onClick={() => handleNavigation(item.name)}
              >
                <Icon size={19} />
                <span>{item.name}</span>
              </button>
            );
          })}

          <p className="sidebar-section-title sidebar-secondary-title">
            ACCOUNT
          </p>

          <button
            className={`student-nav-item ${
              activeMenu === 'My Profile' ? 'active' : ''
            }`}
            onClick={() => handleNavigation('My Profile')}
          >
            <UserRound size={19} />
            <span>My Profile</span>
          </button>

          <button
            className={`student-nav-item ${
              activeMenu === 'Settings' ? 'active' : ''
            }`}
            onClick={() => handleNavigation('Settings')}
          >
            <SettingsIcon size={19} />
            <span>Settings</span>
          </button>
        </nav>

        {/* LOGOUT */}
        <div className="student-sidebar-bottom">
          <button
            className="student-nav-item logout-item"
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

      {/* MAIN CONTENT */}
      <main className="student-main">
        <header className="student-topbar">
          <div className="student-topbar-left">
            <h2>{activeMenu}</h2>
            <p>Campus Resolve Ledger / Faculty Portal</p>
          </div>

          {/* FACULTY GLOBAL SEARCH AND HEADER ACTIONS */}
          <div className="faculty-topbar-right">
            <form className="faculty-global-search" onSubmit={handleGlobalSearch} role="search">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                value={globalSearchTerm}
                onChange={(event) => setGlobalSearchTerm(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setGlobalSearchTerm('');
                }}
                placeholder="Search issues or sections..."
                aria-label="Search Faculty Portal"
              />
              <button type="submit" aria-label="Run search">Search</button>
            </form>
            <ThemeToggle mode="portal" />
            <button
              className="faculty-notification-btn"
              onClick={() => handleNavigation('Notifications')}
              title="Notifications"
              aria-label={`Notifications, ${unreadNotificationCount} unread`}
              type="button"
            >
              <Bell size={20} />
              {unreadNotificationCount > 0 && <span className="faculty-notification-dot"></span>}
            </button>

            <button
              className="faculty-profile-btn"
              onClick={() => handleNavigation('My Profile')}
              title="My Profile"
              type="button"
            >
              <span className="faculty-profile-avatar">{getUserInitials(user, 'FM')}</span>
              <span className="faculty-profile-name">{getUserFullName(user, 'Faculty Member')}</span>
              <ChevronDown size={17} />
            </button>
          </div>
        </header>

        <div className="student-content">

          {/* SUBMIT ISSUE */}
          {activeMenu === 'Submit Issue' ? (
            <div className="student-section">
              <div className="student-section-heading">
                <div>
                  <h2>Report a Campus Issue</h2>
                  <p>
                    Share the issue you are experiencing or have identified
                    on campus.
                  </p>
                </div>
              </div>

              {submitFeedback && (
                <div
                  role={submitFeedback.type === 'error' ? 'alert' : 'status'}
                  style={{
                    marginBottom: '12px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    background: submitFeedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
                    color: submitFeedback.type === 'error' ? '#b91c1c' : '#166534',
                    border: `1px solid ${submitFeedback.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
                  }}
                >
                  {submitFeedback.message}
                </div>
              )}

              <IssueForm onSubmit={handleIssueSubmit} />
            </div>

          ) : activeMenu === 'My Reported Issues' ? (

            /* MY REPORTED ISSUES */
            <div className="student-section">
              <div className="student-section-heading">
                <div>
                  <h2>My Reported Issues</h2>
                  <p>
                    View and track all the issues you have reported.
                  </p>
                </div>
              </div>

              {/* FACULTY SEARCH AND FILTER */}
              <div className="faculty-issue-filter-card">
                <div className="faculty-search-box">
                  <Search size={18} aria-hidden="true" />

                  <input
                    type="text"
                    placeholder="Search by issue title, ID or category..."
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    aria-label="Search reported issues"
                  />
                </div>

                <div className="faculty-filter-select">
                  <Filter size={17} aria-hidden="true" />

                  <select
                    value={statusFilter}
                    onChange={(event) => setStatusFilter(event.target.value)}
                    aria-label="Filter reported issues by status"
                  >
                    <option value="All">All Status</option>
                    <option value="Pending">Pending</option>
                    <option value="Pending Verification">Pending Verification</option>
                    <option value="Pending HOD Verification">Pending HOD Verification</option>
                    <option value="Approved – Awaiting Assignment">Approved – Awaiting Assignment</option>
                    <option value="Rejected">Rejected</option>
                    <option value="Information Requested">Information Requested</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Resolved">Resolved</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
              </div>

              {submitFeedback && submitFeedback.type === 'success' && (
                <div
                  role="status"
                  style={{
                    marginBottom: '12px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    background: '#f0fdf4',
                    color: '#166534',
                    border: '1px solid #bbf7d0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span>{submitFeedback.message}</span>
                  <button
                    type="button"
                    onClick={() => setSubmitFeedback(null)}
                    style={{ background: 'none', border: 'none', color: '#166534', cursor: 'pointer', fontWeight: 600 }}
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* ISSUE CARDS */}
              <div className="student-complaints-list">
                {filteredReportedIssues.length > 0 ? (
                  filteredReportedIssues.map((issue) => (
                    <IssueCard
                      key={issue.id}
                      issue={issue}
                      onViewDetails={handleViewDetails}
                    />
                  ))
                ) : (
                  <div className="student-placeholder">
                    <FileText size={42} />
                    <h2>No Issues Found</h2>
                    <p>
                      Try changing your search term or status filter.
                    </p>
                  </div>
                )}
              </div>
            </div>

          ) : activeMenu === 'Issue Details' ? (

            /* REPORTED ISSUE DETAILS */
            <IssueDetails
              issue={selectedIssue}
              role="Faculty"
              isReporter={true}
              onBack={() => handleNavigation('My Reported Issues')}
              onVerifyResolution={handleVerifyResolution}
              onReopenIssue={handleReopenIssue}
            />

          ) : activeMenu === 'Assigned to Me' ? (

            /* ASSIGNED TO ME */
            <div className="student-section">
              <div className="student-section-heading">
                <div>
                  <h2>Issues Assigned to Me</h2>
                  <p>
                    View assigned issues, update progress and submit
                    resolution evidence.
                  </p>
                </div>
              </div>

              {/* FACULTY SEARCH AND FILTER */}
              <div className="faculty-issue-filter-card">
                <div className="faculty-search-box">
                  <Search size={18} aria-hidden="true" />

                  <input
                    type="text"
                    placeholder="Search assigned issues..."
                    value={assignedSearchTerm}
                    onChange={(event) =>
                      setAssignedSearchTerm(event.target.value)
                    }
                    aria-label="Search assigned issues"
                  />
                </div>

                <div className="faculty-filter-select">
                  <Filter size={17} aria-hidden="true" />

                  <select
                    value={assignedStatusFilter}
                    onChange={(event) =>
                      setAssignedStatusFilter(event.target.value)
                    }
                    aria-label="Filter assigned issues by status"
                  >
                    <option value="All">All Status</option>
                    <option value="Pending">Pending</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Resolved">Resolved</option>
                  </select>
                </div>
              </div>

              {/* ASSIGNED ISSUE CARDS */}
              <div className="student-complaints-list">
                {filteredAssignedIssues.length > 0 ? (
                  filteredAssignedIssues.map((issue) => (
                    <IssueCard
                      key={issue.id}
                      issue={issue}
                      onViewDetails={handleAssignedIssueDetails}
                    />
                  ))
                ) : (
                  <div className="student-placeholder">
                    <ClipboardCheck size={42} />
                    <h2>No Assigned Issues Found</h2>
                    <p>
                      No assigned issues match your search or filter.
                    </p>
                  </div>
                )}
              </div>
            </div>

          ) : activeMenu === 'Assigned Issue Details' ? (

            /* ASSIGNED ISSUE DETAILS */
            <div className="student-section">
              <div className="student-section-heading">
                <div>
                  <h2>Assigned Issue Details</h2>
                  <p>
                    Update the work progress and submit resolution evidence.
                  </p>
                </div>

                <button
                  className="view-all-btn"
                  onClick={() => handleNavigation('Assigned to Me')}
                >
                  Back to Assigned Issues
                </button>
              </div>

              {selectedAssignedIssue ? (
                <div className="student-issue-details">

                  {/* ISSUE INFORMATION */}
                  <div className="student-detail-card">
                    <div className="student-detail-header">
                      <div>
                        <span className="complaint-id">
                          {selectedAssignedIssue.id}
                        </span>

                        <h2>{selectedAssignedIssue.title}</h2>
                      </div>

                      <span
                        className={`status-badge ${getStatusClass(
                          selectedAssignedIssue.status
                        )}`}
                      >
                        {selectedAssignedIssue.status}
                      </span>
                    </div>

                    <p>{selectedAssignedIssue.description}</p>

                    <div className="student-detail-grid">
                      <div>
                        <span>Category</span>
                        <strong>{selectedAssignedIssue.category}</strong>
                      </div>

                      <div>
                        <span>Location</span>
                        <strong>{selectedAssignedIssue.location}</strong>
                      </div>

                      <div>
                        <span>Department</span>
                        <strong>{selectedAssignedIssue.department}</strong>
                      </div>

                      <div>
                        <span>Deadline</span>
                        <strong>{selectedAssignedIssue.deadline}</strong>
                      </div>

                      <div>
                        <span>Priority</span>
                        <strong>
                          {selectedAssignedIssue.priority}
                        </strong>
                      </div>

                      <div>
                        <span>Assigned Date</span>
                        <strong>
                          {selectedAssignedIssue.assignedDate}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* FORMAL COMMITMENTS */}
                  <div className="student-detail-card">
                    <h3>Formal Commitments</h3>
                    <p>
                      Official resolution commitments and deadlines for this complaint.
                    </p>

                    {loadingCommitments ? (
                      <p>Loading commitments...</p>
                    ) : commitmentError ? (
                      <p style={{ color: '#ef4444' }}>{commitmentError}</p>
                    ) : issueCommitments.length === 0 ? (
                      <p>No formal commitments have been created for this issue.</p>
                    ) : (
                      <div className="student-progress-list">
                        {issueCommitments.map((comm) => {
                          const isOverdue =
                            comm.status === 'overdue' ||
                            (comm.status === 'active' && new Date(comm.current_deadline).getTime() < Date.now());
                          const statusClass =
                            comm.status === 'fulfilled'
                              ? 'status-resolved'
                              : isOverdue
                              ? 'status-high'
                              : 'status-inprogress';

                          return (
                            <div
                              className="student-progress-item"
                              key={comm.id}
                              style={{ display: 'block', marginBottom: '16px' }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                <strong>Action: {comm.required_action}</strong>
                                <span className={`status-badge ${statusClass}`}>
                                  {isOverdue && comm.status === 'active' ? 'OVERDUE' : String(comm.status).toUpperCase()}
                                </span>
                              </div>
                              <p style={{ margin: '4px 0', color: '#475569' }}>
                                Expected Outcome: {comm.expected_outcome}
                              </p>
                              <div style={{ fontSize: '12px', color: '#64748b', display: 'flex', gap: '16px', flexWrap: 'wrap', marginTop: '6px' }}>
                                <span>Original Deadline: {new Date(comm.original_deadline || comm.current_deadline).toLocaleString('en-GB')}</span>
                                <span>Current Deadline: {new Date(comm.current_deadline).toLocaleString('en-GB')}</span>
                                <span>Responsible: {comm.responsible_user_name || 'Assigned Staff'}</span>
                                {comm.fulfilled_at && (
                                  <span>Fulfilled: {new Date(comm.fulfilled_at).toLocaleString('en-GB')}</span>
                                )}
                              </div>

                              {/* EXTENSION HISTORY */}
                              {commitmentExtensions[comm.id] && commitmentExtensions[comm.id].length > 0 && (
                                <div style={{ marginTop: '8px', padding: '8px', background: '#f8fafc', borderRadius: '6px', fontSize: '12px', border: '1px solid #e2e8f0' }}>
                                  <strong style={{ color: '#334155' }}>Extension History:</strong>
                                  {commitmentExtensions[comm.id].map((ext) => {
                                    const extStatus = ext.approval_status || ext.status;
                                    const badgeColor = extStatus === 'approved' ? '#16a34a' : extStatus === 'rejected' ? '#dc2626' : '#d97706';
                                    return (
                                      <div key={ext.id} style={{ marginTop: '4px', borderTop: '1px solid #e2e8f0', paddingTop: '4px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                          <span>Requested: {new Date(ext.requested_deadline).toLocaleString('en-GB')}</span>
                                          <span style={{ fontWeight: 600, color: badgeColor, textTransform: 'uppercase' }}>
                                            {extStatus}
                                          </span>
                                        </div>
                                        <div style={{ color: '#64748b', marginTop: '2px' }}>Reason: {ext.reason}</div>
                                        {ext.approval_remarks && (
                                          <div style={{ color: '#475569', marginTop: '2px' }}>Review Remarks: {ext.approval_remarks}</div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {/* ACTIONS FOR ACTIVE COMMITMENT */}
                              {comm.status === 'active' && (
                                <div style={{ marginTop: '10px', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    className="new-complaint-btn"
                                    style={{ padding: '6px 14px', fontSize: '13px' }}
                                    onClick={() => handleFulfillCommitment(comm.id)}
                                  >
                                    Mark as Fulfilled
                                  </button>

                                  {((commitmentExtensions[comm.id] || []).some(
                                    (e) => (e.approval_status || e.status) === 'pending'
                                  )) ? (
                                    <span style={{ color: '#d97706', fontSize: '12px', fontWeight: 600, padding: '4px 8px', background: '#fef3c7', borderRadius: '4px' }}>
                                      Extension Request Pending Review
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      className="hod-view-all-btn"
                                      style={{ padding: '6px 14px', fontSize: '13px', cursor: 'pointer' }}
                                      onClick={() => {
                                        if (requestingExtensionCommitmentId === comm.id) {
                                          setRequestingExtensionCommitmentId(null);
                                        } else {
                                          setRequestingExtensionCommitmentId(comm.id);
                                          setExtensionDeadline('');
                                          setExtensionReason('');
                                        }
                                      }}
                                    >
                                      {requestingExtensionCommitmentId === comm.id ? 'Cancel Extension' : 'Request Extension'}
                                    </button>
                                  )}
                                </div>
                              )}

                              {/* EXTENSION REQUEST FORM */}
                              {requestingExtensionCommitmentId === comm.id && comm.status === 'active' && (
                                <form
                                  onSubmit={(e) => handleRequestExtension(e, comm)}
                                  style={{ marginTop: '12px', padding: '12px', border: '1px solid #cbd5e1', borderRadius: '8px', background: '#f8fafc' }}
                                >
                                  <h5 style={{ margin: '0 0 8px 0', fontSize: '13px', fontWeight: 600 }}>Request Deadline Extension</h5>
                                  <div style={{ marginBottom: '8px' }}>
                                    <label style={{ display: 'block', fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>
                                      New Target Deadline (must be later than current deadline)
                                    </label>
                                    <input
                                      type="datetime-local"
                                      value={extensionDeadline}
                                      onChange={(e) => setExtensionDeadline(e.target.value)}
                                      required
                                      style={{ padding: '6px 10px', border: '1px solid #dbe3ef', borderRadius: '6px', fontSize: '13px', width: '100%', boxSizing: 'border-box' }}
                                    />
                                  </div>
                                  <div style={{ marginBottom: '8px' }}>
                                    <label style={{ display: 'block', fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>
                                      Reason for Extension (min 10 characters)
                                    </label>
                                    <textarea
                                      rows="2"
                                      value={extensionReason}
                                      onChange={(e) => setExtensionReason(e.target.value)}
                                      placeholder="State reason for extension request..."
                                      required
                                      style={{ padding: '6px 10px', border: '1px solid #dbe3ef', borderRadius: '6px', fontSize: '13px', width: '100%', boxSizing: 'border-box' }}
                                    />
                                  </div>
                                  <div style={{ display: 'flex', gap: '8px' }}>
                                    <button
                                      type="submit"
                                      className="new-complaint-btn"
                                      style={{ padding: '6px 12px', fontSize: '12px' }}
                                      disabled={submittingExtension}
                                    >
                                      {submittingExtension ? 'Submitting...' : 'Submit Extension Request'}
                                    </button>
                                    <button
                                      type="button"
                                      className="hod-view-all-btn"
                                      style={{ padding: '6px 12px', fontSize: '12px' }}
                                      onClick={() => setRequestingExtensionCommitmentId(null)}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* CREATE COMMITMENT FORM (If complaint not resolved/closed) */}
                    {selectedAssignedIssue.status !== 'Resolved' && selectedAssignedIssue.rawStatus !== 'closed' && (
                      <form onSubmit={handleCreateCommitment} className="student-progress-form" style={{ marginTop: '20px' }}>
                        <h4 style={{ margin: '0 0 10px 0', fontSize: '14px', fontWeight: 600 }}>Create Formal Commitment</h4>
                        <textarea
                          rows="2"
                          placeholder="Action Statement (e.g. Inspect faulty network switch in CS Lab)..."
                          value={commitmentAction}
                          onChange={(e) => setCommitmentAction(e.target.value)}
                          required
                          style={{ marginBottom: '10px' }}
                        />
                        <textarea
                          rows="2"
                          placeholder="Expected Outcome (e.g. Workstation connectivity restored)..."
                          value={commitmentOutcome}
                          onChange={(e) => setCommitmentOutcome(e.target.value)}
                          required
                          style={{ marginBottom: '10px' }}
                        />
                        <div style={{ marginBottom: '10px' }}>
                          {(() => {
                            const hodCommitment = (issueCommitments || []).find(
                              (c) =>
                                ['active', 'overdue'].includes(String(c?.status || '').toLowerCase()) &&
                                c?.created_by &&
                                Number(c.created_by) !== Number(user?.id)
                            );
                            const rawHodDeadline = hodCommitment?.current_deadline || selectedAssignedIssue?.rawDeadline || null;
                            const hodDate = rawHodDeadline && rawHodDeadline !== 'Not assigned yet' ? new Date(rawHodDeadline) : null;
                            const hasValidHodDeadline = hodDate && !Number.isNaN(hodDate.getTime());
                            const pad = (n) => String(n).padStart(2, '0');
                            const maxInputVal = hasValidHodDeadline
                              ? `${hodDate.getFullYear()}-${pad(hodDate.getMonth() + 1)}-${pad(hodDate.getDate())}T${pad(hodDate.getHours())}:${pad(hodDate.getMinutes())}`
                              : undefined;
                            return (
                              <>
                                <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted, #64748b)', marginBottom: '4px' }}>
                                  Target Deadline
                                </label>
                                {hasValidHodDeadline && (
                                  <small style={{ display: 'block', marginBottom: '6px', fontSize: '12px', color: 'var(--primary-text, #4338ca)' }}>
                                    HOD-Assigned Deadline: <strong>{hodDate.toLocaleString('en-GB')}</strong> (commitment must be on or before this deadline)
                                  </small>
                                )}
                                <input
                                  type="datetime-local"
                                  value={commitmentDeadline}
                                  max={maxInputVal}
                                  onChange={(e) => setCommitmentDeadline(e.target.value)}
                                  required
                                  style={{ padding: '8px 12px', border: '1px solid var(--border, #dbe3ef)', borderRadius: '8px', fontSize: '13px', width: '100%', boxSizing: 'border-box' }}
                                />
                              </>
                            );
                          })()}
                        </div>
                        <button
                          type="submit"
                          className="new-complaint-btn"
                          disabled={submittingCommitment}
                        >
                          {submittingCommitment ? 'Creating Commitment...' : 'Create Commitment'}
                        </button>
                      </form>
                    )}
                  </div>

                  {/* PROGRESS UPDATES */}
                  <div className="student-detail-card">
                    <h3>Progress Updates</h3>

                    {selectedAssignedIssue.progressNotes &&
                    selectedAssignedIssue.progressNotes.length > 0 ? (
                      <div className="student-progress-list">
                        {selectedAssignedIssue.progressNotes.map(
                          (note, index) => (
                            <div
                              className="student-progress-item"
                              key={`${selectedAssignedIssue.id}-note-${index}`}
                            >
                              <div className="student-progress-dot"></div>

                              <div>
                                <p>{note.text}</p>
                                <small>
                                  {note.author} · {note.date}
                                </small>
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    ) : (
                      <p>No progress updates have been added yet.</p>
                    )}

                    {selectedAssignedIssue.status !== 'Resolved' && (
                      <div className="student-progress-form">
                        <textarea
                          rows="3"
                          placeholder="Enter your work progress update..."
                          value={progressNote}
                          onChange={(event) =>
                            setProgressNote(event.target.value)
                          }
                        />

                        <button
                          type="button"
                          className="new-complaint-btn"
                          onClick={handleAddProgressNote}
                        >
                          Add Progress Update
                        </button>
                      </div>
                    )}
                  </div>

                  {/* RESOLUTION SUBMISSION & EVIDENCE */}
                  <div className="student-detail-card">
                    <h3>Resolution & Evidence</h3>

                    <p>
                      Document the work performed and upload photographic or documentary proof that the issue has been addressed.
                    </p>

                    {/* STATUS BANNER */}
                    {(selectedAssignedIssue.rawStatus === 'awaiting_verification' ||
                      issueResolutions.some((r) => r.status === 'submitted')) && (
                      <div
                        style={{
                          marginTop: '12px',
                          marginBottom: '15px',
                          padding: '12px 14px',
                          background: '#f0fdf4',
                          border: '1px solid #bbf7d0',
                          borderRadius: '8px',
                          color: '#166534',
                          fontSize: '13px',
                        }}
                      >
                        <strong>✓ Resolution Submitted &amp; Awaiting Student &amp; HOD Verification</strong>
                        <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#15803d' }}>
                          Your resolution proposal and evidence have been recorded in the ledger and are awaiting confirmation by both the student reporter and HOD.
                        </p>
                      </div>
                    )}

                    {(selectedAssignedIssue.rawStatus === 'closed' || selectedAssignedIssue.status === 'Closed') && (
                      <div
                        style={{
                          marginTop: '12px',
                          marginBottom: '15px',
                          padding: '12px 14px',
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          borderRadius: '8px',
                          color: '#334155',
                          fontSize: '13px',
                        }}
                      >
                        <strong>✓ Resolution Verified & Complaint Closed</strong>
                        <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#64748b' }}>
                          The student reporter verified the resolution and this complaint has been officially closed.
                        </p>
                      </div>
                    )}

                    {/* RESOLUTION FORM (Visible if not awaiting verification and not closed) */}
                    {selectedAssignedIssue.rawStatus !== 'awaiting_verification' &&
                      selectedAssignedIssue.rawStatus !== 'closed' &&
                      !issueResolutions.some((r) => r.status === 'submitted') && (
                        <form onSubmit={handleSubmitResolution} style={{ marginTop: '14px' }}>
                          <div style={{ marginBottom: '12px' }}>
                            <label
                              style={{
                                display: 'block',
                                fontSize: '12px',
                                fontWeight: 600,
                                color: '#475569',
                                marginBottom: '4px',
                              }}
                            >
                              Resolution Description (minimum 20 characters)*
                            </label>
                            <textarea
                              rows="3"
                              placeholder="Detail the exact technical or administrative work completed and current operational state..."
                              value={resolutionDescription}
                              onChange={(e) => setResolutionDescription(e.target.value)}
                              required
                              style={{
                                width: '100%',
                                padding: '10px 12px',
                                border: '1px solid #dbe3ef',
                                borderRadius: '8px',
                                fontSize: '13px',
                                boxSizing: 'border-box',
                                resize: 'vertical',
                              }}
                            />
                            <div
                              style={{
                                fontSize: '11px',
                                color:
                                  resolutionDescription.trim().length >= 20 ? '#16a34a' : '#94a3b8',
                                textAlign: 'right',
                                marginTop: '2px',
                              }}
                            >
                              {resolutionDescription.trim().length} / 20 characters minimum
                            </div>
                          </div>

                          {issueCommitments.length > 0 && (
                            <div style={{ marginBottom: '12px' }}>
                              <label
                                style={{
                                  display: 'block',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  color: '#475569',
                                  marginBottom: '4px',
                                }}
                              >
                                Link to Formal Commitment (Optional)
                              </label>
                              <select
                                value={selectedCommitmentId}
                                onChange={(e) => setSelectedCommitmentId(e.target.value)}
                                style={{
                                  width: '100%',
                                  padding: '8px 12px',
                                  border: '1px solid #dbe3ef',
                                  borderRadius: '8px',
                                  fontSize: '13px',
                                  boxSizing: 'border-box',
                                }}
                              >
                                <option value="">-- No specific commitment linked --</option>
                                {issueCommitments.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    Commitment #{c.id}: {String(c.required_action || c.action_statement || 'Commitment').substring(0, 50)}...
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div className="student-evidence-upload">
                            <input
                              type="file"
                              id="faculty-evidence-upload"
                              multiple
                              accept="image/jpeg,image/png,image/webp,application/pdf"
                              onChange={handleEvidenceFileChange}
                            />
                            <label htmlFor="faculty-evidence-upload">
                              Choose Evidence Files (JPEG, PNG, WebP, PDF &le; 10MB)
                            </label>
                          </div>

                          {evidenceFiles.length > 0 && (
                            <ul className="student-evidence-list" style={{ marginTop: '10px' }}>
                              {evidenceFiles.map((file, index) => (
                                <li
                                  key={`new-evidence-${index}`}
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                  }}
                                >
                                  <span>
                                    {file.name}{' '}
                                    <small>({Math.max(1, Math.round(file.size / 1024))} KB)</small>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEvidenceFiles((prev) => prev.filter((_, i) => i !== index))
                                    }
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      color: '#ef4444',
                                      cursor: 'pointer',
                                      fontSize: '12px',
                                    }}
                                  >
                                    Remove
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}

                          {resolutionFeedback && (
                            <div
                              role={resolutionFeedback.type === 'error' ? 'alert' : 'status'}
                              style={{
                                marginTop: '14px',
                                padding: '10px 12px',
                                borderRadius: '8px',
                                fontSize: '13px',
                                fontWeight: 600,
                                background: resolutionFeedback.type === 'error' ? '#fef2f2' : '#ecfdf5',
                                color: resolutionFeedback.type === 'error' ? '#b91c1c' : '#047857',
                                border: `1px solid ${resolutionFeedback.type === 'error' ? '#fecaca' : '#a7f3d0'}`,
                              }}
                            >
                              {resolutionFeedback.message}
                            </div>
                          )}

                          <button
                            type="submit"
                            className="new-complaint-btn"
                            style={{ marginTop: '18px' }}
                            disabled={submittingResolution}
                          >
                            <CheckCircle2 size={17} />
                            {submittingResolution
                              ? 'Submitting Resolution...'
                              : 'Submit Resolution & Evidence'}
                          </button>
                        </form>
                      )}

                    <ComplaintLifecycleTimeline complaint={selectedAssignedIssue} />

                    {/* SUBMITTED RESOLUTION HISTORY */}
                    {issueResolutions && issueResolutions.length > 0 && (
                      <div
                        style={{
                          marginTop: '20px',
                          borderTop: '1px solid #edf0f4',
                          paddingTop: '15px',
                        }}
                      >
                        <h4
                          style={{
                            margin: '0 0 10px 0',
                            fontSize: '14px',
                            fontWeight: 600,
                            color: '#1e293b',
                          }}
                        >
                          Resolution History
                        </h4>
                        {issueResolutions.map((res) => (
                          <div
                            key={res.id}
                            style={{
                              background: '#f8fafc',
                              border: '1px solid #e2e8f0',
                              borderRadius: '8px',
                              padding: '12px',
                              marginBottom: '10px',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                marginBottom: '8px',
                              }}
                            >
                              <span style={{ fontSize: '12px', color: '#64748b' }}>
                                Submitted on{' '}
                                {res.submitted_at
                                  ? new Date(res.submitted_at).toLocaleDateString('en-GB')
                                  : 'Recently'}
                              </span>
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  padding: '2px 8px',
                                  borderRadius: '4px',
                                  textTransform: 'capitalize',
                                  background:
                                    res.status === 'accepted'
                                      ? '#dcfce7'
                                      : res.status === 'disputed'
                                        ? '#fee2e2'
                                        : '#fef3c7',
                                  color:
                                    res.status === 'accepted'
                                      ? '#166534'
                                      : res.status === 'disputed'
                                        ? '#991b1b'
                                        : '#92400e',
                                }}
                              >
                                {res.status === 'submitted' ? 'Awaiting Verification' : res.status}
                              </span>
                            </div>
                            <p
                              style={{
                                fontSize: '13px',
                                color: '#334155',
                                margin: '0 0 10px 0',
                                lineHeight: 1.5,
                              }}
                            >
                              {res.resolution_description}
                            </p>
                            {res.evidence && res.evidence.length > 0 ? (
                              <div>
                                <span
                                  style={{
                                    fontSize: '12px',
                                    fontWeight: 500,
                                    color: '#475569',
                                  }}
                                >
                                  Evidence Files:
                                </span>
                                <ul className="student-evidence-list" style={{ marginTop: '6px' }}>
                                  {res.evidence.map((att) => (
                                    <li
                                      key={att.id}
                                      style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                      }}
                                    >
                                      <span>
                                        {att.original_filename}{' '}
                                        <small>
                                          ({Math.max(1, Math.round(att.file_size / 1024))} KB)
                                        </small>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleDownloadEvidence(res.id, att)}
                                        disabled={downloadingAttachmentId === att.id}
                                        style={{
                                          background: 'none',
                                          border: '1px solid #cbd5e1',
                                          borderRadius: '4px',
                                          padding: '3px 8px',
                                          fontSize: '11px',
                                          cursor: 'pointer',
                                          color: '#2563eb',
                                        }}
                                      >
                                        {downloadingAttachmentId === att.id
                                          ? 'Downloading...'
                                          : 'Download'}
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : (
                              <p style={{ margin: '6px 0 0 0', fontSize: '12px', color: '#94a3b8' }}>
                                No evidence files attached.
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="student-placeholder">
                  <AlertCircle size={42} />
                  <h2>No Issue Selected</h2>
                  <p>
                    Please return to Assigned to Me and select an issue.
                  </p>
                </div>
              )}
            </div>

          ) : activeMenu === 'Dashboard' ? (

            /* DASHBOARD HOME */
            <>
              <div className="student-welcome">
                <div>
                  <h1>Welcome back, {getUserFirstName(user, 'Faculty Member')}! 👋</h1>
                  <p>
                    Manage your reported issues and track
                    the issues assigned to you.
                  </p>
                </div>

                <button
                  className="new-complaint-btn"
                  onClick={() => handleNavigation('Submit Issue')}
                >
                  <PlusCircle size={17} />
                  Report New Issue
                </button>
              </div>

              {/* STATISTICS */}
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

              {/* COMMITMENT METRICS */}
              <div className="student-stats-grid" style={{ marginTop: '-15px', marginBottom: '35px' }}>
                <div className="student-stat-card">
                  <div className="stat-card-top">
                    <span className="stat-icon progress-icon">
                      <Clock size={21} />
                    </span>
                    <span className="stat-label">Active Commitments</span>
                  </div>
                  <h2>{String(activeCommitmentsCount).padStart(2, '0')}</h2>
                  <p>In-progress commitments</p>
                </div>

                <div className="student-stat-card">
                  <div className="stat-card-top">
                    <span className="stat-icon resolved-icon">
                      <CheckCircle2 size={21} />
                    </span>
                    <span className="stat-label">Fulfilled Commitments</span>
                  </div>
                  <h2>{String(fulfilledCommitmentsCount).padStart(2, '0')}</h2>
                  <p>Resolution commitments completed</p>
                </div>

                <div className="student-stat-card">
                  <div className="stat-card-top">
                    <span className="stat-icon pending-icon">
                      <AlertCircle size={21} />
                    </span>
                    <span className="stat-label">Overdue Commitments</span>
                  </div>
                  <h2>{String(overdueCommitmentsCount).padStart(2, '0')}</h2>
                  <p>Passed target deadline</p>
                </div>

                <div className="student-stat-card">
                  <div className="stat-card-top">
                    <span className="stat-icon total-icon">
                      <ClipboardCheck size={21} />
                    </span>
                    <span className="stat-label">Total Commitments</span>
                  </div>
                  <h2>{String(allAssignedCommitments.length).padStart(2, '0')}</h2>
                  <p>Recorded commitments</p>
                </div>
              </div>

              {/* REPORTED ISSUES */}
              <div className="student-section">
                <div className="student-section-heading">
                  <div>
                    <h2>My Reported Issues</h2>
                    <p>
                      Track the campus issues you have reported.
                    </p>
                  </div>

                  <button
                    className="view-all-btn"
                    onClick={() =>
                      handleNavigation('My Reported Issues')
                    }
                  >
                    View All
                  </button>
                </div>

                <div className="student-table-container">
                  <table className="student-complaints-table">
                    <thead>
                      <tr>
                        <th>Issue ID</th>
                        <th>Issue</th>
                        <th>Category</th>
                        <th>Date Reported</th>
                        <th>Status</th>
                      </tr>
                    </thead>

                    <tbody>
                      {reportedIssues.length === 0 ? (
                        <tr>
                          <td colSpan="5" style={{ textAlign: 'center', padding: '1.5rem', color: '#6b7280' }}>
                            {loading ? 'Loading reported issues...' : 'No issues reported by you.'}
                          </td>
                        </tr>
                      ) : (
                        reportedIssues.slice(0, 3).map((issue) => (
                          <tr key={issue.id}>
                            <td className="complaint-id">
                              {issue.id}
                            </td>

                            <td>{issue.title}</td>
                            <td>{issue.category}</td>
                            <td>{issue.date}</td>

                            <td>
                              <span
                                className={`status-badge ${getStatusClass(
                                  issue.status
                                )}`}
                              >
                                {issue.status}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* ASSIGNED ISSUES PREVIEW */}
              <div className="student-section">
                <div className="student-section-heading">
                  <div>
                    <h2>Issues Assigned to Me</h2>
                    <p>
                      Issues that require your attention and action.
                    </p>
                  </div>

                  <button
                    className="view-all-btn"
                    onClick={() => handleNavigation('Assigned to Me')}
                  >
                    View All
                  </button>
                </div>

                <div className="student-table-container">
                  <table className="student-complaints-table">
                    <thead>
                      <tr>
                        <th>Issue ID</th>
                        <th>Issue</th>
                        <th>Department</th>
                        <th>Deadline</th>
                        <th>Priority</th>
                        <th>Status</th>
                      </tr>
                    </thead>

                    <tbody>
                      {assignedIssues.length === 0 ? (
                        <tr>
                          <td colSpan="6" style={{ textAlign: 'center', padding: '1.5rem', color: '#6b7280' }}>
                            {loading ? 'Loading assigned issues...' : 'No issues assigned to you.'}
                          </td>
                        </tr>
                      ) : (
                        assignedIssues.map((issue) => (
                          <tr key={issue.id}>
                            <td className="complaint-id">
                              {issue.id}
                            </td>

                            <td>{issue.title}</td>
                            <td>{issue.department}</td>
                            <td>{issue.deadline}</td>

                            <td>
                              <span
                                className={`status-badge ${getPriorityClass(
                                  issue.priority
                                )}`}
                              >
                                {issue.priority}
                              </span>
                            </td>

                            <td>
                              <span
                                className={`status-badge ${getStatusClass(
                                  issue.status
                                )}`}
                              >
                                {issue.status}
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
                  <h3>Every Voice Matters</h3>
                  <p>
                    Report campus concerns and contribute
                    towards improving the institution.
                  </p>
                </div>

                <div className="student-info-card">
                  <div className="info-card-icon notification-info-icon">
                    <AlertCircle size={23} />
                  </div>
                  <h3>Stay Accountable</h3>
                  <p>
                    Keep track of assigned issues, deadlines
                    and progress updates.
                  </p>
                </div>
              </div>
            </>

          ) : activeMenu === 'Notifications' ? (

            /* FACULTY NOTIFICATIONS */
            <FacultyNotifications
              onViewComplaint={(codeOrId) => {
                const found = complaints.find(
                  (c) => c.id === codeOrId || c.complaint_code === codeOrId || c.numericId === Number(codeOrId)
                );
                if (found) {
                  handleAssignedIssueDetails(found);
                }
              }}
            />

          ) : activeMenu === 'My Profile' ? (

            /* FACULTY MY PROFILE */
            <FacultyMyProfile />

          ) : activeMenu === 'Settings' ? (

            /* FACULTY SETTINGS */
            <FacultySettings />

          ) : (

            /* OTHER SECTIONS */
            <div className="student-placeholder">
              <ShieldCheck size={42} />
              <h2>{activeMenu}</h2>
              <p>
                Your {activeMenu.toLowerCase()} section
                will be developed step by step.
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
      <ResolveAIAssistant
        complaintId={
          selectedAssignedIssue?.numericId ||
          selectedAssignedIssue?.id ||
          selectedIssue?.numericId ||
          selectedIssue?.id ||
          null
        }
      />
    </div>
  );
}

export default FacultyDashboard;