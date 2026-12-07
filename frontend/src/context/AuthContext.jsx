import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../services/api';

const AUTH_STORAGE_KEY = 'BRIDGES_AUTH_USER_v2';

const AuthContext = createContext(null);

function resolveDefaultRoute(roleName) {
  const r = (roleName || '').toLowerCase();
  if (r.includes('analyst')) return 'analyst_dashboard';
  if (r.includes('carrier')) return 'carrier_dashboard';
  if (r.includes('warehouse')) return 'warehouse_dashboard';
  if (r.includes('customer service') || r.includes('support') || r.includes('cs')) return 'cs_dashboard';
  if (r.includes('customer') || r.includes('shipper')) return 'customer_home';
  return 'dashboard';
}

function generateAvatarUrl(name, email) {
  const label = name || email || 'User';
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(label)}&background=0D5CE5&color=fff&bold=true&size=128`;
}

export function AuthProvider({ children }) {
  const [rememberSession, setRememberSession] = useState(() => {
    return localStorage.getItem('BRIDGES_REMEMBER_WORKSTATION') !== 'false';
  });

  const [user, setUser] = useState(() => {
    try {
      const stored =
        localStorage.getItem(AUTH_STORAGE_KEY) ||
        sessionStorage.getItem(AUTH_STORAGE_KEY);
      if (stored) return JSON.parse(stored);
    } catch (e) {
      console.warn('Failed to parse auth from storage:', e);
    }
    return null;
  });

  // Sync per-user workspace design attribute strictly for the active user
  useEffect(() => {
    const design = user?.ui_design_theme || 'default';
    if (user && design !== 'default') {
      document.documentElement.setAttribute('data-design', design);
    } else {
      document.documentElement.removeAttribute('data-design');
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      if (rememberSession) {
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
        sessionStorage.removeItem(AUTH_STORAGE_KEY);
      } else {
        sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
        localStorage.removeItem(AUTH_STORAGE_KEY);
      }
    } else {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      sessionStorage.removeItem(AUTH_STORAGE_KEY);
    }
  }, [user, rememberSession]);

  // Validate session against database on initial app load
  useEffect(() => {
    let isMounted = true;
    async function validateActiveSession() {
      if (!user) return;
      if (api.isSessionIdleExpired()) {
        if (isMounted) {
          setUser(null);
          localStorage.removeItem(AUTH_STORAGE_KEY);
          sessionStorage.removeItem(AUTH_STORAGE_KEY);
          api.clearTokens();
        }
        return;
      }
      try {
        const meRes = await api.getMe();
        if (!meRes.ok) {
          if (isMounted) {
            setUser(null);
            localStorage.removeItem(AUTH_STORAGE_KEY);
            sessionStorage.removeItem(AUTH_STORAGE_KEY);
            api.clearTokens();
          }
        } else if (isMounted && meRes.data?.data) {
          const remoteDesign = meRes.data.data.ui_design_theme || 'default';
          setUser((prev) => (prev && prev.ui_design_theme !== remoteDesign ? { ...prev, ui_design_theme: remoteDesign } : prev));
        }
      } catch (err) {
        if (isMounted) {
          setUser(null);
          localStorage.removeItem(AUTH_STORAGE_KEY);
          sessionStorage.removeItem(AUTH_STORAGE_KEY);
          api.clearTokens();
        }
      }
    }
    validateActiveSession();
    return () => {
      isMounted = false;
    };
  }, []);

  // Sliding-window idle timeout & proactive silent token refresh
  useEffect(() => {
    if (!user) return undefined;

    const handleActivity = () => api.recordActivity();
    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach((evt) => window.addEventListener(evt, handleActivity, { passive: true }));

    const unsubscribeExpired = api.onSessionExpired(() => {
      setUser(null);
      localStorage.removeItem(AUTH_STORAGE_KEY);
      sessionStorage.removeItem(AUTH_STORAGE_KEY);
    });

    const intervalId = setInterval(async () => {
      if (api.isSessionIdleExpired()) {
        api.notifySessionExpired('idle_timeout');
        return;
      }
      const expMs = api.getTokenExpiryMs();
      if (expMs && expMs - Date.now() < 120000) {
        await api.refreshAccessToken();
      }
    }, 30000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleActivity));
      unsubscribeExpired();
      clearInterval(intervalId);
    };
  }, [user]);

  const login = async (email, password, rememberMe = true) => {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPass = (password || '').trim();

    setRememberSession(!!rememberMe);
    localStorage.setItem('BRIDGES_REMEMBER_WORKSTATION', rememberMe ? 'true' : 'false');
    if (rememberMe) {
      localStorage.setItem('BRIDGES_REMEMBERED_EMAIL', cleanEmail);
    } else {
      localStorage.removeItem('BRIDGES_REMEMBERED_EMAIL');
    }

    try {
      const res = await api.login(cleanEmail, cleanPass, rememberMe);
      if (!res.ok) {
        const errorMsg =
          res.data?.error?.message ||
          res.data?.detail ||
          (res.status === 401
            ? 'Invalid email or password.'
            : res.status === 403
            ? 'Access forbidden or account suspended.'
            : 'Authentication failed. Please verify credentials.');
        return { success: false, error: errorMsg };
      }

      // Fetch authentic user profile from PostgreSQL via /api/v1/auth/me
      const meRes = await api.getMe();
      let userData = null;

      if (meRes.ok && meRes.data?.data) {
        const me = meRes.data.data;
        const rawName = me.full_name || '';
        const cleanName = rawName.replace(/\s*\(.*?\)/, '').trim() || rawName || cleanEmail.split('@')[0];
        const primaryRole = (me.roles && me.roles.length > 0) ? me.roles[0] : 'Operations Specialist';

        userData = {
          id: me.id,
          name: cleanName,
          fullName: rawName || cleanName,
          email: me.email,
          roles: me.roles || [primaryRole],
          role: primaryRole,
          title: primaryRole,
          isActive: me.is_active,
          ui_design_theme: me.ui_design_theme || 'default',
          avatar: generateAvatarUrl(cleanName, me.email),
          defaultRoute: resolveDefaultRoute(primaryRole),
        };
      } else {
        // Fallback profile if /me response structure differs
        userData = {
          id: 'USR-' + Math.floor(Math.random() * 9000 + 1000),
          name: cleanEmail.split('@')[0],
          fullName: cleanEmail.split('@')[0],
          email: cleanEmail,
          roles: ['Operations Specialist'],
          role: 'Operations Specialist',
          title: 'Operations Specialist',
          isActive: true,
          avatar: generateAvatarUrl(cleanEmail.split('@')[0], cleanEmail),
          defaultRoute: 'dashboard',
        };
      }

      setUser(userData);
      return { success: true, user: userData };
    } catch (err) {
      console.error('Login exception:', err);
      return { success: false, error: err.message || 'Network connection error.' };
    }
  };

  const register = async ({ name, email, password, role }) => {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (name || '').trim();
    const cleanPass = (password || '').trim();
    const targetRole = role || 'Control Tower Analyst';

    try {
      const regRes = await api.registerUser({
        email: cleanEmail,
        password: cleanPass,
        full_name: cleanName,
        role_name: targetRole,
      });

      if (!regRes.ok) {
        let errorMsg = 'Failed to create user account. Please check inputs.';
        if (regRes.status === 0 || !regRes.status) {
          errorMsg = 'Cannot connect to Control Tower API server (127.0.0.1:8000). Please verify network connection.';
        } else if (regRes.status === 409) {
          errorMsg = `An account with email '${cleanEmail}' already exists in the database. Please switch to Sign In.`;
        } else if (regRes.data?.error?.details?.errors && Array.isArray(regRes.data.error.details.errors)) {
          errorMsg = regRes.data.error.details.errors.map((e) => e.msg || e.message).join('; ');
        } else if (regRes.data?.error?.message) {
          errorMsg = regRes.data.error.message;
        } else if (regRes.data?.detail) {
          errorMsg = typeof regRes.data.detail === 'string' ? regRes.data.detail : JSON.stringify(regRes.data.detail);
        } else if (regRes.error) {
          errorMsg = regRes.error;
        }
        return { success: false, error: errorMsg, status: regRes.status };
      }

      // Automatically sign in with newly created PostgreSQL account
      const loginResult = await login(cleanEmail, cleanPass);
      if (loginResult.success) {
        return { success: true, user: loginResult.user };
      }

      return {
        success: true,
        user: {
          name: cleanName,
          email: cleanEmail,
          role: targetRole,
          defaultRoute: resolveDefaultRoute(targetRole),
        },
      };
    } catch (err) {
      console.error('Registration exception:', err);
      return { success: false, error: err.message || 'Error occurred while creating account.' };
    }
  };

  const initializeAdmin = async ({ name, email, password }) => {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (name || '').trim();
    const cleanPass = (password || '').trim();

    try {
      const res = await api.initializeAdmin({
        email: cleanEmail,
        password: cleanPass,
        full_name: cleanName,
      });

      if (!res.ok) {
        let errorMsg = 'Failed to initialize System Administrator.';
        if (res.data?.error?.message) {
          errorMsg = res.data.error.message;
        } else if (res.data?.detail) {
          errorMsg = typeof res.data.detail === 'string' ? res.data.detail : JSON.stringify(res.data.detail);
        } else if (res.error) {
          errorMsg = res.error;
        }
        return { success: false, error: errorMsg };
      }

      // Fetch authentic user profile from PostgreSQL via /api/v1/auth/me
      const meRes = await api.getMe();
      let userData = null;

      if (meRes.ok && meRes.data?.data) {
        const me = meRes.data.data;
        const rawName = me.full_name || cleanName;
        const cleanDisplayName = rawName.replace(/\s*\(.*?\)/, '').trim() || rawName || cleanEmail.split('@')[0];
        const primaryRole = (me.roles && me.roles.length > 0) ? me.roles[0] : 'System Administrator';

        userData = {
          id: me.id,
          name: cleanDisplayName,
          fullName: rawName || cleanDisplayName,
          email: me.email,
          roles: me.roles || [primaryRole],
          role: primaryRole,
          title: primaryRole,
          isActive: me.is_active,
          avatar: generateAvatarUrl(cleanDisplayName, me.email),
          defaultRoute: resolveDefaultRoute(primaryRole),
        };
      } else {
        userData = {
          id: 'USR-ADMIN',
          name: cleanName,
          fullName: cleanName,
          email: cleanEmail,
          roles: ['System Administrator'],
          role: 'System Administrator',
          title: 'System Administrator',
          isActive: true,
          avatar: generateAvatarUrl(cleanName, cleanEmail),
          defaultRoute: 'dashboard',
        };
      }

      setUser(userData);
      return { success: true, user: userData };
    } catch (err) {
      console.error('initializeAdmin exception:', err);
      return { success: false, error: err.message || 'Error occurred while initializing System Administrator.' };
    }
  };

  const loginWithSsoCallback = async ({ provider, code, state, redirectUri }) => {
    try {
      const res = await api.completeSsoCallback({ provider, code, state, redirectUri });
      if (!res.ok) {
        const errorMsg =
          res.data?.error?.message ||
          res.data?.detail ||
          'Customer SSO authentication failed.';
        return { success: false, error: errorMsg };
      }

      const meRes = await api.getMe();
      if (!meRes.ok || !meRes.data?.data) {
        return { success: false, error: 'Failed to load authenticated Customer profile.' };
      }

      const me = meRes.data.data;
      const rawName = me.full_name || '';
      const cleanName = rawName.replace(/\s*\(.*?\)/, '').trim() || rawName || me.email.split('@')[0];
      const primaryRole = 'Customer';

      const userData = {
        id: me.id,
        name: cleanName,
        fullName: rawName || cleanName,
        email: me.email,
        roles: ['Customer'],
        role: primaryRole,
        title: primaryRole,
        isActive: me.is_active,
        avatar: generateAvatarUrl(cleanName, me.email),
        defaultRoute: 'customer_home',
      };

      setRememberSession(true);
      localStorage.setItem('BRIDGES_REMEMBER_WORKSTATION', 'true');
      setUser(userData);
      return { success: true, user: userData };
    } catch (err) {
      return { success: false, error: err.message || 'Customer SSO callback failed.' };
    }
  };

  const updateDesignTheme = async (nextTheme) => {
    const res = await api.updateMyDesignTheme(nextTheme);
    if (res.ok && res.data?.data) {
      const saved = res.data.data.ui_design_theme || nextTheme;
      setUser((prev) => (prev ? { ...prev, ui_design_theme: saved } : prev));
      return { ok: true, theme: saved };
    }
    return {
      ok: false,
      error: res.data?.error?.message || res.data?.detail || 'Failed to save workspace design.',
    };
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch (e) {
      console.warn('Logout error:', e);
    }
    setUser(null);
    localStorage.removeItem(AUTH_STORAGE_KEY);
    sessionStorage.removeItem(AUTH_STORAGE_KEY);
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-design');
    api.clearTokens();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role || 'Guest',
        isAuthenticated: !!user,
        login,
        loginWithSsoCallback,
        register,
        initializeAdmin,
        updateDesignTheme,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
