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
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Check,
  X,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login({ onLoginSuccess }) {
  const { login, initializeAdmin } = useAuth();

  // First-time system initialization state
  const [systemStatus, setSystemStatus] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(true);

  // Sign In state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  // First-Time Master Admin Bootstrap state
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Field touch tracking for validation feedback
  const [touched, setTouched] = useState({
    loginEmail: false,
    loginPassword: false,
    adminName: false,
    adminEmail: false,
    adminPassword: false,
    adminConfirmPassword: false,
  });

  // Forgot password modal state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);

  // Feedback states
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  // Check system status on initial application load
  useEffect(() => {
    let isMounted = true;
    async function checkSystemAdminStatus() {
      setCheckingStatus(true);
      try {
        const res = await api.getSystemStatus();
        if (res.ok && res.data?.data) {
          if (isMounted) setSystemStatus(res.data.data);
        } else {
          // Fallback assume initialized if endpoint is not available
          if (isMounted) setSystemStatus({ has_system_admin: true, total_system_admins: 1 });
        }
      } catch (err) {
        console.warn('System status check fallback:', err);
        if (isMounted) setSystemStatus({ has_system_admin: true, total_system_admins: 1 });
      } finally {
        if (isMounted) setCheckingStatus(false);
      }
    }
    checkSystemAdminStatus();
    return () => {
      isMounted = false;
    };
  }, []);

  const markTouched = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const isLoginEmailValid = EMAIL_REGEX.test(loginEmail.trim());
  const isAdminEmailValid = EMAIL_REGEX.test(adminEmail.trim());
  const isAdminPasswordValid = adminPassword.length >= 8;
  const doAdminPasswordsMatch = adminPassword === adminConfirmPassword && adminPassword.length > 0;

  // Handle Standard Operator Sign In
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!loginEmail.trim()) {
      setError('Please provide your work email address.');
      markTouched('loginEmail');
      return;
    }
    if (!isLoginEmailValid) {
      setError('Please provide a valid corporate email address.');
      markTouched('loginEmail');
      return;
    }
    if (!loginPassword) {
      setError('Please enter your account password.');
      markTouched('loginPassword');
      return;
    }

    setLoading(true);
    try {
      const res = await login(loginEmail, loginPassword);
      if (!res.success) {
        setError(res.error || 'Authentication failed. Please verify credentials.');
        setLoading(false);
        return;
      }

      setSuccessMsg('Authentication successful. Redirecting to operational workspace...');
      if (onLoginSuccess) {
        onLoginSuccess();
      }
    } catch (err) {
      setError(err.message || 'An unexpected error occurred during sign-in.');
      setLoading(false);
    }
  };

  // Handle First-Time Master System Administrator Initialization
  const handleAdminInitSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!adminName.trim() || adminName.trim().length < 2) {
      setError('Please enter the System Administrator full name (minimum 2 characters).');
      markTouched('adminName');
      return;
    }
    if (!adminEmail.trim() || !isAdminEmailValid) {
      setError('Please provide a valid corporate email address for the master administrator.');
      markTouched('adminEmail');
      return;
    }
    if (adminPassword.length < 8) {
      setError('Master administrator password must be at least 8 characters.');
      markTouched('adminPassword');
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setError('Passwords do not match. Please verify both password fields.');
      markTouched('adminConfirmPassword');
      return;
    }

    setLoading(true);
    try {
      const res = await initializeAdmin({
        name: adminName.trim(),
        email: adminEmail.trim(),
        password: adminPassword.trim(),
      });

      if (!res.success) {
        setError(res.error || 'Failed to initialize System Administrator.');
        setLoading(false);
        return;
      }

      setSuccessMsg('Master System Administrator successfully initialized! Launching Control Tower...');
      if (onLoginSuccess) {
        onLoginSuccess();
      }
    } catch (err) {
      setError(err.message || 'System initialization failed.');
      setLoading(false);
    }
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

  const isFirstTimeSetup = systemStatus && !systemStatus.has_system_admin;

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
          maxWidth: '420px',
          maxHeight: '92vh',
          overflowY: 'auto',
          backgroundColor: 'rgba(255, 255, 255, 0.98)',
          backdropFilter: 'blur(24px)',
          borderRadius: '16px',
          border: isFirstTimeSetup ? '1.5px solid #F59E0B' : '1px solid rgba(226, 232, 240, 0.9)',
          boxShadow: isFirstTimeSetup
            ? '0 20px 45px -10px rgba(245, 158, 11, 0.25), 0 0 0 1px rgba(245, 158, 11, 0.15)'
            : '0 20px 45px -10px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(15, 23, 42, 0.03)',
          padding: '24px 26px',
          boxSizing: 'border-box',
          position: 'relative',
          zIndex: 10,
        }}
      >
        {/* Brand Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              backgroundColor: isFirstTimeSetup ? '#D97706' : '#0D5CE5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFFFFF',
              boxShadow: isFirstTimeSetup
                ? '0 4px 10px rgba(217, 119, 6, 0.35)'
                : '0 4px 10px rgba(13, 92, 229, 0.3)',
            }}
          >
            {isFirstTimeSetup ? <Sparkles size={20} /> : <Shield size={20} />}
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

        {/* First-Time Setup Banner (Only shown when 0 admins exist) */}
        {isFirstTimeSetup ? (
          <div
            style={{
              marginBottom: '16px',
              padding: '10px 12px',
              borderRadius: '10px',
              backgroundColor: '#FEF3C7',
              border: '1px solid #FCD34D',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
            }}
          >
            <ShieldAlert size={16} color="#B45309" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#92400E', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                First-Time System Initialization
              </div>
              <div style={{ fontSize: '11px', color: '#78350F', lineHeight: 1.4, marginTop: '2px' }}>
                No active System Administrator exists in PostgreSQL. Provision the root profile to secure the platform.
              </div>
            </div>
          </div>
        ) : null}

        {/* Heading & Subtitle */}
        <div style={{ marginBottom: '16px' }}>
          <h1
            style={{
              fontSize: '20px',
              fontWeight: 800,
              color: '#0F172A',
              margin: '0 0 4px 0',
              letterSpacing: '-0.3px',
            }}
          >
            {isFirstTimeSetup ? 'Initialize Master Administrator' : 'Operator Sign In'}
          </h1>
          <p
            style={{
              fontSize: '12px',
              color: '#64748B',
              margin: 0,
              lineHeight: 1.4,
            }}
          >
            {isFirstTimeSetup
              ? 'Establish primary authority and unlock role management governance.'
              : 'Enter corporate credentials to access your control tower workspace.'}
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
              alignItems: 'flex-start',
              gap: '8px',
              lineHeight: 1.4,
            }}
          >
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{error}</span>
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

        {/* FIRST-TIME SETUP: ROOT SYSTEM ADMIN CREATION FORM */}
        {isFirstTimeSetup ? (
          <form onSubmit={handleAdminInitSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <label
                htmlFor="admin-name"
                style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '3px' }}
              >
                Administrator Full Name
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '12px', color: '#94A3B8' }}>
                  <User size={14} />
                </span>
                <input
                  id="admin-name"
                  type="text"
                  required
                  autoFocus
                  value={adminName}
                  onBlur={() => markTouched('adminName')}
                  onChange={(e) => {
                    setAdminName(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="e.g. Master Administrator"
                  style={{
                    width: '100%',
                    height: '36px',
                    padding: '0 12px 0 34px',
                    borderRadius: '8px',
                    backgroundColor: '#F8FAFC',
                    border: touched.adminName && (!adminName.trim() || adminName.trim().length < 2) ? '1px solid #EF4444' : '1px solid #CBD5E1',
                    fontSize: '12.5px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-email"
                style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '3px' }}
              >
                Master Work Email
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '12px', color: '#94A3B8' }}>
                  <Mail size={14} />
                </span>
                <input
                  id="admin-email"
                  type="email"
                  required
                  value={adminEmail}
                  onBlur={() => markTouched('adminEmail')}
                  onChange={(e) => {
                    setAdminEmail(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="admin@controltower.corp"
                  style={{
                    width: '100%',
                    height: '36px',
                    padding: '0 12px 0 34px',
                    borderRadius: '8px',
                    backgroundColor: '#F8FAFC',
                    border: touched.adminEmail && !isAdminEmailValid ? '1px solid #EF4444' : '1px solid #CBD5E1',
                    fontSize: '12.5px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              {touched.adminEmail && adminEmail && !isAdminEmailValid && (
                <div style={{ fontSize: '10.5px', color: '#DC2626', marginTop: '2px' }}>
                  Please enter a valid work email format.
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label
                  htmlFor="admin-password"
                  style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '3px' }}
                >
                  Master Password
                </label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    id="admin-password"
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    value={adminPassword}
                    onBlur={() => markTouched('adminPassword')}
                    onChange={(e) => {
                      setAdminPassword(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="Min 8 chars"
                    style={{
                      width: '100%',
                      height: '36px',
                      padding: '0 28px 0 10px',
                      borderRadius: '8px',
                      backgroundColor: '#F8FAFC',
                      border: touched.adminPassword && !isAdminPasswordValid ? '1px solid #EF4444' : '1px solid #CBD5E1',
                      fontSize: '12.5px',
                      color: '#0F172A',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword(!showAdminPassword)}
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
                    {showAdminPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
                <div style={{ fontSize: '10px', color: isAdminPasswordValid ? '#16A34A' : '#64748B', marginTop: '2px' }}>
                  {isAdminPasswordValid ? '✓ Minimum length met' : `Min 8 chars (${adminPassword.length}/8)`}
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-confirm-password"
                  style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '3px' }}
                >
                  Confirm Password
                </label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    id="admin-confirm-password"
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    value={adminConfirmPassword}
                    onBlur={() => markTouched('adminConfirmPassword')}
                    onChange={(e) => {
                      setAdminConfirmPassword(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="Re-enter password"
                    style={{
                      width: '100%',
                      height: '36px',
                      padding: '0 10px',
                      borderRadius: '8px',
                      backgroundColor: '#F8FAFC',
                      border: touched.adminConfirmPassword && adminConfirmPassword && !doAdminPasswordsMatch ? '1px solid #EF4444' : '1px solid #CBD5E1',
                      fontSize: '12.5px',
                      color: '#0F172A',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                {adminConfirmPassword && (
                  <div style={{ fontSize: '10px', color: doAdminPasswordsMatch ? '#16A34A' : '#DC2626', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                    {doAdminPasswordsMatch ? (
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
                backgroundColor: '#D97706',
                color: '#FFFFFF',
                border: 'none',
                fontSize: '13px',
                fontWeight: 700,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 4px 14px rgba(217, 119, 6, 0.28)',
                transition: 'all 0.15s ease',
                marginTop: '4px',
              }}
              onMouseEnter={(e) => {
                if (!loading) e.currentTarget.style.backgroundColor = '#B45309';
              }}
              onMouseLeave={(e) => {
                if (!loading) e.currentTarget.style.backgroundColor = '#D97706';
              }}
            >
              <span>{loading ? 'Initializing Administrator...' : 'Initialize System & Launch Control Tower'}</span>
              <ArrowRight size={15} />
            </button>
          </form>
        ) : (
          /* STANDARD OPERATOR SIGN IN (Registration tab completely removed) */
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
                  onBlur={(e) => {
                    e.target.style.backgroundColor = '#F8FAFC';
                    e.target.style.borderColor = touched.loginEmail && loginEmail && !isLoginEmailValid ? '#EF4444' : '#CBD5E1';
                    e.target.style.boxShadow = 'none';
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

            {/* Note clarifying internal provisioning */}
            <div
              style={{
                backgroundColor: '#F8FAFC',
                borderRadius: '8px',
                border: '1px solid #E2E8F0',
                padding: '8px 10px',
                fontSize: '11px',
                color: '#64748B',
                lineHeight: 1.4,
                textAlign: 'center',
              }}
            >
              New operator profiles are provisioned internally by a System Administrator from inside{' '}
              <strong style={{ color: '#334155' }}>User & Access (RBAC Directory)</strong>.
            </div>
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
                    marginBottom: '16px',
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
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      color: '#475569',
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
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: '#0D5CE5',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: forgotLoading ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {forgotLoading ? 'Sending...' : 'Send Reset Link'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
