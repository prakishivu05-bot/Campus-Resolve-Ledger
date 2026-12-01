import { useState, useEffect, useCallback, useRef } from 'react';

import {
  Users,
  GraduationCap,
  UserRound,
  ShieldCheck,
  BriefcaseBusiness,
  Search,
  Eye,
  Pencil,
  UserPlus,
  X,
  Check,
  Building2,
  Mail,
  Phone,
  CalendarDays,
  Filter,
  Power,
} from 'lucide-react';

import { api } from '../utils/api';
import '../UserManagement.css';

const mapBackendRoleToDisplay = (role) => {
  switch (role) {
    case 'Staff':
      return 'Faculty';
    case 'Department Head':
      return 'HOD';
    case 'Administrator':
      return 'Admin';
    default:
      return role || 'Student';
  }
};

const mapDisplayRoleToBackend = (displayRole) => {
  switch (displayRole) {
    case 'Faculty':
      return 'Staff';
    case 'HOD':
      return 'Department Head';
    case 'Admin':
      return 'Administrator';
    default:
      return displayRole;
  }
};

const normalizeApiUser = (u) => ({
  id: u.student_identifier || String(u.id),
  numericId: u.id,
  name: u.full_name || 'Unknown User',
  email: u.email || '',
  phone: u.phone || 'Not provided',
  rawPhone: u.phone || '',
  role: mapBackendRoleToDisplay(u.role),
  backendRole: u.role,
  department:
    u.department_name ||
    (u.role === 'Staff' && !u.department_id ? 'Unassigned Department' : u.role === 'Administrator' ? 'Administration' : 'Unassigned'),
  departmentId: u.department_id ?? '',
  designation:
    u.role === 'Department Head'
      ? 'Head of Department'
      : u.role === 'Staff'
        ? 'Faculty Member'
        : u.role === 'Administrator'
          ? 'System Administrator'
          : 'Student',
  joined: u.created_at
    ? new Date(u.created_at).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : 'N/A',
  status: u.is_active ? 'Active' : 'Inactive',
  isActive: Boolean(u.is_active),
});

