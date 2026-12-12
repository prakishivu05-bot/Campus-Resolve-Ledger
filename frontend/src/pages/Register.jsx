import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { api } from '../utils/api';
import {
  buildFacultyRegistrationPayload,
  buildPrivilegedRegistrationPayload,
  resolveDepartmentId,
} from '../utils/registration-payload';

import {
  ShieldCheck,
  User,
  Mail,
  LockKeyhole,
  Phone,
  GraduationCap,
  Users,
  Building2,
  BriefcaseBusiness,
  ArrowLeft,
  Eye,
  EyeOff,
} from 'lucide-react';

import './Register.css';
import ThemeToggle from '../components/ui/ThemeToggle';

function Register() {
  const navigate = useNavigate();
  const { register } = useAuth();
  
  const [selectedRole, setSelectedRole] = useState('Student');

  // Password visibility
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Form input values
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [usn, setUsn] = useState('');
  const [email, setEmail] = useState('');

  // Submission & feedback states
  const [submitting, setSubmitting] = useState(false);
  const [registerError, setRegisterError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [departments, setDepartments] = useState([]);

  useEffect(() => {
    let active = true;
    api.get('/departments')
      .then((res) => {
        if (!active) return;
        const list = res?.data?.departments || res?.departments || [];
        if (Array.isArray(list)) setDepartments(list);
      })
      .catch(() => {
        // Keep empty list fallback if backend is unreachable
      });
    return () => {
      active = false;
    };
  }, []);

  // Validation messages
  const [usnError, setUsnError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [emailError, setEmailError] = useState('');

  // Validation patterns
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const usnPattern = /^1BI\d{2}[A-Z]{2}\d{3}$/;

  // Form validation conditions

  const isFullNameValid = fullName.trim().length > 0;

  const isDepartmentValid = department !== '';

  const isPasswordValid = password.length >= 8;

  const isConfirmPasswordValid =
    confirmPassword.length > 0 && password === confirmPassword;

  const isPhoneValid =
    phone === '' || /^[0-9]{10}$/.test(phone);

  const isUsnValid =
    selectedRole !== 'Student' || usnPattern.test(usn);

  const isEmailValid =
    selectedRole === 'Student' || emailPattern.test(email.trim());

  // Role options
  const roles = [
    { name: 'Student', icon: GraduationCap },
    { name: 'Faculty', icon: Users },
    { name: 'Faculty Admin', icon: ShieldCheck },
    { name: 'HOD', icon: Building2 },
    { name: 'Management', icon: BriefcaseBusiness },
  ];

  // Handle role selection
  const handleRoleChange = (role) => {
    setSelectedRole(role);
    setDepartment('');
    setRegisterError('');
    setSuccessMessage('');
  };

  // Registration validation
  const handleRegister = async (e) => {
    e.preventDefault();
    setRegisterError('');
    setSuccessMessage('');

    const formData = new FormData(e.target);

    const enteredFullName = (formData.get('fullName') || '').trim();
    const enteredDepartment = formData.get('department');

    const enteredPassword = formData.get('password');
    const enteredConfirmPassword = formData.get('confirmPassword');

    const enteredUSN = (formData.get('usn') || '')
      .trim()
      .toUpperCase();

    const enteredPhone = (formData.get('phone') || '').trim();

    const enteredEmail = (formData.get('email') || '').trim();

    // Full Name validation
    if (!enteredFullName) {
      setRegisterError('Please enter your full name.');
      return;
    }

    // Password matching & length validation
    if (enteredPassword !== enteredConfirmPassword) {
      setRegisterError('Passwords do not match. Please try again.');
      return;
    }
    if (!enteredPassword || enteredPassword.length < 8) {
      setRegisterError('Password must contain at least 8 characters.');
      return;
    }

    if (selectedRole !== 'Student') {
      if (!emailPattern.test(enteredEmail)) {
        setRegisterError('Please enter a valid institutional email address.');
        return;
      }
      if (!/^[0-9]{10}$/.test(enteredPhone)) {
        setRegisterError(`A valid 10-digit phone number is required for ${selectedRole} registration.`);
        return;
      }

      setSubmitting(true);
      try {
        if (selectedRole === 'Faculty') {
          await api.post(
            '/auth/register-faculty',
            buildFacultyRegistrationPayload({
              fullName: enteredFullName,
              email: enteredEmail,
              phone: enteredPhone,
              password: enteredPassword,
              selectedDepartment: enteredDepartment,
              departments,
            })
          );
          setSuccessMessage('Faculty account registered successfully! Redirecting to login...');
          setTimeout(() => {
            navigate('/login', {
              replace: true,
              state: {
                registeredLoginId: enteredEmail,
                successMessage: 'Faculty account created! Please sign in with your email and password.',
              },
            });
          }, 1200);
        } else {
          await api.post(
            '/auth/register-privileged',
            buildPrivilegedRegistrationPayload({
              fullName: enteredFullName,
              email: enteredEmail,
              phone: enteredPhone,
              password: enteredPassword,
              requestedRole: selectedRole,
              selectedDepartment: enteredDepartment,
              departments,
            })
          );
          setSuccessMessage(`${selectedRole} account request submitted for System Admin approval. You will be able to sign in once approved.`);
        }
      } catch (err) {
        setRegisterError(err?.message || 'Registration failed. Please check your details and try again.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Department validation
    if (!enteredDepartment) {
      setRegisterError('Please select your department.');
      return;
    }

    // USN validation
    if (!usnPattern.test(enteredUSN)) {
      setRegisterError('Invalid USN! Please enter your USN in the format 1BI24CS001.');
      return;
    }

    // Phone number validation
    if (enteredPhone && !/^[0-9]{10}$/.test(enteredPhone)) {
      setRegisterError('Please enter a valid 10-digit phone number.');
      return;
    }

    // Password matching validation
    if (enteredPassword !== enteredConfirmPassword) {
      setRegisterError('Passwords do not match. Please try again.');
      return;
    }

    // Password length validation
    if (enteredPassword.length < 8) {
      setRegisterError('Password must contain at least 8 characters.');
      return;
    }

    // Derive canonical student email for backend authentication
    const studentEmail = enteredEmail || `${enteredUSN.toLowerCase()}@campus.edu`;

    setSubmitting(true);
    try {
      const studentDeptId = resolveDepartmentId(enteredDepartment, departments);
      await register({
        full_name: enteredFullName,
        email: studentEmail,
        password: enteredPassword,
        student_identifier: enteredUSN,
        ...(studentDeptId !== null ? { department_id: studentDeptId } : {}),
      });

      // Cache mapping for seamless student login by USN
      localStorage.setItem(`crl_usn_email_${enteredUSN}`, studentEmail);

      setSuccessMessage('Student account registered successfully! Redirecting to login...');
      setTimeout(() => {
        navigate('/login', {
          replace: true,
          state: {
            registeredLoginId: enteredUSN,
            successMessage: 'Account created successfully! Please sign in with your credentials.',
          },
        });
      }, 1200);
    } catch (err) {
      const errorMsg =
        err.message ||
        (err.status === 409
          ? 'An account with this USN or email already exists.'
          : 'Registration failed. Please check your details and try again.');
      setRegisterError(errorMsg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="register-page">

      <div className="register-card">

        <div className="register-card-topbar">
          <a href="/login" className="register-back">
            <ArrowLeft size={17} />
            Back to Login
          </a>
          <ThemeToggle mode="public" />
        </div>

        <div className="register-brand-icon">
          <ShieldCheck size={28} />
        </div>

        <h1>Create Your Account</h1>

        <p className="register-subtitle">
          Join Campus Resolve and make your campus better.
        </p>

        {/* Role Selection */}

        <label className="register-label">
          Register As
        </label>

        <div className="register-roles">

          {roles.map((role) => {
            const Icon = role.icon;

            return (
              <button
                type="button"
                key={role.name}
                className={`register-role ${
                  selectedRole === role.name ? 'active' : ''
                }`}
                onClick={() => handleRoleChange(role.name)}
              >
                <Icon size={18} />
                {role.name}
              </button>
            );
          })}

        </div>

        {/* Registration Form */}

        <form onSubmit={handleRegister}>

          {/* Full Name */}

          <div className="register-field">

            <label>Full Name</label>

            <div className="register-input">

              <User size={18} />

              <input
                type="text"
                name="fullName"
                placeholder="Enter your full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />

            </div>

          </div>

          {/* Student Registration Fields */}

          {selectedRole === 'Student' ? (

            <>

              {/* USN */}

              <div className="register-field">

                <label>University Seat Number (USN)</label>

                <div className="register-input">

                  <GraduationCap size={18} />

                  <input
                    type="text"
                    name="usn"
                    placeholder="Example: 1BI24CS001"
                    maxLength="10"
                    style={{ textTransform: 'uppercase' }}
                    value={usn}
                    onChange={(e) => {

                      const value = e.target.value.toUpperCase();

                      setUsn(value);

                      if (value.length === 0) {

                        setUsnError('');

                      } else if (value.length < 10) {

                        setUsnError(
                          'USN must contain 10 characters.'
                        );

                      } else if (!usnPattern.test(value)) {

                        setUsnError(
                          'Invalid USN format. Example: 1BI24CS001'
                        );

                      } else {

                        setUsnError('');

                      }

                    }}
                    required
                  />

                </div>

                {usnError && (
                  <p className="usn-error">
                    {usnError}
                  </p>
                )}

              </div>

              {/* Student Department */}

              <div className="register-field">

                <label>Department</label>

                <select
                  name="department"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  required
                >

                  <option value="" disabled>
                    Select your department
                  </option>

                  <option value="CSE">
                    Computer Science Engineering
                  </option>

                  <option value="ISE">
                    Information Science Engineering
                  </option>

                  <option value="ECE">
                    Electronics and Communication
                  </option>

                  <option value="EEE">
                    Electrical and Electronics
                  </option>

                  <option value="ME">
                    Mechanical Engineering
                  </option>

                  <option value="CIVIL">
                    Civil Engineering
                  </option>

                  <option value="OTHER">
                    Other
                  </option>

                </select>

              </div>

            </>

          ) : (

            <>

              {/* Staff Email */}

              <div className="register-field">

                <label>Official Email Address</label>

                <div className="register-input">

                  <Mail size={18} />

                  <input
                    type="email"
                    name="email"
                    placeholder="Enter your official email"
                    value={email}
                    onChange={(e) => {

                      const value = e.target.value;

                      setEmail(value);

                      if (value.trim() === '') {

                        setEmailError('Email is required.');

                      } else if (!emailPattern.test(value.trim())) {

                        setEmailError(
                          'Please enter a valid email address.'
                        );

                      } else {

                        setEmailError('');

                      }

                    }}
                    required
                  />

                </div>

                {emailError && (
                  <p className="phone-error">
                    {emailError}
                  </p>
                )}

              </div>

              {/* Staff Department */}

              <div className="register-field">

                <label>Department</label>

                <select
                  name="department"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  required
                >

                  <option value="" disabled>
                    Select your department
                  </option>

                  <option value="CSE">
                    Computer Science Engineering
                  </option>

                  <option value="ISE">
                    Information Science Engineering
                  </option>

                  <option value="ECE">
                    Electronics and Communication
                  </option>

                  <option value="EEE">
                    Electrical and Electronics
                  </option>

                  <option value="ME">
                    Mechanical Engineering
                  </option>

                  <option value="CIVIL">
                    Civil Engineering
                  </option>

                  <option value="ADMIN">
                    Administration
                  </option>

                </select>

              </div>

            </>

          )}

          {/* Phone Number */}

          <div className="register-field">

            <label>Phone Number (Optional)</label>

            <div className="register-input">

              <Phone size={18} />

              <input
                type="tel"
                name="phone"
                placeholder="Enter your phone number"
                maxLength="10"
                value={phone}
                onChange={(e) => {

                  const value = e.target.value;

                  setPhone(value);

                  if (value.length === 0) {

                    setPhoneError('');

                  } else if (!/^[0-9]*$/.test(value)) {

                    setPhoneError(
                      'Only digits are allowed.'
                    );

                  } else if (value.length < 10) {

                    setPhoneError(
                      'Phone number must contain 10 digits.'
                    );

                  } else {

                    setPhoneError('');

                  }

                }}
              />

            </div>

            {phoneError && (
              <p className="phone-error">
                {phoneError}
              </p>
            )}

          </div>

          {/* Password */}

          <div className="register-field">

            <label>Password</label>

            <div className="register-input">

              <LockKeyhole size={18} />

              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                placeholder="Create a password"
                minLength="8"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />

              <button
                type="button"
                className="password-toggle"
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

            {password.length > 0 && (

              <p
                className={
                  isPasswordValid
                    ? 'password-valid'
                    : 'password-error'
                }
              >
                {isPasswordValid
                  ? '✓ Password length is valid'
                  : '✗ Password must contain at least 8 characters'}
              </p>

            )}

          </div>

          {/* Confirm Password */}

          <div className="register-field">

            <label>Confirm Password</label>

            <div className="register-input">

              <LockKeyhole size={18} />

              <input
                type={
                  showConfirmPassword ? 'text' : 'password'
                }
                name="confirmPassword"
                placeholder="Confirm your password"
                minLength="8"
                value={confirmPassword}
                onChange={(e) =>
                  setConfirmPassword(e.target.value)
                }
                required
              />

              <button
                type="button"
                className="password-toggle"
                onClick={() =>
                  setShowConfirmPassword(!showConfirmPassword)
                }
                aria-label={
                  showConfirmPassword
                    ? 'Hide confirm password'
                    : 'Show confirm password'
                }
              >
                {showConfirmPassword ? (
                  <EyeOff size={18} />
                ) : (
                  <Eye size={18} />
                )}
              </button>

            </div>

            {confirmPassword.length > 0 && (

              <p
                className={
                  isConfirmPasswordValid
                    ? 'password-valid'
                    : 'password-error'
                }
              >
                {isConfirmPasswordValid
                  ? '✓ Passwords match'
                  : '✗ Passwords do not match'}
              </p>

            )}

          </div>

          {/* Status Feedback Messages */}
          {registerError && (
            <p className="usn-error" style={{ marginBottom: '14px', textAlign: 'center' }}>
              {registerError}
            </p>
          )}

          {successMessage && (
            <p className="password-valid" style={{ marginBottom: '14px', textAlign: 'center' }}>
              {successMessage}
            </p>
          )}

          {/* Create Account Button */}

          <button
            type="submit"
            className="register-submit"
            disabled={
              submitting ||
              !isFullNameValid ||
              !isDepartmentValid ||
              !isPasswordValid ||
              !isConfirmPasswordValid ||
              !isPhoneValid ||
              !isUsnValid ||
              !isEmailValid
            }
          >
            {submitting ? 'Creating Account...' : `Create ${selectedRole} Account`}
          </button>

        </form>

        {/* Login Link */}

        <p className="register-footer">

          Already have an account?{' '}

          <a href="/login">
            Sign In
          </a>

        </p>

      </div>

    </div>
  );
}

export default Register;