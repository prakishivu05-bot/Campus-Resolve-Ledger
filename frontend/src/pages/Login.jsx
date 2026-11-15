import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  ShieldCheck,
  LockKeyhole,
  Mail,
  GraduationCap,
  Users,
  Building2,
  BriefcaseBusiness,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';

import './Login.css';

function Login() {
  const navigate = useNavigate();
  const [selectedRole, setSelectedRole] = useState('Student');

  // Form input values
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');

  // Password visibility
  const [showPassword, setShowPassword] = useState(false);

  // Validation messages
  const [loginIdError, setLoginIdError] = useState('');

  // Validation patterns
  const usnPattern = /^1BI\d{2}[A-Z]{2}\d{3}$/;
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // Login ID validation
  const isLoginIdValid =
    selectedRole === 'Student'
      ? usnPattern.test(loginId.trim().toUpperCase())
      : emailPattern.test(loginId.trim());

  // Password validation
  const isPasswordValid = password.trim().length > 0;

  // Role options
  const roles = [
    { name: 'Student', icon: GraduationCap },
    { name: 'Faculty', icon: Users },
    { name: 'HOD', icon: Building2 },
    { name: 'Management', icon: BriefcaseBusiness },
    { name: 'Admin', icon: ShieldCheck },
  ];

  // Handle role selection
  const handleRoleChange = (role) => {
    setSelectedRole(role);
    setLoginId('');
    setPassword('');
    setLoginIdError('');
    setShowPassword(false);
  };

  // Handle login submission
  const handleLogin = (e) => {
    e.preventDefault();

    const enteredLoginId = loginId.trim();

    // Student USN validation
    if (
      selectedRole === 'Student' &&
      !usnPattern.test(enteredLoginId.toUpperCase())
    ) {
      alert('Invalid USN! Example: 1BI24CS001');
      return;
    }

    // Staff email validation
    if (
      selectedRole !== 'Student' &&
      !emailPattern.test(enteredLoginId)
    ) {
      alert('Please enter a valid email address!');
      return;
    }

    // Password validation
    if (!password.trim()) {
      alert('Please enter your password!');
      return;
    }

    // FRONTEND DEMO LOGIN ONLY:
    // This performs format validation and role-based navigation.
    // Real credential verification and protected routes must be added
    // when the backend authentication API is implemented.
    const dashboardRoutes = {
      Student: '/student-dashboard',
      Faculty: '/faculty-dashboard',
      HOD: '/hod-dashboard',
      Management: '/management-dashboard',
      Admin: '/admin-dashboard',
    };

    const normalizedLoginId =
      selectedRole === 'Student'
        ? enteredLoginId.toUpperCase()
        : enteredLoginId.toLowerCase();

    sessionStorage.setItem(
      'campusResolveDemoSession',
      JSON.stringify({
        role: selectedRole,
        loginId: normalizedLoginId,
        loginTime: new Date().toISOString(),
      })
    );

    navigate(dashboardRoutes[selectedRole], { replace: true });
  };

  return (
    <div className="login-page">

      {/* LEFT INFORMATION PANEL */}

      <section className="login-info">

        <div className="login-brand">

          <div className="login-brand-icon">
            <ShieldCheck size={25} />
          </div>

          <div>
            <div className="login-brand-name">
              Campus Resolve
            </div>

            <div className="login-brand-tagline">
              LEDGER · ACCOUNTABILITY SYSTEM
            </div>
          </div>

        </div>

        <h1>
          Welcome to a Campus Where
          <span> Every Voice Matters.</span>
        </h1>

        <p className="login-info-description">
          A transparent and accountable platform designed
          to transform campus concerns into meaningful
          actions and verified resolutions.
        </p>

        <div className="login-benefits">

          <div className="login-benefit">
            <CheckCircle2 size={19} className="login-benefit-icon" />
            Transparent complaint tracking
          </div>

          <div className="login-benefit">
            <CheckCircle2 size={19} className="login-benefit-icon" />
            Accountable deadline management
          </div>

          <div className="login-benefit">
            <CheckCircle2 size={19} className="login-benefit-icon" />
            Verified issue resolution
          </div>

        </div>

      </section>

      {/* RIGHT LOGIN SECTION */}

      <section className="login-form-section">

        <div className="login-card">

          <div className="login-heading">

            <h2>Welcome Back!</h2>

            <p>
              Select your role and sign in to continue.
            </p>

          </div>

          {/* ROLE SELECTION */}

          <label className="role-label">
            Select Your Role
          </label>

          <div className="role-options">

            {roles.map((role) => {

              const Icon = role.icon;

              return (
                <button
                  type="button"
                  key={role.name}
                  className={`role-option ${
                    selectedRole === role.name ? 'active' : ''
                  } ${role.name === 'Admin' ? 'admin-role' : ''}`}
                  onClick={() => handleRoleChange(role.name)}
                >
                  <Icon size={17} />
                  {role.name}
                </button>
              );

            })}

          </div>

          {/* LOGIN FORM */}

          <form onSubmit={handleLogin}>

            {/* USN / EMAIL FIELD */}

            <div className="login-field">

              <label>
                {selectedRole === 'Student' ? 'USN' : 'Email Address'}
              </label>

              <div className="login-input-wrapper">

                {selectedRole === 'Student' ? (
                  <GraduationCap size={18} />
                ) : (
                  <Mail size={18} />
                )}

                <input
                  type={selectedRole === 'Student' ? 'text' : 'email'}
                  placeholder={
                    selectedRole === 'Student'
                      ? 'Enter your USN'
                      : 'Enter your email address'
                  }
                  value={loginId}
                  onChange={(e) => {

                    const value =
                      selectedRole === 'Student'
                        ? e.target.value.toUpperCase()
                        : e.target.value;

                    setLoginId(value);

                    if (value.trim() === '') {

                      setLoginIdError('');

                    } else if (
                      selectedRole === 'Student' &&
                      !usnPattern.test(value.trim())
                    ) {

                      setLoginIdError(
                        'Invalid USN format. Example: 1BI24CS001'
                      );

                    } else if (
                      selectedRole !== 'Student' &&
                      !emailPattern.test(value.trim())
                    ) {

                      setLoginIdError(
                        'Please enter a valid email address.'
                      );

                    } else {

                      setLoginIdError('');

                    }

                  }}
                  required
                />

              </div>

              {loginIdError && (
                <p className="login-error">
                  {loginIdError}
                </p>
              )}

            </div>

            {/* PASSWORD FIELD */}

            <div className="login-field">

              <label>Password</label>

              <div className="login-input-wrapper">

                <LockKeyhole size={18} />

                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />

                <button
                  type="button"
                  className="login-password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={
                    showPassword ? 'Hide password' : 'Show password'
                  }
                >
                  {showPassword ? (
                    <EyeOff size={18} />
                  ) : (
                    <Eye size={18} />
                  )}
                </button>

              </div>

              <a href="#forgot-password" className="forgot-password">
                Forgot Password?
              </a>

            </div>

            {/* SIGN IN BUTTON */}

            <button
              type="submit"
              className="login-submit"
              disabled={!isLoginIdValid || !isPasswordValid}
            >
              Sign In as {selectedRole}
            </button>

          </form>

          <div className="login-register">

            Don't have an account?{' '}

            <a href="/register">Create Account</a>

          </div>

        </div>

      </section>

    </div>
  );
}

export default Login;