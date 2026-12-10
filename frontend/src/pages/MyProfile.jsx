import { useState, useEffect } from 'react';
import {
  UserRound,
  Mail,
  Phone,
  Hash,
  Building2,
  ShieldCheck,
  Lock,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { buildStudentProfileData } from '../utils/secondary-tabs-helpers.js';
import './MyProfile.css';

function MyProfile() {
  const { user, loading, updateCredentials } = useAuth();
  const profile = buildStudentProfileData(user);

  const [credEmail, setCredEmail] = useState(user?.email || '');
  const [credPhone, setCredPhone] = useState(user?.phone || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);
  const [credFeedback, setCredFeedback] = useState({ type: '', text: '' });

  useEffect(() => {
    setCredEmail(user?.email || '');
    setCredPhone(user?.phone || '');
  }, [user?.email, user?.phone]);

  const handleCredentialsSave = async (e) => {
    e.preventDefault();
    setCredFeedback({ type: '', text: '' });
    if (!credEmail.trim()) {
      setCredFeedback({ type: 'error', text: 'Email address is required.' });
      return;
    }
    if (newPassword && !currentPassword) {
      setCredFeedback({ type: 'error', text: 'Enter your current password to change password.' });
      return;
    }
    setSavingCreds(true);
    try {
      const payload = {
        email: credEmail.trim(),
        phone: credPhone.trim() || null,
        ...(newPassword ? { current_password: currentPassword, new_password: newPassword } : {}),
      };
      await updateCredentials(payload);
      setCurrentPassword('');
      setNewPassword('');
      setCredFeedback({
        type: 'success',
        text: 'Login credentials updated in database. You can now sign in with your updated email or phone number.',
      });
    } catch (err) {
      setCredFeedback({ type: 'error', text: err?.message || 'Failed to update login credentials.' });
    } finally {
      setSavingCreds(false);
    }
  };

  if (loading) {
    return (
      <div className="my-profile-page">
        <div className="profile-page-intro">
          <div>
            <h1>My Profile</h1>
            <p>Loading your institutional account details...</p>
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
            <p>Unable to load authenticated student profile.</p>
          </div>
        </div>
      </div>
    );
  }

  const profileFields = [
    { label: 'Full Name', name: 'fullName', icon: UserRound },
    { label: 'Student ID / USN', name: 'usn', icon: Hash },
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
      {/* PAGE HEADER */}
      <div className="profile-page-intro">
        <div>
          <h1>My Profile</h1>
          <p>View your registered institutional student account details.</p>
        </div>
      </div>

      {/* PROFILE HEADER CARD */}
      <div className="profile-header-card">
        <div className="profile-avatar-section">
          <div className="profile-large-avatar">{initials}</div>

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
        <div className="profile-information-card">
          <div className="profile-card-heading">
            <div>
              <h3>Personal Information</h3>
              <p>Your registered student details.</p>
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

        {/* RIGHT SIDE */}
        <div className="profile-side-column">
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
              Your account information is managed by institutional
              administration. Keep your login credentials private.
            </p>

            <div className="profile-security-note">
              <ShieldCheck size={16} />
              Secure student account
            </div>
          </div>

          <div className="profile-information-card" style={{ marginTop: '16px' }}>
            <div className="profile-card-heading">
              <div>
                <h3>Update Login Credentials</h3>
                <p>Change your email, phone number, or password for future logins.</p>
              </div>
              <Lock size={21} />
            </div>

            <form onSubmit={handleCredentialsSave} style={{ display: 'grid', gap: '12px' }}>
              <div className="profile-field">
                <label htmlFor="cred-email">Login Email Address</label>
                <div className="profile-input-wrapper">
                  <Mail size={17} />
                  <input
                    id="cred-email"
                    type="email"
                    value={credEmail}
                    onChange={(e) => setCredEmail(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="profile-field">
                <label htmlFor="cred-phone">Phone Number (Optional Login ID)</label>
                <div className="profile-input-wrapper">
                  <Phone size={17} />
                  <input
                    id="cred-phone"
                    type="tel"
                    placeholder="Enter your phone number"
                    value={credPhone}
                    onChange={(e) => setCredPhone(e.target.value)}
                  />
                </div>
              </div>

              <div className="profile-field">
                <label htmlFor="cred-cur-pw">Current Password (only if changing password)</label>
                <div className="profile-input-wrapper">
                  <Lock size={17} />
                  <input
                    id="cred-cur-pw"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </div>
              </div>

              <div className="profile-field">
                <label htmlFor="cred-new-pw">New Password (optional, min 8 chars)</label>
                <div className="profile-input-wrapper">
                  <Lock size={17} />
                  <input
                    id="cred-new-pw"
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
              </div>

              {credFeedback.text && (
                <div
                  style={{
                    padding: '9px 12px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    background: credFeedback.type === 'success' ? '#ecfdf5' : '#fef2f2',
                    color: credFeedback.type === 'success' ? '#047857' : '#b91c1c',
                  }}
                >
                  {credFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={savingCreds}
                style={{
                  padding: '10px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#4f46e5',
                  color: '#fff',
                  fontWeight: 600,
                  cursor: savingCreds ? 'wait' : 'pointer',
                }}
              >
                {savingCreds ? 'Saving...' : 'Save Login Credentials'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

export default MyProfile;