function UserManagement() {
  const [users, setUsers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const latestRequestRef = useRef(0);

  const [selectedUser, setSelectedUser] = useState(null);
  const [modalType, setModalType] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const emptyForm = {
    name: '',
    email: '',
    phone: '',
    role: 'Student',
    departmentId: '',
    designation: '',
    password: '',
    studentIdentifier: '',
  };

  const [formData, setFormData] = useState(emptyForm);

  const [summaryCounts, setSummaryCounts] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState(false);

  const loadSummaryCounts = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError(false);
    try {
      const res = await api.get('/analytics/admin');
      const uc = res?.data?.user_counts;
      if (uc) {
        setSummaryCounts({
          total: Number(uc.total_users),
          students: Number(uc.students),
          staff: Number(uc.staff),
          hodAndAdmin: Number(uc.hods || 0) + Number(uc.admins || 0),
        });
      } else {
        setSummaryCounts(null);
        setSummaryError(true);
      }
    } catch {
      setSummaryCounts(null);
      setSummaryError(true);
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const loadDepartments = useCallback(async () => {
    try {
      const deptRes = await api.get('/departments?include_inactive=true');
      setDepartments(deptRes?.data?.departments || []);
    } catch {
      // Department list errors are surfaced if user loading also fails
    }
  }, []);

  const loadUsers = useCallback(async () => {
    const requestId = ++latestRequestRef.current;
    setLoading(true);
    setApiError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '20');
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      if (roleFilter !== 'All') params.set('role', mapDisplayRoleToBackend(roleFilter));
      if (departmentFilter !== 'All') params.set('department_id', departmentFilter);
      if (statusFilter === 'Active') params.set('is_active', 'true');
      if (statusFilter === 'Inactive') params.set('is_active', 'false');

      const usersRes = await api.get(`/users?${params.toString()}`);
      if (requestId !== latestRequestRef.current) return;

      const rawUsers = usersRes?.data?.users || [];
      const pag = usersRes?.data?.pagination || {};
      setUsers(rawUsers.map(normalizeApiUser));
      setPagination({
        total: Number(pag.total ?? rawUsers.length),
        page: Number(pag.page ?? page),
        limit: Number(pag.limit ?? 20),
        totalPages: Number(pag.totalPages ?? 1),
        hasNextPage: Boolean(pag.hasNextPage),
        hasPrevPage: Boolean(pag.hasPrevPage),
      });
    } catch (err) {
      if (requestId !== latestRequestRef.current) return;
      setUsers([]);
      setApiError(err.message || 'Failed to load users from server.');
    } finally {
      if (requestId === latestRequestRef.current) {
        setLoading(false);
      }
    }
  }, [page, searchQuery, roleFilter, departmentFilter, statusFilter]);

  const loadData = useCallback(async () => {
    await Promise.all([loadUsers(), loadDepartments(), loadSummaryCounts()]);
  }, [loadUsers, loadDepartments, loadSummaryCounts]);

  useEffect(() => {
    loadDepartments();
    loadSummaryCounts();
  }, [loadDepartments, loadSummaryCounts]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  // =====================================
  // SUMMARY COUNTS (Global institution-wide counts, independent of search/filter/page)
  // =====================================
  const formatSummaryCount = (val) => (summaryLoading || summaryError || summaryCounts === null ? '—' : val);
  const totalUsers = formatSummaryCount(summaryCounts?.total);
  const studentCount = formatSummaryCount(summaryCounts?.students);
  const facultyCount = formatSummaryCount(summaryCounts?.staff);
  const otherCount = formatSummaryCount(summaryCounts?.hodAndAdmin);

  const filteredUsers = users;

  // =====================================
  // MODAL HANDLERS
  // =====================================
  const openAddModal = () => {
    setModalError('');
    setFormData({
      ...emptyForm,
      departmentId: departments[0]?.id ? String(departments[0].id) : '',
    });
    setSelectedUser(null);
    setModalType('add');
  };

  const openEditModal = async (user) => {
    setModalError('');
    setSelectedUser(user);
    setFormData({
      name: user.name,
      email: user.email,
      phone: user.rawPhone,
      role: user.role,
      departmentId: user.departmentId ? String(user.departmentId) : '',
      designation: user.designation,
      password: '',
      studentIdentifier: user.id,
    });
    setModalType('edit');

    try {
      const detailRes = await api.get(`/users/${user.numericId}`);
      if (detailRes?.data?.user) {
        const fresh = normalizeApiUser(detailRes.data.user);
        fresh.active_responsibilities = detailRes.data.user.active_responsibilities || null;
        setSelectedUser(fresh);
      }
    } catch {
      // Keep list data if detail fetch fails
    }
  };

  const openViewModal = async (user) => {
    setModalError('');
    setSelectedUser(user);
    setModalType('view');
    try {
      const detailRes = await api.get(`/users/${user.numericId}`);
      if (detailRes?.data?.user) {
        const fresh = normalizeApiUser(detailRes.data.user);
        fresh.active_responsibilities = detailRes.data.user.active_responsibilities || null;
        setSelectedUser(fresh);
      }
    } catch {
      // Keep list data if detail fetch fails
    }
  };

  const closeModal = () => {
    setModalType('');
    setSelectedUser(null);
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
  // SAVE USER
  // =====================================
  const handleSaveUser = async (e) => {
    e.preventDefault();
    setModalError('');

    if (!formData.name.trim()) {
      setModalError('Full name is required.');
      return;
    }

    setSaving(true);
    try {
      if (modalType === 'add') {
        if (mapDisplayRoleToBackend(formData.role) !== 'Student') {
          setModalError('Public registration only provisions Student accounts. Staff/HOD/Admin accounts are provisioned directly.');
          setSaving(false);
          return;
        }
        await api.post('/auth/register', {
          full_name: formData.name.trim(),
          email: formData.email.trim(),
          password: formData.password || 'Student@1234',
          student_identifier: formData.studentIdentifier.trim() || `STU${Date.now().toString().slice(-6)}`,
          department_id: Number(formData.departmentId),
          phone: formData.phone.trim() || undefined,
        });
        alert('Student account registered successfully!');
      } else if (selectedUser) {
        const nextDeptId = formData.departmentId ? Number(formData.departmentId) : null;
        const prevDeptId = selectedUser.departmentId ? Number(selectedUser.departmentId) : null;

        // If Staff member's department changed, use dedicated Staff Department Assignment endpoint
        if (selectedUser.backendRole === 'Staff' && nextDeptId !== prevDeptId) {
          if (!nextDeptId) {
            setModalError('Please select an active department to assign this Staff member.');
            setSaving(false);
            return;
          }
          await api.patch(`/users/${selectedUser.numericId}/department`, {
            department_id: nextDeptId,
          });
        }

        // Update permitted profile fields if changed
        const profilePayload = {};
        if (formData.name.trim() !== selectedUser.name) {
          profilePayload.full_name = formData.name.trim();
        }
        if ((formData.phone || '').trim() !== (selectedUser.rawPhone || '').trim()) {
          profilePayload.phone = formData.phone.trim() || null;
        }
        if (selectedUser.backendRole !== 'Staff' && selectedUser.backendRole !== 'Administrator' && nextDeptId !== prevDeptId) {
          profilePayload.department_id = nextDeptId;
        }

        if (Object.keys(profilePayload).length > 0) {
          await api.patch(`/users/${selectedUser.numericId}`, profilePayload);
        }

        alert('User details updated successfully!');
      }

      await loadData();
      closeModal();
    } catch (err) {
      setModalError(err.message || 'Failed to save user changes.');
    } finally {
      setSaving(false);
    }
  };

  // =====================================
  // TOGGLE USER STATUS
  // =====================================
  const toggleUserStatus = async (user) => {
    try {
      await api.patch(`/users/${user.numericId}/status`, {
        is_active: !user.isActive,
      });
      await loadData();
    } catch (err) {
      alert(err.message || 'Failed to update user account status.');
    }
  };

  // =====================================
  // RESET FILTERS
  // =====================================
  const resetFilters = () => {
    setSearchQuery('');
    setRoleFilter('All');
    setDepartmentFilter('All');
    setStatusFilter('All');
    setPage(1);
  };

  const getRoleClass = (role) => {
    switch (role) {
      case 'Student':
        return 'um-role um-role-student';
      case 'Faculty':
        return 'um-role um-role-faculty';
      case 'HOD':
        return 'um-role um-role-hod';
      case 'Admin':
      case 'Management':
        return 'um-role um-role-management';
      default:
        return 'um-role';
    }
  };

  const getStatusClass = (status) => {
    return status === 'Active'
      ? 'um-status um-status-active'
      : 'um-status um-status-inactive';
  };

  return (
    <div className="um-page">
      {/* HEADER */}
      <div className="um-header">
        <div>
          <h1>User Management</h1>
          <p>
            Manage student, faculty, HOD and administrator accounts across the institution.
          </p>
        </div>

        <button
          type="button"
          className="um-add-btn"
          onClick={openAddModal}
        >
          <UserPlus size={17} />
          Add New User
        </button>
      </div>

      {apiError && (
        <div style={{ marginBottom: '16px', padding: '12px 16px', borderRadius: '10px', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <span>{apiError}</span>
          <button
            type="button"
            className="um-reset-btn"
            onClick={loadUsers}
          >
            Retry
          </button>
        </div>
      )}

      {/* SUMMARY CARDS */}
      <section className="um-summary-grid">
        <div className="um-summary-card">
          <div className="um-summary-icon purple">
            <Users size={21} />
          </div>
          <p>Total Users</p>
          <h2>{totalUsers}</h2>
          <span>Registered campus accounts</span>
        </div>

        <div className="um-summary-card">
          <div className="um-summary-icon blue">
            <GraduationCap size={21} />
          </div>
          <p>Students</p>
          <h2>{studentCount}</h2>
          <span>Active student profiles</span>
        </div>

        <div className="um-summary-card">
          <div className="um-summary-icon green">
            <UserRound size={21} />
          </div>
          <p>Faculty</p>
          <h2>{facultyCount}</h2>
          <span>Department staff members</span>
        </div>

        <div className="um-summary-card">
          <div className="um-summary-icon orange">
            <ShieldCheck size={21} />
          </div>
          <p>HOD & Admin</p>
          <h2>{otherCount}</h2>
          <span>Department heads and admins</span>
        </div>
      </section>

      {/* USERS TABLE */}
      <section className="um-list-section">
        <div className="um-list-header">
          <div>
            <h2>Registered Users</h2>
            <p>
              View and manage all accounts in Campus Resolve Ledger.
            </p>
          </div>

          <span className="um-record-count">
            {pagination.total} Records (Page {pagination.page} of {pagination.totalPages})
          </span>
        </div>

        {/* FILTERS */}
        <div className="um-filter-section">
          <div className="um-search">
            <Search size={18} />
            <input
              type="text"
              placeholder="Search name, ID, email or department..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="All">All Roles</option>
            <option value="Student">Student</option>
            <option value="Faculty">Faculty</option>
            <option value="HOD">HOD</option>
            <option value="Admin">Admin</option>
          </select>

          <select
            value={departmentFilter}
            onChange={(e) => {
              setDepartmentFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="All">All Departments</option>
            <option value="unassigned">Unassigned Department</option>
            {departments.map((dept) => (
              <option key={dept.id} value={String(dept.id)}>
                {dept.department_name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="All">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </select>

          <button
            type="button"
            className="um-reset-btn"
            onClick={resetFilters}
          >
            <Filter size={14} />
            Reset
          </button>
        </div>

        {/* TABLE */}
        <div className="um-table-wrapper">
          <table className="um-table">
            <thead>
              <tr>
                <th>User ID</th>
                <th>User Details</th>
                <th>Role</th>
                <th>Department</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="6" className="um-empty">
                    Loading users from server...
                  </td>
                </tr>
              ) : filteredUsers.length > 0 ? (
                filteredUsers.map((user) => (
                  <tr key={user.numericId}>
                    <td className="um-user-id">
                      {user.id}
                    </td>

                    <td>
                      <strong className="um-user-name">
                        {user.name}
                      </strong>
                      <span className="um-user-email">
                        {user.email}
                      </span>
                    </td>

                    <td>
                      <span className={getRoleClass(user.role)}>
                        {user.role}
                      </span>
                    </td>

                    <td>
                      <span className="um-department">
                        {user.department}
                      </span>
                    </td>

                    <td>
                      <span className={getStatusClass(user.status)}>
                        {user.status}
                      </span>
                    </td>

                    <td>
                      <div className="um-action-buttons">
                        <button
                          type="button"
                          className="um-view-btn"
                          title="View user"
                          onClick={() => openViewModal(user)}
                        >
                          <Eye size={15} />
                        </button>

                        <button
                          type="button"
                          className="um-edit-btn"
                          title="Edit user"
                          onClick={() => openEditModal(user)}
                        >
                          <Pencil size={15} />
                        </button>

                        <button
                          type="button"
                          className={`um-toggle-btn ${
                            user.status === 'Active'
                              ? 'um-deactivate-btn'
                              : 'um-activate-btn'
                          }`}
                          title={
                            user.status === 'Active'
                              ? 'Deactivate user'
                              : 'Activate user'
                          }
                          onClick={() => toggleUserStatus(user)}
                        >
                          <Power size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="6" className="um-empty">
                    No users found matching your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* PAGINATION */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '12px' }}>
          <span className="um-record-count">
            Showing {filteredUsers.length} of {pagination.total} users · Page {pagination.page} of {pagination.totalPages}
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="um-reset-btn"
              disabled={!pagination.hasPrevPage || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="um-reset-btn"
              disabled={!pagination.hasNextPage || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {/* ADD / EDIT / VIEW USER MODAL */}
      {modalType && (
        <div
          className="um-modal-overlay"
          onClick={closeModal}
        >
          <div
            className="um-modal"
            onClick={(e) => e.stopPropagation()}
          >
            {/* MODAL HEADER */}
            <div className="um-modal-header">
              <div>
                <span>USER MANAGEMENT</span>
                <h2>
                  {modalType === 'add'
                    ? 'Add New User'
                    : modalType === 'edit'
                      ? 'Edit User'
                      : 'User Details'}
                </h2>
              </div>

              <button
                type="button"
                className="um-close-btn"
                onClick={closeModal}
                aria-label="Close modal"
              >
                <X size={21} />
              </button>
            </div>

            {/* VIEW USER */}
            {modalType === 'view' && selectedUser && (
              <div className="um-modal-body">
                <div className="um-user-profile">
                  <div className="um-user-avatar">
                    {selectedUser.name.charAt(0).toUpperCase()}
                  </div>
                  <h3>{selectedUser.name}</h3>
                  <span className={getRoleClass(selectedUser.role)}>
                    {selectedUser.role}
                  </span>
                </div>

                <div className="um-detail-grid">
                  <div>
                    <UserRound size={17} />
                    <div>
                      <span>User ID</span>
                      <strong>{selectedUser.id}</strong>
                    </div>
                  </div>

                  <div>
                    <Mail size={17} />
                    <div>
                      <span>Email Address</span>
                      <strong>{selectedUser.email}</strong>
                    </div>
                  </div>

                  <div>
                    <Phone size={17} />
                    <div>
                      <span>Phone Number</span>
                      <strong>{selectedUser.phone}</strong>
                    </div>
                  </div>

                  <div>
                    <Building2 size={17} />
                    <div>
                      <span>Department</span>
                      <strong>{selectedUser.department}</strong>
                    </div>
                  </div>

                  <div>
                    <BriefcaseBusiness size={17} />
                    <div>
                      <span>Designation</span>
                      <strong>{selectedUser.designation}</strong>
                    </div>
                  </div>

                  <div>
                    <CalendarDays size={17} />
                    <div>
                      <span>Joined Date</span>
                      <strong>{selectedUser.joined}</strong>
                    </div>
                  </div>
                </div>

                {selectedUser.active_responsibilities && (
                  <div className="um-form-note" style={{ marginTop: '14px' }}>
                    <BriefcaseBusiness size={16} />
                    <span>
                      Active Responsibilities: {selectedUser.active_responsibilities.active_assignments} assignment(s),{' '}
                      {selectedUser.active_responsibilities.pending_commitments} active commitment(s),{' '}
                      {selectedUser.active_responsibilities.pending_extensions} pending extension(s).
                    </span>
                  </div>
                )}

                <div className="um-account-status">
                  <span>Account Status</span>
                  <span className={getStatusClass(selectedUser.status)}>
                    {selectedUser.status}
                  </span>
                </div>
              </div>
            )}

            {/* ADD / EDIT FORM */}
            {(modalType === 'add' || modalType === 'edit') && (
              <form
                className="um-modal-body"
                onSubmit={handleSaveUser}
              >
                {modalError && (
                  <div style={{ marginBottom: '14px', padding: '10px 14px', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '13px' }}>
                    {modalError}
                  </div>
                )}

                <div className="um-form-grid">
                  <div className="um-form-group">
                    <label>Full Name *</label>
                    <input
                      type="text"
                      name="name"
                      placeholder="Enter full name"
                      value={formData.name}
                      onChange={handleInputChange}
                      required
                    />
                  </div>

                  <div className="um-form-group">
                    <label>Email Address *</label>
                    <input
                      type="email"
                      name="email"
                      placeholder="Enter email address"
                      value={formData.email}
                      onChange={handleInputChange}
                      disabled={modalType === 'edit'}
                      required
                    />
                  </div>

                  <div className="um-form-group">
                    <label>Phone Number</label>
                    <input
                      type="tel"
                      name="phone"
                      placeholder="Enter phone number"
                      value={formData.phone}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div className="um-form-group">
                    <label>User Role *</label>
                    <select
                      name="role"
                      value={formData.role}
                      onChange={handleInputChange}
                      disabled={modalType === 'edit'}
                    >
                      <option value="Student">Student</option>
                      <option value="Faculty">Faculty</option>
                      <option value="HOD">HOD</option>
                      <option value="Admin">Admin</option>
                    </select>
                  </div>

                  <div className="um-form-group">
                    <label>Department</label>
                    <select
                      name="departmentId"
                      value={formData.departmentId}
                      onChange={handleInputChange}
                      disabled={modalType === 'edit' && selectedUser?.backendRole === 'Administrator'}
                    >
                      <option value="">Unassigned Department</option>
                      {departments
                        .filter((d) => d.is_active)
                        .map((dept) => (
                          <option key={dept.id} value={String(dept.id)}>
                            {dept.department_name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="um-form-group">
                    <label>Designation</label>
                    <input
                      type="text"
                      name="designation"
                      placeholder="Role designation"
                      value={formData.designation}
                      onChange={handleInputChange}
                      disabled={modalType === 'edit'}
                    />
                  </div>
                </div>

                <div className="um-form-note">
                  <ShieldCheck size={16} />
                  <span>
                    {modalType === 'add'
                      ? 'The new Student account will be created with Active status.'
                      : selectedUser?.backendRole === 'Staff'
                        ? 'Staff department assignments are validated against active complaints, commitments, and extensions.'
                        : 'Permitted profile changes will be audited and applied to this account.'}
                  </span>
                </div>

                <div className="um-modal-footer">
                  <button
                    type="button"
                    className="um-cancel-btn"
                    onClick={closeModal}
                    disabled={saving}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="um-save-btn"
                    disabled={saving}
                  >
                    <Check size={16} />
                    {saving
                      ? 'Saving...'
                      : modalType === 'add'
                        ? 'Add User'
                        : 'Save Changes'}
                  </button>
                </div>
              </form>
            )}

            {/* VIEW MODAL FOOTER */}
            {modalType === 'view' && selectedUser && (
              <div className="um-modal-footer">
                <button
                  type="button"
                  className="um-cancel-btn"
                  onClick={closeModal}
                >
                  Close
                </button>

                <button
                  type="button"
                  className="um-save-btn"
                  onClick={() => openEditModal(selectedUser)}
                >
                  <Pencil size={15} />
                  Edit User
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default UserManagement;
