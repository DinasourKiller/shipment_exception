import React, { useState, useEffect, useRef } from 'react';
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
  ShieldAlert,
  Sparkles,
  Truck,
  Activity,
  ThermometerSnowflake,
} from 'lucide-react';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SHOWCASE_SLIDES = [
  {
    badge: 'Live Telemetry',
    title: 'Corridor Exception Triage',
    metricLabel: 'SLA Resolution',
    metricPct: 94,
    metricColor: '#10B981',
    tag: 'Active Monitoring',
    headline: 'Make exception triage faster and organized with BRIDGES',
  },
  {
    badge: 'Cold-Chain Guard',
    title: 'Thermal Excursion Shield',
    metricLabel: 'Fleet Compliance',
    metricPct: 98,
    metricColor: '#0F172A',
    tag: 'IoT Telemetry',
    headline: 'Protect temperature-sensitive freight across every corridor',
  },
  {
    badge: 'Automated Recovery',
    title: 'Spot Carrier Dispatch',
    metricLabel: 'On-Time Recovery',
    metricPct: 91,
    metricColor: '#6366F1',
    tag: 'Control Tower',
    headline: 'Coordinate carriers, warehouses, and SLAs in one workspace',
  },
];

export default function Login({ onLoginSuccess }) {
  const { login, loginWithSsoCallback, initializeAdmin } = useAuth();
  const [ssoProviders, setSsoProviders] = useState([
    { provider: 'google', display_name: 'Google', configured: false },
  ]);
  const [ssoLoadingProvider, setSsoLoadingProvider] = useState(null);
  const ssoCallbackStartedRef = useRef(false);

  // First-time system initialization state
  const [systemStatus, setSystemStatus] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(true);

  // Sign In state (pre-fill remembered workstation email if enabled)
  const [rememberMe, setRememberMe] = useState(() => {
    return localStorage.getItem('BRIDGES_REMEMBER_WORKSTATION') !== 'false';
  });
  const [loginEmail, setLoginEmail] = useState(() => {
    const shouldRemember = localStorage.getItem('BRIDGES_REMEMBER_WORKSTATION') !== 'false';
    return shouldRemember ? localStorage.getItem('BRIDGES_REMEMBERED_EMAIL') || '' : '';
  });
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-Time Master Admin Bootstrap state
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Showcase carousel slide state
  const [activeSlide, setActiveSlide] = useState(0);

  // Field touch tracking for validation feedback
  const [touched, setTouched] = useState({
    loginEmail: false,
    loginPassword: false,
    adminName: false,
    adminEmail: false,
    adminPassword: false,
    adminConfirmPassword: false,
  });

  // Forgot / Reset password modal state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [resetMode, setResetMode] = useState('request'); // 'request' | 'confirm'
  const [resetTokenInput, setResetTokenInput] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');

  // Feedback states
  const [error, setError] = useState('');
  const [serverFieldError, setServerFieldError] = useState({ field: null, message: '' });
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  // Ensure Login page always renders in its original crisp Light theme
  useEffect(() => {
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-design');
  }, []);

  // Auto-rotate showcase slide every 5s
  useEffect(() => {
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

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

  // Load Customer SSO providers & handle OAuth/OIDC callback query parameters
  useEffect(() => {
    let active = true;
    api.getSsoProviders().then((res) => {
      if (active && res.ok && Array.isArray(res.data?.data)) {
        const googleOnly = res.data.data.filter((p) => p.provider === 'google');
        if (googleOnly.length > 0) {
          setSsoProviders(googleOnly);
        }
      }
    });

    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const oauthError = params.get('error');
    const resetTokenParam = params.get('reset_token');

    if (resetTokenParam) {
      setResetTokenInput(resetTokenParam);
      setResetMode('confirm');
      setForgotMsg('');
      setForgotError('');
      setShowForgotModal(true);
      window.history.replaceState({}, document.title, window.location.pathname || '/');
    }

    if (oauthError) {
      setError(`Customer SSO failed: ${params.get('error_description') || oauthError}`);
      window.history.replaceState({}, document.title, window.location.pathname);
      return;
    }

    if (code && state && !ssoCallbackStartedRef.current) {
      ssoCallbackStartedRef.current = true;
      let pending = null;
      try {
        pending = JSON.parse(sessionStorage.getItem('BRIDGES_SSO_PENDING') || 'null');
      } catch (e) {
        pending = null;
      }
      sessionStorage.removeItem('BRIDGES_SSO_PENDING');
      const cleanPath = window.location.pathname.replace(/\/oauth\/v2\/callback\/?$/, '') || '/';
      window.history.replaceState({}, document.title, cleanPath);

      if (pending?.provider && pending?.redirectUri) {
        setSsoLoadingProvider(pending.provider);
        loginWithSsoCallback({
          provider: pending.provider,
          code,
          state,
          redirectUri: pending.redirectUri,
        }).then((res) => {
          setSsoLoadingProvider(null);
          if (!res.success) {
            setError(res.error || 'Customer SSO sign-in failed.');
          } else if (onLoginSuccess) {
            onLoginSuccess(res.user?.defaultRoute || 'customer_home');
          }
        });
      }
    }

    return () => {
      active = false;
    };
  }, []);

  const handleCustomerSsoStart = async (provider) => {
    setError('');
    setServerFieldError({ field: null, message: '' });
    setSuccessMsg('');
    setSsoLoadingProvider(provider);
    const basePath = window.location.pathname
      .replace(/\/oauth\/v2\/callback\/?$/, '')
      .replace(/\/$/, '');
    const redirectUri = `${window.location.origin}${basePath}/oauth/v2/callback`;
    try {
      const res = await api.authorizeSso(provider, redirectUri);
      if (!res.ok || !res.data?.data?.authorization_url) {
        const msg =
          res.data?.error?.message ||
          res.data?.detail ||
          `${provider} Customer SSO is not configured on this server.`;
        setError(msg);
        setSsoLoadingProvider(null);
        return;
      }
      sessionStorage.setItem(
        'BRIDGES_SSO_PENDING',
        JSON.stringify({ provider, redirectUri })
      );
      window.location.assign(res.data.data.authorization_url);
    } catch (err) {
      setError(err.message || 'Failed to initiate Customer SSO.');
      setSsoLoadingProvider(null);
    }
  };

  const markTouched = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const isLoginEmailValid = EMAIL_REGEX.test(loginEmail.trim());
  const isLoginPasswordValid = loginPassword.trim().length >= 6;
  const loginEmailError = !touched.loginEmail
    ? (serverFieldError.field === 'email' ? serverFieldError.message : '')
    : !loginEmail.trim()
      ? 'Work email address is required.'
      : !isLoginEmailValid
        ? 'Please enter a valid corporate email address.'
        : serverFieldError.field === 'email'
          ? serverFieldError.message
          : '';
  const loginPasswordError = !touched.loginPassword
    ? (serverFieldError.field === 'password' ? serverFieldError.message : '')
    : !loginPassword.trim()
      ? 'Password is required.'
      : loginPassword.length < 6
        ? 'Password must be at least 6 characters.'
        : serverFieldError.field === 'password'
          ? serverFieldError.message
          : '';

  const isAdminEmailValid = EMAIL_REGEX.test(adminEmail.trim());
  const isStrongPassword = (pw) =>
    pw.length >= 8 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw);
  const isAdminPasswordValid = isStrongPassword(adminPassword);
  const doAdminPasswordsMatch = adminPassword === adminConfirmPassword && adminPassword.length > 0;

  // Handle Remember checkbox toggle immediately in localStorage preference
  const handleRememberChange = (checked) => {
    setRememberMe(checked);
    localStorage.setItem('BRIDGES_REMEMBER_WORKSTATION', checked ? 'true' : 'false');
    if (!checked) {
      localStorage.removeItem('BRIDGES_REMEMBERED_EMAIL');
    }
  };

  // Handle Standard Operator Sign In
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setServerFieldError({ field: null, message: '' });
    setSuccessMsg('');

    if (!loginEmail.trim()) {
      setError('Please provide your work email address.');
      setTouched((prev) => ({ ...prev, loginEmail: true, loginPassword: !loginPassword.trim() ? true : prev.loginPassword }));
      return;
    }
    if (!isLoginEmailValid) {
      setError('Please provide a valid corporate email address.');
      markTouched('loginEmail');
      return;
    }
    if (!loginPassword.trim()) {
      setError('Please enter your account password.');
      markTouched('loginPassword');
      return;
    }
    if (loginPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      markTouched('loginPassword');
      return;
    }

    setLoading(true);
    try {
      const res = await login(loginEmail, loginPassword, rememberMe);
      if (!res.success) {
        const msg = res.error || 'Authentication failed. Please verify credentials.';
        const lower = msg.toLowerCase();
        if (lower.includes('no account') || lower.includes('email') || lower.includes('inactive')) {
          setServerFieldError({ field: 'email', message: msg });
        } else if (lower.includes('password')) {
          setServerFieldError({ field: 'password', message: msg });
        }
        setError(msg);
        setLoading(false);
        return;
      }

      setSuccessMsg('Authentication successful. Redirecting to workspace...');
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
    setServerFieldError({ field: null, message: '' });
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
    if (!isAdminPasswordValid) {
      setError('Password must be at least 8 characters and include uppercase, lowercase, and a number.');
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

      setSuccessMsg('Master System Administrator initialized! Launching Control Tower...');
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
    setForgotError('');
    if (!forgotEmail.trim() || !EMAIL_REGEX.test(forgotEmail.trim())) {
      setForgotError('Please provide a valid email address.');
      return;
    }
    setForgotLoading(true);
    try {
      const res = await api.request('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({
          email: forgotEmail.trim(),
          reset_base_url: window.location.origin,
        }),
      });
      if (!res.ok) {
        setForgotError(res.data?.error?.message || 'Unable to process password reset request.');
      } else {
        setForgotMsg(
          res.data?.data?.message ||
          'If an account exists with this email, password reset instructions have been dispatched.'
        );
      }
    } catch (e) {
      setForgotError('Network error while requesting password reset.');
    } finally {
      setForgotLoading(false);
    }
  };

  // Handle Password Reset Completion (Token + New Password)
  const handleResetConfirmSubmit = async (e) => {
    e.preventDefault();
    setForgotError('');
    if (!resetTokenInput.trim() || resetTokenInput.trim().length < 16) {
      setForgotError('Please enter a valid password reset token.');
      return;
    }
    if (!isStrongPassword(resetNewPassword)) {
      setForgotError('New password must be at least 8 characters and include uppercase, lowercase, and a number.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setForgotError('Passwords do not match.');
      return;
    }
    setForgotLoading(true);
    try {
      const res = await api.request('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          token: resetTokenInput.trim(),
          new_password: resetNewPassword,
        }),
      });
      if (!res.ok) {
        setForgotError(res.data?.error?.message || 'Invalid or expired password reset token.');
      } else {
        setForgotMsg(
          res.data?.data?.message || 'Password has been reset successfully. You can now sign in.'
        );
        setResetTokenInput('');
        setResetNewPassword('');
        setResetConfirmPassword('');
      }
    } catch (e) {
      setForgotError('Network error while resetting password.');
    } finally {
      setForgotLoading(false);
    }
  };

  const isFirstTimeSetup = systemStatus && !systemStatus.has_system_admin;
  const slide = SHOWCASE_SLIDES[activeSlide];

  return (
    <div
      className="login-page"
      style={{
        width: '100%',
        height: '100%',
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: '#FFFFFF',
        fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        padding: '20px',
        gap: '20px',
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      {/* LEFT COLUMN: Clean Centered Authentication Form */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          height: '100%',
          padding: '12px 24px',
          overflowY: 'auto',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ width: '100%', maxWidth: '370px' }}>
          {/* Brand Logo Mark */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              marginBottom: '18px',
            }}
          >
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '11px',
                backgroundColor: isFirstTimeSetup ? '#D97706' : '#0F172A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#FFFFFF',
                boxShadow: '0 4px 12px rgba(15, 23, 42, 0.14)',
              }}
            >
              {isFirstTimeSetup ? <Sparkles size={18} /> : <Shield size={18} />}
            </div>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.3px', lineHeight: 1.1 }}>
                BRIDGES
              </div>
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 500 }}>
                Shipment Exception Control Tower
              </div>
            </div>
          </div>

          {/* First-Time Setup Banner (Only shown when 0 admins exist) */}
          {isFirstTimeSetup && (
            <div
              style={{
                marginBottom: '16px',
                padding: '10px 14px',
                borderRadius: '14px',
                backgroundColor: '#FEF3C7',
                border: '1px solid #FCD34D',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
              }}
            >
              <ShieldAlert size={16} color="#B45309" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <div style={{ fontSize: '11px', fontWeight: 800, color: '#92400E', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                  First-Time System Initialization
                </div>
                <div style={{ fontSize: '11px', color: '#78350F', lineHeight: 1.4, marginTop: '2px' }}>
                  No active System Administrator exists in PostgreSQL. Provision the root profile to secure the platform.
                </div>
              </div>
            </div>
          )}

          {/* Heading & Subtitle (Centered like reference) */}
          <div style={{ textAlign: 'center', marginBottom: '26px' }}>
            <h1
              style={{
                fontSize: '30px',
                fontWeight: 800,
                color: '#0F172A',
                margin: '0 0 8px 0',
                letterSpacing: '-0.6px',
                lineHeight: 1.15,
              }}
            >
              {isFirstTimeSetup ? 'Initialize Admin' : 'Welcome back!'}
            </h1>
            <p
              style={{
                fontSize: '13px',
                color: '#64748B',
                margin: 0,
                lineHeight: 1.5,
              }}
            >
              {isFirstTimeSetup
                ? 'Establish primary authority and unlock RBAC governance.'
                : 'Simplify exception triage and keep your logistics network moving with BRIDGES.'}
            </p>
          </div>

          {/* Feedback Alerts */}
          {error && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '14px',
                backgroundColor: '#FEF2F2',
                border: '1px solid #FCA5A5',
                color: '#B91C1C',
                fontSize: '12px',
                fontWeight: 500,
                marginBottom: '16px',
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
                padding: '10px 14px',
                borderRadius: '14px',
                backgroundColor: '#ECFDF5',
                border: '1px solid #6EE7B7',
                color: '#065F46',
                fontSize: '12px',
                fontWeight: 600,
                marginBottom: '16px',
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
            <form noValidate onSubmit={handleAdminInitSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '18px', color: '#94A3B8', display: 'flex' }}>
                  <User size={15} />
                </span>
                <input
                  id="admin-name"
                  type="text"
                  required
                  autoFocus
                  value={adminName}
                  onChange={(e) => {
                    setAdminName(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Administrator Full Name"
                  style={{
                    width: '100%',
                    height: '44px',
                    padding: '0 18px 0 42px',
                    borderRadius: '9999px',
                    backgroundColor: '#FFFFFF',
                    border: touched.adminName && (!adminName.trim() || adminName.trim().length < 2) ? '1.5px solid #EF4444' : '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                    transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = '#0F172A';
                    e.target.style.boxShadow = '0 0 0 3px rgba(15, 23, 42, 0.08)';
                  }}
                  onBlur={(e) => {
                    markTouched('adminName');
                    e.target.style.borderColor = !adminName.trim() || adminName.trim().length < 2 ? '#EF4444' : '#CBD5E1';
                    e.target.style.boxShadow = 'none';
                  }}
                />
              </div>

              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '18px', color: '#94A3B8', display: 'flex' }}>
                  <Mail size={15} />
                </span>
                <input
                  id="admin-email"
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => {
                    setAdminEmail(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Master Work Email"
                  style={{
                    width: '100%',
                    height: '44px',
                    padding: '0 18px 0 42px',
                    borderRadius: '9999px',
                    backgroundColor: '#FFFFFF',
                    border: touched.adminEmail && adminEmail && !isAdminEmailValid ? '1.5px solid #EF4444' : '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                    transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = '#0F172A';
                    e.target.style.boxShadow = '0 0 0 3px rgba(15, 23, 42, 0.08)';
                  }}
                  onBlur={(e) => {
                    markTouched('adminEmail');
                    e.target.style.borderColor = adminEmail && !isAdminEmailValid ? '#EF4444' : '#CBD5E1';
                    e.target.style.boxShadow = 'none';
                  }}
                />
              </div>

              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '18px', color: '#94A3B8', display: 'flex' }}>
                  <Lock size={15} />
                </span>
                <input
                  id="admin-password"
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  value={adminPassword}
                  onChange={(e) => {
                    setAdminPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Password (min. 8 characters)"
                  style={{
                    width: '100%',
                    height: '44px',
                    padding: '0 42px 0 42px',
                    borderRadius: '9999px',
                    backgroundColor: '#FFFFFF',
                    border: touched.adminPassword && adminPassword && !isAdminPasswordValid ? '1.5px solid #EF4444' : '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                    transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = '#0F172A';
                    e.target.style.boxShadow = '0 0 0 3px rgba(15, 23, 42, 0.08)';
                  }}
                  onBlur={(e) => {
                    markTouched('adminPassword');
                    e.target.style.borderColor = adminPassword && !isAdminPasswordValid ? '#EF4444' : '#CBD5E1';
                    e.target.style.boxShadow = 'none';
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword(!showAdminPassword)}
                  style={{
                    position: 'absolute',
                    right: '14px',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94A3B8',
                    padding: '4px',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  {showAdminPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>

              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '18px', color: '#94A3B8', display: 'flex' }}>
                  <Lock size={15} />
                </span>
                <input
                  id="admin-confirm-password"
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  value={adminConfirmPassword}
                  onChange={(e) => {
                    setAdminConfirmPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Confirm Password"
                  style={{
                    width: '100%',
                    height: '44px',
                    padding: '0 18px 0 42px',
                    borderRadius: '9999px',
                    backgroundColor: '#FFFFFF',
                    border: touched.adminConfirmPassword && adminConfirmPassword && !doAdminPasswordsMatch ? '1.5px solid #EF4444' : '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box',
                    transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = '#0F172A';
                    e.target.style.boxShadow = '0 0 0 3px rgba(15, 23, 42, 0.08)';
                  }}
                  onBlur={(e) => {
                    markTouched('adminConfirmPassword');
                    e.target.style.borderColor = adminConfirmPassword && !doAdminPasswordsMatch ? '#EF4444' : '#CBD5E1';
                    e.target.style.boxShadow = 'none';
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  height: '46px',
                  borderRadius: '9999px',
                  backgroundColor: '#D97706',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 6px 16px rgba(217, 119, 6, 0.25)',
                  transition: 'all 0.15s ease',
                  marginTop: '6px',
                }}
              >
                <span>{loading ? 'Initializing Administrator...' : 'Initialize & Launch Control Tower'}</span>
                <ArrowRight size={15} />
              </button>
            </form>
          ) : (
            /* STANDARD OPERATOR SIGN IN (Pill-shaped inputs + pill button matching reference) */
            <form noValidate onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Email Input */}
              <div>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <span style={{ position: 'absolute', left: '18px', color: loginEmailError ? '#EF4444' : '#94A3B8', display: 'flex' }}>
                    <Mail size={15} />
                  </span>
                  <input
                    id="signin-email"
                    type="email"
                    required
                    autoFocus
                    autoComplete="username"
                    aria-invalid={!!loginEmailError}
                    value={loginEmail}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      if (error) setError('');
                      if (serverFieldError.field === 'email') setServerFieldError({ field: null, message: '' });
                    }}
                    placeholder="Work Email Address"
                    style={{
                      width: '100%',
                      height: '46px',
                      padding: '0 18px 0 44px',
                      borderRadius: '9999px',
                      backgroundColor: '#FFFFFF',
                      border: loginEmailError ? '1.5px solid #EF4444' : '1.5px solid #CBD5E1',
                      fontSize: '13.5px',
                      color: '#0F172A',
                      outline: 'none',
                      boxSizing: 'border-box',
                      transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                    }}
                    onFocus={(e) => {
                      e.target.style.borderColor = loginEmailError ? '#EF4444' : '#0F172A';
                      e.target.style.boxShadow = loginEmailError
                        ? '0 0 0 3px rgba(239, 68, 68, 0.12)'
                        : '0 0 0 3px rgba(15, 23, 42, 0.08)';
                    }}
                    onBlur={(e) => {
                      markTouched('loginEmail');
                      const invalid = !loginEmail.trim() || !isLoginEmailValid;
                      e.target.style.borderColor = invalid ? '#EF4444' : '#CBD5E1';
                      e.target.style.boxShadow = 'none';
                    }}
                  />
                </div>
                {loginEmailError && (
                  <div role="alert" style={{ fontSize: '11.5px', color: '#DC2626', marginTop: '5px', paddingLeft: '16px', fontWeight: 500 }}>
                    {loginEmailError}
                  </div>
                )}
              </div>

              {/* Password Input */}
              <div>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <span style={{ position: 'absolute', left: '18px', color: loginPasswordError ? '#EF4444' : '#94A3B8', display: 'flex' }}>
                    <Lock size={15} />
                  </span>
                  <input
                    id="signin-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    aria-invalid={!!loginPasswordError}
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      if (error) setError('');
                      if (serverFieldError.field === 'password') setServerFieldError({ field: null, message: '' });
                    }}
                    placeholder="Password"
                    style={{
                      width: '100%',
                      height: '46px',
                      padding: '0 44px 0 44px',
                      borderRadius: '9999px',
                      backgroundColor: '#FFFFFF',
                      border: loginPasswordError ? '1.5px solid #EF4444' : '1.5px solid #CBD5E1',
                      fontSize: '13.5px',
                      color: '#0F172A',
                      outline: 'none',
                      boxSizing: 'border-box',
                      transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                    }}
                    onFocus={(e) => {
                      e.target.style.borderColor = loginPasswordError ? '#EF4444' : '#0F172A';
                      e.target.style.boxShadow = loginPasswordError
                        ? '0 0 0 3px rgba(239, 68, 68, 0.12)'
                        : '0 0 0 3px rgba(15, 23, 42, 0.08)';
                    }}
                    onBlur={(e) => {
                      markTouched('loginPassword');
                      const invalid = !loginPassword.trim() || !isLoginPasswordValid;
                      e.target.style.borderColor = invalid ? '#EF4444' : '#CBD5E1';
                      e.target.style.boxShadow = 'none';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: 'absolute',
                      right: '14px',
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
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {loginPasswordError && (
                  <div role="alert" style={{ fontSize: '11.5px', color: '#DC2626', marginTop: '5px', paddingLeft: '16px', fontWeight: 500 }}>
                    {loginPasswordError}
                  </div>
                )}
              </div>

              {/* Remember Workstation & Forgot Password Row */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 6px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '12px', color: '#475569', cursor: 'pointer', userSelect: 'none' }}>
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => handleRememberChange(e.target.checked)}
                    style={{ width: '14px', height: '14px', accentColor: '#0F172A', cursor: 'pointer' }}
                  />
                  <span>Remember this workstation</span>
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
                    fontSize: '12px',
                    color: '#0F172A',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  Forgot Password?
                </button>
              </div>

              {/* Primary Login Pill Button */}
              <button
                type="submit"
                className="login-primary-btn"
                disabled={loading}
                style={{
                  width: '100%',
                  height: '46px',
                  borderRadius: '9999px',
                  backgroundColor: '#0F172A',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: '14px',
                  fontWeight: 700,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 6px 18px rgba(15, 23, 42, 0.18)',
                  transition: 'all 0.15s ease',
                  marginTop: '6px',
                }}
                onMouseEnter={(e) => {
                  if (!loading) e.currentTarget.style.backgroundColor = '#1E293B';
                }}
                onMouseLeave={(e) => {
                  if (!loading) e.currentTarget.style.backgroundColor = '#0F172A';
                }}
              >
                <span>{loading ? 'Authenticating...' : 'Login'}</span>
                {!loading && <ArrowRight size={15} />}
              </button>

              {/* Google SSO */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '8px' }}>
                <div style={{ flex: 1, height: '1px', backgroundColor: '#E2E8F0' }} />
                <span style={{ fontSize: '11px', color: '#94A3B8', fontWeight: 500 }}>or</span>
                <div style={{ flex: 1, height: '1px', backgroundColor: '#E2E8F0' }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {ssoProviders
                  .filter((p) => p.provider === 'google')
                  .map((p) => {
                    const isBusy = ssoLoadingProvider === p.provider;
                    return (
                      <button
                        key={p.provider}
                        type="button"
                        disabled={!!ssoLoadingProvider || loading}
                        onClick={() => handleCustomerSsoStart(p.provider)}
                        title="Continue with Google"
                        style={{
                          width: '100%',
                          height: '44px',
                          borderRadius: '9999px',
                          backgroundColor: '#FFFFFF',
                          border: '1.5px solid #CBD5E1',
                          color: '#0F172A',
                          fontSize: '13px',
                          fontWeight: 600,
                          cursor: ssoLoadingProvider || loading ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '10px',
                          transition: 'all 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                          if (!ssoLoadingProvider && !loading) {
                            e.currentTarget.style.backgroundColor = '#F8FAFC';
                            e.currentTarget.style.borderColor = '#94A3B8';
                          }
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = '#FFFFFF';
                          e.currentTarget.style.borderColor = '#CBD5E1';
                        }}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.49 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.04 21.15 7.21 24 12 24Z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.03 14.02A7.18 7.18 0 0 1 4.65 12c0-.7.13-1.38.38-2.02V6.84H1.03A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.03 5.16l4-3.14Z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.04 2.85 1.03 6.84l4 3.14c.98-2.94 3.73-5.23 6.97-5.23Z"
                          />
                        </svg>
                        <span>{isBusy ? 'Connecting...' : 'Continue with Google'}</span>
                      </button>
                    );
                  })}
              </div>
            </form>
          )}
        </div>
      </div>

      {/* RIGHT COLUMN: Soft-Tinted Visual Showcase Card (Matching Reference) */}
      <div
        className="login-showcase-card"
        style={{
          height: '100%',
          width: '100%',
          backgroundColor: '#F2F7F4',
          borderRadius: '24px',
          padding: '28px 32px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          alignItems: 'center',
          position: 'relative',
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
      >
        {/* Top Subtle Pill Badge */}
        <div
          style={{
            alignSelf: 'flex-end',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            backgroundColor: 'rgba(255, 255, 255, 0.85)',
            padding: '6px 12px',
            borderRadius: '9999px',
            fontSize: '11px',
            fontWeight: 700,
            color: '#0F172A',
            boxShadow: '0 2px 8px rgba(15, 23, 42, 0.05)',
          }}
        >
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: slide.metricColor }} />
          <span>{slide.badge}</span>
        </div>

        {/* Center Editorial Illustration + Floating Metric Card */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: '400px',
            height: '330px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* Floating Icon Badge Top-Left */}
          <div
            style={{
              position: 'absolute',
              top: '24px',
              left: '16px',
              width: '48px',
              height: '48px',
              borderRadius: '50%',
              backgroundColor: '#DCFCE7',
              border: '2px solid #0F172A',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 20px rgba(15, 23, 42, 0.08)',
              zIndex: 3,
            }}
          >
            <Truck size={20} color="#0F172A" />
          </div>

          {/* Floating Icon Badge Middle-Right */}
          <div
            style={{
              position: 'absolute',
              top: '130px',
              right: '12px',
              width: '46px',
              height: '46px',
              borderRadius: '50%',
              backgroundColor: '#FFFFFF',
              border: '2px solid #0F172A',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 20px rgba(15, 23, 42, 0.08)',
              zIndex: 3,
            }}
          >
            <ThermometerSnowflake size={19} color="#0F172A" />
          </div>

          {/* Minimalist Line-Art Illustration SVG (Matching Reference Style) */}
          <svg
            viewBox="0 0 360 280"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            style={{ width: '100%', height: '100%', maxWidth: '340px' }}
          >
            {/* Soft flowing orbit line behind center */}
            <path
              d="M72 96C84 44 134 24 182 36C210 43 224 26 248 34C276 44 294 74 282 104"
              stroke="#86EFAC"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            {/* Ground shadow */}
            <ellipse cx="185" cy="236" rx="115" ry="12" fill="#E2EDE6" />

            {/* Control Tower / Logistics Globe Centerpiece */}
            <circle cx="185" cy="132" r="78" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2.5" />
            <ellipse cx="185" cy="132" rx="36" ry="78" stroke="#CBD5E1" strokeWidth="1.8" strokeDasharray="4 4" />
            <line x1="107" y1="132" x2="263" y2="132" stroke="#CBD5E1" strokeWidth="1.8" strokeDasharray="4 4" />
            <path d="M122 92C146 104 224 104 248 92" stroke="#CBD5E1" strokeWidth="1.8" />
            <path d="M122 172C146 160 224 160 248 172" stroke="#CBD5E1" strokeWidth="1.8" />

            {/* Accent Route Path across Globe */}
            <path
              d="M134 150C156 112 204 114 234 94"
              stroke="#22C55E"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <circle cx="134" cy="150" r="6" fill="#0F172A" />
            <circle cx="234" cy="94" r="6" fill="#22C55E" stroke="#0F172A" strokeWidth="2" />

            {/* Stylised Operator Figure / Shield Emblem */}
            <rect x="155" y="102" width="60" height="60" rx="16" fill="#86EFAC" stroke="#0F172A" strokeWidth="2.5" />
            <path
              d="M185 116L199 122V132C199 141 193 148 185 151C177 148 171 141 171 132V122L185 116Z"
              fill="#FFFFFF"
              stroke="#0F172A"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path
              d="M180 133L183.5 136.5L191 129"
              stroke="#0F172A"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          {/* Floating Bottom-Left Status Card (Directly inspired by reference "Canva Design 84%" card) */}
          <div
            style={{
              position: 'absolute',
              bottom: '22px',
              left: '14px',
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              padding: '14px 16px',
              border: '1px solid #E2E8F0',
              boxShadow: '0 14px 30px rgba(15, 23, 42, 0.08)',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              minWidth: '210px',
              zIndex: 4,
            }}
          >
            <div>
              <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#0F172A' }}>
                {slide.title}
              </div>
              <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px' }}>
                {slide.metricLabel}
              </div>
              <div
                style={{
                  display: 'inline-block',
                  marginTop: '8px',
                  padding: '3px 10px',
                  borderRadius: '9999px',
                  border: '1px solid #CBD5E1',
                  fontSize: '10.5px',
                  fontWeight: 600,
                  color: '#334155',
                }}
              >
                {slide.tag}
              </div>
            </div>

            {/* Circular Progress Ring */}
            <div style={{ position: 'relative', width: '48px', height: '48px', flexShrink: 0 }}>
              <svg viewBox="0 0 36 36" style={{ width: '48px', height: '48px', transform: 'rotate(-90deg)' }}>
                <circle cx="18" cy="18" r="15" fill="none" stroke="#E2E8F0" strokeWidth="3.5" />
                <circle
                  cx="18"
                  cy="18"
                  r="15"
                  fill="none"
                  stroke={slide.metricColor}
                  strokeWidth="3.5"
                  strokeDasharray={`${slide.metricPct}, 100`}
                  strokeLinecap="round"
                />
              </svg>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '10.5px',
                  fontWeight: 800,
                  color: '#0F172A',
                }}
              >
                {slide.metricPct}%
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Carousel Dots & Tagline */}
        <div style={{ textAlign: 'center', maxWidth: '340px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginBottom: '16px' }}>
            {SHOWCASE_SLIDES.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setActiveSlide(idx)}
                aria-label={`Slide ${idx + 1}`}
                style={{
                  width: activeSlide === idx ? '20px' : '7px',
                  height: '7px',
                  borderRadius: '9999px',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  backgroundColor: activeSlide === idx ? '#0F172A' : '#CBD5E1',
                  transition: 'all 0.25s ease',
                }}
              />
            ))}
          </div>
          <p
            style={{
              margin: 0,
              fontSize: '17px',
              fontWeight: 700,
              color: '#0F172A',
              lineHeight: 1.4,
              letterSpacing: '-0.2px',
            }}
          >
            {slide.headline}
          </p>
        </div>
      </div>

      {/* Forgot Password Modal Dialog */}
      {showForgotModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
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
              borderRadius: '20px',
              padding: '24px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <div
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  backgroundColor: '#F1F5F9',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#0F172A',
                }}
              >
                <KeyRound size={16} />
              </div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0F172A' }}>
                Reset Operator Password
              </h3>
            </div>
            <p style={{ fontSize: '12.5px', color: '#64748B', lineHeight: 1.5, margin: '0 0 16px 0' }}>
              {resetMode === 'confirm'
                ? 'Enter your reset token and choose a new password (minimum 8 characters).'
                : 'Enter your registered email address to receive secure password reset instructions.'}
            </p>

            {forgotError && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '12px',
                  backgroundColor: '#FEF2F2',
                  color: '#991B1B',
                  fontSize: '12px',
                  marginBottom: '12px',
                  lineHeight: 1.4,
                }}
              >
                {forgotError}
              </div>
            )}

            {forgotMsg ? (
              <div>
                <div
                  style={{
                    padding: '12px',
                    borderRadius: '12px',
                    backgroundColor: '#ECFDF5',
                    color: '#065F46',
                    fontSize: '12px',
                    marginBottom: '16px',
                    lineHeight: 1.4,
                  }}
                >
                  {forgotMsg}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  {resetMode === 'request' && (
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMsg('');
                        setForgotError('');
                        setResetMode('confirm');
                      }}
                      style={{
                        padding: '8px 14px',
                        borderRadius: '9999px',
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#FFFFFF',
                        color: '#0F172A',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Enter Reset Token
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotModal(false);
                      setForgotMsg('');
                      setForgotError('');
                      setResetMode('request');
                    }}
                    style={{
                      padding: '8px 18px',
                      borderRadius: '9999px',
                      border: 'none',
                      backgroundColor: '#0F172A',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : resetMode === 'confirm' ? (
              <form noValidate onSubmit={handleResetConfirmSubmit}>
                <input
                  type="text"
                  required
                  value={resetTokenInput}
                  onChange={(e) => setResetTokenInput(e.target.value)}
                  placeholder="Paste reset token"
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 16px',
                    borderRadius: '9999px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    marginBottom: '10px',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
                <input
                  type="password"
                  required
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  placeholder="New password (min. 8 characters)"
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 16px',
                    borderRadius: '9999px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    marginBottom: '10px',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
                <input
                  type="password"
                  required
                  value={resetConfirmPassword}
                  onChange={(e) => setResetConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 16px',
                    borderRadius: '9999px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    marginBottom: '14px',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode('request');
                      setForgotError('');
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontSize: '12px',
                      color: '#64748B',
                      cursor: 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    Back
                  </button>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setShowForgotModal(false);
                        setResetMode('request');
                        setForgotError('');
                      }}
                      style={{
                        padding: '8px 16px',
                        borderRadius: '9999px',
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
                        padding: '8px 18px',
                        borderRadius: '9999px',
                        border: 'none',
                        backgroundColor: '#0F172A',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: forgotLoading ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {forgotLoading ? 'Updating...' : 'Reset Password'}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <form noValidate onSubmit={handleForgotSubmit}>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="name@controltower.corp"
                  style={{
                    width: '100%',
                    height: '42px',
                    padding: '0 16px',
                    borderRadius: '9999px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    marginBottom: '12px',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode('confirm');
                      setForgotError('');
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontSize: '11.5px',
                      color: '#0F172A',
                      cursor: 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    Have a reset token?
                  </button>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setShowForgotModal(false);
                        setForgotError('');
                      }}
                      style={{
                        padding: '8px 16px',
                        borderRadius: '9999px',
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
                        padding: '8px 18px',
                        borderRadius: '9999px',
                        border: 'none',
                        backgroundColor: '#0F172A',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: forgotLoading ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {forgotLoading ? 'Sending...' : 'Send Reset Link'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
