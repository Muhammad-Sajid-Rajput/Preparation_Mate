import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { updatePassword, deleteMe, exportMyData } from '../../api/userApi';
import { handleApiError } from '../../utils/handleApiError';
import { validatePassword } from '../../utils/validators';
import { ROUTES } from '../../constants/routes';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import ErrorBanner from '../../components/ui/ErrorBanner';
import Button from '../../components/ui/Button';
import { Settings } from 'lucide-react';
import AccountPage, { SettingsSection, fieldClass, labelClass, helperClass } from './SettingsLayout';

const PasswordField = ({ id, label, value, onChange, show, onToggle, disabled, autoComplete }) => (
  <div>
    <label htmlFor={id} className={labelClass}>{label}</label>
    <div className="relative">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={`${fieldClass} pr-11`}
        required
      />
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        aria-pressed={show}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-secondary hover:text-on-surface transition-colors"
      >
        <span aria-hidden="true" className="material-symbols-outlined !text-[18px]">
          {show ? 'visibility_off' : 'visibility'}
        </span>
      </button>
    </div>
  </div>
);

const ActionRow = ({ title, description, children }) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div className="min-w-0">
      <h3 className="text-[13px] font-bold text-on-surface">{title}</h3>
      <p className="text-[12px] text-secondary leading-relaxed mt-0.5">{description}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const AccountSettings = () => {
  const navigate = useNavigate();
  const { logout } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState(null);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [exporting, setExporting] = useState(false);

  const passwordRules = [
    { label: 'At least 8 characters', ok: newPassword.length >= 8 },
    { label: 'One uppercase and one lowercase letter', ok: /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) },
    { label: 'One number', ok: /\d/.test(newPassword) },
    { label: 'One special character', ok: /[^A-Za-z0-9]/.test(newPassword) },
  ];

  const handleLogout = async () => {
    setLoggingOut(true);
    await logout();
  };

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    const passErr = validatePassword(newPassword);
    if (passErr) {
      setPwError(passErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('Passwords do not match');
      return;
    }
    setPwLoading(true);
    setPwError(null);
    try {
      await updatePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      // Changing the password invalidates the current session on the
      // server, so log out cleanly with an explanation instead of
      // staying in the app until a hard redirect.
      toast.success('Password updated. For security, please sign in again with your new password.');
      setTimeout(() => { logout(); }, 1500);
    } catch (err) {
      setPwError(handleApiError(err).message);
    } finally {
      setPwLoading(false);
    }
  };

  const handleDownloadExport = async () => {
    setExporting(true);
    try {
      const data = await exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `preparation-mate-export-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Export downloaded');
    } catch {
      toast.error('Export failed. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await deleteMe(deletePassword);
      logout();
      navigate(ROUTES.LOGIN);
      toast.success('Account deleted.');
    } catch (err) {
      toast.error(handleApiError(err).message);
      setDeleting(false);
    }
  };

  return (
    <AccountPage icon={Settings} title="Settings" subtitle="Account security, your data, and session">
      <SettingsSection
        title="Security"
        description="Change your password. You will be signed out everywhere and asked to sign in again."
      >
        {pwError && (
          <div className="mb-4">
            <ErrorBanner message={pwError} onDismiss={() => setPwError(null)} />
          </div>
        )}
        <form onSubmit={handleUpdatePassword} className="space-y-4">
          <PasswordField
            id="current-password"
            label="Current password"
            value={currentPassword}
            onChange={setCurrentPassword}
            show={showCurrent}
            onToggle={() => setShowCurrent((v) => !v)}
            disabled={pwLoading}
            autoComplete="current-password"
          />
          <div>
            <PasswordField
              id="new-password"
              label="New password"
              value={newPassword}
              onChange={setNewPassword}
              show={showNew}
              onToggle={() => setShowNew((v) => !v)}
              disabled={pwLoading}
              autoComplete="new-password"
            />
            <ul className="mt-2 space-y-1" aria-label="Password requirements">
              {passwordRules.map((rule) => (
                <li
                  key={rule.label}
                  className={`flex items-center gap-1.5 text-[12px] font-medium ${
                    newPassword && rule.ok ? 'text-success' : 'text-secondary'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined !text-[14px]">
                    {newPassword && rule.ok ? 'check_circle' : 'radio_button_unchecked'}
                  </span>
                  {rule.label}
                </li>
              ))}
            </ul>
          </div>
          <PasswordField
            id="confirm-password"
            label="Confirm new password"
            value={confirmPassword}
            onChange={setConfirmPassword}
            show={showConfirm}
            onToggle={() => setShowConfirm((v) => !v)}
            disabled={pwLoading}
            autoComplete="new-password"
          />
          <Button type="submit" variant="primary" disabled={pwLoading || !currentPassword || !newPassword || !confirmPassword} className="h-10 px-5 text-[13px]">
            {pwLoading ? 'Updating...' : 'Update password'}
          </Button>
        </form>
      </SettingsSection>

      <SettingsSection title="Your data" description="Take a copy of your study data with you.">
        <ActionRow
          title="Download my data"
          description="Profile, notes with extracted text, quizzes and results, topic mastery, study plan and tasks, chat, interview sessions, and resume reviews in one JSON file. Passwords, tokens, storage links, and note embeddings are not included."
        >
          <Button
            variant="secondary"
            size="sm"
            onClick={handleDownloadExport}
            disabled={exporting}
            className="px-4 text-[13px]"
          >
            {exporting ? 'Preparing...' : 'Download export'}
          </Button>
        </ActionRow>
      </SettingsSection>

      <SettingsSection title="Session" description="Manage your current sign-in.">
        <ActionRow
          title="Sign out"
          description="End your current session. You can sign back in at any time."
        >
          <Button
            variant="secondary"
            size="sm"
            onClick={handleLogout}
            disabled={loggingOut}
            className="px-4 text-[13px] flex items-center gap-1.5"
          >
            <span aria-hidden="true" className="material-symbols-outlined !text-[16px]">logout</span>
            {loggingOut ? 'Signing out...' : 'Sign out'}
          </Button>
        </ActionRow>
      </SettingsSection>

      <SettingsSection
        title="Danger zone"
        description="Deleting your account is permanent. All notes, quizzes, plans, and progress are removed and cannot be recovered."
        danger
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="delete-password" className={labelClass}>
              Enter your password to confirm
            </label>
            <input
              id="delete-password"
              type="password"
              autoComplete="current-password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              className={`${fieldClass} focus:!border-danger focus:!ring-danger/20`}
            />
            <p className={helperClass}>You will be asked once more before anything is deleted.</p>
          </div>
          <Button
            variant="danger"
            size="sm"
            disabled={!deletePassword || deleting}
            onClick={() => setShowDeleteConfirm(true)}
            className="px-4 text-[13px]"
          >
            Delete account
          </Button>
        </div>
      </SettingsSection>

      <ConfirmDialog
        open={showDeleteConfirm}
        title="Delete your account?"
        body="This permanently deletes all your notes, quizzes, plans, and data. This action cannot be undone."
        confirmLabel={deleting ? 'Deleting...' : 'Delete my account'}
        danger={true}
        onConfirm={handleDeleteAccount}
        onCancel={() => !deleting && setShowDeleteConfirm(false)}
      />
    </AccountPage>
  );
};

export default AccountSettings;
