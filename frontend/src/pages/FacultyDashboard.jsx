import { useEffect, useState } from 'react';
import { loadPortalAppearance } from '../utils/portalAppearance';
import { useComplaints } from '../context/useComplaints';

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
import FacultyNotifications from './FacultyNotifications';
import FacultyMyProfile from './FacultyMyProfile';
import FacultySettings from './FacultySettings';

function FacultyDashboard() {
  const { complaints, setComplaints, updateComplaint } = useComplaints();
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

  // FACULTY REPORTED ISSUES
  const [sampleReportedIssues, setSampleReportedIssues] = useState([
    {
      id: 'CLR-0021',
      title: 'Laboratory equipment maintenance',
      description:
        'Some laboratory equipment requires inspection and maintenance.',
      category: 'Infrastructure',
      location: 'Computer Science Laboratory',
      priority: 'High',
      date: '09 Nov 2026',
      submittedDate: '09 Nov 2026',
      status: 'Pending',
      assignedDepartment: 'Not assigned yet',
      assignedPerson: 'Not assigned yet',
      deadline: 'Not assigned yet',
      commitment: 'An official commitment has not yet been recorded.',
      adminVerification: 'Pending',
      hodVerification: 'Not Required',
      resolutionEvidence: [],
    },
    {
      id: 'CLR-0018',
      title: 'Classroom smart board connectivity',
      description:
        'The smart board in the classroom frequently loses its network connection.',
      category: 'IT Support',
      location: 'Classroom 204',
      priority: 'Medium',
      date: '07 Nov 2026',
      submittedDate: '07 Nov 2026',
      status: 'In Progress',
      assignedDepartment: 'IT Support',
      assignedPerson: 'IT Support Team',
      deadline: '15 Nov 2026',
      commitment: 'Inspect and restore smart board connectivity.',
      adminVerification: 'Verified',
      hodVerification: 'Not Required',
      resolutionEvidence: [],
    },
    {
      id: 'CLR-0015',
      title: 'Department corridor lighting',
      description:
        'Several lights in the department corridor are not functioning.',
      category: 'Electrical',
      location: 'Department Corridor',
      priority: 'Low',
      date: '04 Nov 2026',
      submittedDate: '04 Nov 2026',
      status: 'Resolved',
      assignedDepartment: 'Electrical Department',
      assignedPerson: 'Maintenance Team',
      deadline: '10 Nov 2026',
      commitment: 'Repair the damaged corridor lighting.',
      adminVerification: 'Verified',
      hodVerification: 'Not Required',
      resolutionEvidence: [],
    },
    {
      id: 'CLR-0013',
      title: 'Library Wi-Fi connectivity',
      description:
        'The Wi-Fi connection in the library is frequently interrupted.',
      category: 'IT Support',
      location: 'Central Library',
      priority: 'High',
      date: '02 Nov 2026',
      submittedDate: '02 Nov 2026',
      status: 'Pending',
      assignedDepartment: 'Not assigned yet',
      assignedPerson: 'Not assigned yet',
      deadline: 'Not assigned yet',
      commitment: 'An official commitment has not yet been recorded.',
      adminVerification: 'Pending',
      hodVerification: 'Not Required',
      resolutionEvidence: [],
    },
  ]);

  // Combine preserved prototype samples with live complaints submitted by Faculty.
  // Live complaints come from the shared store so Admin/HOD status changes are reflected here.
  const reportedIssues = [
    ...complaints.filter(
      (complaint) => complaint.submitterRole === 'Faculty'
    ),
    ...sampleReportedIssues,
  ];

  // Derive the selected issue from the latest shared data instead of
  // copying it into state. This keeps the details panel current without
  // calling setState from an effect.
  const selectedIssue = reportedIssues.find(
    (issue) => String(issue.id) === String(selectedIssueId)
  ) || null;

  // SAMPLE ISSUES ASSIGNED TO FACULTY
  const [assignedIssues, setAssignedIssues] = useState([
    {
      id: 'CLR-0024',
      title: 'Computer laboratory system inspection',
      description:
        'The systems in the computer laboratory require inspection due to performance issues.',
      category: 'IT Support',
      location: 'Computer Science Laboratory',
      department: 'Computer Science',
      deadline: '15 Nov 2026',
      priority: 'High',
      status: 'In Progress',
      assignedDate: '08 Nov 2026',
      progressNotes: [],
      resolutionEvidence: [],
    },
    {
      id: 'CLR-0022',
      title: 'Projector connectivity problem',
      description:
        'The classroom projector is experiencing connectivity problems.',
      category: 'IT Support',
      location: 'Classroom 202',
      department: 'Computer Science',
      deadline: '17 Nov 2026',
      priority: 'Medium',
      status: 'Pending',
      assignedDate: '09 Nov 2026',
      progressNotes: [],
      resolutionEvidence: [],
    },
  ]);

  // ASSIGNED ISSUE PAGE STATE
  const [assignedSearchTerm, setAssignedSearchTerm] = useState('');
  const [assignedStatusFilter, setAssignedStatusFilter] = useState('All');
  const [selectedAssignedIssue, setSelectedAssignedIssue] = useState(null);
  const [progressNote, setProgressNote] = useState('');

  // DASHBOARD STATISTICS
  const statistics = [
    {
      title: 'Reported Issues',
      count: '08',
      description: 'Issues reported by you',
      icon: ClipboardList,
      type: 'total-icon',
    },
    {
      title: 'Assigned to Me',
      count: '05',
      description: 'Issues requiring your attention',
      icon: ClipboardCheck,
      type: 'pending-icon',
    },
    {
      title: 'In Progress',
      count: '03',
      description: 'Currently being addressed',
      icon: Clock,
      type: 'progress-icon',
    },
    {
      title: 'Resolved',
      count: '04',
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

  // HANDLE ISSUE SUBMISSION
  const handleIssueSubmit = (issueData) => {
    const now = new Date();
    const date = now.toLocaleDateString('en-GB');

    // Generate the next complaint ID from the centralized complaint list.
    const highestComplaintNumber = complaints.reduce((highest, complaint) => {
      const match = String(complaint.id || '').match(/^CLR-(\d+)$/);
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0);

    const complaintId = `CLR-${String(highestComplaintNumber + 1).padStart(4, '0')}`;

    // Store only attachment names in localStorage, not browser File objects.
    const attachmentNames = (issueData.files || []).map((file) =>
      typeof file === 'string' ? file : file.name
    );

    const newComplaint = {
      id: complaintId,
      title: issueData.title.trim(),
      description: issueData.description.trim(),
      student: 'Faculty Member',
      submittedBy: 'Faculty Member',
      submitterName: 'Faculty Member',
      submitterRole: 'Faculty',
      facultyName: 'Faculty Member',
      usn: 'N/A',
      submitterId: 'FACULTY',
      department: issueData.department || 'Not specified',
      category: issueData.category,
      priority: issueData.priority,
      date,
      submittedDate: date,
      createdAt: now.toISOString(),
      location: issueData.location,
      attachment: attachmentNames[0] || 'No attachment',
      attachments: attachmentNames,
      isConfidential: Boolean(issueData.isConfidential),
      status: 'Pending Verification',
      adminVerification: 'Pending',
      hodVerification: 'Not Required',
      verificationRoute: null,
      assignedDepartment: 'Not assigned yet',
      assignedPerson: 'Not assigned yet',
      deadline: 'Not assigned yet',
      resolutionEvidence: [],
      history: [
        {
          action: 'Complaint Submitted',
          description: 'Faculty member submitted a new complaint.',
          performedBy: 'Faculty Member',
          role: 'Faculty',
          date: now.toISOString(),
        },
      ],
    };

    // Add the same complaint to the shared store used by the Admin dashboard.
    setComplaints((previousComplaints) => [
      ...previousComplaints,
      newComplaint,
    ]);

    setActiveMenu('My Reported Issues');
    alert(`Your complaint has been submitted successfully. Complaint ID: ${complaintId}`);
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

  // UPDATE REPORTED ISSUE IN THE SHARED STORE OR PRESERVED SAMPLE DATA
  const updateReportedIssue = (issueId, updates) => {
    const isSharedComplaint = complaints.some(
      (item) => String(item.id) === String(issueId) && item.submitterRole === 'Faculty'
    );

    if (isSharedComplaint) {
      updateComplaint(issueId, updates);
    } else {
      setSampleReportedIssues((previousIssues) =>
        previousIssues.map((item) =>
          String(item.id) === String(issueId)
            ? { ...item, ...updates }
            : item
        )
      );
    }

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

  // ADD PROGRESS UPDATE
  const handleAddProgressNote = () => {
    const note = progressNote.trim();

    if (!note) {
      alert('Please enter a progress update first.');
      return;
    }

    if (!selectedAssignedIssue) return;

    const newNote = {
      text: note,
      date: new Date().toLocaleString('en-IN'),
      author: 'Faculty Member',
    };

    updateAssignedIssue(selectedAssignedIssue.id, {
      progressNotes: [
        ...(selectedAssignedIssue.progressNotes || []),
        newNote,
      ],
      status:
        selectedAssignedIssue.status === 'Pending'
          ? 'In Progress'
          : selectedAssignedIssue.status,
    });

    setProgressNote('');
    alert('Progress update added successfully.');
  };

  // UPLOAD RESOLUTION EVIDENCE. Store serializable data rather than raw File
  // objects so the evidence remains available through the shared localStorage context.
  const handleEvidenceUpload = async (event) => {
    const input = event.target;
    const files = Array.from(input.files || []);
    if (!files.length || !selectedAssignedIssue) return;

    const MAX_FILE_SIZE = 900 * 1024;
    const oversized = files.filter((file) => file.size > MAX_FILE_SIZE);
    if (oversized.length) {
      alert(`Each evidence file must be 900 KB or smaller. Please compress: ${oversized.map((file) => file.name).join(', ')}`);
      input.value = '';
      return;
    }

    try {
      const serializedFiles = await Promise.all(files.map((file) => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({
          name: file.name,
          size: file.size,
          type: file.type || 'application/octet-stream',
          lastModified: file.lastModified,
          dataUrl: String(reader.result || ''),
          uploadedAt: new Date().toISOString(),
        });
        reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
        reader.readAsDataURL(file);
      })));

      const now = new Date().toISOString();
      updateAssignedIssue(selectedAssignedIssue.id, {
        resolutionEvidence: [
          ...(selectedAssignedIssue.resolutionEvidence || []),
          ...serializedFiles,
        ],
        history: [
          ...(selectedAssignedIssue.history || []),
          {
            action: 'Resolution Evidence Uploaded',
            description: `${serializedFiles.length} resolution evidence file(s) uploaded by Faculty.`,
            performedBy: 'Faculty',
            role: 'Faculty',
            date: now,
          },
        ],
      });
      alert('Resolution evidence uploaded successfully.');
    } catch (error) {
      console.error('Evidence upload failed:', error);
      alert('Could not read the selected evidence. Please try again with a smaller file.');
    } finally {
      input.value = '';
    }
  };

  // MARK ASSIGNED ISSUE AS RESOLVED
  const handleMarkAssignedIssueResolved = () => {
    if (!selectedAssignedIssue) return;

    if (
      !selectedAssignedIssue.resolutionEvidence ||
      selectedAssignedIssue.resolutionEvidence.length === 0
    ) {
      alert('Please upload resolution evidence before marking the issue as resolved.');
      return;
    }

    const confirmed = window.confirm(
      'Have you completed the work and uploaded the required evidence?'
    );

    if (!confirmed) return;

    const resolvedAt = new Date().toISOString();
    updateAssignedIssue(selectedAssignedIssue.id, {
      status: 'Resolved',
      resolvedDate: new Date().toLocaleDateString('en-GB'),
      resolutionSubmittedAt: resolvedAt,
      resolutionSubmittedBy: 'Faculty',
      history: [
        ...(selectedAssignedIssue.history || []),
        {
          action: 'Work Marked as Resolved',
          description: 'Faculty submitted the completed work and resolution evidence for Admin verification.',
          performedBy: 'Faculty',
          role: 'Faculty',
          date: resolvedAt,
        },
      ],
    });

    alert('Work marked as resolved and submitted for Admin verification.');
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
            onClick={() => {
              window.location.href = '/login';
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
            <button
              className="faculty-notification-btn"
              onClick={() => handleNavigation('Notifications')}
              title="Notifications"
              aria-label="Notifications"
              type="button"
            >
              <Bell size={20} />
              <span className="faculty-notification-dot"></span>
            </button>

            <button
              className="faculty-profile-btn"
              onClick={() => handleNavigation('My Profile')}
              title="My Profile"
              type="button"
            >
              <span className="faculty-profile-avatar">FM</span>
              <span className="faculty-profile-name">Faculty Member</span>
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

                  {/* RESOLUTION EVIDENCE */}
                  <div className="student-detail-card">
                    <h3>Resolution Evidence</h3>

                    <p>
                      Upload photos or documents as proof that the issue
                      has been addressed.
                    </p>

                    {selectedAssignedIssue.status !== 'Resolved' && (
                      <div className="student-evidence-upload">
                        <input
                          type="file"
                          id="faculty-evidence-upload"
                          multiple
                          accept="image/*,.pdf,.doc,.docx"
                          onChange={handleEvidenceUpload}
                        />

                        <label htmlFor="faculty-evidence-upload">
                          Upload Evidence
                        </label>
                      </div>
                    )}

                    {selectedAssignedIssue.resolutionEvidence &&
                    selectedAssignedIssue.resolutionEvidence.length > 0 ? (
                      <ul className="student-evidence-list">
                        {selectedAssignedIssue.resolutionEvidence.map(
                          (file, index) => (
                            <li
                              key={`${selectedAssignedIssue.id}-file-${index}`}
                            >
                              {file.name}{' '}
                              <small>
                                (
                                {Math.max(
                                  1,
                                  Math.round(file.size / 1024)
                                )}{' '}
                                KB)
                              </small>
                            </li>
                          )
                        )}
                      </ul>
                    ) : (
                      <p>No resolution evidence uploaded yet.</p>
                    )}

                    {/* MARK AS RESOLVED */}
                    {selectedAssignedIssue.status !== 'Resolved' ? (
                      <button
                        type="button"
                        className="new-complaint-btn"
                        style={{ marginTop: '18px' }}
                        onClick={handleMarkAssignedIssueResolved}
                      >
                        <CheckCircle2 size={17} />
                        Mark Work as Resolved
                      </button>
                    ) : (
                      <p style={{ marginTop: '18px' }}>
                        <strong>
                          Work submitted for Admin verification.
                        </strong>

                        {selectedAssignedIssue.resolvedDate
                          ? ` Submitted on ${selectedAssignedIssue.resolvedDate}.`
                          : ''}
                      </p>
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
                  <h1>Welcome back, Faculty Member! 👋</h1>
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
                      {reportedIssues.slice(0, 3).map((issue) => (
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
                      ))}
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
                      {assignedIssues.map((issue) => (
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
                      ))}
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
            <FacultyNotifications />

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
    </div>
  );
}

export default FacultyDashboard;