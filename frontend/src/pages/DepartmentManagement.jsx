import { useState, useEffect, useCallback } from 'react';

import {
  Building2,
  Plus,
  Search,
  Eye,
  Pencil,
  Power,
  X,
  Check,
  Users,
  ClipboardList,
  Clock,
  CheckCircle2,
  UserRound,
  MapPin,
  CalendarDays,
  Filter,
  GraduationCap,
} from 'lucide-react';

import { api } from '../utils/api';
import '../DepartmentManagement.css';

const normalizeDepartment = (d) => ({
  id: d.id,
  code: `DEPT-${String(d.id).padStart(2, '0')}`,
  name: d.department_name,
  hod: d.department_head_name || 'Unassigned',
  hodId: d.department_head_id ? String(d.department_head_id) : '',
  email: d.department_head_email || 'No HOD assigned',
  phone: d.department_head_phone || 'Not provided',
  location: 'Campus Academic Block',
  established: d.created_at ? String(new Date(d.created_at).getFullYear()) : '2026',
  description: d.description || '',
  students: Number(d.student_count || 0),
  faculty: Number(d.staff_count || 0),
  totalComplaints: Number(d.total_complaints || 0),
  pendingComplaints: Number(d.pending_complaints || 0),
  resolvedComplaints: Number(d.resolved_complaints || 0),
  status: d.is_active ? 'Active' : 'Inactive',
  isActive: Boolean(d.is_active),
});

