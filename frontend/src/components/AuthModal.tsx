import { CheckCircle2, Loader2, LogOut, Mail, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { useI18n } from "../lib/i18n.ts";
import type {
  AuthUser,
  MagicLinkOutcome,
  OAuthErrorKey,
  OAuthOutcome,
  OAuthProvider,
} from "../lib/supabaseAuth.ts";

export type AuthModalMode = "signin" | "signup";

interface AuthModalProps {
  open: boolean;
  className?: string;
  mode?: AuthModalMode;
  onModeChange?: (mode: AuthModalMode) => void;
  user: AuthUser | null;
  oauthError?: OAuthErrorKey | null;
  onSendMagicLink: (email: string) => Promise<MagicLinkOutcome>;
  onSignInWithOAuth?: (provider: OAuthProvider) => Promise<OAuthOutcome>;
  onClearOAuthError?: () => void;
  onSignOut: () => Promise<void>;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function GoogleGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M21 12.2A9 9 0 1 1 18.4 5.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M21 12.2H13" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MicrosoftGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <rect x="3" y="3" width="8" height="8" rx="1" />
      <rect x="13" y="3" width="8" height="8" rx="1" />
      <rect x="3" y="13" width="8" height="8" rx="1" />
      <rect x="13" y="13" width="8" height="8" rx="1" />
    </svg>
  );
}

