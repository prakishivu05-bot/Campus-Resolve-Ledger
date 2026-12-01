import { useState, useEffect, useCallback } from 'react';
import { useComplaints } from '../context/useComplaints';

import {
  ClipboardCheck,
  AlertCircle,
  CheckCircle2,
  Search,
  Eye,
  X,
  FileText,
  MapPin,
  CalendarDays,
  User,
  Building2,
  XCircle,
  MessageSquare,
  Send,
  UserCheck,
} from 'lucide-react';

import '../ComplaintVerification.css';

function ComplaintVerification() {
  const {
    complaints = [],
    updateComplaint,
    fetchExtensionQueue,
    approveDeadlineExtension,
    rejectDeadlineExtension,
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

  // =====================================
  // COMPONENT STATES
  // =====================================

  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [selectedComplaint, setSelectedComplaint] = useState(null);

  const [actionModal, setActionModal] = useState('');
  const [remarks, setRemarks] = useState('');

  // =====================================
  // FILTER COMPLAINTS
  // =====================================

  const filteredComplaints = complaints.filter((complaint) => {
    const search = searchQuery.toLowerCase().trim();

    const matchesSearch =
      complaint.id.toLowerCase().includes(search) ||
      complaint.title.toLowerCase().includes(search) ||
      complaint.student.toLowerCase().includes(search) ||
      complaint.department.toLowerCase().includes(search);

    const matchesPriority =
      priorityFilter === 'All' ||
      complaint.priority === priorityFilter;

    const matchesStatus =
      statusFilter === 'All' ||
      complaint.status === statusFilter;

    return matchesSearch && matchesPriority && matchesStatus;
  });

  // =====================================
  // SUMMARY COUNTS
  // =====================================

  const pendingCount = complaints.filter(
    (c) => c.status === 'Pending Verification'
  ).length;

  const highPriorityCount = complaints.filter(
    (c) =>
      c.priority === 'High' &&
      c.status === 'Pending Verification'
  ).length;

  const verifiedCount = complaints.filter(
    (c) =>
      c.status === 'Pending HOD Verification' ||
      c.status === 'Approved – Awaiting Assignment'
  ).length;

  const rejectedCount = complaints.filter(
    (c) => c.status === 'Rejected'
  ).length;

  // =====================================
  // OPEN COMPLAINT DETAILS
  // =====================================

  const openComplaint = (complaint) => {
    setSelectedComplaint(complaint);
    setActionModal('');
    setRemarks('');
  };

  // =====================================
  // CLOSE MODALS
  // =====================================

  const closeModal = () => {
    setSelectedComplaint(null);
    setActionModal('');
    setRemarks('');
  };

  // =====================================
  // OPEN ACTION MODAL
  // =====================================

  const openActionModal = (action) => {
    setActionModal(action);
    setRemarks('');
  };

  // =====================================
  // UPDATE COMPLAINT STATUS
  // =====================================

  const handleVerification = () => {
    if (!selectedComplaint) return;

    if (actionModal === 'Reject' && !remarks.trim()) {
      alert('Please provide a reason for rejecting this complaint.');
      return;
    }

    if (actionModal === 'Request Information' && !remarks.trim()) {
      alert('Please specify what additional information is required.');
      return;
    }

    const isHODComplaint =
      String(selectedComplaint.submitterRole || '').toLowerCase() === 'hod';

    // HOD-submitted complaints must never be routed back to HOD.
    if (isHODComplaint && actionModal === 'Forward to HOD') {
      alert('Complaints submitted by an HOD cannot be forwarded for HOD verification.');
      return;
    }

    let updatedStatus = '';
    let verificationRoute = selectedComplaint.verificationRoute || '';

    if (actionModal === 'Forward to HOD') {
      updatedStatus = 'Pending HOD Verification';
      verificationRoute = 'HOD Verification Required';
    } else if (actionModal === 'Approve Without HOD') {
      updatedStatus = 'Approved – Awaiting Assignment';
      verificationRoute = 'HOD Verification Not Required';
    } else if (actionModal === 'Reject') {
      updatedStatus = 'Rejected';
    } else if (actionModal === 'Request Information') {
      updatedStatus = 'Information Requested';
    }

    updateComplaint(selectedComplaint.id, {
      status: updatedStatus,
      verificationRoute,
      remarks: remarks.trim(),
      adminRemarks: remarks.trim(),
      adminVerification: actionModal === 'Reject' ? 'Rejected' :
        actionModal === 'Request Information' ? 'Information Requested' : 'Verified',
      hodVerification: verificationRoute === 'HOD Verification Not Required'
        ? 'Not Required'
        : selectedComplaint.hodVerification || 'Pending',
      adminVerifiedAt: new Date().toISOString(),
    });

    closeModal();
  };

  // =====================================
  // STATUS CLASS
  // =====================================

  const getStatusClass = (status) => {
    switch (status) {
      case 'Pending Verification':
        return 'cv-status-pending';

      case 'Verified':
      case 'Approved – Awaiting Assignment':
        return 'cv-status-verified';

      case 'Pending HOD Verification':
        return 'cv-status-pending';

      case 'Rejected':
        return 'cv-status-rejected';

      case 'Information Requested':
        return 'cv-status-information';

      default:
        return '';
    }
  };

  // =====================================
  // PRIORITY CLASS
  // =====================================

  const getPriorityClass = (priority) => {
    switch (priority) {
      case 'High':
        return 'cv-priority-high';

      case 'Medium':
        return 'cv-priority-medium';

      case 'Low':
        return 'cv-priority-low';

      default:
        return '';
    }
  };

  // =====================================
  // JSX
  // =====================================

  return (
    <div className="cv-page">

      {/* PAGE HEADER */}

      <div className="cv-page-header">

        <div>
          <h1>Complaint Verification</h1>

          <p>
            Review and verify complaints submitted by students
            before forwarding them for resolution.
          </p>
        </div>

      </div>

      {/* SUMMARY CARDS */}

      <section className="cv-summary-grid">

        <div className="cv-summary-card">

          <div className="cv-summary-icon purple">
            <ClipboardCheck size={21} />
          </div>

          <p>Total Pending</p>

          <h2>{pendingCount}</h2>

          <span>Awaiting admin verification</span>

        </div>

        <div className="cv-summary-card">

          <div className="cv-summary-icon red">
            <AlertCircle size={21} />
          </div>

          <p>High Priority</p>

          <h2>{highPriorityCount}</h2>

          <span>Require immediate attention</span>

        </div>

        <div className="cv-summary-card">

          <div className="cv-summary-icon green">
            <CheckCircle2 size={21} />
          </div>

          <p>Verified</p>

          <h2>{verifiedCount}</h2>

          <span>Forwarded or approved complaints</span>

        </div>

        <div className="cv-summary-card">

          <div className="cv-summary-icon orange">
            <XCircle size={21} />
          </div>

          <p>Rejected</p>

          <h2>{rejectedCount}</h2>

          <span>Rejected complaints</span>

        </div>

      </section>

      {/* COMPLAINT LIST */}

      <section className="cv-list-section">

        <div className="cv-list-header">

          <div>
            <h2>Submitted Complaints</h2>

            <p>
              Review the details and take appropriate action.
            </p>
          </div>

          <span className="cv-total-badge">
            {filteredComplaints.length} Complaints
          </span>

        </div>

        {/* FILTERS */}

        <div className="cv-filters">

          <div className="cv-search">

            <Search size={18} />

            <input
              type="text"
              placeholder="Search ID, title, student..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />

          </div>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
          >
            <option value="All">All Priorities</option>
            <option value="High">High Priority</option>
            <option value="Medium">Medium Priority</option>
            <option value="Low">Low Priority</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Statuses</option>
            <option value="Pending Verification">Pending Verification</option>
            <option value="Pending HOD Verification">Pending HOD Verification</option>
            <option value="Approved – Awaiting Assignment">Approved – Awaiting Assignment</option>
            <option value="Rejected">Rejected</option>
            <option value="Information Requested">Information Requested</option>
          </select>

        </div>

        {/* TABLE */}

        <div className="cv-table-wrapper">

          <table className="cv-table">

            <thead>
              <tr>
                <th>Complaint ID</th>
                <th>Complaint Details</th>
                <th>Student</th>
                <th>Department</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>

              {filteredComplaints.length > 0 ? (

                filteredComplaints.map((complaint) => (

                  <tr key={complaint.id}>

                    <td className="cv-complaint-id">
                      {complaint.id}
                    </td>

                    <td>
                      <strong className="cv-complaint-title">
                        {complaint.title}
                      </strong>

                      <span className="cv-complaint-date">
                        {complaint.date}
                      </span>
                    </td>

                    <td>{complaint.student}</td>

                    <td>
                      <span className="cv-department">
                        {complaint.department}
                      </span>
                    </td>

                    <td>
                      <span className={getPriorityClass(complaint.priority)}>
                        {complaint.priority}
                      </span>
                    </td>

                    <td>
                      <span className={getStatusClass(complaint.status)}>
                        {complaint.status}
                      </span>
                    </td>

                    <td>
                      <button
                        type="button"
                        className="cv-view-btn"
                        onClick={() => openComplaint(complaint)}
                      >
                        <Eye size={15} />
                        View
                      </button>
                    </td>

                  </tr>

                ))

              ) : (

                <tr>
                  <td colSpan="7" className="cv-empty">
                    No complaints found.
                  </td>
                </tr>

              )}

            </tbody>

          </table>

        </div>

      </section>

      {/* =====================================
          DEADLINE EXTENSION REQUESTS SECTION
      ===================================== */}
      <section className="cv-list-section" style={{ marginTop: '24px' }}>
        <div className="cv-list-header">
          <div>
            <h2>Deadline Extension Requests</h2>
            <p>Review commitment deadline extensions requested by staff members across departments.</p>
          </div>
          <span className="cv-total-badge">
            {extensionRequests.length} Pending
          </span>
        </div>

        {loadingExtensions ? (
          <p style={{ padding: '20px', color: '#64748b' }}>Loading extension requests...</p>
        ) : extensionError ? (
          <p style={{ padding: '20px', color: '#ef4444' }}>{extensionError}</p>
        ) : extensionRequests.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: '#64748b' }}>
            <CheckCircle2 size={36} style={{ margin: '0 auto 8px', color: '#16a34a' }} />
            <p>No pending deadline extension requests.</p>
          </div>
        ) : (
          <div className="cv-table-wrapper">
            <table className="cv-table">
              <thead>
                <tr>
                  <th>Complaint</th>
                  <th>Staff Member</th>
                  <th>Department</th>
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
                      <strong className="cv-complaint-title">
                        {ext.complaint_code || `CMP-${ext.complaint_id}`}
                      </strong>
                      <span className="cv-complaint-date">{ext.complaint_title}</span>
                    </td>
                    <td>{ext.requested_by_name || ext.responsible_user_name || 'Staff Member'}</td>
                    <td>
                      <span className="cv-department">
                        {ext.responsible_department_name || 'Department'}
                      </span>
                    </td>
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
                        className="cv-view-btn"
                        onClick={() => {
                          setSelectedExtension(ext);
                          setExtensionReviewRemarks('');
                        }}
                      >
                        <Eye size={15} />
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
        <div className="cv-modal-overlay" onClick={() => setSelectedExtension(null)}>
          <div className="cv-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cv-modal-header">
              <div>
                <h2>Deadline Extension Review</h2>
                <p>{selectedExtension.complaint_code || `CMP-${selectedExtension.complaint_id}`}</p>
              </div>
              <button
                type="button"
                className="cv-modal-close"
                onClick={() => setSelectedExtension(null)}
              >
                <X size={20} />
              </button>
            </div>

            <div className="cv-modal-body">
              <div className="cv-modal-section">
                <h3>Complaint Information</h3>
                <p><strong>Title:</strong> {selectedExtension.complaint_title}</p>
                <p style={{ marginTop: '6px' }}><strong>Reason for Extension:</strong> {selectedExtension.reason}</p>
              </div>

              <div className="cv-modal-grid">
                <div>
                  <small>Staff Member</small>
                  <span>{selectedExtension.requested_by_name || selectedExtension.responsible_user_name || 'Staff Member'}</span>
                </div>
                <div>
                  <small>Department</small>
                  <span>{selectedExtension.responsible_department_name || 'Department'}</span>
                </div>
                <div>
                  <small>Current Deadline</small>
                  <span>{selectedExtension.previous_deadline ? new Date(selectedExtension.previous_deadline).toLocaleString('en-GB') : 'N/A'}</span>
                </div>
                <div>
                  <small>Requested Deadline</small>
                  <span style={{ color: '#2563eb', fontWeight: 600 }}>{new Date(selectedExtension.requested_deadline).toLocaleString('en-GB')}</span>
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

              <div className="cv-modal-actions" style={{ marginTop: '20px', display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="cv-btn-approve"
                  disabled={submittingReview}
                  onClick={() => handleApproveExtension(selectedExtension)}
                >
                  <CheckCircle2 size={16} />
                  {submittingReview ? 'Approving...' : 'Approve Extension'}
                </button>
                <button
                  type="button"
                  className="cv-btn-reject"
                  disabled={submittingReview}
                  onClick={() => handleRejectExtension(selectedExtension)}
                >
                  <XCircle size={16} />
                  {submittingReview ? 'Rejecting...' : 'Reject Extension'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================
          COMPLAINT DETAILS MODAL
      ===================================== */}

      {selectedComplaint && !actionModal && (

        <div className="cv-modal-overlay" onClick={closeModal}>

          <div
            className="cv-modal"
            onClick={(e) => e.stopPropagation()}
          >

            <div className="cv-modal-header">

              <div>
                <span>COMPLAINT DETAILS</span>
                <h2>{selectedComplaint.id}</h2>
              </div>

              <button
                type="button"
                className="cv-close-btn"
                onClick={closeModal}
                aria-label="Close complaint details"
              >
                <X size={21} />
              </button>

            </div>

            <div className="cv-modal-body">

              <h3>{selectedComplaint.title}</h3>

              <div className="cv-detail-badges">

                <span className={getPriorityClass(selectedComplaint.priority)}>
                  {selectedComplaint.priority} Priority
                </span>

                <span className={getStatusClass(selectedComplaint.status)}>
                  {selectedComplaint.status}
                </span>

              </div>

              {/* STUDENT DETAILS */}

              <div className="cv-detail-section">

                <h4>Student Information</h4>

                <div className="cv-detail-grid">

                  <div>
                    <User size={17} />
                    <div>
                      <span>Student Name</span>
                      <strong>{selectedComplaint.student}</strong>
                    </div>
                  </div>

                  <div>
                    <FileText size={17} />
                    <div>
                      <span>USN</span>
                      <strong>{selectedComplaint.usn}</strong>
                    </div>
                  </div>

                  <div>
                    <Building2 size={17} />
                    <div>
                      <span>Department</span>
                      <strong>{selectedComplaint.department}</strong>
                    </div>
                  </div>

                  <div>
                    <CalendarDays size={17} />
                    <div>
                      <span>Submission Date</span>
                      <strong>{selectedComplaint.date}</strong>
                    </div>
                  </div>

                </div>

              </div>

              {/* COMPLAINT INFORMATION */}

              <div className="cv-detail-section">

                <h4>Complaint Information</h4>

                <div className="cv-location">
                  <MapPin size={17} />
                  <span>{selectedComplaint.location}</span>
                </div>

                <p className="cv-description">
                  {selectedComplaint.description}
                </p>

                <div className="cv-attachment">
                  <FileText size={19} />

                  <div>
                    <span>Attached Evidence</span>
                    <strong>{selectedComplaint.attachment}</strong>
                  </div>
                </div>

              </div>

            </div>

            {/* ACTION BUTTONS */}

            {selectedComplaint.status === 'Pending Verification' && (
              <div className="cv-modal-actions">
                <button
                  type="button"
                  className="cv-reject-btn"
                  onClick={() => openActionModal('Reject')}
                >
                  <XCircle size={17} />
                  Reject
                </button>

                <button
                  type="button"
                  className="cv-request-btn"
                  onClick={() => openActionModal('Request Information')}
                >
                  <MessageSquare size={17} />
                  Request Information
                </button>

                {String(selectedComplaint.submitterRole || '').toLowerCase() === 'hod' ? (
                  <button
                    type="button"
                    className="cv-approve-btn"
                    onClick={() => openActionModal('Approve Without HOD')}
                  >
                    <CheckCircle2 size={17} />
                    Approve Complaint
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="cv-request-btn"
                      onClick={() => openActionModal('Approve Without HOD')}
                    >
                      <UserCheck size={17} />
                      Approve Without HOD
                    </button>

                    <button
                      type="button"
                      className="cv-approve-btn"
                      onClick={() => openActionModal('Forward to HOD')}
                    >
                      <Send size={17} />
                      Approve & Forward to HOD
                    </button>
                  </>
                )}
              </div>
            )}

          </div>

        </div>

      )}

      {/* =====================================
          ACTION CONFIRMATION MODAL
      ===================================== */}

      {selectedComplaint && actionModal && (

        <div className="cv-modal-overlay">

          <div className="cv-action-modal">

            <div className="cv-action-modal-header">

              <h2>
                {actionModal === 'Forward to HOD'
                  ? 'Approve & Forward to HOD'
                  : actionModal === 'Approve Without HOD'
                    ? (String(selectedComplaint.submitterRole || '').toLowerCase() === 'hod' ? 'Approve HOD Complaint' : 'Approve Without HOD Verification')
                    : actionModal === 'Reject'
                      ? 'Reject Complaint'
                      : 'Request More Information'}
              </h2>

              <button
                type="button"
                className="cv-close-btn"
                onClick={() => setActionModal('')}
                aria-label="Close action dialog"
              >
                <X size={20} />
              </button>

            </div>

            <p>
              Complaint ID: <strong>{selectedComplaint.id}</strong>
            </p>

            {(actionModal === 'Reject' || actionModal === 'Request Information') && (

              <div className="cv-remarks-field">

                <label>
                  {actionModal === 'Reject'
                    ? 'Reason for rejection *'
                    : 'Information required *'}
                </label>

                <textarea
                  rows="4"
                  placeholder={
                    actionModal === 'Reject'
                      ? 'Explain why this complaint is being rejected...'
                      : 'Specify what additional information is required...'
                  }
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                />

              </div>

            )}

            {(actionModal === 'Forward to HOD' ||
              actionModal === 'Approve Without HOD') && (
              <p className="cv-approve-message">
                {actionModal === 'Forward to HOD'
                  ? `This complaint will be sent to the ${selectedComplaint.department} HOD for verification. It will appear in that HOD's Pending Verification section.`
                  : String(selectedComplaint.submitterRole || '').toLowerCase() === 'hod'
                    ? 'As this complaint was submitted by an HOD, it will not be sent for HOD verification. Once approved, it will be available for Admin assignment.'
                    : 'This complaint will bypass HOD verification and become available for Admin to assign to a faculty member.'}
              </p>
            )}

            <div className="cv-action-buttons">

              <button
                type="button"
                className="cv-cancel-btn"
                onClick={() => setActionModal('')}
              >
                Cancel
              </button>

              <button
                type="button"
                className={
                  actionModal === 'Forward to HOD'
                    ? 'cv-approve-btn'
                    : actionModal === 'Approve Without HOD'
                      ? 'cv-request-btn'
                      : actionModal === 'Reject'
                        ? 'cv-reject-btn'
                        : 'cv-request-btn'
                }
                onClick={handleVerification}
              >
                {actionModal === 'Forward to HOD'
                  ? 'Confirm & Forward'
                  : actionModal === 'Approve Without HOD'
                    ? (String(selectedComplaint.submitterRole || '').toLowerCase() === 'hod' ? 'Confirm Approval' : 'Confirm Approval')
                    : actionModal === 'Request Information'
                      ? 'Confirm Request'
                      : 'Confirm Rejection'}
              </button>

            </div>

          </div>

        </div>

      )}

    </div>
  );
}

export default ComplaintVerification;