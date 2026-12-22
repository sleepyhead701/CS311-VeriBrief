import { AlertTriangle, Check, Copy, Link2, Loader2, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { copyTextToClipboard } from "../lib/export.ts";
import { useI18n } from "../lib/i18n.ts";

interface ShareLinkControlsProps {
  runId: string;
  sharePath: string | null | undefined;
  warningAcknowledged: boolean;
  onAcknowledgeWarning: () => void;
  onCreateShare: (runId: string) => Promise<string | null>;
  onRevokeShare: (runId: string) => Promise<boolean>;
  onNotify?: (message: string) => void;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ShareLinkControls({
  runId,
  sharePath,
  warningAcknowledged,
  onAcknowledgeWarning,
  onCreateShare,
  onRevokeShare,
  onNotify,
}: ShareLinkControlsProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<"creating" | "revoking" | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [finishedAction, setFinishedAction] = useState<"create" | "revoke" | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);
  const revokeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const proceedBtnRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!finishedAction || busy) return;
    const target = !sharePath ? triggerRef : finishedAction === "create" ? copyRef : revokeRef;
    target.current?.focus();
    setFinishedAction(null);
  }, [busy, finishedAction, sharePath]);

  useEffect(() => {
    if (confirmOpen) {
      const dialog = dialogRef.current;
      if (dialog) {
        if (typeof dialog.showModal === "function") {
          if (!dialog.open) dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
      requestAnimationFrame(() => proceedBtnRef.current?.focus());
    } else if (wasOpenRef.current) {
      triggerRef.current?.focus();
    }
    wasOpenRef.current = confirmOpen;

    return () => {
      const dialog = dialogRef.current;
      if (dialog && dialog.open && typeof dialog.close === "function") {
        dialog.close();
      }
    };
  }, [confirmOpen]);

  useEffect(() => {
    if (!confirmOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setConfirmOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmOpen]);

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

  const runCreate = async () => {
    if (busy) return;
    setBusy("creating");
    try {
      await onCreateShare(runId);
    } finally {
      setBusy(null);
      setFinishedAction("create");
    }
  };

  const handleCreateClick = () => {
    if (busy) return;
    if (!warningAcknowledged) {
      setConfirmOpen(true);
      return;
    }
    void runCreate();
  };

  const handleConfirmProceed = () => {
    onAcknowledgeWarning();
    setConfirmOpen(false);
    void runCreate();
  };

  const fullUrl =
    sharePath && typeof window !== "undefined"
      ? `${window.location.origin}${sharePath}`
      : (sharePath ?? "");

  const handleCopy = async () => {
    if (!fullUrl) return;
    const ok = await copyTextToClipboard(fullUrl);
    if (ok) {
      setCopied(true);
      onNotify?.(t("share.linkCopiedToast"));
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      onNotify?.(t("share.failedToast"));
    }
  };

  const handleRevoke = async () => {
    if (busy) return;
    setBusy("revoking");
    try {
      await onRevokeShare(runId);
    } finally {
      setBusy(null);
      setFinishedAction("revoke");
    }
  };

  if (sharePath) {
    return (
      <div className="share-link-panel" data-testid={`share-panel-${runId}`}>
        <span
          className="share-link-url wrap-anywhere"
          data-testid={`share-url-${runId}`}
          aria-label={t("share.linkUrlAria")}
          translate="no"
        >
          {fullUrl}
        </span>
        <div className="share-link-actions">
          <button
            ref={copyRef}
            type="button"
            className="btn btn-sm btn-touch"
            data-testid={`share-copy-${runId}`}
            disabled={busy !== null}
            onClick={() => void handleCopy()}
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span>{copied ? t("share.copiedLink") : t("share.copyLink")}</span>
          </button>
          <button
            ref={revokeRef}
            type="button"
            className="btn btn-sm btn-danger btn-touch"
            data-testid={`share-revoke-${runId}`}
            disabled={busy !== null}
            onClick={() => void handleRevoke()}
          >
            {busy === "revoking" ? (
              <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <Trash2 size={14} aria-hidden="true" />
            )}
            <span>{busy === "revoking" ? t("share.revoking") : t("share.revokeLink")}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-sm btn-touch"
        data-testid={`share-create-${runId}`}
        disabled={busy !== null}
        aria-busy={busy === "creating"}
        onClick={handleCreateClick}
      >
        {busy === "creating" ? (
          <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <Link2 size={14} aria-hidden="true" />
        )}
        <span>{busy === "creating" ? t("share.creating") : t("share.createLink")}</span>
      </button>

      {confirmOpen && (
        <dialog
          ref={dialogRef}
          className="modal-dialog"
          aria-modal="true"
          aria-labelledby={`share-confirm-title-${runId}`}
          data-testid={`share-confirm-dialog-${runId}`}
          onCancel={(event) => {
            event.preventDefault();
            setConfirmOpen(false);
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
            if (clickedOutside) setConfirmOpen(false);
          }}
          onKeyDown={handleDialogKeyDown}
        >
          <div className="modal modal-card">
            <div className="article-meta-row">
              <h2 className="source-doc-title" id={`share-confirm-title-${runId}`}>
                {t("share.confirmTitle")}
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-touch"
                aria-label={t("common.close")}
                onClick={() => setConfirmOpen(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="status-banner warning" role="note">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
              <span>{t("share.confirmWarning")}</span>
            </div>

            <div className="article-meta-row" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-touch"
                data-testid={`share-confirm-cancel-${runId}`}
                onClick={() => setConfirmOpen(false)}
              >
                {t("common.cancel")}
              </button>
              <button
                ref={proceedBtnRef}
                type="button"
                className="btn btn-primary btn-sm btn-touch"
                data-testid={`share-confirm-proceed-${runId}`}
                onClick={handleConfirmProceed}
              >
                <Link2 size={14} aria-hidden="true" />
                <span>{t("share.confirmProceed")}</span>
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
