import { useState } from 'react';

import {
  UserRound,
  Mail,
  Phone,
  Hash,
  Building2,
  BriefcaseBusiness,
  Edit3,
  Save,
  X,
  ShieldCheck,
  Lock,
  CheckCircle2,
} from 'lucide-react';

import './MyProfile.css';

function FacultyMyProfile() {
  const [isEditing, setIsEditing] = useState(false);
  const [message, setMessage] = useState('');

  const [profile, setProfile] = useState({
    fullName: 'Faculty Name',
    facultyId: 'FAC-001',
    department: 'Computer Science and Engineering',
    designation: 'Assistant Professor',
    email: 'faculty@example.com',
    phone: '9876543210',
    role: 'Faculty',
    joinedDate: 'August 2024',
  });

  const [editedProfile, setEditedProfile] = useState(profile);

  const handleChange = (event) => {
    const { name, value } = event.target;

    setEditedProfile((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleEdit = () => {
    setEditedProfile(profile);
    setMessage('');
    setIsEditing(true);
  };

  const handleCancel = () => {
    setEditedProfile(profile);
    setIsEditing(false);
    setMessage('');
  };

  const handleSave = (event) => {
    event.preventDefault();

    if (!editedProfile.fullName.trim()) {
      setMessage('Please enter your full name.');
      return;
    }

    if (!editedProfile.designation.trim()) {
      setMessage('Please enter your designation.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editedProfile.email)) {
      setMessage('Please enter a valid email address.');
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

  const profileFields = [
    {
      label: 'Full Name',
      name: 'fullName',
      icon: UserRound,
    },
    {
      label: 'Faculty ID',
      name: 'facultyId',
      icon: Hash,
    },
    {
      label: 'Department',
      name: 'department',
      icon: Building2,
    },
    {
      label: 'Designation',
      name: 'designation',
      icon: BriefcaseBusiness,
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
  ];

  return (
    <div className="my-profile-page">

      {/* PAGE INTRODUCTION */}
      <div className="profile-page-intro">
        <div>
          <h1>My Profile</h1>
          <p>
            Manage your personal information and faculty account details.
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

      {/* PROFILE HEADER */}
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
            <p>{profile.designation}</p>

            <span className="profile-usn-badge">
              <Hash size={13} />
              {profile.facultyId}
            </span>
          </div>

        </div>

        <div className="profile-verified-badge">
          <ShieldCheck size={17} />
          Faculty Account
        </div>
      </div>

      {/* MAIN PROFILE GRID */}
      <div className="profile-content-grid">

        {/* PERSONAL INFORMATION */}
        <div className="profile-information-card">

          <div className="profile-card-heading">
            <div>
              <h3>Professional Information</h3>
              <p>Your registered faculty details.</p>
            </div>

            <UserRound size={21} />
          </div>

          <form onSubmit={handleSave}>

            <div className="profile-fields-grid">

              {profileFields.map((field) => {
                const Icon = field.icon;

                const isReadOnly =
                  field.name === 'facultyId' ||
                  field.name === 'department';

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
                        readOnly={!isEditing || isReadOnly}
                        className={
                          !isEditing || isReadOnly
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

        {/* RIGHT COLUMN */}
        <div className="profile-side-column">

          {/* ACCOUNT INFORMATION */}
          <div className="profile-account-card">

            <div className="profile-card-heading">
              <div>
                <h3>Account Information</h3>
                <p>Your faculty account overview.</p>
              </div>

              <ShieldCheck size={21} />
            </div>

            <div className="profile-account-item">
              <span>Account Type</span>
              <strong>Faculty</strong>
            </div>

            <div className="profile-account-item">
              <span>Member Since</span>
              <strong>{profile.joinedDate}</strong>
            </div>

            <div className="profile-account-item">
              <span>Designation</span>
              <strong>{profile.designation}</strong>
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
              Your faculty account information is protected.
              Keep your login credentials private.
            </p>

            <div className="profile-security-note">
              <ShieldCheck size={16} />
              Secure faculty account
            </div>

          </div>

        </div>

      </div>
    </div>
  );
}

export default FacultyMyProfile;