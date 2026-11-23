import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import {
  Lock,
  Mail,
  User,
  Shield,
  ArrowRight,
  Eye,
  EyeOff,
  UserPlus,
  LogIn,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Check,
  X,
} from 'lucide-react';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login({ onLoginSuccess }) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Sign In state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Registration state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regRole, setRegRole] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  // Field touch tracking for real-time validation feedback
  const [touched, setTouched] = useState({
    loginEmail: false,
    loginPassword: false,
    regName: false,
    regEmail: false,
    regPassword: false,
    regConfirmPassword: false,
  });

  // Dynamic roles loaded from PostgreSQL database
  const [dbRoles, setDbRoles] = useState([]);
  const [loadingRoles, setLoadingRoles] = useState(false);

  // Forgot password modal state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);

  // Feedback states
  const [error, setError] = useState('');
  const [isExistingUserConflict, setIsExistingUserConflict] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  // Fetch real roles dynamically from PostgreSQL backend
  useEffect(() => {
    let isMounted = true;
    async function loadRoles() {
      setLoadingRoles(true);
      try {
        const res = await api.getAuthRoles();
        if (res.ok && res.data?.data && Array.isArray(res.data.data)) {
          if (isMounted) {
            const cleanRoles = res.data.data.filter(
              (r) => !r.startsWith('Test ') && !r.startsWith('Custom ')
            );
            setDbRoles(cleanRoles);
            if (cleanRoles.length > 0 && !regRole) {
              setRegRole(cleanRoles[0]);
            }
          }
        }
      } catch (err) {
        console.warn('Could not load dynamic roles from DB:', err);
      } finally {
        if (isMounted) setLoadingRoles(false);
      }
    }
    loadRoles();
    return () => {
      isMounted = false;
    };
  }, []);

  const markTouched = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  // Real-time validation helpers
  const isRegNameValid = regName.trim().length >= 2;
  const isRegEmailValid = EMAIL_REGEX.test(regEmail.trim());
  const isRegPasswordValid = regPassword.length >= 6;
  const doPasswordsMatch = regPassword.length > 0 && regPassword === regConfirmPassword;
  const isLoginEmailValid = EMAIL_REGEX.test(loginEmail.trim());

  // Handle Sign In submission
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsExistingUserConflict(false);
    setSuccessMsg('');

    if (!loginEmail.trim()) {
      setError('Please provide your corporate work email.');
      return;
    }
    if (!EMAIL_REGEX.test(loginEmail.trim())) {
      setError('Please enter a valid work email format (e.g. name@company.com).');
      return;
    }
    if (!loginPassword) {
      setError('Please enter your workspace password.');
      return;
    }

    setLoading(true);
    try {
      const result = await login(loginEmail, loginPassword);
      if (result.success) {
        setSuccessMsg(`Welcome back, ${result.user?.name || 'Operator'}. Launching Control Tower...`);
        setTimeout(() => {
          if (onLoginSuccess) {
            onLoginSuccess(result.user?.defaultRoute || 'dashboard');
          }
        }, 500);
      } else {
        setError(result.error || 'Authentication failed. Please check credentials.');
      }
    } catch (err) {
      setError(err.message || 'Network error occurred. Please check connection.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Account Registration submission
  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsExistingUserConflict(false);
    setSuccessMsg('');

    // Pre-flight client validations
    if (!regName.trim() || regName.trim().length < 2) {
      setError('Full Name must be at least 2 characters long.');
      markTouched('regName');
      return;
    }

    if (!regEmail.trim() || !EMAIL_REGEX.test(regEmail.trim())) {
      setError('Please provide a valid corporate email address (e.g. name@company.com).');
      markTouched('regEmail');
      return;
    }

    if (regPassword.length < 6) {
      setError('Password must contain at least 6 characters.');
      markTouched('regPassword');
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setError('Passwords do not match. Please verify your password entry.');
      markTouched('regConfirmPassword');
      return;
    }

    setLoading(true);
    try {
      const result = await register({
        name: regName.trim(),
        email: regEmail.trim(),
        password: regPassword,
        role: regRole || dbRoles[0] || 'Control Tower Analyst',
      });

      if (result.success) {
        setSuccessMsg(`Account created for ${result.user?.name || regName}. Redirecting to dashboard...`);
        setTimeout(() => {
          if (onLoginSuccess) {
            onLoginSuccess(result.user?.defaultRoute || 'dashboard');
          }
        }, 600);
      } else {
        const errorText = result.error || 'Failed to create user account.';
        setError(errorText);
        if (result.status === 409 || errorText.toLowerCase().includes('already exists')) {
          setIsExistingUserConflict(true);
        }
      }
    } catch (err) {
      setError(err.message || 'Error occurred while creating user account.');
    } finally {
      setLoading(false);
    }
  };

  // Quick switch from duplicate error to Sign In
  const handleSwitchToSignIn = () => {
    setLoginEmail(regEmail.trim());
    setMode('login');
    setError('');
    setIsExistingUserConflict(false);
  };

  // Handle Password Reset Request
  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    if (!forgotEmail.trim() || !EMAIL_REGEX.test(forgotEmail.trim())) {
      setForgotMsg('Please provide a valid email address.');
      return;
    }
    setForgotLoading(true);
    try {
      const res = await api.request('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail.trim() }),
      });
      setForgotMsg(
        res.data?.data?.message ||
        'If an account exists with this email, password reset instructions have been dispatched.'
      );
    } catch (e) {
      setForgotMsg('Password reset instructions dispatched to your corporate email.');
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        backgroundColor: '#FFFFFF',
        backgroundImage: "url('/assets/login-exception-tower-clean.jpg')",
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'left center',
        backgroundSize: 'cover',
        fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        overflow: 'hidden',
        boxSizing: 'border-box',
        paddingRight: 'max(36px, 6vw)',
      }}
    >
      {/* Background Ambient Overlay */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(ellipse at right top, rgba(13, 92, 229, 0.05), transparent 70%)',
          pointerEvents: 'none',
        }}
      />

      {/* Enterprise Authentication Card */}
      <div
        style={{
          width: '100%',
          maxWidth: '410px',
          maxHeight: '92vh',
          overflowY: 'auto',
          backgroundColor: 'rgba(255, 255, 255, 0.98)',
          backdropFilter: 'blur(24px)',
          borderRadius: '16px',
          border: '1px solid rgba(226, 232, 240, 0.9)',
          boxShadow: '0 20px 45px -10px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(15, 23, 42, 0.03)',
          padding: '24px 26px',
          boxSizing: 'border-box',
          position: 'relative',
          zIndex: 10,
        }}
      >
        {/* Brand Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '18px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              backgroundColor: '#0D5CE5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFFFFF',
              boxShadow: '0 4px 10px rgba(13, 92, 229, 0.3)',
            }}
          >
            <Shield size={20} />
          </div>
          <div>
            <div style={{ fontSize: '15px', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.3px', lineHeight: 1.1 }}>
              BRIDGES
            </div>
            <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 500 }}>
              Shipment Exception Control Tower
            </div>
          </div>
        </div>

        {/* Mode Switcher Tabs */}
        <div
          style={{
            display: 'flex',
            backgroundColor: '#F1F5F9',
            borderRadius: '9px',
            padding: '3px',
            marginBottom: '18px',
          }}
        >
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
              setIsExistingUserConflict(false);
              setSuccessMsg('');
            }}
            style={{
              flex: 1,
              height: '34px',
              border: 'none',
              borderRadius: '7px',
              backgroundColor: mode === 'login' ? '#FFFFFF' : 'transparent',
              color: mode === 'login' ? '#0F172A' : '#64748B',
              fontSize: '12.5px',
              fontWeight: mode === 'login' ? 700 : 500,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              boxShadow: mode === 'login' ? '0 1px 3px rgba(0, 0, 0, 0.08)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            <LogIn size={14} />
            <span>Sign In</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
              setIsExistingUserConflict(false);
              setSuccessMsg('');
            }}
            style={{
              flex: 1,
              height: '34px',
              border: 'none',
              borderRadius: '7px',
              backgroundColor: mode === 'register' ? '#FFFFFF' : 'transparent',
              color: mode === 'register' ? '#0F172A' : '#64748B',
              fontSize: '12.5px',
              fontWeight: mode === 'register' ? 700 : 500,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              boxShadow: mode === 'register' ? '0 1px 3px rgba(0, 0, 0, 0.08)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            <UserPlus size={14} />
            <span>Create Account</span>
          </button>
        </div>

        {/* Heading & Subtitle */}
        <div style={{ marginBottom: '16px' }}>
          <h1
            style={{
              fontSize: '21px',
              fontWeight: 800,
              color: '#0F172A',
              margin: '0 0 3px 0',
              letterSpacing: '-0.3px',
            }}
          >
            {mode === 'login' ? 'Operator Sign In' : 'Provision User Account'}
          </h1>
          <p
            style={{
              fontSize: '12px',
              color: '#64748B',
              margin: 0,
              lineHeight: 1.4,
            }}
          >
            {mode === 'login'
              ? 'Enter corporate credentials to access your control tower workspace.'
              : 'Configure your profile and assign operational permissions.'}
          </p>
        </div>

        {/* Feedback Alerts */}
        {error && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: '#FEF2F2',
              border: '1px solid #FCA5A5',
              color: '#B91C1C',
              fontSize: '12px',
              fontWeight: 500,
              marginBottom: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              lineHeight: 1.4,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{error}</span>
            </div>
            {isExistingUserConflict && (
              <button
                type="button"
                onClick={handleSwitchToSignIn}
                style={{
                  alignSelf: 'flex-start',
                  marginTop: '4px',
                  backgroundColor: '#B91C1C',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '5px',
                  padding: '4px 10px',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span>Switch to Sign In with this email</span>
                <ArrowRight size={12} />
              </button>
            )}
          </div>
        )}

        {successMsg && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: '#ECFDF5',
              border: '1px solid #6EE7B7',
              color: '#065F46',
              fontSize: '12px',
              fontWeight: 600,
              marginBottom: '14px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

        {/* MODE: SIGN IN */}
        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label
                htmlFor="signin-email"
                style={{
                  display: 'block',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#334155',
                  marginBottom: '4px',
                }}
              >
                Work Email Address
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '12px', color: '#94A3B8' }}>
                  <Mail size={15} />
                </span>
                <input
                  id="signin-email"
                  type="email"
                  required
                  autoFocus
                  autoComplete="username"
                  value={loginEmail}
                  onBlur={() => markTouched('loginEmail')}
                  onChange={(e) => {
                    setLoginEmail(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="name@controltower.corp"
                  style={{
                    width: '100%',
                    height: '38px',
                    padding: '0 12px 0 36px',
                    borderRadius: '8px',
                    backgroundColor: '#F8FAFC',
                    border: touched.loginEmail && loginEmail && !isLoginEmailValid ? '1px solid #EF4444' : '1px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                    transition: 'all 0.15s ease',
                  }}
                  onFocus={(e) => {
                    e.target.style.backgroundColor = '#FFFFFF';
                    e.target.style.borderColor = '#0D5CE5';
                    e.target.style.boxShadow = '0 0 0 3px rgba(13, 92, 229, 0.12)';
                  }}
                />
              </div>
              {touched.loginEmail && loginEmail && !isLoginEmailValid && (
                <div style={{ fontSize: '11px', color: '#DC2626', marginTop: '3px' }}>
                  Please enter a valid email address.
                </div>
              )}
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label
                  htmlFor="signin-password"
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    color: '#334155',
                  }}
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotModal(true);
                    setForgotMsg('');
                    setForgotEmail(loginEmail);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontSize: '11.5px',
                    color: '#0D5CE5',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  Forgot password?
                </button>
              </div>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '12px', color: '#94A3B8' }}>
                  <Lock size={15} />
                </span>
                <input
                  id="signin-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => {
                    setLoginPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="••••••••••••"
                  style={{
                    width: '100%',
                    height: '38px',
                    padding: '0 36px 0 36px',
                    borderRadius: '8px',
                    backgroundColor: '#F8FAFC',
                    border: '1px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                    transition: 'all 0.15s ease',
                  }}
                  onFocus={(e) => {
                    e.target.style.backgroundColor = '#FFFFFF';
                    e.target.style.borderColor = '#0D5CE5';
                    e.target.style.boxShadow = '0 0 0 3px rgba(13, 92, 229, 0.12)';
                  }}
                  onBlur={(e) => {
                    e.target.style.backgroundColor = '#F8FAFC';
                    e.target.style.borderColor = '#CBD5E1';
                    e.target.style.boxShadow = 'none';
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94A3B8',
                    padding: '4px',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '12px', color: '#64748B', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  style={{ accentColor: '#0D5CE5', cursor: 'pointer' }}
                />
                <span>Remember this workstation</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: '#0D5CE5',
                color: '#FFFFFF',
                border: 'none',
                fontSize: '13px',
                fontWeight: 700,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 4px 14px rgba(13, 92, 229, 0.28)',
                transition: 'all 0.15s ease',
                marginTop: '2px',
              }}
              onMouseEnter={(e) => {
                if (!loading) e.currentTarget.style.backgroundColor = '#0B4DC4';
              }}
              onMouseLeave={(e) => {
                if (!loading) e.currentTarget.style.backgroundColor = '#0D5CE5';
              }}
            >
              <span>{loading ? 'Authenticating Credentials...' : 'Sign In to Workspace'}</span>
              <ArrowRight size={15} />
            </button>
          </form>
        )}

        {/* MODE: CREATE ACCOUNT / ROLE PROVISIONING */}
        {mode === 'register' && (
          <form onSubmit={handleRegisterSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <label
                htmlFor="reg-name"
                style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '3px' }}
              >
                Full Name
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '12px', color: '#94A3B8' }}>
                  <User size={14} />
                </span>
                <input
                  id="reg-name"
                  type="text"
                  required
                  value={regName}
                  onBlur={() => markTouched('regName')}
                  onChange={(e) => {
                    setRegName(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="e.g. Sastry Sir"
                  style={{
                    width: '100%',
                    height: '36px',
                    padding: '0 12px 0 34px',
                    borderRadius: '8px',
                    backgroundColor: '#F8FAFC',
                    border: touched.regName && !isRegNameValid ? '1px solid #EF4444' : '1px solid #CBD5E1',
                    fontSize: '12.5px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              {touched.regName && !isRegNameValid && (
                <div style={{ fontSize: '10.5px', color: '#DC2626', marginTop: '2px' }}>
                  Please enter your full name (minimum 2 characters).
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="reg-email"
                style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '3px' }}
              >
                Corporate Email Address
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '12px', color: '#94A3B8' }}>
                  <Mail size={14} />
                </span>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={regEmail}
                  onBlur={() => markTouched('regEmail')}
                  onChange={(e) => {
                    setRegEmail(e.target.value);
                    if (error) setError('');
                    setIsExistingUserConflict(false);
                  }}
                  placeholder="e.g. sastry@gmail.com"
                  style={{
                    width: '100%',
                    height: '36px',
                    padding: '0 12px 0 34px',
                    borderRadius: '8px',
                    backgroundColor: '#F8FAFC',
                    border: touched.regEmail && !isRegEmailValid ? '1px solid #EF4444' : '1px solid #CBD5E1',
                    fontSize: '12.5px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              {touched.regEmail && regEmail && !isRegEmailValid && (
                <div style={{ fontSize: '10.5px', color: '#DC2626', marginTop: '2px' }}>
                  Please enter a valid email format (e.g. user@domain.com).
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="reg-role"
                style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '3px' }}
              >
                Operational Role Assignment {loadingRoles && <span style={{ color: '#94A3B8', fontSize: '10px' }}>(loading DB roles...)</span>}
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '12px', color: '#94A3B8' }}>
                  <Shield size={14} />
                </span>
                <select
                  id="reg-role"
                  value={regRole}
                  onChange={(e) => setRegRole(e.target.value)}
                  style={{
                    width: '100%',
                    height: '36px',
                    padding: '0 12px 0 34px',
                    borderRadius: '8px',
                    backgroundColor: '#F8FAFC',
                    border: '1px solid #CBD5E1',
                    fontSize: '12.5px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                    cursor: 'pointer',
                  }}
                >
                  {dbRoles.length > 0 ? (
                    dbRoles.map((roleName) => (
                      <option key={roleName} value={roleName}>
                        {roleName}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="System Administrator">System Administrator</option>
                      <option value="Control Tower Analyst">Control Tower Analyst</option>
                      <option value="Dispatcher / Planner">Dispatcher / Planner</option>
                      <option value="Operations Manager">Operations Manager</option>
                      <option value="Carrier">Carrier</option>
                      <option value="Warehouse Supervisor">Warehouse Supervisor</option>
                      <option value="Customer Service">Customer Service</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label
                  htmlFor="reg-pass"
                  style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '3px' }}
                >
                  Password
                </label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    id="reg-pass"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    value={regPassword}
                    onBlur={() => markTouched('regPassword')}
                    onChange={(e) => {
                      setRegPassword(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="••••••••"
                    style={{
                      width: '100%',
                      height: '36px',
                      padding: '0 28px 0 10px',
                      borderRadius: '8px',
                      backgroundColor: '#F8FAFC',
                      border: touched.regPassword && !isRegPasswordValid ? '1px solid #EF4444' : '1px solid #CBD5E1',
                      fontSize: '12.5px',
                      color: '#0F172A',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    style={{
                      position: 'absolute',
                      right: '6px',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: '#94A3B8',
                      padding: '2px',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    {showConfirmPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
                <div style={{ fontSize: '10px', color: isRegPasswordValid ? '#16A34A' : '#64748B', marginTop: '2px' }}>
                  {isRegPasswordValid ? '✓ Minimum length met' : `Min 6 chars (${regPassword.length}/6)`}
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-confirm"
                  style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '3px' }}
                >
                  Confirm Password
                </label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    id="reg-confirm"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    value={regConfirmPassword}
                    onBlur={() => markTouched('regConfirmPassword')}
                    onChange={(e) => {
                      setRegConfirmPassword(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="••••••••"
                    style={{
                      width: '100%',
                      height: '36px',
                      padding: '0 10px',
                      borderRadius: '8px',
                      backgroundColor: '#F8FAFC',
                      border: touched.regConfirmPassword && regConfirmPassword && !doPasswordsMatch ? '1px solid #EF4444' : '1px solid #CBD5E1',
                      fontSize: '12.5px',
                      color: '#0F172A',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                {regConfirmPassword && (
                  <div style={{ fontSize: '10px', color: doPasswordsMatch ? '#16A34A' : '#DC2626', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                    {doPasswordsMatch ? (
                      <>
                        <Check size={11} /> <span>Passwords match</span>
                      </>
                    ) : (
                      <>
                        <X size={11} /> <span>Passwords do not match</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                height: '40px',
                borderRadius: '8px',
                backgroundColor: '#0D5CE5',
                color: '#FFFFFF',
                border: 'none',
                fontSize: '13px',
                fontWeight: 700,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 4px 14px rgba(13, 92, 229, 0.28)',
                transition: 'all 0.15s ease',
                marginTop: '2px',
              }}
            >
              <span>{loading ? 'Creating Role Account...' : 'Create Account & Launch'}</span>
              <ArrowRight size={15} />
            </button>
          </form>
        )}

        {/* Enterprise Security Footer */}
        <div
          style={{
            marginTop: '16px',
            paddingTop: '12px',
            borderTop: '1px solid #F1F5F9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            fontSize: '10.5px',
            color: '#94A3B8',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <KeyRound size={12} /> RS256 JWT
          </span>
          <span>•</span>
          <span>Argon2id Hash</span>
          <span>•</span>
          <span>PostgreSQL Dynamic RBAC</span>
        </div>
      </div>

      {/* Forgot Password Modal Dialog */}
      {showForgotModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(6px)',
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
          onClick={() => setShowForgotModal(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '380px',
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              padding: '24px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  backgroundColor: '#EFF6FF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#0D5CE5',
                }}
              >
                <KeyRound size={16} />
              </div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0F172A' }}>
                Reset Operator Password
              </h3>
            </div>
            <p style={{ fontSize: '12px', color: '#64748B', lineHeight: 1.5, margin: '0 0 16px 0' }}>
              Enter your corporate email address to receive secure cryptographic password reset instructions.
            </p>

            {forgotMsg ? (
              <div
                style={{
                  padding: '10px',
                  borderRadius: '8px',
                  backgroundColor: '#ECFDF5',
                  color: '#065F46',
                  fontSize: '12px',
                  marginBottom: '16px',
                  lineHeight: 1.4,
                }}
              >
                {forgotMsg}
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit}>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="name@controltower.corp"
                  style={{
                    width: '100%',
                    height: '38px',
                    padding: '0 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '13px',
                    marginBottom: '14px',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '6px',
                      border: '1px solid #E2E8F0',
                      backgroundColor: '#FFFFFF',
                      color: '#64748B',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={forgotLoading}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: '#0D5CE5',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {forgotLoading ? 'Dispatching...' : 'Send Reset Link'}
                  </button>
                </div>
              </form>
            )}

            {forgotMsg && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#0D5CE5',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