export function AuthModal({
  open,
  className,
  mode = "signin",
  onModeChange,
  user,
  oauthError = null,
  onSendMagicLink,
  onSignInWithOAuth,
  onClearOAuthError,
  onSignOut,
  onClose,
  returnFocusRef,
  fallbackFocusRef,
}: AuthModalProps) {
  const { t } = useI18n();
  const [internalMode, setInternalMode] = useState<AuthModalMode>(mode);
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [oauthPending, setOAuthPending] = useState<OAuthProvider | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);

  useEffect(() => {
    setInternalMode(mode);
  }, [mode, open]);

  const activeMode: AuthModalMode = onModeChange ? mode : internalMode;

  const dialogRef = useRef<HTMLDialogElement>(null);
  const googleBtnRef = useRef<HTMLButtonElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      setError(null);
      setSubmitting(false);
      setOAuthPending(null);
      setSigningOut(false);
      if (user) {
        setSentToEmail(null);
      }
      const dialog = dialogRef.current;
      if (dialog) {
        if (typeof dialog.showModal === "function") {
          if (!dialog.open) {
            dialog.showModal();
          }
        } else {
          dialog.setAttribute("open", "");
        }
      }
      if (!user) {
        requestAnimationFrame(() => {
          if (googleBtnRef.current) {
            googleBtnRef.current.focus();
          } else {
            emailInputRef.current?.focus();
          }
        });
      }
    } else if (wasOpenRef.current) {
      setError(null);
      setOAuthPending(null);
      setSentToEmail(null);
      const opener = returnFocusRef.current;
      const canFocusOpener =
        opener !== null && opener.isConnected && !opener.closest("[inert]");
      if (canFocusOpener) opener.focus();
      if (!canFocusOpener || document.activeElement !== opener) {
        fallbackFocusRef?.current?.focus();
      }
    }
    wasOpenRef.current = open;

    return () => {
      const dialog = dialogRef.current;
      if (dialog && dialog.open && typeof dialog.close === "function") {
        dialog.close();
      }
    };
  }, [open, user, returnFocusRef, fallbackFocusRef]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClearOAuthError?.();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose, onClearOAuthError]);

  useEffect(() => {
    if (open && !user && error) emailInputRef.current?.focus();
  }, [open, user, error]);

  if (!open) {
    return null;
  }

  const busy = submitting || oauthPending !== null;
  const displayedError = error ?? (oauthError ? t(oauthError) : null);

  const handleClose = () => {
    onClearOAuthError?.();
    onClose();
  };

  const handleToggleMode = () => {
    if (busy) return;
    const nextMode: AuthModalMode = activeMode === "signin" ? "signup" : "signin";
    setError(null);
    setSentToEmail(null);
    onClearOAuthError?.();
    if (onModeChange) {
      onModeChange(nextMode);
    } else {
      setInternalMode(nextMode);
    }
  };

  const handleOAuthClick = async (provider: OAuthProvider) => {
    if (user || busy || !onSignInWithOAuth) return;
    setError(null);
    onClearOAuthError?.();
    setOAuthPending(provider);
    const outcome = await onSignInWithOAuth(provider);
    if (!outcome.ok) {
      setOAuthPending(null);
      setError(outcome.message);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (user || busy) return;

    onClearOAuthError?.();
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setError(t("auth.emailInvalid"));
      emailInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    const outcome = await onSendMagicLink(trimmed);
    setSubmitting(false);

    if (outcome.ok) {
      setSentToEmail(trimmed);
      setEmail(trimmed);
    } else {
      setError(outcome.message);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await onSignOut();
    setSigningOut(false);
    handleClose();
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (node) => node.tabIndex !== -1,
    );
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (!active || active === first || !dialog.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !dialog.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={className ? `modal-dialog ${className}` : "modal-dialog"}
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      data-testid="auth-modal"
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const clickedOutside =
          (rect.width === 0 && rect.height === 0) ||
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom;
        if (clickedOutside) {
          handleClose();
        }
      }}
      onKeyDown={handleDialogKeyDown}
    >
      <form className="modal modal-card" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <div className="article-meta-row">
          <div>
            <h2 className="source-doc-title" id="auth-modal-title">
              {user
                ? t("auth.modalTitleSignedIn")
                : activeMode === "signup"
                  ? t("auth.modalTitleSignUp")
                  : t("auth.modalTitleSignedOut")}
            </h2>
            <p className="feed-desc">
              {user
                ? t("auth.modalDescSignedIn")
                : activeMode === "signup"
                  ? t("auth.modalDescSignUp")
                  : t("auth.modalDescSignedOut")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            data-testid="auth-close-btn"
            aria-label={t("auth.closeAria")}
            onClick={handleClose}
          >
            <X size={16} aria-hidden="true" />
            <span>{t("common.close")}</span>
          </button>
        </div>

        {user ? (
          <div className="auth-account-panel" data-testid="auth-account-panel">
            <div className="auth-account-card">
              <div className="source-tag-group">
                <span className="meta-badge verified">
                  <ShieldCheck size={13} aria-hidden="true" />
                  <span>{t("auth.signedInBadge")}</span>
                </span>
              </div>
              <div className="auth-account-email wrap-anywhere" data-testid="auth-user-email">
                {user.email ?? t("auth.verifiedAccountFallback")}
              </div>
              <p className="feed-desc" style={{ margin: 0 }}>
                {t("auth.accountSyncNote")}
              </p>
            </div>

            <div className="article-meta-row">
              <span className="feed-domain">{t("auth.autoRefreshNote")}</span>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                data-testid="auth-signout-btn"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                {signingOut ? (
                  <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <LogOut size={14} aria-hidden="true" />
                )}
                <span>{signingOut ? t("auth.signingOut") : t("auth.signOut")}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="auth-form-stack">
            {onSignInWithOAuth && (
              <>
                <div className="auth-oauth-stack">
                  <button
                    ref={googleBtnRef}
                    type="button"
                    className="btn auth-oauth-btn"
                    data-testid="auth-oauth-google"
                    aria-busy={oauthPending === "google"}
                    disabled={busy}
                    onClick={() => void handleOAuthClick("google")}
                  >
                    {oauthPending === "google" ? (
                      <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    ) : (
                      <GoogleGlyph />
                    )}
                    <span>{t("auth.oauth.google")}</span>
                  </button>

                  <button
                    type="button"
                    className="btn auth-oauth-btn"
                    data-testid="auth-oauth-azure"
                    aria-busy={oauthPending === "azure"}
                    disabled={busy}
                    onClick={() => void handleOAuthClick("azure")}
                  >
                    {oauthPending === "azure" ? (
                      <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    ) : (
                      <MicrosoftGlyph />
                    )}
                    <span>{t("auth.oauth.azure")}</span>
                  </button>
                </div>

                <div className="auth-divider" aria-hidden="true">
                  <span>{t("auth.oauth.divider")}</span>
                </div>
              </>
            )}

            {sentToEmail ? (
              <div
                className="probe-result ok"
                role="status"
                aria-live="polite"
                data-testid="auth-sent-notice"
              >
                <div style={{ display: "flex", alignItems: "flex-start", gap: "8px" }}>
                  <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
                  <div>
                    <strong>{t("auth.sentTitle")}</strong>
                    <p style={{ margin: "4px 0 0" }}>
                      {t("auth.sentBody", { email: sentToEmail })}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="auth-info-note">{t("auth.guestInfoNote")}</p>
            )}

            <div className="dev-field">
              <label htmlFor="auth-email-input">{t("auth.emailLabel")}</label>
              <input
                ref={emailInputRef}
                id="auth-email-input"
                name="email"
                type="email"
                className="glass-input"
                data-testid="auth-email-input"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError(null);
                  setSentToEmail(null);
                  onClearOAuthError?.();
                }}
                autoComplete="email"
                spellCheck={false}
                aria-invalid={Boolean(displayedError)}
                aria-describedby={displayedError ? "auth-email-error" : undefined}
                placeholder="ban@example.com"
                disabled={busy}
              />
            </div>

            {displayedError && (
              <p id="auth-email-error" role="alert" data-testid="auth-error" className="probe-result err">
                {displayedError}
              </p>
            )}

            <div className="article-meta-row">
              <span className="feed-domain">{t("auth.magicLinkFooterNote")}</span>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                data-testid="auth-submit-btn"
                disabled={busy}
              >
                {submitting ? (
                  <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <Mail size={14} aria-hidden="true" />
                )}
                <span>
                  {submitting
                    ? t("auth.sending")
                    : sentToEmail
                      ? t("auth.resendLink")
                      : activeMode === "signup"
                        ? t("auth.sendSignUpLink")
                        : t("auth.sendLink")}
                </span>
              </button>
            </div>

            <div className="auth-mode-switch" data-testid="auth-mode-switch">
              <span>
                {activeMode === "signup"
                  ? t("auth.switchToSignInPrompt")
                  : t("auth.switchToSignUpPrompt")}
              </span>
              <button
                type="button"
                className="auth-mode-switch-btn"
                data-testid="auth-mode-toggle"
                disabled={busy}
                onClick={handleToggleMode}
              >
                {activeMode === "signup"
                  ? t("auth.switchToSignInAction")
                  : t("auth.switchToSignUpAction")}
              </button>
            </div>
          </div>
        )}
      </form>
    </dialog>
  );
}
