import { applyPortalAppearance, getPortalAppearancePreference } from '../utils/portalAppearance';
import { useState, useEffect } from 'react';
import { useAuth } from '../context/useAuth';

import {
  Settings as SettingsIcon,
  Bell,
  Mail,
  MessageSquare,
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Monitor,
  Save,
  CheckCircle2,
  Smartphone,
  AlertTriangle,
  UserRound,
} from 'lucide-react';

import './Settings.css';

// TOGGLE COMPONENT
function Toggle({ name, checked, onToggle }) {
  return (
    <button
      type="button"
      className={`settings-toggle ${checked ? 'toggle-active' : ''}`}
      onClick={() => onToggle(name)}
      aria-label={`Toggle ${name}`}
      aria-pressed={checked}
    >
      <span></span>
    </button>
  );
}

// PASSWORD ERROR MESSAGE
function FieldError({ children }) {
  if (!children) return null;

  return (
    <p style={{
      color: '#dc2626',
      fontSize: '13px',
      marginTop: '6px',
      marginBottom: '0',
    }}>
      {children}
    </p>
  );
}

function FacultySettings() {
  const { user, updateCredentials } = useAuth();
  const [activeTab, setActiveTab] = useState('General');
  const [message, setMessage] = useState('');
  const [credEmail, setCredEmail] = useState(user?.email || '');
  const [credPhone, setCredPhone] = useState(user?.phone || '');
  const [savingCreds, setSavingCreds] = useState(false);

  useEffect(() => {
    setCredEmail(user?.email || '');
    setCredPhone(user?.phone || '');
  }, [user?.email, user?.phone]);

  // GENERAL PREFERENCES
  const [preferences, setPreferences] = useState(() => {
    const savedAppearance = getPortalAppearancePreference('Faculty');
    return {
      emailNotifications: true,
      complaintUpdates: true,
      deadlineReminders: true,
      resolutionAlerts: true,
      smsNotifications: false,
      anonymousDefault: false,
      confidentialDefault: false,
      theme: savedAppearance.theme === 'System' ? 'System Default' : savedAppearance.theme,
      compactView: savedAppearance.compactView,
    };
  });

  // PASSWORD VISIBILITY
  const [showPassword, setShowPassword] = useState(false);

  // PASSWORD VALUES
  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  // PASSWORD ERRORS
  const [passwordErrors, setPasswordErrors] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const [passwordSubmitted, setPasswordSubmitted] = useState(false);

  // SETTINGS TABS
  const tabs = [
    { name: 'General', icon: SettingsIcon },
    { name: 'Notifications', icon: Bell },
    { name: 'Privacy', icon: ShieldCheck },
    { name: 'Security', icon: Lock },
    { name: 'Appearance', icon: Sun },
  ];

  // UPDATE PREFERENCES
  const handleToggle = (name) => {
    setPreferences((previous) => ({
      ...previous,
      [name]: !previous[name],
    }));

    setMessage('');
  };

  // UPDATE THEME
  const handleThemeChange = (theme) => {
    setPreferences((previous) => ({
      ...previous,
      theme,
    }));

    setMessage('');
  };

  // PASSWORD VALIDATION
  const validatePasswords = (data, showEmptyErrors = false) => {
    const errors = {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    };

    if (!data.currentPassword.trim()) {
      if (showEmptyErrors) {
        errors.currentPassword =
          'Please enter your current password.';
      }
    }

    if (!data.newPassword) {
      if (showEmptyErrors) {
        errors.newPassword = 'Please enter a new password.';
      }
    } else if (data.newPassword.length < 8) {
      errors.newPassword =
        'Password must contain at least 8 characters.';
    } else if (
      data.currentPassword &&
      data.newPassword === data.currentPassword
    ) {
      errors.newPassword =
        'New password must be different from your current password.';
    }

    if (!data.confirmPassword) {
      if (showEmptyErrors) {
        errors.confirmPassword =
          'Please confirm your new password.';
      }
    } else if (!data.newPassword) {
      errors.confirmPassword =
        'Please enter your new password first.';
    } else if (data.newPassword !== data.confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    return errors;
  };

  // PASSWORD INPUT AND LIVE VALIDATION
  const handlePasswordChange = (event) => {
    const { name, value } = event.target;

    const updatedData = {
      ...passwordData,
      [name]: value,
    };

    setPasswordData(updatedData);
    setMessage('');

    const errors = validatePasswords(
      updatedData,
      passwordSubmitted
    );

    setPasswordErrors(errors);
  };

  // SAVE PREFERENCES
  const handleSave = () => {
    applyPortalAppearance(preferences.theme, Boolean(preferences.compactView), true, 'Faculty');
    setMessage('Your settings have been saved successfully!');
  };

  // UPDATE LOGIN CREDENTIALS (EMAIL / PHONE)
  const handleCredentialsSubmit = async (event) => {
    event.preventDefault();
    if (!credEmail.trim()) {
      setMessage('Email address is required.');
      return;
    }
    setSavingCreds(true);
    try {
      await updateCredentials({
        email: credEmail.trim(),
        phone: credPhone.trim() || null,
      });
      setMessage('Login email and phone number updated successfully in database.');
    } catch (err) {
      setMessage(err?.message || 'Failed to update login credentials.');
    } finally {
      setSavingCreds(false);
    }
  };

  // UPDATE PASSWORD
  const handlePasswordSubmit = async (event) => {
    event.preventDefault();

    setPasswordSubmitted(true);

    const errors = validatePasswords(passwordData, true);

    setPasswordErrors(errors);

    const hasErrors = Object.values(errors).some(
      (error) => error !== ''
    );

    if (hasErrors) {
      setMessage('Please correct the highlighted password fields.');
      return;
    }

    try {
      await updateCredentials({
        current_password: passwordData.currentPassword,
        new_password: passwordData.newPassword,
      });
      setMessage('Password updated successfully in database.');
      setPasswordData({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      });
      setPasswordErrors({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      });
      setPasswordSubmitted(false);
      setShowPassword(false);
    } catch (err) {
      setMessage(err?.message || 'Failed to update password.');
    }
  };

  return (
    <div className="settings-page">

      {/* PAGE INTRODUCTION */}
      <div className="settings-intro">
        <div>
          <h1>Settings</h1>
          <p>
            Manage your faculty account preferences, privacy and security.
          </p>
        </div>
      </div>

      {/* SUCCESS OR ERROR MESSAGE */}
      {message && (
        <div className="settings-message">
          <CheckCircle2 size={18} />
          <span>{message}</span>

          <button
            type="button"
            onClick={() => setMessage('')}
          >
            ×
          </button>
        </div>
      )}

      {/* SETTINGS LAYOUT */}
      <div className="settings-layout">

        {/* SETTINGS TABS */}
        <div className="settings-tabs">
          {tabs.map((tab) => {
            const Icon = tab.icon;

            return (
              <button
                key={tab.name}
                type="button"
                className={`settings-tab ${
                  activeTab === tab.name ? 'active' : ''
                }`}
                onClick={() => {
                  setActiveTab(tab.name);
                  setMessage('');
                }}
              >
                <Icon size={18} />
                <span>{tab.name}</span>
              </button>
            );
          })}
        </div>

        {/* SETTINGS CONTENT */}
        <div className="settings-content">

          {/* GENERAL SETTINGS */}
          {activeTab === 'General' && (
            <div className="settings-section">

              <div className="settings-section-heading">
                <UserRound size={21} />

                <div>
                  <h2>General Settings</h2>
                  <p>Manage your basic faculty account preferences.</p>
                </div>
              </div>

              <div className="settings-option">
                <div>
                  <h3>Account Role</h3>
                  <p>Your account is registered as a Faculty member.</p>
                </div>

                <span className="settings-role-badge">
                  Faculty
                </span>
              </div>

              <div className="settings-option">
                <div>
                  <h3>Account Notifications</h3>
                  <p>Receive important updates about your account.</p>
                </div>

                <Toggle
                  name="emailNotifications"
                  checked={preferences.emailNotifications}
                  onToggle={handleToggle}
                />
              </div>

              <div className="settings-compact-option" style={{ marginTop: '20px', padding: '16px', border: '1px solid #e5e7eb', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                <div>
                  <h3 style={{ fontSize: '14px', marginBottom: '4px' }}>Compact View</h3>
                  <p style={{ fontSize: '12px' }}>Reduce spacing across dashboard cards, tables and content.</p>
                </div>
                <Toggle name="compactView" checked={Boolean(preferences.compactView)} onToggle={handleToggle} />
              </div>

              <div className="settings-save-area">
                <button
                  type="button"
                  className="settings-save-button"
                  onClick={handleSave}
                >
                  <Save size={17} />
                  Save Preferences
                </button>
              </div>

            </div>
          )}

          {/* NOTIFICATION SETTINGS */}
          {activeTab === 'Notifications' && (
            <div className="settings-section">

              <div className="settings-section-heading">
                <Bell size={21} />

                <div>
                  <h2>Notification Preferences</h2>
                  <p>Choose which faculty updates you want to receive.</p>
                </div>
              </div>

              <div className="settings-option">
                <div className="settings-option-icon">
                  <Mail size={19} />
                </div>

                <div className="settings-option-text">
                  <h3>Email Notifications</h3>
                  <p>Receive important updates through email.</p>
                </div>

                <Toggle
                  name="emailNotifications"
                  checked={preferences.emailNotifications}
                  onToggle={handleToggle}
                />
              </div>

              <div className="settings-option">
                <div className="settings-option-icon">
                  <MessageSquare size={19} />
                </div>

                <div className="settings-option-text">
                  <h3>Issue Updates</h3>
                  <p>Get notified when your reported issue status changes.</p>
                </div>

                <Toggle
                  name="complaintUpdates"
                  checked={preferences.complaintUpdates}
                  onToggle={handleToggle}
                />
              </div>

              <div className="settings-option">
                <div className="settings-option-icon">
                  <AlertTriangle size={19} />
                </div>

                <div className="settings-option-text">
                  <h3>Deadline Reminders</h3>
                  <p>Receive reminders before assigned issue deadlines.</p>
                </div>

                <Toggle
                  name="deadlineReminders"
                  checked={preferences.deadlineReminders}
                  onToggle={handleToggle}
                />
              </div>

              <div className="settings-option">
                <div className="settings-option-icon">
                  <CheckCircle2 size={19} />
                </div>

                <div className="settings-option-text">
                  <h3>Resolution Alerts</h3>
                  <p>Get notified when issues are resolved or verified.</p>
                </div>

                <Toggle
                  name="resolutionAlerts"
                  checked={preferences.resolutionAlerts}
                  onToggle={handleToggle}
                />
              </div>

              <div className="settings-option">
                <div className="settings-option-icon">
                  <Smartphone size={19} />
                </div>

                <div className="settings-option-text">
                  <h3>SMS Notifications</h3>
                  <p>Receive updates through SMS messages.</p>
                </div>

                <Toggle
                  name="smsNotifications"
                  checked={preferences.smsNotifications}
                  onToggle={handleToggle}
                />
              </div>

              <div className="settings-save-area">
                <button
                  type="button"
                  className="settings-save-button"
                  onClick={handleSave}
                >
                  <Save size={17} />
                  Save Preferences
                </button>
              </div>

            </div>
          )}

          {/* PRIVACY SETTINGS */}
          {activeTab === 'Privacy' && (
            <div className="settings-section">

              <div className="settings-section-heading">
                <ShieldCheck size={21} />

                <div>
                  <h2>Privacy Settings</h2>
                  <p>Manage your issue privacy preferences.</p>
                </div>
              </div>

              <div className="settings-privacy-note">
                <ShieldCheck size={19} />

                <p>
                  Your privacy matters. Authorized staff may still
                  need access to certain information to investigate
                  and resolve reported issues.
                </p>
              </div>

              <div className="settings-option">
                <div>
                  <h3>Anonymous Reporting by Default</h3>
                  <p>
                    Prefer anonymous submission when reporting
                    eligible campus issues.
                  </p>
                </div>

                <Toggle
                  name="anonymousDefault"
                  checked={preferences.anonymousDefault}
                  onToggle={handleToggle}
                />
              </div>

              <div className="settings-option">
                <div>
                  <h3>Confidential Reporting by Default</h3>
                  <p>
                    Request restricted visibility for your
                    reported issue details.
                  </p>
                </div>

                <Toggle
                  name="confidentialDefault"
                  checked={preferences.confidentialDefault}
                  onToggle={handleToggle}
                />
              </div>

              <div className="settings-save-area">
                <button
                  type="button"
                  className="settings-save-button"
                  onClick={handleSave}
                >
                  <Save size={17} />
                  Save Privacy Settings
                </button>
              </div>

            </div>
          )}

          {/* SECURITY SETTINGS */}
          {activeTab === 'Security' && (
            <div className="settings-section">

              <div className="settings-section-heading">
                <Lock size={21} />

                <div>
                  <h2>Security Settings</h2>
                  <p>Keep your faculty account secure.</p>
                </div>
              </div>

              <div className="settings-security-note">
                <ShieldCheck size={20} />

                <div>
                  <strong>Password Security</strong>
                  <p>
                    Use a strong password containing at least
                    8 characters.
                  </p>
                </div>
              </div>

              <form onSubmit={handleCredentialsSubmit} style={{ marginBottom: '20px' }}>
                <div className="settings-password-field">
                  <label htmlFor="faculty-cred-email">Login Email Address</label>
                  <div className="settings-password-input">
                    <Mail size={17} />
                    <input
                      id="faculty-cred-email"
                      type="email"
                      value={credEmail}
                      onChange={(e) => setCredEmail(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="settings-password-field">
                  <label htmlFor="faculty-cred-phone">Phone Number (Optional Login ID)</label>
                  <div className="settings-password-input">
                    <Smartphone size={17} />
                    <input
                      id="faculty-cred-phone"
                      type="tel"
                      placeholder="e.g. +91 9876543210"
                      value={credPhone}
                      onChange={(e) => setCredPhone(e.target.value)}
                    />
                  </div>
                </div>

                <div className="settings-save-area" style={{ marginBottom: '12px' }}>
                  <button type="submit" className="settings-save-button" disabled={savingCreds}>
                    <Save size={17} />
                    {savingCreds ? 'Saving...' : 'Save Email & Phone'}
                  </button>
                </div>
              </form>

              <form
                onSubmit={handlePasswordSubmit}
                noValidate
              >

                {/* CURRENT PASSWORD */}
                <div className="settings-password-field">
                  <label htmlFor="faculty-currentPassword">
                    Current Password
                  </label>

                  <div className="settings-password-input">
                    <Lock size={17} />

                    <input
                      id="faculty-currentPassword"
                      type={showPassword ? 'text' : 'password'}
                      name="currentPassword"
                      value={passwordData.currentPassword}
                      onChange={handlePasswordChange}
                      placeholder="Enter current password"
                      autoComplete="current-password"
                      aria-invalid={Boolean(passwordErrors.currentPassword)}
                    />
                  </div>

                  <FieldError>
                    {passwordErrors.currentPassword}
                  </FieldError>
                </div>

                {/* NEW PASSWORD */}
                <div className="settings-password-field">
                  <label htmlFor="faculty-newPassword">
                    New Password
                  </label>

                  <div className="settings-password-input">
                    <Lock size={17} />

                    <input
                      id="faculty-newPassword"
                      type={showPassword ? 'text' : 'password'}
                      name="newPassword"
                      value={passwordData.newPassword}
                      onChange={handlePasswordChange}
                      placeholder="Enter new password"
                      autoComplete="new-password"
                      aria-invalid={Boolean(passwordErrors.newPassword)}
                    />

                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? (
                        <EyeOff size={17} />
                      ) : (
                        <Eye size={17} />
                      )}
                    </button>
                  </div>

                  <FieldError>
                    {passwordErrors.newPassword}
                  </FieldError>
                </div>

                {/* CONFIRM PASSWORD */}
                <div className="settings-password-field">
                  <label htmlFor="faculty-confirmPassword">
                    Confirm New Password
                  </label>

                  <div className="settings-password-input">
                    <Lock size={17} />

                    <input
                      id="faculty-confirmPassword"
                      type={showPassword ? 'text' : 'password'}
                      name="confirmPassword"
                      value={passwordData.confirmPassword}
                      onChange={handlePasswordChange}
                      placeholder="Confirm new password"
                      autoComplete="new-password"
                      aria-invalid={Boolean(passwordErrors.confirmPassword)}
                    />
                  </div>

                  <FieldError>
                    {passwordErrors.confirmPassword}
                  </FieldError>

                  {passwordData.confirmPassword &&
                    passwordData.newPassword &&
                    passwordData.confirmPassword === passwordData.newPassword &&
                    passwordData.newPassword.length >= 8 &&
                    passwordData.newPassword !== passwordData.currentPassword && (
                      <p style={{
                        color: '#059669',
                        fontSize: '13px',
                        marginTop: '6px',
                      }}>
                        ✓ Passwords match!
                      </p>
                    )}
                </div>

                {/* UPDATE PASSWORD */}
                <div className="settings-save-area">
                  <button
                    type="submit"
                    className="settings-save-button"
                  >
                    <Lock size={17} />
                    Update Password
                  </button>
                </div>

              </form>

            </div>
          )}

          {/* APPEARANCE SETTINGS */}
          {activeTab === 'Appearance' && (
            <div className="settings-section">

              <div className="settings-section-heading">
                <Sun size={21} />

                <div>
                  <h2>Appearance</h2>
                  <p>Choose your preferred faculty dashboard appearance.</p>
                </div>
              </div>

              <div className="settings-theme-options">

                <button
                  type="button"
                  className={`settings-theme-card ${
                    preferences.theme === 'Light' ? 'selected' : ''
                  }`}
                  onClick={() => handleThemeChange('Light')}
                >
                  <Sun size={28} />
                  <h3>Light Mode</h3>
                  <p>Clean and bright appearance.</p>

                  {preferences.theme === 'Light' && (
                    <CheckCircle2 size={18} />
                  )}
                </button>

                <button
                  type="button"
                  className={`settings-theme-card ${
                    preferences.theme === 'Dark' ? 'selected' : ''
                  }`}
                  onClick={() => handleThemeChange('Dark')}
                >
                  <Moon size={28} />
                  <h3>Dark Mode</h3>
                  <p>Comfortable dark appearance.</p>

                  {preferences.theme === 'Dark' && (
                    <CheckCircle2 size={18} />
                  )}
                </button>

                <button
                  type="button"
                  className={`settings-theme-card ${
                    preferences.theme === 'System' ? 'selected' : ''
                  }`}
                  onClick={() => handleThemeChange('System')}
                >
                  <Monitor size={28} />
                  <h3>System Default</h3>
                  <p>Follow your device appearance.</p>

                  {preferences.theme === 'System' && (
                    <CheckCircle2 size={18} />
                  )}
                </button>

              </div>

              <div className="settings-theme-info">
                Selected preference:{' '}
                <strong>{preferences.theme}</strong>
              </div>

              <div className="settings-save-area">
                <button
                  type="button"
                  className="settings-save-button"
                  onClick={handleSave}
                >
                  <Save size={17} />
                  Save Appearance
                </button>
              </div>

            </div>
          )}

        </div>
      </div>
    </div>
  );
}

export default FacultySettings;