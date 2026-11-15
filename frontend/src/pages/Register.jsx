import { useState } from 'react';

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

function Register() {
  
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
    { name: 'HOD', icon: Building2 },
    { name: 'Management', icon: BriefcaseBusiness },
  ];

  // Handle role selection
  const handleRoleChange = (role) => {
    setSelectedRole(role);
    setDepartment('');
  };

  // Registration validation
  const handleRegister = (e) => {
    e.preventDefault();

    const formData = new FormData(e.target);

    const enteredFullName = (formData.get('fullName') || '').trim();
    const enteredDepartment = formData.get('department');

    const enteredPassword = formData.get('password');
    const enteredConfirmPassword = formData.get('confirmPassword');

    const enteredUSN = (formData.get('usn') || '')
      .trim()
      .toUpperCase();

    const enteredPhone = formData.get('phone');

    const enteredEmail = (formData.get('email') || '').trim();

    // Full Name validation
    if (!enteredFullName) {
      alert('Please enter your full name!');
      return;
    }

    // Department validation
    if (!enteredDepartment) {
      alert('Please select your department!');
      return;
    }

    // Email validation
    if (
      selectedRole !== 'Student' &&
      !emailPattern.test(enteredEmail)
    ) {
      alert('Please enter a valid official email address!');
      return;
    }

    // USN validation
    if (
      selectedRole === 'Student' &&
      !usnPattern.test(enteredUSN)
    ) {
      alert(
        'Invalid USN! Please enter your USN in the format 1BI24CS001.'
      );
      return;
    }

    // Phone number validation
    if (enteredPhone && !/^[0-9]{10}$/.test(enteredPhone)) {
      alert('Please enter a valid 10-digit phone number!');
      return;
    }

    // Password matching validation
    if (enteredPassword !== enteredConfirmPassword) {
      alert('Passwords do not match. Please try again!');
      return;
    }

    // Password length validation
    if (enteredPassword.length < 8) {
      alert('Password must contain at least 8 characters!');
      return;
    }

    alert('All validations successful!');

    // Actual account creation will be implemented
    // when we connect the backend and database.
  };

  return (
    <div className="register-page">

      <div className="register-card">

        <a href="/login" className="register-back">
          <ArrowLeft size={17} />
          Back to Login
        </a>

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

          {/* Create Account Button */}

          <button
            type="submit"
            className="register-submit"
            disabled={
              !isFullNameValid ||
              !isDepartmentValid ||
              !isPasswordValid ||
              !isConfirmPasswordValid ||
              !isPhoneValid ||
              !isUsnValid ||
              !isEmailValid
            }
          >
            Create {selectedRole} Account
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