import {
  UserRound,
  Mail,
  Hash,
  Building2,
  ShieldCheck,
  Lock,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { buildFacultyProfileData } from '../utils/secondary-tabs-helpers.js';
import './MyProfile.css';

function FacultyMyProfile() {
  const { user, loading } = useAuth();
  const profile = buildFacultyProfileData(user);

  if (loading) {
    return (
      <div className="my-profile-page">
        <div className="profile-page-intro">
          <div>
            <h1>My Profile</h1>
            <p>Loading your institutional faculty account details...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="my-profile-page">
        <div className="profile-page-intro">
          <div>
            <h1>My Profile</h1>
            <p>Unable to load authenticated faculty profile.</p>
          </div>
        </div>
      </div>
    );
  }

  const profileFields = [
    { label: 'Full Name', name: 'fullName', icon: UserRound },
    { label: 'Account ID', name: 'userId', icon: Hash },
    { label: 'Department', name: 'department', icon: Building2 },
    { label: 'Email Address', name: 'email', icon: Mail },
  ];

  const initials = profile.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase() || 'ST';

  return (
    <div className="my-profile-page">
      {/* PAGE INTRODUCTION */}
      <div className="profile-page-intro">
        <div>
          <h1>My Profile</h1>
          <p>View your registered institutional staff account details.</p>
        </div>
      </div>

      {/* PROFILE HEADER */}
      <div className="profile-header-card">
        <div className="profile-avatar-section">
          <div className="profile-large-avatar">{initials}</div>

          <div className="profile-header-info">
            <h2>{profile.fullName}</h2>
            <p>{profile.role}</p>

            <span className="profile-usn-badge">
              <Hash size={13} />
              {profile.userId}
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
        <div className="profile-information-card">
          <div className="profile-card-heading">
            <div>
              <h3>Professional Information</h3>
              <p>Your registered staff details.</p>
            </div>
            <UserRound size={21} />
          </div>

          <div className="profile-fields-grid">
            {profileFields.map((field) => {
              const Icon = field.icon;
              return (
                <div className="profile-field" key={field.name}>
                  <label htmlFor={field.name}>{field.label}</label>
                  <div className="profile-input-wrapper">
                    <Icon size={17} />
                    <input
                      id={field.name}
                      type="text"
                      name={field.name}
                      value={profile[field.name]}
                      readOnly
                      className="profile-readonly-input"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT COLUMN */}
        <div className="profile-side-column">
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
              <strong>{profile.role}</strong>
            </div>

            <div className="profile-account-item">
              <span>Member Since</span>
              <strong>{profile.joinedDate}</strong>
            </div>

            <div className="profile-account-item">
              <span>Department</span>
              <strong>{profile.department}</strong>
            </div>

            <div className="profile-account-item">
              <span>Account Status</span>
              <strong className="profile-active-status">
                <CheckCircle2 size={14} />
                Active
              </strong>
            </div>
          </div>

          <div className="profile-security-card">
            <div className="profile-security-icon">
              <Lock size={22} />
            </div>

            <h3>Account Security</h3>
            <p>
              Your staff account information is managed by institutional
              administration. Keep your login credentials private.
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
