import React, { useState } from 'react';
import {
  loginAdminApi,
  checkDriverEmailApi,
  registerDriverApi,
  loginDriverApi
} from '../../services/api';
import { Lock, Eye, EyeOff, AlertTriangle, ArrowRight, Shield, Car, CheckCircle2, User } from '../common/Icons';

const MIN_PASSWORD = 6;
const CURRENT_YEAR = new Date().getFullYear();

const HEADINGS = {
  admin: ['Admin sign in', 'Use your office email and password.'],
  signin: ['Driver sign in', 'Use your registered email and password.'],
  find: ['New driver', 'Enter the email the fleet office has for you.'],
  create: ['Set your password', 'You will use it every time you sign in.'],
  forgot: ['Forgot your password?', 'The fleet office can reset it for you.']
};

function PasswordField({ id, label, value, onChange, autoComplete, placeholder, action, hint }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="form-input-group">
      <div className="login-label-row">
        <label htmlFor={id}>{label}</label>
        {action}
      </div>
      <div className="input-with-icon">
        <Lock size={16} className="field-icon-svg" />
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          required
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          className="auth-text-input"
        />
        <button
          type="button"
          className="btn-password-visibility"
          onClick={() => setVisible((shown) => !shown)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          title={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {hint && <span className="login-field-hint">{hint}</span>}
    </div>
  );
}

function IdentifierField({ id, label, value, onChange, type = 'text', placeholder, hint }) {
  return (
    <div className="form-input-group">
      <label htmlFor={id}>{label}</label>
      <div className="input-with-icon">
        <User size={16} className="field-icon-svg" />
        <input
          id={id}
          type={type}
          required
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className="auth-text-input"
        />
      </div>
      {hint && <span className="login-field-hint">{hint}</span>}
    </div>
  );
}

function RememberBox({ checked, onChange }) {
  return (
    <label className="checkbox-custom-label">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>Keep me signed in on this device</span>
    </label>
  );
}

function SubmitButton({ loading, label, busyLabel }) {
  return (
    <button type="submit" className="btn-login-submit" disabled={loading}>
      {loading ? (
        <span className="submit-loading-state">
          <span className="loading-spinner-circle" />
          <span>{busyLabel}</span>
        </span>
      ) : (
        <span className="submit-normal-state">
          <span>{label}</span>
          <ArrowRight size={16} />
        </span>
      )}
    </button>
  );
}

export default function AdminLogin({ onLoginSuccess, onBackToHome }) {
  // Screens: 'admin', and for drivers 'signin', 'find' (new driver), 'create' (set password), 'forgot'
  const [screen, setScreen] = useState('admin');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [driverName, setDriverName] = useState('');
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const isAdmin = screen === 'admin';
  const [title, subtitle] = HEADINGS[screen];

  const open = (next, message = '') => {
    setScreen(next);
    setError('');
    setNotice(message);
  };

  const edit = (setter) => (value) => {
    setter(value);
    setError('');
  };

  const run = async (event, action) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await action();
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const signInAdmin = (event) => run(event, async () => {
    const result = await loginAdminApi(adminEmail.trim(), adminPassword, remember);
    onLoginSuccess(result.user);
  });

  const findDriver = async () => {
    const result = await checkDriverEmailApi(identifier.trim());
    if (result.alreadyActivated) {
      open('signin', 'Your password is already set. Please sign in.');
      return;
    }
    setDriverName(result.driver?.name || '');
    setNewPassword('');
    setConfirmPassword('');
    open('create');
  };

  const signInDriver = (event) => run(event, async () => {
    try {
      const result = await loginDriverApi({ identifier: identifier.trim(), password, rememberMe: remember });
      onLoginSuccess(result.user);
    } catch (err) {
      if (!err.needsRegistration) throw err;
      await findDriver();
    }
  });

  const createPassword = (event) => run(event, async () => {
    if (newPassword.length < MIN_PASSWORD) throw new Error(`Please choose a password of at least ${MIN_PASSWORD} characters.`);
    if (newPassword !== confirmPassword) throw new Error('The two passwords do not match.');
    try {
      const result = await registerDriverApi(identifier.trim(), newPassword, remember);
      onLoginSuccess(result.user);
    } catch (err) {
      if (!err.alreadyActivated) throw err;
      open('signin', err.message);
    }
  });

  return (
    <div className="corp-split-login-container">
      {/* Visual Brand Column */}
      <div className="login-image-column">
        <div className="login-image-overlay" />
        <img
          src="/images/sidebar_car_twilight.jpg"
          alt="Sikhar Fleet vehicle on a highway"
          className="login-backdrop-photo"
        />

        <div className="login-image-top-brand">
          <div className="brand-delta-emblem">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 3L2 21H22L12 3Z" fill="url(#login-delta-grad)" />
              <path d="M12 7.5L5.5 19H18.5L12 7.5Z" fill="#060c1d" />
              <defs>
                <linearGradient id="login-delta-grad" x1="2" y1="3" x2="22" y2="21" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#38bdf8" />
                  <stop offset="1" stopColor="#1d68f0" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div className="brand-name-block">
            <span className="brand-txt-white">SIKHAR </span>
            <span className="brand-txt-cyan">FLEET</span>
            <div className="brand-sub-motto">TO PEAK TO SIKHAR</div>
          </div>
        </div>

        <div className="login-image-bottom-caption">
          <div className="caption-pill">COMMERCIAL MOBILITY GATEWAY</div>
          <p className="caption-text">
            Vehicles, drivers, rentals and payments across Delhi NCR in one place.
          </p>
        </div>
      </div>

      {/* Form Column */}
      <div className="login-form-column">
        <div className="login-form-wrapper">
          <div className="login-form-header">
            <div className="mobile-only-logo">
              <span className="brand-txt-white">SIKHAR </span>
              <span className="brand-txt-cyan">FLEET</span>
            </div>

            <div className="login-portal-segmented">
              <button
                type="button"
                className={`login-portal-tab ${isAdmin ? 'active' : ''}`}
                aria-pressed={isAdmin}
                onClick={() => open('admin')}
              >
                <Shield size={15} />
                <span>Admin</span>
              </button>
              <button
                type="button"
                className={`login-portal-tab ${isAdmin ? '' : 'active'}`}
                aria-pressed={!isAdmin}
                onClick={() => { if (isAdmin) open('signin'); }}
              >
                <Car size={15} />
                <span>Driver</span>
              </button>
            </div>

            <h1 className="login-heading">{title}</h1>
            <p className="login-subheading">{subtitle}</p>
          </div>

          {error && (
            <div className="login-error-alert" role="alert">
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="login-notice" role="status">
              <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
              <span>{notice}</span>
            </div>
          )}

          {isAdmin && (
            <form key="admin" onSubmit={signInAdmin} className="login-auth-form">
              <IdentifierField
                id="admin-email-field"
                label="Email"
                type="email"
                placeholder="name@company.com"
                value={adminEmail}
                onChange={edit(setAdminEmail)}
              />
              <PasswordField
                id="admin-pass-field"
                label="Password"
                placeholder="Enter your password"
                autoComplete="current-password"
                value={adminPassword}
                onChange={edit(setAdminPassword)}
              />
              <RememberBox checked={remember} onChange={setRemember} />
              <SubmitButton loading={loading} label="Sign in" busyLabel="Signing in…" />
            </form>
          )}

          {screen === 'signin' && (
            <form key="signin" onSubmit={signInDriver} className="login-auth-form">
              <IdentifierField
                id="driver-id-field"
                label="Email or mobile number"
                placeholder="you@example.com"
                value={identifier}
                onChange={edit(setIdentifier)}
              />
              <PasswordField
                id="driver-pass-field"
                label="Password"
                placeholder="Enter your password"
                autoComplete="current-password"
                value={password}
                onChange={edit(setPassword)}
                action={<button type="button" className="label-action-link" onClick={() => open('forgot')}>Forgot password?</button>}
              />
              <RememberBox checked={remember} onChange={setRemember} />
              <SubmitButton loading={loading} label="Sign in" busyLabel="Signing in…" />
              <div className="login-switch-row">
                <span>First time here?</span>
                <button type="button" className="login-secondary-btn" onClick={() => open('find')}>New driver: set a password</button>
              </div>
            </form>
          )}

          {screen === 'find' && (
            <form key="find" onSubmit={(event) => run(event, findDriver)} className="login-auth-form">
              <IdentifierField
                id="driver-find-field"
                label="Registered email"
                placeholder="you@example.com"
                value={identifier}
                onChange={edit(setIdentifier)}
                hint="No email with the office? Enter your registered mobile number."
              />
              <SubmitButton loading={loading} label="Continue" busyLabel="Checking…" />
              <button type="button" className="label-action-link login-center-link" onClick={() => open('signin')}>Already have a password? Sign in</button>
            </form>
          )}

          {screen === 'create' && (
            <form key="create" onSubmit={createPassword} className="login-auth-form">
              <div className="login-notice">
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <span>{driverName ? `Welcome, ${driverName}. ` : ''}You are on the driver list.</span>
              </div>
              <input type="text" name="username" autoComplete="username" value={identifier} readOnly hidden />
              <PasswordField
                id="create-pass-field"
                label="New password"
                placeholder="Choose a password"
                autoComplete="new-password"
                value={newPassword}
                onChange={edit(setNewPassword)}
                hint={`At least ${MIN_PASSWORD} characters.`}
              />
              <PasswordField
                id="confirm-pass-field"
                label="Confirm password"
                placeholder="Enter it again"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={edit(setConfirmPassword)}
              />
              <SubmitButton loading={loading} label="Save and open my portal" busyLabel="Saving…" />
              <button type="button" className="label-action-link login-center-link" onClick={() => open('find')}>Use a different email</button>
            </form>
          )}

          {screen === 'forgot' && (
            <div className="login-auth-form">
              <ol className="login-steps">
                <li>Call the fleet office and ask them to reset your password.</li>
                <li>Come back here and choose <strong>New driver</strong>.</li>
                <li>Enter your email and set a new password.</li>
              </ol>
              <button type="button" className="login-secondary-btn" onClick={() => open('find')}>My password was reset</button>
              <button type="button" className="label-action-link login-center-link" onClick={() => open('signin')}>Back to sign in</button>
            </div>
          )}

          <div className="login-form-footer">
            {onBackToHome && (
              <button type="button" className="login-back-home-btn" onClick={onBackToHome}>
                <span aria-hidden="true">←</span> Back to Sikhar Fleet
              </button>
            )}
            <div>© {CURRENT_YEAR} Sikhar Fleet Private Limited</div>
          </div>
        </div>
      </div>
    </div>
  );
}
