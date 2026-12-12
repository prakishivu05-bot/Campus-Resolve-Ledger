import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  LayoutDashboard,
  ClipboardCheck,
  History,
  Bell,
  LogOut,
  Menu,
  X,
  Search,
  ChevronRight,
  Clock,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  Download,
  Eye,
  FileText,
  BarChart3,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useComplaints } from '../context/useComplaints';
import api from '../utils/api';
import { facultyAdminVerifyComplaint, formatLifecycleError } from '../utils/lifecycle-api';
import { getUserFullName, getUserInitials } from '../utils/user-display';
import AdminNotifications from './AdminNotifications';
import ResolveAIAssistant from '../components/ai/ResolveAIAssistant';
import ThemeToggle from '../components/ui/ThemeToggle';
import ComplaintLifecycleTimeline from '../components/common/ComplaintLifecycleTimeline';
import {
  ExternalReferralPanel,
  ReopenDisputePanel,
  RepeatedClustersWidget,
  UnifiedReportingPanel,
} from '../components/common/Phase2Panels';
import { listExternalDepartments, upsertExternalDepartment } from '../utils/phase2-api';
import '../AdminDashboard.css';

function FacultyAdminDashboard() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { complaints = [], fetchComplaints, unreadNotificationCount = 0 } = useComplaints();

  const [activeMenu, setActiveMenu] = useState('Dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('All');

  const [stats, setStats] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [departmentsError, setDepartmentsError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);

  // Selected complaint inspection & verification modal state
  const [selectedComplaint, setSelectedComplaint] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [decisionType, setDecisionType] = useState('genuine');
  const [decisionRemarks, setDecisionRemarks] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedPriorityLevel, setSelectedPriorityLevel] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [downloadingAttId, setDownloadingAttId] = useState(null);
  const [extDepts, setExtDepts] = useState([]);
  const [extForm, setExtForm] = useState({ department_key: '', department_name: '', official_email: '', portal_url: '', description: '' });
  const [extMsg, setExtMsg] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      await fetchComplaints?.();
      const [statsRes, deptRes] = await Promise.all([
        api.get('/analytics/faculty-admin').catch(() => null),
        api.get('/departments').catch(() => null),
      ]);
      if (statsRes?.data) setStats(statsRes.data);
      if (deptRes) {
        const deptList = Array.isArray(deptRes?.data)
          ? deptRes.data
          : deptRes?.data?.departments || [];
        setDepartments(deptList);
        setDepartmentsError('');
      } else {
        setDepartmentsError('Unable to load active departments.');
      }
    } catch (err) {
      setError(err?.message || 'Failed to load Faculty Admin queue.');
    } finally {
      setLoading(false);
    }
  }, [fetchComplaints]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadData();
    });
    return () => { active = false; };
  }, [loadData]);

  const queue = (complaints || []).filter((c) => {
    const raw = String(c.rawStatus || c.status || '').toLowerCase();
    return raw === 'submitted' || raw === 'clarification_requested' || raw === 'pending';
  });

  const processed = (complaints || []).filter((c) => {
    const raw = String(c.rawStatus || c.status || '').toLowerCase();
    return raw !== 'submitted' && raw !== 'clarification_requested' && raw !== 'pending';
  });

  const filterList = (list) => {
    const q = searchQuery.trim().toLowerCase();
    return list.filter((c) => {
      const matchesSearch =
        !q ||
        String(c.complaint_code || c.id || '').toLowerCase().includes(q) ||
        String(c.title || '').toLowerCase().includes(q) ||
        String(c.department_name || c.department || '').toLowerCase().includes(q);
      const pri = String(c.priority_level || c.priority || 'Medium').toLowerCase();
      const matchesPriority = priorityFilter === 'All' || pri === priorityFilter.toLowerCase();
      return matchesSearch && matchesPriority;
    });
  };

  const filteredQueue = filterList(queue);
  const filteredProcessed = filterList(processed);

  const openInspectModal = async (complaint) => {
    const cid = complaint.numericId || complaint.id;
    setSelectedComplaint(complaint);
    setDetailData(null);
    setDecisionType('genuine');
    setDecisionRemarks('');
    setSelectedDeptId(complaint.department_id ? String(complaint.department_id) : '');
    setSelectedPriorityLevel(String(complaint.priority_level || complaint.priority || 'medium').toLowerCase());
    setModalError('');
    setDetailLoading(true);
    try {
      const res = await api.get(`/complaints/${cid}`);
      const loaded = res?.data?.complaint || res?.data || null;
      setDetailData(loaded);
      if (loaded?.department_id) {
        setSelectedDeptId((prev) => prev || String(loaded.department_id));
      }
    } catch (err) {
      setModalError(err?.message || 'Could not load full complaint details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDownloadAttachment = async (att) => {
    const cid = selectedComplaint?.numericId || selectedComplaint?.id;
    if (!cid || !att?.id || downloadingAttId) return;
    setDownloadingAttId(att.id);
    try {
      const blob = await api.getBlob(`/complaints/${cid}/attachments/${att.id}/download`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.original_filename || `attachment-${att.id}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setModalError(err?.message || 'Unable to download attachment.');
    } finally {
      setDownloadingAttId(null);
    }
  };

  const handleSubmitDecision = async (e) => {
    e.preventDefault();
    if (!selectedComplaint || submitting) return;
    const cid = selectedComplaint.numericId || selectedComplaint.id;
    const trimmed = decisionRemarks.trim();

    const existingDeptId = detailData?.department_id || selectedComplaint.department_id || null;
    const effectiveDeptId = selectedDeptId ? Number(selectedDeptId) : existingDeptId;

    if (decisionType === 'genuine' && !effectiveDeptId) {
      setModalError('Please select a target department before forwarding this verified complaint to HOD.');
      return;
    }

    if (decisionType !== 'genuine' && trimmed.length < 5) {
      setModalError('Remarks of at least 5 characters are required for clarification or rejection.');
      return;
    }

    setSubmitting(true);
    setModalError('');
    try {
      await facultyAdminVerifyComplaint(cid, {
        decision: decisionType,
        remarks: trimmed || 'Verified genuine by Faculty Admin.',
        department_id: effectiveDeptId,
        ...(selectedPriorityLevel ? { priority_level: selectedPriorityLevel } : {}),
      });
      setSelectedComplaint(null);
      setDetailData(null);
      setFeedback({
        type: 'success',
        message: `Complaint ${selectedComplaint.complaint_code || cid} updated (${decisionType}).`,
      });
      await loadData();
    } catch (err) {
      setModalError(formatLifecycleError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const menuItems = [
    { name: 'Dashboard', icon: LayoutDashboard },
    { name: 'Verification Queue', icon: ClipboardCheck },
    { name: 'Processed History', icon: History },
    { name: 'External Routing', icon: ExternalLink },
    { name: 'Reports & Analytics', icon: BarChart3 },
    { name: 'Notifications', icon: Bell },
  ];

  useEffect(() => {
    if (activeMenu === 'External Routing') {
      listExternalDepartments(true).then(setExtDepts).catch(() => setExtDepts([]));
    }
  }, [activeMenu]);

  const handleSaveExternalDept = async (e) => {
    e.preventDefault();
    setExtMsg('');
    try {
      await upsertExternalDepartment({
        department_key: extForm.department_key.trim(),
        department_name: extForm.department_name.trim(),
        official_email: extForm.official_email.trim() || null,
        portal_url: extForm.portal_url.trim() || null,
        description: extForm.description.trim() || null,
        is_active: true,
      });
      setExtForm({ department_key: '', department_name: '', official_email: '', portal_url: '', description: '' });
      setExtMsg('External department destination saved.');
      const refreshed = await listExternalDepartments(true);
      setExtDepts(refreshed);
    } catch (err) {
      setExtMsg(err?.message || 'Failed to save external department.');
    }
  };

  const summaryCards = [
    {
      title: 'Pending Verification',
      value: String(stats?.pending_verification ?? queue.length),
      subtitle: 'Newly submitted complaints',
      icon: Clock,
      color: 'orange',
      targetMenu: 'Verification Queue',
    },
    {
      title: 'Clarification Requested',
      value: String(stats?.clarification_requested ?? 0),
      subtitle: 'Awaiting reporter response',
      icon: MessageSquare,
      color: 'blue',
      targetMenu: 'Verification Queue',
    },
    {
      title: 'Forwarded to HOD',
      value: String(stats?.forwarded_to_hod ?? 0),
      subtitle: 'Verified genuine',
      icon: CheckCircle2,
      color: 'green',
      targetMenu: 'Processed History',
    },
    {
      title: 'Rejected',
      value: String(stats?.rejected ?? 0),
      subtitle: 'Marked not genuine',
      icon: AlertCircle,
      color: 'red',
      targetMenu: 'Processed History',
    },
  ];

  const attachments = detailData?.attachments || [];
  const isQueueItem = (c) => {
    const raw = String(c?.rawStatus || c?.status || '').toLowerCase();
    return raw === 'submitted' || raw === 'clarification_requested' || raw === 'pending';
  };

  const renderComplaintTable = (rows, emptyText, showVerifyButton) => (
    <div className="admin-table-wrapper">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Title</th>
            <th>Department</th>
            <th>Priority</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan="6" style={{ textAlign: 'center' }}>{emptyText}</td>
            </tr>
          ) : (
            rows.map((c) => {
              const cid = c.numericId || c.id;
              return (
                <tr key={cid}>
                  <td className="admin-complaint-id">{c.complaint_code || c.id}</td>
                  <td>{c.title}</td>
                  <td>{c.department_name || c.department || 'Unassigned'}</td>
                  <td>{c.priority_level || c.priority || 'Medium'}</td>
                  <td>{c.status}</td>
                  <td>
                    <button
                      type="button"
                      className="admin-view-all"
                      onClick={() => openInspectModal(c)}
                    >
                      <Eye size={15} />
                      {showVerifyButton ? 'Inspect & Verify' : 'View Details'}
                    </button>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="admin-dashboard">
      {sidebarOpen && (
        <div
          className="admin-sidebar-overlay"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`admin-sidebar ${sidebarOpen ? 'admin-sidebar-open' : ''}`}>
        <div className="admin-sidebar-header">
          <div className="admin-brand">
            <div className="admin-brand-icon">
              <ShieldCheck size={24} />
            </div>
            <div>
              <h2>Campus Resolve</h2>
              <span>FACULTY ADMIN</span>
            </div>
          </div>
          <button
            type="button"
            className="admin-close-sidebar"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={21} />
          </button>
        </div>

        <div className="admin-sidebar-label">VERIFICATION PANEL</div>

        <nav className="admin-sidebar-menu">
          {menuItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                type="button"
                key={item.name}
                className={`admin-menu-item ${activeMenu === item.name ? 'admin-menu-active' : ''}`}
                onClick={() => {
                  setActiveMenu(item.name);
                  setSidebarOpen(false);
                }}
              >
                <Icon size={19} />
                <span>{item.name}</span>
                {activeMenu === item.name && <ChevronRight size={16} className="admin-menu-arrow" />}
              </button>
            );
          })}
        </nav>

        <div className="admin-sidebar-bottom">
          <button type="button" className="admin-menu-item admin-logout" onClick={handleLogout}>
            <LogOut size={19} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div className="admin-header-title">
            <h2>{activeMenu === 'Dashboard' ? 'Faculty Admin Dashboard' : activeMenu}</h2>
            <p>Campus Resolve / Faculty Admin / {activeMenu}</p>
          </div>

          <div className="admin-topbar-right">
            <button
              type="button"
              className="admin-mobile-menu"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              <Menu size={22} />
            </button>

            <div className="admin-search">
              <Search size={18} />
              <input
                type="text"
                placeholder="Search complaints..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search complaints"
              />
            </div>

            <ThemeToggle mode="portal" />

            <button
              type="button"
              className="admin-notification-btn"
              onClick={() => setActiveMenu('Notifications')}
              aria-label="Notifications"
            >
              <Bell size={20} />
              {unreadNotificationCount > 0 && <span className="admin-notification-dot" />}
            </button>

            <div className="admin-profile">
              <div className="admin-profile-avatar">{getUserInitials(user, 'FA', 2)}</div>
              <div className="admin-profile-info">
                <strong>{getUserFullName(user, 'Faculty Admin')}</strong>
                <span>{user?.role || 'Faculty Admin'}</span>
              </div>
            </div>
          </div>
        </header>

        <div className="admin-content">
          {feedback && (
            <div
              role="status"
              style={{
                padding: '10px 14px',
                borderRadius: '8px',
                marginBottom: '14px',
                background: '#f0fdf4',
                color: '#166534',
                border: '1px solid #bbf7d0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>{feedback.message}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534', fontWeight: 600 }}
              >
                Dismiss
              </button>
            </div>
          )}

          {error && (
            <p role="alert" style={{ color: '#b91c1c', background: '#fef2f2', padding: '10px 14px', borderRadius: '8px' }}>
              {error}
            </p>
          )}

          {activeMenu === 'Dashboard' && (
            <>
              <section className="admin-welcome">
                <div>
                  <h1>Faculty Admin Verification</h1>
                  <p>Review submitted complaints, inspect evidence, request clarification, or forward verified cases to HOD.</p>
                </div>
                <button
                  type="button"
                  className="admin-date"
                  onClick={() => setActiveMenu('Verification Queue')}
                >
                  <ClipboardCheck size={17} />
                  Open Queue ({queue.length})
                </button>
              </section>

              <section className="admin-summary-grid">
                {summaryCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      type="button"
                      className="admin-summary-card"
                      key={card.title}
                      onClick={() => setActiveMenu(card.targetMenu)}
                      style={{ textAlign: 'left', cursor: 'pointer' }}
                    >
                      <div className="admin-card-top">
                        <div className={`admin-card-icon ${card.color}`}>
                          <Icon size={21} />
                        </div>
                      </div>
                      <h3>{card.title}</h3>
                      <div className="admin-card-value">{loading ? '…' : card.value}</div>
                      <p>{card.subtitle}</p>
                    </button>
                  );
                })}
              </section>

              <section className="admin-recent-section">
                <div className="admin-section-header">
                  <div>
                    <h2>Pending Verification Queue</h2>
                    <p>Complaints awaiting genuineness &amp; evidence check.</p>
                  </div>
                  <button
                    type="button"
                    className="admin-view-all"
                    onClick={() => setActiveMenu('Verification Queue')}
                  >
                    View All <ChevronRight size={17} />
                  </button>
                </div>
                {loading ? (
                  <p>Loading complaints awaiting verification...</p>
                ) : (
                  renderComplaintTable(
                    filteredQueue.slice(0, 6),
                    'No complaints are currently awaiting Faculty Admin verification.',
                    true
                  )
                )}
              </section>
            </>
          )}

          {activeMenu === 'External Routing' && (
            <section className="admin-recent-section" style={{ display: 'grid', gap: '16px' }}>
              <div className="admin-section-header">
                <div>
                  <h2>Exam &amp; Placement External Department Destinations</h2>
                  <p>Configure official department emails and portal links (never hardcoded).</p>
                </div>
              </div>
              <form onSubmit={handleSaveExternalDept} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                <input required placeholder="Key (e.g. exam, placement)" value={extForm.department_key} onChange={(e) => setExtForm((p) => ({ ...p, department_key: e.target.value }))} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                <input required placeholder="Department Name (e.g. Examination Cell)" value={extForm.department_name} onChange={(e) => setExtForm((p) => ({ ...p, department_name: e.target.value }))} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                <input type="email" placeholder="Official Email (optional)" value={extForm.official_email} onChange={(e) => setExtForm((p) => ({ ...p, official_email: e.target.value }))} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                <input type="url" placeholder="Official Portal URL (optional)" value={extForm.portal_url} onChange={(e) => setExtForm((p) => ({ ...p, portal_url: e.target.value }))} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
                <button type="submit" style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#4f46e5', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Save Destination</button>
              </form>
              {extMsg && <small style={{ color: '#3730a3' }}>{extMsg}</small>}
              <div style={{ display: 'grid', gap: '8px' }}>
                {extDepts.map((d) => (
                  <div key={d.id} style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #e2e8f0', background: '#f8fafc', fontSize: '13px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <div><strong>{d.department_name}</strong> ({d.department_key}) · {d.official_email || 'No email'} · {d.portal_url || 'No portal URL'}</div>
                    <span>{d.is_active ? 'Active' : 'Inactive'}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeMenu === 'Reports & Analytics' && (
            <div style={{ display: 'grid', gap: '16px' }}>
              <UnifiedReportingPanel />
              <RepeatedClustersWidget />
            </div>
          )}

          {activeMenu === 'Verification Queue' && (
            <section className="admin-recent-section">
              <div className="admin-section-header">
                <div>
                  <h2>Verification Queue</h2>
                  <p>Inspect evidence and verify genuine complaints before forwarding to HOD.</p>
                </div>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  aria-label="Filter by priority"
                  style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                >
                  <option value="All">All Priorities</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
              {loading ? (
                <p>Loading verification queue...</p>
              ) : (
                renderComplaintTable(
                  filteredQueue,
                  'No complaints match the current verification queue filters.',
                  true
                )
              )}
            </section>
          )}

          {activeMenu === 'Processed History' && (
            <section className="admin-recent-section">
              <div className="admin-section-header">
                <div>
                  <h2>Processed Verification History</h2>
                  <p>Read-only record of complaints already verified, forwarded, or rejected.</p>
                </div>
              </div>
              {loading ? (
                <p>Loading history...</p>
              ) : (
                renderComplaintTable(
                  filteredProcessed,
                  'No processed complaints found.',
                  false
                )
              )}
            </section>
          )}

          {activeMenu === 'Notifications' && (
            <AdminNotifications />
          )}
        </div>
      </main>

      {selectedComplaint && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Inspect and Verify Complaint"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1300,
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              maxWidth: '640px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '20px',
              display: 'grid',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>
                {selectedComplaint.complaint_code || selectedComplaint.id} — {selectedComplaint.title}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedComplaint(null)}
                aria-label="Close modal"
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            {detailLoading ? (
              <p>Loading complaint details and attachments...</p>
            ) : (
              <>
                <div style={{ fontSize: '13px', color: '#334155', display: 'grid', gap: '6px' }}>
                  <div><strong>Status:</strong> {detailData?.status || selectedComplaint.status}</div>
                  <div><strong>Location:</strong> {detailData?.location || selectedComplaint.location || 'N/A'}</div>
                  <div><strong>Description:</strong> {detailData?.description || selectedComplaint.description}</div>
                </div>

                <ComplaintLifecycleTimeline complaint={detailData || selectedComplaint} />

                <div>
                  <strong style={{ fontSize: '13px' }}>Authorized Attachments ({attachments.length})</strong>
                  {attachments.length === 0 ? (
                    <p style={{ fontSize: '12px', color: '#64748b', margin: '4px 0' }}>No attachments uploaded.</p>
                  ) : (
                    <div style={{ display: 'grid', gap: '6px', marginTop: '6px' }}>
                      {attachments.map((att) => (
                        <div
                          key={att.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '6px 10px',
                            border: '1px solid #e2e8f0',
                            borderRadius: '6px',
                            fontSize: '12px',
                          }}
                        >
                          <span>
                            <FileText size={14} style={{ marginRight: '6px', verticalAlign: 'middle' }} />
                            {att.original_filename} ({att.mime_type || 'file'})
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDownloadAttachment(att)}
                            disabled={downloadingAttId === att.id}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 8px', borderRadius: '4px', border: '1px solid #cbd5e1', background: '#f8fafc', cursor: 'pointer' }}
                          >
                            <Download size={13} />
                            {downloadingAttId === att.id ? 'Downloading...' : 'Download'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {isQueueItem(selectedComplaint) && (
              <form onSubmit={handleSubmitDecision} style={{ display: 'grid', gap: '10px', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
                <label style={{ fontSize: '13px', display: 'grid', gap: '4px' }}>
                  <strong>Verification Decision</strong>
                  <select
                    value={decisionType}
                    onChange={(e) => setDecisionType(e.target.value)}
                    style={{ padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                  >
                    <option value="genuine">Mark Genuine &amp; Forward to HOD</option>
                    <option value="clarification_requested">Request Clarification from Reporter</option>
                    <option value="not_genuine">Mark Not Genuine (Reject)</option>
                  </select>
                </label>

                {decisionType === 'genuine' && (
                  <>
                    <label style={{ fontSize: '13px', display: 'grid', gap: '4px' }}>
                      <strong>Priority Level (Faculty Admin Override before HOD Forwarding)</strong>
                      <select
                        value={selectedPriorityLevel}
                        onChange={(e) => setSelectedPriorityLevel(e.target.value)}
                        style={{ padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </label>
                    <label style={{ fontSize: '13px', display: 'grid', gap: '4px' }}>
                    <strong>
                      Target Department for HOD Forwarding{' '}
                      {!(detailData?.department_id || selectedComplaint.department_id) && (
                        <span style={{ color: '#b91c1c' }}>* (Required — currently unassigned)</span>
                      )}
                    </strong>
                    {departmentsError ? (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', borderRadius: '6px', background: '#fef2f2', color: '#b91c1c', fontSize: '12px' }}>
                        <span>{departmentsError}</span>
                        <button type="button" onClick={loadData} style={{ padding: '3px 8px', borderRadius: '4px', border: '1px solid #fca5a5', background: '#fff', cursor: 'pointer' }}>
                          Retry
                        </button>
                      </div>
                    ) : (
                      <select
                        value={selectedDeptId}
                        onChange={(e) => setSelectedDeptId(e.target.value)}
                        required={!(detailData?.department_id || selectedComplaint.department_id)}
                        style={{ padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                      >
                        <option value="">
                          {(detailData?.department_id || selectedComplaint.department_id)
                            ? `Keep complaint department (${detailData?.department_name || selectedComplaint.department_name || selectedComplaint.department || 'Assigned'})`
                            : 'Select target department (required)'}
                        </option>
                        {departments.map((d) => (
                          <option key={d.id} value={String(d.id)}>
                            {d.department_name}{d.department_head_id ? '' : ' (No HOD assigned)'}
                          </option>
                        ))}
                      </select>
                    )}
                    </label>
                  </>
                )}

                <label style={{ fontSize: '13px', display: 'grid', gap: '4px' }}>
                  <strong>
                    Remarks {decisionType === 'genuine' ? '(optional)' : '(mandatory, min 5 characters)'}
                  </strong>
                  <textarea
                    rows="3"
                    value={decisionRemarks}
                    onChange={(e) => setDecisionRemarks(e.target.value)}
                    placeholder="Enter verification remarks..."
                    style={{ padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                  />
                </label>

                {modalError && (
                  <div role="alert" style={{ color: '#b91c1c', background: '#fef2f2', padding: '8px 10px', borderRadius: '6px', fontSize: '12px' }}>
                    {modalError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedComplaint(null)}
                    style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || detailLoading}
                    style={{ padding: '8px 14px', borderRadius: '6px', border: 'none', background: '#4f46e5', color: '#ffffff', cursor: (submitting || detailLoading) ? 'wait' : 'pointer', fontWeight: 600 }}
                  >
                    {submitting ? 'Submitting...' : 'Submit Verification'}
                  </button>
                </div>
              </form>
            )}

            <div style={{ display: 'grid', gap: '12px', marginTop: '14px' }}>
              <ExternalReferralPanel
                complaint={selectedComplaint}
                canRefer
                onUpdated={loadData}
              />
              <ReopenDisputePanel
                complaint={selectedComplaint}
                role="Faculty Admin"
                onUpdated={loadData}
              />
            </div>
          </div>
        </div>
      )}

      <ResolveAIAssistant complaintId={selectedComplaint?.numericId || selectedComplaint?.id || null} />
    </div>
  );
}

export default FacultyAdminDashboard;
