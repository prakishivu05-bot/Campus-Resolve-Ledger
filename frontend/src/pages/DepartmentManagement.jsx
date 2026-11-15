import { useState } from 'react';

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

import '../DepartmentManagement.css';

function DepartmentManagement() {
  // =====================================
  // SAMPLE DEPARTMENT DATA
  // =====================================

  const [departments, setDepartments] = useState([
    {
      id: 1,
      code: 'CSE',
      name: 'Computer Science and Engineering',
      hod: 'Dr. Rajesh Kumar',
      email: 'hod.cse@college.edu',
      phone: '9876543210',
      location: 'Block A, First Floor',
      established: '2010',
      description:
        'Department focused on computer science, software development and emerging technologies.',
      students: 120,
      faculty: 12,
      totalComplaints: 32,
      pendingComplaints: 8,
      resolvedComplaints: 20,
      status: 'Active',
    },
    {
      id: 2,
      code: 'ISE',
      name: 'Information Science and Engineering',
      hod: 'Dr. Anil Rao',
      email: 'hod.ise@college.edu',
      phone: '9876543211',
      location: 'Block B, Second Floor',
      established: '2012',
      description:
        'Department focused on information systems, data management and software engineering.',
      students: 100,
      faculty: 10,
      totalComplaints: 25,
      pendingComplaints: 5,
      resolvedComplaints: 17,
      status: 'Active',
    },
    {
      id: 3,
      code: 'ECE',
      name: 'Electronics and Communication Engineering',
      hod: 'Dr. Meena Sharma',
      email: 'hod.ece@college.edu',
      phone: '9876543212',
      location: 'Block C, First Floor',
      established: '2008',
      description:
        'Department focused on electronics, communication systems and embedded technologies.',
      students: 110,
      faculty: 11,
      totalComplaints: 28,
      pendingComplaints: 6,
      resolvedComplaints: 19,
      status: 'Active',
    },
    {
      id: 4,
      code: 'EEE',
      name: 'Electrical and Electronics Engineering',
      hod: 'Dr. Priya Nair',
      email: 'hod.eee@college.edu',
      phone: '9876543213',
      location: 'Block D, Ground Floor',
      established: '2009',
      description:
        'Department focused on electrical systems, power electronics and electrical machines.',
      students: 90,
      faculty: 9,
      totalComplaints: 20,
      pendingComplaints: 4,
      resolvedComplaints: 14,
      status: 'Active',
    },
    {
      id: 5,
      code: 'ME',
      name: 'Mechanical Engineering',
      hod: 'Dr. Suresh Kumar',
      email: 'hod.me@college.edu',
      phone: '9876543214',
      location: 'Mechanical Block',
      established: '2007',
      description:
        'Department focused on mechanical systems, manufacturing and engineering design.',
      students: 85,
      faculty: 8,
      totalComplaints: 18,
      pendingComplaints: 3,
      resolvedComplaints: 13,
      status: 'Active',
    },
    {
      id: 6,
      code: 'CIVIL',
      name: 'Civil Engineering',
      hod: 'Dr. Kavitha Rao',
      email: 'hod.civil@college.edu',
      phone: '9876543215',
      location: 'Block E, First Floor',
      established: '2006',
      description:
        'Department focused on construction, structural engineering and infrastructure development.',
      students: 75,
      faculty: 7,
      totalComplaints: 15,
      pendingComplaints: 2,
      resolvedComplaints: 11,
      status: 'Active',
    },
  ]);

  // =====================================
  // STATES
  // =====================================

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const [selectedDepartment, setSelectedDepartment] = useState(null);
  const [modalType, setModalType] = useState('');

  const emptyForm = {
    code: '',
    name: '',
    hod: '',
    email: '',
    phone: '',
    location: '',
    established: '',
    description: '',
  };

  const [formData, setFormData] = useState(emptyForm);

  // =====================================
  // SUMMARY COUNTS
  // =====================================

  const totalDepartments = departments.length;

  const activeDepartments = departments.filter(
    (department) => department.status === 'Active'
  ).length;

  const totalStudents = departments.reduce(
    (sum, department) => sum + department.students,
    0
  );

  const totalFaculty = departments.reduce(
    (sum, department) => sum + department.faculty,
    0
  );

  const totalComplaints = departments.reduce(
    (sum, department) => sum + department.totalComplaints,
    0
  );

  const totalPending = departments.reduce(
    (sum, department) => sum + department.pendingComplaints,
    0
  );

  const totalResolved = departments.reduce(
    (sum, department) => sum + department.resolvedComplaints,
    0
  );

  // =====================================
  // FILTER DEPARTMENTS
  // =====================================

  const filteredDepartments = departments.filter((department) => {
    const search = searchQuery.toLowerCase().trim();

    const matchesSearch =
      department.code.toLowerCase().includes(search) ||
      department.name.toLowerCase().includes(search) ||
      department.hod.toLowerCase().includes(search) ||
      department.email.toLowerCase().includes(search);

    const matchesStatus =
      statusFilter === 'All' ||
      department.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  // =====================================
  // OPEN ADD MODAL
  // =====================================

  const openAddModal = () => {
    setFormData(emptyForm);
    setSelectedDepartment(null);
    setModalType('add');
  };

  // =====================================
  // OPEN EDIT MODAL
  // =====================================

  const openEditModal = (department) => {
    setSelectedDepartment(department);

    setFormData({
      code: department.code,
      name: department.name,
      hod: department.hod,
      email: department.email,
      phone: department.phone,
      location: department.location,
      established: department.established,
      description: department.description,
    });

    setModalType('edit');
  };

  // =====================================
  // OPEN VIEW MODAL
  // =====================================

  const openViewModal = (department) => {
    setSelectedDepartment(department);
    setModalType('view');
  };

  // =====================================
  // CLOSE MODAL
  // =====================================

  const closeModal = () => {
    setModalType('');
    setSelectedDepartment(null);
    setFormData(emptyForm);
  };

  // =====================================
  // HANDLE FORM INPUT
  // =====================================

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

  const handleSaveDepartment = (e) => {
    e.preventDefault();

    const code = formData.code.trim().toUpperCase();

    const requiredFields = [
      formData.code,
      formData.name,
      formData.hod,
      formData.email,
      formData.phone,
      formData.location,
      formData.established,
    ];

    if (requiredFields.some((field) => !field.trim())) {
      alert('Please fill in all required fields.');
      return;
    }

    const duplicateCode = departments.some(
      (department) =>
        department.code.toUpperCase() === code &&
        department.id !== selectedDepartment?.id
    );

    if (duplicateCode) {
      alert('A department with this code already exists.');
      return;
    }

    const duplicateEmail = departments.some(
      (department) =>
        department.email.toLowerCase() ===
          formData.email.trim().toLowerCase() &&
        department.id !== selectedDepartment?.id
    );

    if (duplicateEmail) {
      alert('This HOD email is already registered.');
      return;
    }

    const updatedForm = {
      ...formData,
      code,
      name: formData.name.trim(),
      hod: formData.hod.trim(),
      email: formData.email.trim(),
      phone: formData.phone.trim(),
      location: formData.location.trim(),
      established: formData.established.trim(),
      description: formData.description.trim(),
    };

    if (modalType === 'add') {
      const newDepartment = {
        ...updatedForm,
        id:
          departments.length > 0
            ? Math.max(...departments.map((item) => item.id)) + 1
            : 1,
        students: 0,
        faculty: 0,
        totalComplaints: 0,
        pendingComplaints: 0,
        resolvedComplaints: 0,
        status: 'Active',
      };

      setDepartments((previous) => [
        ...previous,
        newDepartment,
      ]);

      alert('Department added successfully!');
    } else {
      setDepartments((previous) =>
        previous.map((department) =>
          department.id === selectedDepartment.id
            ? {
                ...department,
                ...updatedForm,
              }
            : department
        )
      );

      alert('Department details updated successfully!');
    }

    closeModal();
  };

  // =====================================
  // ACTIVATE / DEACTIVATE
  // =====================================

  const toggleDepartmentStatus = (departmentId) => {
    const department = departments.find(
      (item) => item.id === departmentId
    );

    if (!department) return;

    const newStatus =
      department.status === 'Active' ? 'Inactive' : 'Active';

    setDepartments((previous) =>
      previous.map((item) =>
        item.id === departmentId
          ? { ...item, status: newStatus }
          : item
      )
    );

    if (selectedDepartment?.id === departmentId) {
      setSelectedDepartment((previous) => ({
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
    setStatusFilter('All');
  };

  // =====================================
  // STATUS CLASS
  // =====================================

  const getStatusClass = (status) => {
    return status === 'Active'
      ? 'dm-status-active'
      : 'dm-status-inactive';
  };

  // =====================================
  // JSX
  // =====================================

  return (
    <div className="dm-page">

      {/* PAGE HEADER */}

      <section className="dm-page-header">

        <div>
          <h1>Department Management</h1>

          <p>
            Manage departments, HOD information and department-wise
            complaint statistics.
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

      </section>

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

              {filteredDepartments.length > 0 ? (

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
                          onClick={() =>
                            toggleDepartmentStatus(department.id)
                          }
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

      {/* =====================================
          ADD / EDIT / VIEW MODAL
      ===================================== */}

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

                <div className="dm-form-grid">

                  <div className="dm-form-group">
                    <label>Department Code *</label>

                    <input
                      type="text"
                      name="code"
                      placeholder="Example: CSE"
                      value={formData.code}
                      onChange={handleInputChange}
                      required
                    />
                  </div>

                  <div className="dm-form-group">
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

                  <div className="dm-form-group">
                    <label>HOD Name *</label>

                    <input
                      type="text"
                      name="hod"
                      placeholder="Enter HOD name"
                      value={formData.hod}
                      onChange={handleInputChange}
                      required
                    />
                  </div>

                  <div className="dm-form-group">
                    <label>HOD Email *</label>

                    <input
                      type="email"
                      name="email"
                      placeholder="Enter HOD email"
                      value={formData.email}
                      onChange={handleInputChange}
                      required
                    />
                  </div>

                  <div className="dm-form-group">
                    <label>Contact Number *</label>

                    <input
                      type="tel"
                      name="phone"
                      placeholder="Enter contact number"
                      value={formData.phone}
                      onChange={handleInputChange}
                      required
                    />
                  </div>

                  <div className="dm-form-group">
                    <label>Established Year *</label>

                    <input
                      type="number"
                      name="established"
                      placeholder="Example: 2010"
                      min="1900"
                      max={new Date().getFullYear()}
                      value={formData.established}
                      onChange={handleInputChange}
                      required
                    />
                  </div>

                  <div className="dm-form-group dm-full-width">
                    <label>Department Location *</label>

                    <input
                      type="text"
                      name="location"
                      placeholder="Enter department location"
                      value={formData.location}
                      onChange={handleInputChange}
                      required
                    />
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
                      : 'Changes will be applied to this department.'}
                  </span>
                </div>

                <div className="dm-modal-footer">

                  <button
                    type="button"
                    className="dm-cancel-btn"
                    onClick={closeModal}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="dm-save-btn"
                  >
                    <Check size={16} />

                    {modalType === 'add'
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