function DepartmentManagement() {
  const [departments, setDepartments] = useState([]);
  const [hodCandidates, setHodCandidates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const [selectedDepartment, setSelectedDepartment] = useState(null);
  const [modalType, setModalType] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const emptyForm = {
    name: '',
    hodId: '',
    description: '',
  };

  const [formData, setFormData] = useState(emptyForm);

  const loadData = useCallback(async () => {
    setLoading(true);
    setApiError('');
    try {
      const [deptRes, hodRes] = await Promise.all([
        api.get('/departments?include_inactive=true'),
        api.get('/users?role=Department%20Head&is_active=true&limit=100'),
      ]);
      const rawDepts = deptRes?.data?.departments || [];
      const rawHods = hodRes?.data?.users || [];
      setDepartments(rawDepts.map(normalizeDepartment));
      setHodCandidates(rawHods);
    } catch (err) {
      setApiError(err.message || 'Failed to load departments from server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // =====================================
  // SUMMARY COUNTS
  // =====================================
  const totalDepartments = departments.length;
  const activeDepartments = departments.filter((d) => d.status === 'Active').length;
  const totalStudents = departments.reduce((sum, d) => sum + d.students, 0);
  const totalFaculty = departments.reduce((sum, d) => sum + d.faculty, 0);
  const totalComplaints = departments.reduce((sum, d) => sum + d.totalComplaints, 0);
  const totalPending = departments.reduce((sum, d) => sum + d.pendingComplaints, 0);
  const totalResolved = departments.reduce((sum, d) => sum + d.resolvedComplaints, 0);

  // =====================================
  // FILTER DEPARTMENTS
  // =====================================
  const filteredDepartments = departments.filter((department) => {
    const search = searchQuery.toLowerCase().trim();

    const matchesSearch =
      !search ||
      department.code.toLowerCase().includes(search) ||
      department.name.toLowerCase().includes(search) ||
      department.hod.toLowerCase().includes(search) ||
      department.email.toLowerCase().includes(search);

    const matchesStatus =
      statusFilter === 'All' || department.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  // =====================================
  // MODAL HANDLERS
  // =====================================
  const openAddModal = () => {
    setModalError('');
    setFormData(emptyForm);
    setSelectedDepartment(null);
    setModalType('add');
  };

  const openEditModal = (department) => {
    setModalError('');
    setSelectedDepartment(department);
    setFormData({
      name: department.name,
      hodId: department.hodId,
      description: department.description,
    });
    setModalType('edit');
  };

  const openViewModal = (department) => {
    setModalError('');
    setSelectedDepartment(department);
    setModalType('view');
  };

  const closeModal = () => {
    setModalType('');
    setSelectedDepartment(null);
    setModalError('');
    setFormData(emptyForm);
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  // =====================================
  // SAVE DEPARTMENT
  // =====================================
  const handleSaveDepartment = async (e) => {
    e.preventDefault();
    setModalError('');

    if (!formData.name.trim()) {
      setModalError('Department name is required.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        department_name: formData.name.trim(),
        description: formData.description.trim() || null,
        department_head_id: formData.hodId ? Number(formData.hodId) : null,
      };

      if (modalType === 'add') {
        await api.post('/departments', payload);
        alert('Department added successfully!');
      } else if (selectedDepartment) {
        await api.patch(`/departments/${selectedDepartment.id}`, payload);
        alert('Department updated successfully!');
      }

      await loadData();
      closeModal();
    } catch (err) {
      setModalError(err.message || 'Failed to save department.');
    } finally {
      setSaving(false);
    }
  };

  // =====================================
  // TOGGLE DEPARTMENT STATUS
  // =====================================
  const toggleDepartmentStatus = async (department) => {
    try {
      await api.patch(`/departments/${department.id}/status`, {
        is_active: !department.isActive,
      });
      await loadData();
    } catch (err) {
      alert(err.message || 'Failed to update department status.');
    }
  };

  // =====================================
  // RESET FILTERS
  // =====================================
  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('All');
  };

  const getStatusClass = (status) => {
    return status === 'Active'
      ? 'dm-status dm-status-active'
      : 'dm-status dm-status-inactive';
  };

  return (
    <div className="dm-page">
      {/* HEADER */}
      <div className="dm-header">
        <div>
          <h1>Department Management</h1>
          <p>
            Manage academic departments, heads of department and operational status.
          </p>
        </div>

        <button
          type="button"
          className="dm-add-btn"
          onClick={openAddModal}
        >
          <Plus size={17} />
          Add Department
        </button>
      </div>

      {apiError && (
        <div style={{ marginBottom: '16px', padding: '12px 16px', borderRadius: '10px', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '13px' }}>
          {apiError}
        </div>
      )}

      {/* SUMMARY CARDS */}
      <section className="dm-summary-grid">
        <div className="dm-summary-card">
          <div className="dm-summary-icon purple">
            <Building2 size={21} />
          </div>
          <p>Total Departments</p>
          <h2>{totalDepartments}</h2>
          <span>Registered departments</span>
        </div>

        <div className="dm-summary-card">
          <div className="dm-summary-icon green">
            <CheckCircle2 size={21} />
          </div>
          <p>Active Departments</p>
          <h2>{activeDepartments}</h2>
          <span>Currently operational</span>
        </div>

        <div className="dm-summary-card">
          <div className="dm-summary-icon blue">
            <GraduationCap size={21} />
          </div>
          <p>Total Students</p>
          <h2>{totalStudents}</h2>
          <span>Across all departments</span>
        </div>

        <div className="dm-summary-card">
          <div className="dm-summary-icon orange">
            <Users size={21} />
          </div>
          <p>Total Faculty</p>
          <h2>{totalFaculty}</h2>
          <span>Registered faculty members</span>
        </div>
      </section>

      {/* COMPLAINT OVERVIEW */}
      <section className="dm-complaint-overview">
        <div>
          <span>Total Complaints</span>
          <strong>{totalComplaints}</strong>
        </div>

        <div>
          <span>Pending Complaints</span>
          <strong className="dm-pending-number">
            {totalPending}
          </strong>
        </div>

        <div>
          <span>Resolved Complaints</span>
          <strong className="dm-resolved-number">
            {totalResolved}
          </strong>
        </div>
      </section>

      {/* DEPARTMENT LIST */}
      <section className="dm-list-section">
        <div className="dm-list-header">
          <div>
            <h2>Registered Departments</h2>
            <p>
              View and manage all departments in Campus Resolve Ledger.
            </p>
          </div>

          <span className="dm-record-count">
            {filteredDepartments.length} Records
          </span>
        </div>

        {/* SEARCH AND FILTER */}
        <div className="dm-filter-section">
          <div className="dm-search">
            <Search size={18} />
            <input
              type="text"
              placeholder="Search department, code or HOD..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </select>

          <button
            type="button"
            className="dm-reset-btn"
            onClick={resetFilters}
          >
            <Filter size={14} />
            Reset
          </button>
        </div>

        {/* TABLE */}
        <div className="dm-table-wrapper">
          <table className="dm-table">
            <thead>
              <tr>
                <th>Department</th>
                <th>HOD</th>
                <th>Students</th>
                <th>Faculty</th>
                <th>Complaints</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="dm-empty">
                    Loading departments from server...
                  </td>
                </tr>
              ) : filteredDepartments.length > 0 ? (
                filteredDepartments.map((department) => (
                  <tr key={department.id}>
                    <td>
                      <div className="dm-department-details">
                        <div className="dm-department-icon">
                          <Building2 size={17} />
                        </div>
                        <div>
                          <strong>{department.code}</strong>
                          <span>{department.name}</span>
                        </div>
                      </div>
                    </td>

                    <td>
                      <strong className="dm-hod-name">
                        {department.hod}
                      </strong>
                      <span className="dm-hod-email">
                        {department.email}
                      </span>
                    </td>

                    <td>{department.students}</td>
                    <td>{department.faculty}</td>

                    <td>
                      <span className="dm-complaint-count">
                        {department.totalComplaints}
                      </span>
                    </td>

                    <td>
                      <span className={getStatusClass(department.status)}>
                        {department.status}
                      </span>
                    </td>

                    <td>
                      <div className="dm-action-buttons">
                        <button
                          type="button"
                          className="dm-view-btn"
                          title="View department"
                          onClick={() => openViewModal(department)}
                        >
                          <Eye size={15} />
                        </button>

                        <button
                          type="button"
                          className="dm-edit-btn"
                          title="Edit department"
                          onClick={() => openEditModal(department)}
                        >
                          <Pencil size={15} />
                        </button>

                        <button
                          type="button"
                          className={
                            department.status === 'Active'
                              ? 'dm-deactivate-btn'
                              : 'dm-activate-btn'
                          }
                          title={
                            department.status === 'Active'
                              ? 'Deactivate department'
                              : 'Activate department'
                          }
                          onClick={() => toggleDepartmentStatus(department)}
                        >
                          <Power size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="7" className="dm-empty">
                    No departments found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ADD / EDIT / VIEW MODAL */}
      {modalType && (
        <div
          className="dm-modal-overlay"
          onClick={closeModal}
        >
          <div
            className="dm-modal"
            onClick={(e) => e.stopPropagation()}
          >
            {/* MODAL HEADER */}
            <div className="dm-modal-header">
              <div>
                <span>DEPARTMENT MANAGEMENT</span>
                <h2>
                  {modalType === 'add'
                    ? 'Add New Department'
                    : modalType === 'edit'
                      ? 'Edit Department'
                      : 'Department Details'}
                </h2>
              </div>

              <button
                type="button"
                className="dm-close-btn"
                onClick={closeModal}
                aria-label="Close modal"
              >
                <X size={21} />
              </button>
            </div>

            {/* VIEW DEPARTMENT */}
            {modalType === 'view' && selectedDepartment && (
              <div className="dm-modal-body">
                <div className="dm-department-profile">
                  <div className="dm-profile-icon">
                    <Building2 size={30} />
                  </div>
                  <h3>{selectedDepartment.name}</h3>
                  <span>{selectedDepartment.code}</span>
                  <span className={getStatusClass(selectedDepartment.status)}>
                    {selectedDepartment.status}
                  </span>
                </div>

                <div className="dm-detail-grid">
                  <div>
                    <UserRound size={17} />
                    <div>
                      <span>Head of Department</span>
                      <strong>{selectedDepartment.hod}</strong>
                    </div>
                  </div>

                  <div>
                    <Users size={17} />
                    <div>
                      <span>Students</span>
                      <strong>{selectedDepartment.students}</strong>
                    </div>
                  </div>

                  <div>
                    <Users size={17} />
                    <div>
                      <span>Faculty Members</span>
                      <strong>{selectedDepartment.faculty}</strong>
                    </div>
                  </div>

                  <div>
                    <MapPin size={17} />
                    <div>
                      <span>Location</span>
                      <strong>{selectedDepartment.location}</strong>
                    </div>
                  </div>

                  <div>
                    <CalendarDays size={17} />
                    <div>
                      <span>Established</span>
                      <strong>{selectedDepartment.established}</strong>
                    </div>
                  </div>

                  <div>
                    <Users size={17} />
                    <div>
                      <span>HOD Contact</span>
                      <strong>{selectedDepartment.phone}</strong>
                    </div>
                  </div>
                </div>

                <div className="dm-description">
                  <h4>Department Description</h4>
                  <p>{selectedDepartment.description || 'No description provided.'}</p>
                </div>

                <div className="dm-stat-grid">
                  <div>
                    <ClipboardList size={19} />
                    <span>Total Complaints</span>
                    <strong>{selectedDepartment.totalComplaints}</strong>
                  </div>

                  <div>
                    <Clock size={19} />
                    <span>Pending</span>
                    <strong>{selectedDepartment.pendingComplaints}</strong>
                  </div>

                  <div>
                    <CheckCircle2 size={19} />
                    <span>Resolved</span>
                    <strong>{selectedDepartment.resolvedComplaints}</strong>
                  </div>
                </div>
              </div>
            )}

            {/* ADD / EDIT FORM */}
            {(modalType === 'add' || modalType === 'edit') && (
              <form
                className="dm-modal-body"
                onSubmit={handleSaveDepartment}
              >
                {modalError && (
                  <div style={{ marginBottom: '14px', padding: '10px 14px', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '13px' }}>
                    {modalError}
                  </div>
                )}

                <div className="dm-form-grid">
                  <div className="dm-form-group dm-full-width">
                    <label>Department Name *</label>
                    <input
                      type="text"
                      name="name"
                      placeholder="Enter department name"
                      value={formData.name}
                      onChange={handleInputChange}
                      required
                    />
                  </div>

                  <div className="dm-form-group dm-full-width">
                    <label>Head of Department (HOD)</label>
                    <select
                      name="hodId"
                      value={formData.hodId}
                      onChange={handleInputChange}
                    >
                      <option value="">Unassigned</option>
                      {hodCandidates.map((hod) => (
                        <option key={hod.id} value={String(hod.id)}>
                          {hod.full_name} ({hod.email})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="dm-form-group dm-full-width">
                    <label>Department Description</label>
                    <textarea
                      name="description"
                      placeholder="Enter department description..."
                      value={formData.description}
                      onChange={handleInputChange}
                      rows="3"
                    />
                  </div>
                </div>

                <div className="dm-form-note">
                  <Building2 size={16} />
                  <span>
                    {modalType === 'add'
                      ? 'The new department will be created with Active status.'
                      : 'Changes will be audited and applied to this department.'}
                  </span>
                </div>

                <div className="dm-modal-footer">
                  <button
                    type="button"
                    className="dm-cancel-btn"
                    onClick={closeModal}
                    disabled={saving}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="dm-save-btn"
                    disabled={saving}
                  >
                    <Check size={16} />
                    {saving
                      ? 'Saving...'
                      : modalType === 'add'
                        ? 'Add Department'
                        : 'Save Changes'}
                  </button>
                </div>
              </form>
            )}

            {/* VIEW MODAL FOOTER */}
            {modalType === 'view' && selectedDepartment && (
              <div className="dm-modal-footer">
                <button
                  type="button"
                  className="dm-cancel-btn"
                  onClick={closeModal}
                >
                  Close
                </button>

                <button
                  type="button"
                  className="dm-save-btn"
                  onClick={() => openEditModal(selectedDepartment)}
                >
                  <Pencil size={15} />
                  Edit Department
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default DepartmentManagement;
