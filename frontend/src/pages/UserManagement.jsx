import { useState } from 'react';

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

import '../UserManagement.css';

function UserManagement() {
  // =====================================
  // SAMPLE USER DATA
  // =====================================

  const [users, setUsers] = useState([
    {
      id: 'STU001',
      name: 'Rahul Sharma',
      email: 'rahul@gmail.com',
      phone: '9876543210',
      role: 'Student',
      department: 'CSE',
      designation: 'Student',
      joined: '10 Aug 2026',
      status: 'Active',
    },
    {
      id: 'STU002',
      name: 'Priya Kumar',
      email: 'priya@gmail.com',
      phone: '9876543211',
      role: 'Student',
      department: 'ECE',
      designation: 'Student',
      joined: '12 Aug 2026',
      status: 'Active',
    },
    {
      id: 'FAC001',
      name: 'Dr. Anil Kumar',
      email: 'anil@college.edu',
      phone: '9876543212',
      role: 'Faculty',
      department: 'CSE',
      designation: 'Assistant Professor',
      joined: '01 Jun 2026',
      status: 'Active',
    },
    {
      id: 'FAC002',
      name: 'Dr. Priya Sharma',
      email: 'priya.s@college.edu',
      phone: '9876543213',
      role: 'Faculty',
      department: 'ECE',
      designation: 'Associate Professor',
      joined: '05 Jun 2026',
      status: 'Active',
    },
    {
      id: 'HOD001',
      name: 'Dr. Rajesh Rao',
      email: 'rajesh@college.edu',
      phone: '9876543214',
      role: 'HOD',
      department: 'ISE',
      designation: 'Head of Department',
      joined: '15 May 2026',
      status: 'Active',
    },
    {
      id: 'HOD002',
      name: 'Dr. Meena Patel',
      email: 'meena@college.edu',
      phone: '9876543215',
      role: 'HOD',
      department: 'EEE',
      designation: 'Head of Department',
      joined: '18 May 2026',
      status: 'Active',
    },
    {
      id: 'MGT001',
      name: 'Suresh Kumar',
      email: 'suresh@college.edu',
      phone: '9876543216',
      role: 'Management',
      department: 'Administration',
      designation: 'Management Representative',
      joined: '01 May 2026',
      status: 'Active',
    },
    {
      id: 'STU003',
      name: 'Arjun Rao',
      email: 'arjun@gmail.com',
      phone: '9876543217',
      role: 'Student',
      department: 'ISE',
      designation: 'Student',
      joined: '20 Aug 2026',
      status: 'Inactive',
    },
  ]);

  // =====================================
  // STATES
  // =====================================

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [selectedUser, setSelectedUser] = useState(null);
  const [modalType, setModalType] = useState('');

  const emptyForm = {
    name: '',
    email: '',
    phone: '',
    role: 'Student',
    department: 'CSE',
    designation: '',
  };

  const [formData, setFormData] = useState(emptyForm);

  // =====================================
  // SUMMARY COUNTS
  // =====================================

  const totalUsers = users.length;

  const studentCount = users.filter(
    (user) => user.role === 'Student'
  ).length;

  const facultyCount = users.filter(
    (user) => user.role === 'Faculty'
  ).length;

  const otherCount = users.filter(
    (user) =>
      user.role === 'HOD' || user.role === 'Management'
  ).length;

  // =====================================
  // FILTER USERS
  // =====================================

  const filteredUsers = users.filter((user) => {
    const search = searchQuery.toLowerCase().trim();

    const matchesSearch =
      user.id.toLowerCase().includes(search) ||
      user.name.toLowerCase().includes(search) ||
      user.email.toLowerCase().includes(search) ||
      user.department.toLowerCase().includes(search);

    const matchesRole =
      roleFilter === 'All' || user.role === roleFilter;

    const matchesDepartment =
      departmentFilter === 'All' ||
      user.department === departmentFilter;

    const matchesStatus =
      statusFilter === 'All' || user.status === statusFilter;

    return (
      matchesSearch &&
      matchesRole &&
      matchesDepartment &&
      matchesStatus
    );
  });

  // =====================================
  // OPEN ADD USER MODAL
  // =====================================

  const openAddModal = () => {
    setFormData(emptyForm);
    setSelectedUser(null);
    setModalType('add');
  };

  // =====================================
  // OPEN EDIT MODAL
  // =====================================

  const openEditModal = (user) => {
    setSelectedUser(user);

    setFormData({
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      department: user.department,
      designation: user.designation,
    });

    setModalType('edit');
  };

  // =====================================
  // OPEN VIEW MODAL
  // =====================================

  const openViewModal = (user) => {
    setSelectedUser(user);
    setModalType('view');
  };

  // =====================================
  // CLOSE MODAL
  // =====================================

  const closeModal = () => {
    setModalType('');
    setSelectedUser(null);
    setFormData(emptyForm);
  };

  // =====================================
  // HANDLE FORM INPUTS
  // =====================================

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

  const handleSaveUser = (e) => {
    e.preventDefault();

    if (
      !formData.name.trim() ||
      !formData.email.trim() ||
      !formData.phone.trim() ||
      !formData.designation.trim()
    ) {
      alert('Please fill in all required fields.');
      return;
    }

    const emailExists = users.some(
      (user) =>
        user.email.toLowerCase() ===
          formData.email.trim().toLowerCase() &&
        user.id !== selectedUser?.id
    );

    if (emailExists) {
      alert('A user with this email already exists.');
      return;
    }

    if (modalType === 'add') {
      const prefix = {
        Student: 'STU',
        Faculty: 'FAC',
        HOD: 'HOD',
        Management: 'MGT',
      };

      const newId = `${prefix[formData.role]}${String(
        users.filter((user) => user.role === formData.role).length + 1
      ).padStart(3, '0')}`;

      const newUser = {
        ...formData,
        id: newId,
        joined: new Date().toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
        status: 'Active',
      };

      setUsers((previous) => [...previous, newUser]);

      alert('User added successfully!');
    } else {
      setUsers((previous) =>
        previous.map((user) =>
          user.id === selectedUser.id
            ? { ...user, ...formData }
            : user
        )
      );

      alert('User details updated successfully!');
    }

    closeModal();
  };

  // =====================================
  // TOGGLE USER STATUS
  // =====================================

  const toggleUserStatus = (userId) => {
    const user = users.find((item) => item.id === userId);

    if (!user) return;

    const newStatus =
      user.status === 'Active' ? 'Inactive' : 'Active';

    setUsers((previous) =>
      previous.map((item) =>
        item.id === userId
          ? { ...item, status: newStatus }
          : item
      )
    );

    if (selectedUser?.id === userId) {
      setSelectedUser((previous) => ({
        ...previous,
        status: newStatus,
      }));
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
  };

  // =====================================
  // ROLE CLASS
  // =====================================

  const getRoleClass = (role) => {
    switch (role) {
      case 'Student':
        return 'um-role-student';

      case 'Faculty':
        return 'um-role-faculty';

      case 'HOD':
        return 'um-role-hod';

      case 'Management':
        return 'um-role-management';

      default:
        return '';
    }
  };

  // =====================================
  // STATUS CLASS
  // =====================================

  const getStatusClass = (status) =>
    status === 'Active'
      ? 'um-status-active'
      : 'um-status-inactive';

  // =====================================
  // JSX
  // =====================================

  return (
    <div className="um-page">

      {/* PAGE HEADER */}

      <section className="um-page-header">

        <div>
          <h1>User Management</h1>

          <p>
            Manage registered students, faculty, HODs and management
            accounts.
          </p>
        </div>

        <button
          type="button"
          className="um-add-btn"
          onClick={openAddModal}
        >
          <UserPlus size={17} />
          Add User
        </button>

      </section>

      {/* SUMMARY CARDS */}

      <section className="um-summary-grid">

        <div className="um-summary-card">
          <div className="um-summary-icon purple">
            <Users size={21} />
          </div>

          <p>Total Users</p>
          <h2>{totalUsers}</h2>
          <span>All registered accounts</span>
        </div>

        <div className="um-summary-card">
          <div className="um-summary-icon blue">
            <GraduationCap size={21} />
          </div>

          <p>Students</p>
          <h2>{studentCount}</h2>
          <span>Registered students</span>
        </div>

        <div className="um-summary-card">
          <div className="um-summary-icon green">
            <UserRound size={21} />
          </div>

          <p>Faculty</p>
          <h2>{facultyCount}</h2>
          <span>Registered faculty members</span>
        </div>

        <div className="um-summary-card">
          <div className="um-summary-icon orange">
            <ShieldCheck size={21} />
          </div>

          <p>HODs & Management</p>
          <h2>{otherCount}</h2>
          <span>Administrative accounts</span>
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
            {filteredUsers.length} Records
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
              onChange={(e) => setSearchQuery(e.target.value)}
            />

          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="All">All Roles</option>
            <option value="Student">Student</option>
            <option value="Faculty">Faculty</option>
            <option value="HOD">HOD</option>
            <option value="Management">Management</option>
          </select>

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
            <option value="Administration">Administration</option>
          </select>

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

              {filteredUsers.length > 0 ? (

                filteredUsers.map((user) => (

                  <tr key={user.id}>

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
                          onClick={() => toggleUserStatus(user.id)}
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

      </section>

      {/* =====================================
          ADD / EDIT / VIEW USER MODAL
      ===================================== */}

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
                      required
                    />
                  </div>

                  <div className="um-form-group">
                    <label>Phone Number *</label>

                    <input
                      type="tel"
                      name="phone"
                      placeholder="Enter phone number"
                      value={formData.phone}
                      onChange={handleInputChange}
                      required
                    />
                  </div>

                  <div className="um-form-group">
                    <label>User Role *</label>

                    <select
                      name="role"
                      value={formData.role}
                      onChange={handleInputChange}
                    >
                      <option value="Student">Student</option>
                      <option value="Faculty">Faculty</option>
                      <option value="HOD">HOD</option>
                      <option value="Management">Management</option>
                    </select>
                  </div>

                  <div className="um-form-group">
                    <label>Department *</label>

                    <select
                      name="department"
                      value={formData.department}
                      onChange={handleInputChange}
                    >
                      <option value="CSE">CSE</option>
                      <option value="ISE">ISE</option>
                      <option value="ECE">ECE</option>
                      <option value="EEE">EEE</option>
                      <option value="ME">ME</option>
                      <option value="CIVIL">CIVIL</option>
                      <option value="Administration">
                        Administration
                      </option>
                    </select>
                  </div>

                  <div className="um-form-group">
                    <label>Designation *</label>

                    <input
                      type="text"
                      name="designation"
                      placeholder="Enter designation"
                      value={formData.designation}
                      onChange={handleInputChange}
                      required
                    />
                  </div>

                </div>

                <div className="um-form-note">
                  <ShieldCheck size={16} />

                  <span>
                    {modalType === 'add'
                      ? 'The new account will be created with Active status.'
                      : 'Changes will be applied to this user account.'}
                  </span>
                </div>

                <div className="um-modal-footer">

                  <button
                    type="button"
                    className="um-cancel-btn"
                    onClick={closeModal}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="um-save-btn"
                  >
                    <Check size={16} />

                    {modalType === 'add'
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