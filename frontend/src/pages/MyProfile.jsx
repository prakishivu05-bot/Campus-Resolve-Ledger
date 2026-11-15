import { useState } from 'react';

import {
  UserRound,
  Mail,
  Phone,
  GraduationCap,
  Hash,
  Building2,
  Edit3,
  Save,
  X,
  ShieldCheck,
  Lock,
  CheckCircle2,
} from 'lucide-react';

import './MyProfile.css';

function MyProfile() {
  const [isEditing, setIsEditing] = useState(false);
  const [message, setMessage] = useState('');

  const [profile, setProfile] = useState({
    fullName: 'Amulya K A',
    usn: '1BI24CS001',
    department: 'Computer Science and Engineering',
    email: 'amulya@example.com',
    phone: '9876543210',
    semester: '5th Semester',
    role: 'Student',
    joinedDate: 'August 2024',
  });

  const [editedProfile, setEditedProfile] = useState(profile);

  // Handle input changes
  const handleChange = (event) => {
    const { name, value } = event.target;

    setEditedProfile((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  // Enable editing
  const handleEdit = () => {
    setEditedProfile(profile);
    setMessage('');
    setIsEditing(true);
  };

  // Cancel editing
  const handleCancel = () => {
    setEditedProfile(profile);
    setIsEditing(false);
    setMessage('');
  };

  // Save profile changes
  const handleSave = (event) => {
    event.preventDefault();

    if (!editedProfile.fullName.trim()) {
      setMessage('Please enter your full name.');
      return;
    }

    if (!/^[0-9]{10}$/.test(editedProfile.phone)) {
      setMessage('Please enter a valid 10-digit phone number.');
      return;
    }

    setProfile(editedProfile);
    setIsEditing(false);
    setMessage('Profile updated successfully!');
  };

  // Profile fields
  const profileFields = [
    {
      label: 'Full Name',
      name: 'fullName',
      icon: UserRound,
    },
    {
      label: 'USN',
      name: 'usn',
      icon: Hash,
    },
    {
      label: 'Department',
      name: 'department',
      icon: Building2,
    },
    {
      label: 'Email Address',
      name: 'email',
      icon: Mail,
    },
    {
      label: 'Phone Number',
      name: 'phone',
      icon: Phone,
    },
    {
      label: 'Semester',
      name: 'semester',
      icon: GraduationCap,
    },
  ];

  return (
    <div className="my-profile-page">

      {/* PAGE INTRODUCTION */}
      <div className="profile-page-intro">

        <div>
          <h1>My Profile</h1>

          <p>
            Manage your personal information and account details.
          </p>
        </div>

        {!isEditing && (
          <button
            className="profile-edit-button"
            onClick={handleEdit}
          >
            <Edit3 size={17} />
            Edit Profile
          </button>
        )}

      </div>

      {/* SUCCESS OR ERROR MESSAGE */}
      {message && (
        <div className="profile-message">
          <CheckCircle2 size={18} />
          {message}
        </div>
      )}

      {/* PROFILE HEADER CARD */}
      <div className="profile-header-card">

        <div className="profile-avatar-section">

          <div className="profile-large-avatar">
            {profile.fullName
              .split(' ')
              .filter(Boolean)
              .slice(0, 2)
              .map((word) => word[0])
              .join('')
              .toUpperCase()}
          </div>

          <div className="profile-header-info">

            <h2>{profile.fullName}</h2>

            <p>{profile.role}</p>

            <span className="profile-usn-badge">
              <Hash size={13} />
              {profile.usn}
            </span>

          </div>

        </div>

        <div className="profile-verified-badge">
          <ShieldCheck size={17} />
          Student Account
        </div>

      </div>

      {/* PROFILE INFORMATION */}
      <div className="profile-content-grid">

        {/* PERSONAL INFORMATION */}
        <div className="profile-information-card">

          <div className="profile-card-heading">

            <div>
              <h3>Personal Information</h3>
              <p>Your registered student details.</p>
            </div>

            <UserRound size={21} />

          </div>

          <form onSubmit={handleSave}>

            <div className="profile-fields-grid">

              {profileFields.map((field) => {

                const Icon = field.icon;

                return (
                  <div
                    className="profile-field"
                    key={field.name}
                  >

                    <label htmlFor={field.name}>
                      {field.label}
                    </label>

                    <div className="profile-input-wrapper">

                      <Icon size={17} />

                      <input
                        id={field.name}
                        type="text"
                        name={field.name}
                        value={
                          isEditing
                            ? editedProfile[field.name]
                            : profile[field.name]
                        }
                        onChange={handleChange}
                        readOnly={
                          !isEditing ||
                          field.name === 'usn' ||
                          field.name === 'department'
                        }
                        className={
                          !isEditing ||
                          field.name === 'usn' ||
                          field.name === 'department'
                            ? 'profile-readonly-input'
                            : ''
                        }
                      />

                    </div>

                  </div>
                );

              })}

            </div>

            {/* EDITING BUTTONS */}
            {isEditing && (

              <div className="profile-form-actions">

                <button
                  type="button"
                  className="profile-cancel-button"
                  onClick={handleCancel}
                >
                  <X size={17} />
                  Cancel
                </button>

                <button
                  type="submit"
                  className="profile-save-button"
                >
                  <Save size={17} />
                  Save Changes
                </button>

              </div>

            )}

          </form>

        </div>

        {/* RIGHT SIDE */}
        <div className="profile-side-column">

          {/* ACCOUNT INFORMATION */}
          <div className="profile-account-card">

            <div className="profile-card-heading">

              <div>
                <h3>Account Information</h3>
                <p>Your account overview.</p>
              </div>

              <ShieldCheck size={21} />

            </div>

            <div className="profile-account-item">
              <span>Account Type</span>
              <strong>Student</strong>
            </div>

            <div className="profile-account-item">
              <span>Member Since</span>
              <strong>{profile.joinedDate}</strong>
            </div>

            <div className="profile-account-item">
              <span>Current Semester</span>
              <strong>{profile.semester}</strong>
            </div>

            <div className="profile-account-item">
              <span>Account Status</span>

              <strong className="profile-active-status">
                <CheckCircle2 size={14} />
                Active
              </strong>
            </div>

          </div>

          {/* SECURITY CARD */}
          <div className="profile-security-card">

            <div className="profile-security-icon">
              <Lock size={22} />
            </div>

            <h3>Account Security</h3>

            <p>
              Your account information is protected. Keep your
              login credentials private.
            </p>

            <div className="profile-security-note">
              <ShieldCheck size={16} />
              Secure student account
            </div>

          </div>

        </div>

      </div>

    </div>
  );
}

export default MyProfile;
