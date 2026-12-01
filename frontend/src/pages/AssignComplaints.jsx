import { useState, useEffect } from 'react';
import { useComplaints } from '../context/useComplaints';
import api from '../utils/api';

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
              designation: 'Faculty / Staff',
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
  const assignComplaint = complaintContext?.assignComplaint;
  const [submittingAssign, setSubmittingAssign] = useState(false);

  // =====================================
  // STATES
  // =====================================

  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [selectedComplaint, setSelectedComplaint] = useState(null);

  const [selectedFaculty, setSelectedFaculty] = useState('');
  const [assignmentRemarks, setAssignmentRemarks] = useState('');
  const [escalationReason, setEscalationReason] = useState('');
  const [escalationRemarks, setEscalationRemarks] = useState('');

  const [showAssignModal, setShowAssignModal] = useState(false);

  // =====================================
  // SUMMARY COUNTS
  // =====================================

  const totalComplaints = complaints.length;

  const pendingCount = complaints.filter(
    (c) => c.status === 'Verified'
  ).length;

  const assignedCount = complaints.filter(
    (c) => c.status === 'Assigned'
  ).length;

  const highPriorityCount = complaints.filter(
    (c) =>
      c.priority === 'High' &&
      c.status === 'Verified'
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

  const availableFaculty = selectedComplaint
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

  // =====================================
  // OPEN ASSIGNMENT MODAL
  // =====================================

  const openAssignModal = (complaint) => {
    setSelectedComplaint(complaint);
    setSelectedFaculty(complaint.facultyId || '');
    setAssignmentRemarks(complaint.remarks || '');
    setEscalationReason(complaint.escalationReason || '');
    setEscalationRemarks(complaint.escalationRemarks || '');
    setShowAssignModal(true);
  };

  // =====================================
  // CLOSE MODAL
  // =====================================

  const closeModal = () => {
    setShowAssignModal(false);
    setSelectedComplaint(null);
    setSelectedFaculty('');
    setAssignmentRemarks('');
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
      if (typeof assignComplaint === 'function') {
        await assignComplaint(selectedComplaint, {
          assigned_to: Number(faculty.id),
          department_id: selectedComplaint.department_id || faculty.department_id || undefined,
          assignment_notes: assignmentRemarks.trim() || undefined,
        });

        alert(
          `Complaint ${selectedComplaint.id || selectedComplaint.complaint_code} successfully assigned to ${faculty.name}!`
        );
      } else if (typeof updateComplaint === 'function') {
        const timestamp = new Date().toISOString();
        updateComplaint(selectedComplaint.id, {
          assignedTo: faculty.name,
          facultyId: faculty.id,
          assignedToRole: 'Faculty',
          remarks: assignmentRemarks.trim(),
          status: 'Assigned',
          updatedAt: timestamp,
          history: [
            ...(Array.isArray(selectedComplaint.history) ? selectedComplaint.history : []),
            {
              action: 'Complaint Assigned',
              description: `Assigned to ${faculty.name}.`,
              performedBy: 'Administrator',
              role: 'Admin',
              date: timestamp,
            },
          ],
        });
      }

      closeModal();
    } catch (err) {
      alert(`Assignment failed:\n${err.message || 'Unable to complete assignment.'}`);
    } finally {
      setSubmittingAssign(false);
    }
  };

  // Forward a complaint to the shared Management queue.
  const handleEscalateToManagement = () => {
    if (!escalationReason) {
      alert('Please select a reason for escalation.');
      return;
    }
    if (typeof updateComplaint !== 'function') {
      alert('Complaint sharing is unavailable. Please check ComplaintProvider setup.');
      return;
    }

    const timestamp = new Date().toISOString();
    updateComplaint(selectedComplaint.id, {
      status: 'Escalated to Management',
      isEscalated: true,
      isEscalatedToManagement: true,
      escalatedTo: 'Management',
      escalatedToRole: 'Management',
      escalationReason,
      escalationRemarks: escalationRemarks.trim(),
      updatedAt: timestamp,
      history: [
        ...(Array.isArray(selectedComplaint.history) ? selectedComplaint.history : []),
        {
          action: 'Escalated to Management',
          description: `${escalationReason}${escalationRemarks.trim() ? ` — ${escalationRemarks.trim()}` : ''}`,
          performedBy: 'Administrator',
          role: 'Admin',
          date: timestamp,
        },
      ],
    });

    closeModal();
    window.alert('Complaint successfully forwarded to Management.');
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
                      <span className={getStatusClass(complaint.status)}>
                        {complaint.status === 'Verified' || complaint.status === 'Pending Verification'
                          ? 'Awaiting Assignment'
                          : complaint.status === 'Escalated to Management' ? 'Escalated to Management' : 'Assigned'}
                      </span>
                    </td>

                    <td>

                      <div className="as-row-actions">
                        <button
                          type="button"
                          className={complaint.status === 'Verified' || complaint.status === 'Pending Verification' ? 'as-assign-btn' : 'as-view-btn'}
                          onClick={() => openAssignModal(complaint)}
                        >
                          {complaint.status === 'Verified' || complaint.status === 'Pending Verification'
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

                <p>{selectedComplaint.description}</p>

              </div>

              {/* FACULTY SELECTION */}

              <div className="as-assignment-field">

                <label>
                  <UserCheck size={17} />
                  Assign Faculty Member *
                </label>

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
                      {faculty.name} ({faculty.department || 'Staff'})
                    </option>

                  ))}

                </select>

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
                  disabled={selectedComplaint.status !== 'Verified' && selectedComplaint.status !== 'Pending Verification'}
                />

              </div>

              {/* FORWARD TO MANAGEMENT */}
              {selectedComplaint.status !== 'Escalated to Management' && !selectedComplaint.isEscalatedToManagement && (
                <div className="as-assignment-field">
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
                    onClick={handleEscalateToManagement}
                  >
                    <Building2 size={16} />
                    Confirm Forward to Management
                  </button>
                </div>
              )}

              {selectedComplaint.status === 'Escalated to Management' && (
                <div className="as-assigned-info">
                  <CheckCircle2 size={18} />
                  <div>
                    <strong>Forwarded to Management</strong>
                    <span>Reason: {selectedComplaint.escalationReason || 'Not specified'}</span>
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

              {(selectedComplaint.status === 'Verified' || selectedComplaint.status === 'Pending Verification') && (

                <button
                  type="button"
                  className="as-confirm-btn"
                  onClick={handleAssign}
                >
                  <Check size={17} />
                  Confirm Assignment
                </button>

              )}

            </div>

          </div>

        </div>

      )}

    </div>
  );
}

export default AssignComplaints;