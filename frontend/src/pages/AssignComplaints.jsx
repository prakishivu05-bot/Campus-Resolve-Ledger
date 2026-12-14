import { useState, useEffect } from 'react';
import { useComplaints } from '../context/useComplaints';
import api from '../utils/api';
import { assignLifecycleComplaint, hodRoutingDecision, formatLifecycleError } from '../utils/lifecycle-api';
import { summarizeComplaint } from '../utils/ai-api';

import {
  UserCheck,
  ClipboardList,
  Clock,
  CheckCircle2,
  Search,
  Eye,
  X,
  User,
  Building2,
  CalendarDays,
  MapPin,
  FileText,
  Users,
  UserPlus,
  MessageSquare,
  Check,
} from 'lucide-react';

import '../AssignComplaints.css';

function AssignComplaints() {
  // =====================================
  // REAL STAFF DIRECTORY DATA
  // =====================================

  const [facultyMembers, setFacultyMembers] = useState([]);
  const [loadingFaculty, setLoadingFaculty] = useState(false);
  const [facultyError, setFacultyError] = useState(null);

  useEffect(() => {
    let isMounted = true;
    async function loadDirectory() {
      setLoadingFaculty(true);
      setFacultyError(null);
      try {
        const response = await api.get('/staff');
        const staffList = response?.data?.staff || response?.staff || [];
        if (isMounted) {
          setFacultyMembers(
            staffList.map((s) => ({
              id: s.id,
              name: s.full_name,
              department: s.department_name,
              department_id: s.department_id,
              email: s.email,
              designation: s.designation || 'Faculty / Staff',
              activeAssignments: Number(s.active_assignments_count || 0),
              pendingWorkload: Number(s.pending_workload_count || 0),
            }))
          );
        }
      } catch (err) {
        if (isMounted) {
          setFacultyError(err.message || 'Failed to load faculty directory.');
        }
      } finally {
        if (isMounted) {
          setLoadingFaculty(false);
        }
      }
    }

    loadDirectory();
    return () => {
      isMounted = false;
    };
  }, []);

  // Complaints are shared with the other portals through ComplaintContext.
  const complaintContext = useComplaints();
  const complaints = Array.isArray(complaintContext?.complaints)
    ? complaintContext.complaints
    : [];
  const updateComplaint = complaintContext?.updateComplaint;
  const fetchComplaints = complaintContext?.fetchComplaints;
  const assignComplaint = complaintContext?.assignComplaint;
  const [submittingAssign, setSubmittingAssign] = useState(false);

  // =====================================
  // STATES
  // =====================================

  const [searchQuery, setSearchQuery] = useState('');
  const [facultySearch, setFacultySearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [selectedComplaint, setSelectedComplaint] = useState(null);
  const [assignAiSummary, setAssignAiSummary] = useState(null);
  const [assignAiSummaryLoading, setAssignAiSummaryLoading] = useState(false);

  const [selectedFaculty, setSelectedFaculty] = useState('');
  const [assignmentRemarks, setAssignmentRemarks] = useState('');
  const [commitmentDeadline, setCommitmentDeadline] = useState('');
  const [escalationReason, setEscalationReason] = useState('');
  const [escalationRemarks, setEscalationRemarks] = useState('');

  const [showAssignModal, setShowAssignModal] = useState(false);

  // =====================================
  // SUMMARY COUNTS
  // =====================================

  const totalComplaints = complaints.length;

  const isAwaitingAssignment = (c) => {
    const raw = String(c?.rawStatus || '').toLowerCase();
    return (
      c?.status === 'Verified' ||
      c?.status === 'Pending Verification' ||
      ['admin_verified', 'hod_verified', 'management_approved', 'management_rejected'].includes(raw)
    );
  };

  const pendingCount = complaints.filter(isAwaitingAssignment).length;

  const assignedCount = complaints.filter(
    (c) => c.status === 'Assigned' || String(c?.rawStatus || '').toLowerCase() === 'assigned'
  ).length;

  const highPriorityCount = complaints.filter(
    (c) =>
      c.priority === 'High' &&
      isAwaitingAssignment(c)
  ).length;

  // =====================================
  // FILTER COMPLAINTS
  // =====================================

  const filteredComplaints = complaints.filter((complaint) => {
    const search = searchQuery.toLowerCase().trim();

    const searchableValues = [
      complaint.id, complaint.title, complaint.subject, complaint.student,
      complaint.studentName, complaint.submitter, complaint.submittedBy,
      complaint.usn, complaint.department, complaint.category, complaint.priority,
      complaint.status, complaint.location, complaint.description,
      complaint.assignedTo, complaint.escalatedTo,
    ];
    const matchesSearch = searchableValues.some((value) =>
      String(value ?? '').toLowerCase().includes(search)
    );

    const matchesDepartment =
      departmentFilter === 'All' ||
      complaint.department === departmentFilter;

    const matchesStatus =
      statusFilter === 'All' ||
      complaint.status === statusFilter;

    return (
      matchesSearch &&
      matchesDepartment &&
      matchesStatus
    );
  });

  // =====================================
  // FACULTY FILTER
  // =====================================

  const filteredDeptFaculty = selectedComplaint
    ? facultyMembers.filter((faculty) => {
        if (faculty.department_id && selectedComplaint.department_id) {
          return Number(faculty.department_id) === Number(selectedComplaint.department_id);
        }
        if (faculty.department && selectedComplaint.department) {
          const facDept = faculty.department.toLowerCase();
          const compDept = selectedComplaint.department.toLowerCase();
          return facDept.includes(compDept) || compDept.includes(facDept);
        }
        return true;
      })
    : facultyMembers;

  const availableFacultyBase =
    filteredDeptFaculty.length > 0 ? filteredDeptFaculty : facultyMembers;
  const availableFaculty = facultySearch.trim()
    ? availableFacultyBase.filter((f) =>
        `${f.name} ${f.email || ''} ${f.department || ''}`
          .toLowerCase()
          .includes(facultySearch.trim().toLowerCase())
      )
    : availableFacultyBase;

  // =====================================
  // OPEN ASSIGNMENT MODAL
  // =====================================

  const openAssignModal = (complaint) => {
    setSelectedComplaint(complaint);
    setAssignAiSummary(null);
    setSelectedFaculty(complaint.facultyId || '');
    setAssignmentRemarks(complaint.remarks || '');
    const rawDl = complaint.rawDeadline || complaint.aiDeadline || complaint.studentDeadline;
    if (rawDl) {
      const parsedDl = new Date(rawDl);
      setCommitmentDeadline(!Number.isNaN(parsedDl.getTime()) ? parsedDl.toISOString().slice(0, 16) : '');
    } else {
      setCommitmentDeadline('');
    }
    setEscalationReason(complaint.escalationReason || '');
    setEscalationRemarks(complaint.escalationRemarks || '');
    setShowAssignModal(true);

    const numericId = complaint?.numericId || (Number.isInteger(Number(complaint?.id)) ? Number(complaint.id) : null);
    if (numericId) {
      if (!complaint.description) {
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
      setAssignAiSummaryLoading(true);
      summarizeComplaint(numericId)
        .then((res) => {
          setAssignAiSummary(res?.analysis || null);
        })
        .catch(() => {
          setAssignAiSummary(null);
        })
        .finally(() => {
          setAssignAiSummaryLoading(false);
        });
    }
  };

  // =====================================
  // CLOSE MODAL
  // =====================================

  const closeModal = () => {
    setShowAssignModal(false);
    setSelectedComplaint(null);
    setSelectedFaculty('');
    setAssignmentRemarks('');
    setCommitmentDeadline('');
    setEscalationReason('');
    setEscalationRemarks('');
  };

  // =====================================
  // ASSIGN COMPLAINT
  // =====================================

  const handleAssign = async () => {
    if (!selectedFaculty) {
      alert('Please select a faculty member.');
      return;
    }

    const faculty = facultyMembers.find(
      (member) => String(member.id) === String(selectedFaculty)
    );

    if (!faculty) {
      alert('Selected faculty member not found in directory.');
      return;
    }

    setSubmittingAssign(true);
    try {
      const targetId = selectedComplaint.numericId || selectedComplaint.id;
      const rawStatus = String(selectedComplaint.rawStatus || '').toLowerCase();
      if (rawStatus === 'assigned') {
        if (
          selectedComplaint.current_assigned_to &&
          Number(selectedComplaint.current_assigned_to) !== Number(faculty.id)
        ) {
          alert(
            `This complaint is already assigned to ${selectedComplaint.assignedTo || 'another faculty member'}.`
          );
          return;
        }
        if (commitmentDeadline) {
          await api.post(`/complaints/${targetId}/commitments`, {
            required_action: assignmentRemarks.trim() || 'Resolve assigned department complaint',
            expected_outcome: 'Complaint resolved and verified with evidence',
            deadline: new Date(commitmentDeadline).toISOString(),
          });
          await fetchComplaints?.();
          alert(`Target deadline recorded for ${faculty.name}.`);
          closeModal();
        } else {
          alert(`Complaint ${selectedComplaint.id || selectedComplaint.complaint_code} is already assigned to ${faculty.name}.`);
          closeModal();
        }
        return;
      }

      if (rawStatus === 'admin_verified' || rawStatus === 'management_rejected') {
        await hodRoutingDecision(targetId, {
          route: 'handle_locally',
          remarks: assignmentRemarks.trim() || 'Verified by HOD for department faculty assignment',
        });
      }
      await assignLifecycleComplaint(targetId, {
        assigned_to: Number(faculty.id),
        remarks: assignmentRemarks.trim() || ''
      });

      if (commitmentDeadline) {
        await api.post(`/complaints/${targetId}/commitments`, {
          required_action: assignmentRemarks.trim() || 'Resolve assigned department complaint',
          expected_outcome: 'Complaint resolved and verified with evidence',
          deadline: new Date(commitmentDeadline).toISOString(),
        });
      }

      await fetchComplaints?.();

      alert(
        `Complaint ${selectedComplaint.id || selectedComplaint.complaint_code} successfully assigned to ${faculty.name}!`
      );

      closeModal();
    } catch (err) {
      alert(`Assignment failed:\n${formatLifecycleError(err)}`);
    } finally {
      setSubmittingAssign(false);
    }
  };

  // Forward a complaint to the shared Management queue.
  const handleEscalateToManagement = async () => {
    if (!escalationReason) {
      alert('Please select a reason for escalation.');
      return;
    }

    setSubmittingAssign(true);
    try {
      const targetId = selectedComplaint.numericId || selectedComplaint.id;
      const supportText = escalationRemarks.trim() || `${escalationReason} — forwarded by HOD for Management support.`;
      await hodRoutingDecision(targetId, {
        route: 'request_management',
        remarks: escalationReason.length >= 5 ? escalationReason : `${escalationReason} request`,
        support_details: supportText.length >= 5 ? supportText : `${supportText} (HOD request)`,
      });
      await fetchComplaints?.();
      closeModal();
      window.alert('Complaint successfully forwarded to Management.');
    } catch (err) {
      window.alert(`Forwarding to Management failed:\n${formatLifecycleError(err)}`);
    } finally {
      setSubmittingAssign(false);
    }
  };

  // =====================================
  // PRIORITY CLASS
  // =====================================

  const getPriorityClass = (priority) => {
    switch (priority) {
      case 'High':
        return 'as-priority-high';

      case 'Medium':
        return 'as-priority-medium';

      case 'Low':
        return 'as-priority-low';

      default:
        return '';
    }
  };

  // =====================================
  // STATUS CLASS
  // =====================================

  const getStatusClass = (status) => {
    switch (status) {
      case 'Verified':
        return 'as-status-verified';

      case 'Assigned':
        return 'as-status-assigned';

      case 'Escalated to Management':
        return 'as-status-assigned';

      default:
        return '';
    }
  };

  // =====================================
  // RESET FILTERS
  // =====================================

  const resetFilters = () => {
    setSearchQuery('');
    setDepartmentFilter('All');
    setStatusFilter('All');
  };

  // =====================================
  // JSX
  // =====================================

  return (
    <div className="as-page">

      {/* PAGE HEADER */}

      <section className="as-page-header">

        <div>
          <h1>Assign Complaints</h1>

          <p>
            Assign verified complaints to the appropriate
            faculty members for resolution.
          </p>
        </div>

      </section>

      {/* SUMMARY CARDS */}

      <section className="as-summary-grid">

        <div className="as-summary-card">

          <div className="as-summary-icon purple">
            <ClipboardList size={21} />
          </div>

          <p>Total Complaints</p>
          <h2>{totalComplaints}</h2>
          <span>Available for assignment</span>

        </div>

        <div className="as-summary-card">

          <div className="as-summary-icon orange">
            <Clock size={21} />
          </div>

          <p>Awaiting Assignment</p>
          <h2>{pendingCount}</h2>
          <span>Verified complaints</span>

        </div>

        <div className="as-summary-card">

          <div className="as-summary-icon green">
            <CheckCircle2 size={21} />
          </div>

          <p>Assigned Complaints</p>
          <h2>{assignedCount}</h2>
          <span>Forwarded to faculty</span>

        </div>

        <div className="as-summary-card">

          <div className="as-summary-icon red">
            <Users size={21} />
          </div>

          <p>High Priority</p>
          <h2>{highPriorityCount}</h2>
          <span>Need immediate assignment</span>

        </div>

      </section>

      {/* COMPLAINT LIST */}

      <section className="as-list-section">

        <div className="as-list-header">

          <div>
            <h2>Complaint Assignment</h2>

            <p>
              Select verified complaints and assign them
              to department faculty.
            </p>
          </div>

          <span className="as-total-badge">
            {filteredComplaints.length} Records
          </span>

        </div>

        {/* FILTERS */}

        <div className="as-filter-section">

          <div className="as-search">

            <Search size={18} />

            <input
              type="text"
              placeholder="Search ID, title, student..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />

          </div>

          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
          >
            <option value="All">All Departments</option>
            <option value="CSE">CSE</option>
            <option value="ISE">ISE</option>
            <option value="ECE">ECE</option>
            <option value="EEE">EEE</option>
            <option value="ME">ME</option>
            <option value="CIVIL">CIVIL</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Statuses</option>
            <option value="Verified">Awaiting Assignment</option>
            <option value="Assigned">Assigned</option>
          </select>

          <button
            type="button"
            className="as-reset-btn"
            onClick={resetFilters}
          >
            Reset
          </button>

        </div>

        {/* TABLE */}

        <div className="as-table-wrapper">

          <table className="as-table">

            <thead>
              <tr>
                <th>Complaint ID</th>
                <th>Complaint Details</th>
                <th>Student</th>
                <th>Department</th>
                <th>Priority</th>
                <th>Assignment Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>

              {filteredComplaints.length > 0 ? (

                filteredComplaints.map((complaint) => (

                  <tr key={complaint.id}>

                    <td className="as-complaint-id">
                      {complaint.id}
                    </td>

                    <td>
                      <strong className="as-title">
                        {complaint.title || complaint.subject || 'Untitled complaint'}
                      </strong>

                      <span className="as-date">
                        {complaint.date}
                      </span>
                    </td>

                    <td>{complaint.student || complaint.studentName || complaint.submitter || complaint.submittedBy || '—'}</td>

                    <td>
                      <span className="as-department">
                        {complaint.department}
                      </span>
                    </td>

                    <td>
                      <span className={getPriorityClass(complaint.priority)}>
                        {complaint.priority}
                      </span>
                    </td>

                    <td>
                      <span className={getStatusClass(isAwaitingAssignment(complaint) ? 'Verified' : complaint.status)}>
                        {String(complaint.rawStatus || '').toLowerCase() === 'management_approved'
                          ? 'Management Approved — Awaiting Assignment'
                          : isAwaitingAssignment(complaint)
                            ? 'Awaiting Assignment'
                            : complaint.status === 'Escalated to Management' ? 'Escalated to Management' : 'Assigned'}
                      </span>
                    </td>

                    <td>

                      <div className="as-row-actions">
                        <button
                          type="button"
                          className={isAwaitingAssignment(complaint) ? 'as-assign-btn' : 'as-view-btn'}
                          onClick={() => openAssignModal(complaint)}
                        >
                          {isAwaitingAssignment(complaint)
                            ? <><UserPlus size={15} /> Assign / View</>
                            : <><Eye size={15} /> View</>}
                        </button>
                        {complaint.status !== 'Escalated to Management' && !complaint.isEscalatedToManagement && (
                          <button
                            type="button"
                            className="as-view-btn"
                            onClick={() => openAssignModal(complaint)}
                          >
                            Forward
                          </button>
                        )}
                      </div>

                    </td>

                  </tr>

                ))

              ) : (

                <tr>
                  <td colSpan="7" className="as-empty">
                    No complaints found.
                  </td>
                </tr>

              )}

            </tbody>

          </table>

        </div>

      </section>

      {/* =====================================
          ASSIGNMENT MODAL
      ===================================== */}

      {showAssignModal && selectedComplaint && (

        <div
          className="as-modal-overlay"
          onClick={closeModal}
        >

          <div
            className="as-modal"
            onClick={(e) => e.stopPropagation()}
          >

            {/* MODAL HEADER */}

            <div className="as-modal-header">

              <div>
                <span>COMPLAINT ASSIGNMENT</span>
                <h2>{selectedComplaint.id}</h2>
              </div>

              <button
                type="button"
                className="as-close-btn"
                onClick={closeModal}
                aria-label="Close assignment modal"
              >
                <X size={21} />
              </button>

            </div>

            <div className="as-modal-body">

              <h3>{selectedComplaint.title}</h3>

              <div className="as-detail-grid">

                <div>
                  <User size={17} />
                  <div>
                    <span>Student</span>
                    <strong>{selectedComplaint.student}</strong>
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

                <div>
                  <MapPin size={17} />
                  <div>
                    <span>Location</span>
                    <strong>{selectedComplaint.location}</strong>
                  </div>
                </div>

              </div>

              <div className="as-description">

                <h4>
                  <FileText size={16} />
                  Complaint Description
                </h4>

                <p>{selectedComplaint.description || 'No description provided.'}</p>

                <div
                  style={{
                    marginTop: '10px',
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
                  {assignAiSummaryLoading ? (
                    <span>Generating AI summary...</span>
                  ) : assignAiSummary ? (
                    <div style={{ display: 'grid', gap: '4px' }}>
                      <div>{assignAiSummary.summary}</div>
                      {assignAiSummary.impact && (
                        <div><strong>Impact:</strong> {assignAiSummary.impact}</div>
                      )}
                      {assignAiSummary.requestedAction && (
                        <div><strong>Requested Action:</strong> {assignAiSummary.requestedAction}</div>
                      )}
                    </div>
                  ) : (
                    <span>{selectedComplaint.description || 'AI summary unavailable; review the full description above.'}</span>
                  )}
                </div>

              </div>

              {/* FACULTY SELECTION */}

              <div className="as-assignment-field">

                <label>
                  <UserCheck size={17} />
                  Assign Faculty Member *
                </label>

                <input
                  type="search"
                  value={facultySearch}
                  onChange={(e) => setFacultySearch(e.target.value)}
                  placeholder="Search faculty by name or email..."
                  style={{ marginBottom: '8px', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', width: '100%' }}
                />

                <select
                  value={selectedFaculty}
                  onChange={(e) => setSelectedFaculty(e.target.value)}
                  disabled={submittingAssign || loadingFaculty}
                >

                  <option value="">
                    {loadingFaculty ? 'Loading faculty directory...' : 'Select faculty member'}
                  </option>

                  {availableFaculty.map((faculty) => (

                    <option
                      key={faculty.id}
                      value={faculty.id}
                    >
                      {faculty.name}{faculty.email ? ` — ${faculty.email}` : ''} ({faculty.department || 'Staff'} · Active: {faculty.activeAssignments || 0}, Pending: {faculty.pendingWorkload || 0})
                    </option>

                  ))}

                </select>

                {availableFaculty.length > 0 && (
                  <div style={{ display: 'grid', gap: '6px', marginTop: '8px' }}>
                    <small style={{ color: '#475569', fontWeight: 600 }}>
                      Quick-select active faculty login:
                    </small>
                    <div style={{ display: 'grid', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                      {availableFaculty.map((faculty) => {
                        const checked = String(selectedFaculty) === String(faculty.id);
                        return (
                          <label
                            key={`chk-${faculty.id}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '7px 10px',
                              borderRadius: '8px',
                              border: checked ? '1px solid #4f46e5' : '1px solid #e2e8f0',
                              background: checked ? '#eef2ff' : '#f8fafc',
                              fontSize: '12.5px',
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => setSelectedFaculty(checked ? '' : String(faculty.id))}
                              disabled={submittingAssign || loadingFaculty}
                            />
                            <span>
                              <strong>{faculty.name}</strong>
                              {faculty.email ? ` (${faculty.email})` : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {facultyError && (
                  <span className="as-no-faculty" style={{ color: '#ef4444' }}>
                    {facultyError}
                  </span>
                )}

                {!loadingFaculty && availableFaculty.length === 0 && (
                  <span className="as-no-faculty">
                    No faculty members are available for this department.
                  </span>
                )}

              </div>

              {/* REMARKS */}

              <div className="as-assignment-field">

                <label>
                  <MessageSquare size={17} />
                  Assignment Remarks
                </label>

                <textarea
                  rows="3"
                  placeholder="Add instructions or remarks for the faculty member..."
                  value={assignmentRemarks}
                  onChange={(e) => setAssignmentRemarks(e.target.value)}
                  disabled={submittingAssign || ['resolved', 'closed', 'rejected'].includes(String(selectedComplaint.rawStatus || '').toLowerCase())}
                />

              </div>

              {/* TARGET DEADLINE */}

              <div className="as-assignment-field">

                <label>
                  <CalendarDays size={17} />
                  Target Deadline (Optional)
                </label>

                <input
                  type="datetime-local"
                  value={commitmentDeadline}
                  onChange={(e) => setCommitmentDeadline(e.target.value)}
                  disabled={submittingAssign || ['resolved', 'closed', 'rejected', 'management_pending'].includes(String(selectedComplaint.rawStatus || '').toLowerCase())}
                />

              </div>

              <div className="as-assignment-field" style={{ marginTop: '6px' }}>
                <button
                  type="button"
                  className="as-confirm-btn"
                  onClick={handleAssign}
                  disabled={
                    submittingAssign ||
                    loadingFaculty ||
                    !selectedFaculty ||
                    ['resolved', 'closed', 'rejected', 'management_pending'].includes(
                      String(selectedComplaint.rawStatus || '').toLowerCase()
                    )
                  }
                >
                  <UserCheck size={16} />
                  {submittingAssign ? 'Assigning & Forwarding...' : 'Assign & Forward to Faculty'}
                </button>
                {String(selectedComplaint.rawStatus || '').toLowerCase() === 'management_pending' && (
                  <small style={{ color: '#b45309', marginTop: '4px', display: 'block' }}>
                    Awaiting Management decision before assigning to Faculty.
                  </small>
                )}
              </div>

              {/* FORWARD TO MANAGEMENT */}
              {['admin_verified', 'hod_verified', 'management_clarification'].includes(
                String(selectedComplaint.rawStatus || '').toLowerCase()
              ) &&
                selectedComplaint.status !== 'Escalated to Management' &&
                !selectedComplaint.isEscalatedToManagement && (
                <div
                  className="as-assignment-field"
                  style={{ borderTop: '1px solid #e2e8f0', paddingTop: '16px', marginTop: '10px' }}
                >
                  <label>
                    <Building2 size={17} />
                    Forward to Management
                  </label>
                  <select
                    value={escalationReason}
                    onChange={(e) => setEscalationReason(e.target.value)}
                  >
                    <option value="">Select escalation reason</option>
                    <option value="Infrastructure or maintenance">Infrastructure or maintenance</option>
                    <option value="Budget or funding approval">Budget or funding approval</option>
                    <option value="Major facility issue">Major facility issue</option>
                    <option value="Policy or administrative decision">Policy or administrative decision</option>
                    <option value="Other">Other</option>
                  </select>
                  <textarea
                    rows="3"
                    placeholder="Add context or remarks for Management (optional)..."
                    value={escalationRemarks}
                    onChange={(e) => setEscalationRemarks(e.target.value)}
                  />
                  <button
                    type="button"
                    className="as-confirm-btn"
                    style={{ background: '#0f172a', borderColor: '#0f172a' }}
                    onClick={handleEscalateToManagement}
                    disabled={submittingAssign || !escalationReason}
                  >
                    <Building2 size={16} />
                    {submittingAssign ? 'Forwarding...' : 'Confirm Forward to Management'}
                  </button>
                </div>
              )}

              {(selectedComplaint.status === 'Escalated to Management' ||
                String(selectedComplaint.rawStatus || '').toLowerCase() === 'management_pending') && (
                <div className="as-assigned-info">
                  <CheckCircle2 size={18} />
                  <div>
                    <strong>Forwarded to Management (Awaiting Management Decision)</strong>
                    {selectedComplaint.escalationReason && (
                      <span>Reason: {selectedComplaint.escalationReason}</span>
                    )}
                    {selectedComplaint.escalationRemarks && <span>{selectedComplaint.escalationRemarks}</span>}
                  </div>
                </div>
              )}

              {/* EXISTING ASSIGNMENT DETAILS */}

              {selectedComplaint.status === 'Assigned' && (

                <div className="as-assigned-info">

                  <CheckCircle2 size={18} />

                  <div>
                    <strong>Complaint Already Assigned</strong>
                    <span>
                      Assigned to: {selectedComplaint.assignedTo}
                    </span>
                  </div>

                </div>

              )}

            </div>

            {/* FOOTER */}

            <div className="as-modal-footer">

              <button
                type="button"
                className="as-cancel-btn"
                onClick={closeModal}
              >
                Close
              </button>

            </div>

          </div>

        </div>

      )}

    </div>
  );
}

export default AssignComplaints;