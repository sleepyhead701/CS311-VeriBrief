import { AlertCircle, ArrowLeft, ArrowRight, Eye, RefreshCw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ApiError, getSharedBrief } from "../api/client.ts";
import { isAbortError } from "../api/sse.ts";
import type { BriefResult } from "../api/types.ts";
import { useI18n } from "../lib/i18n.ts";
import { SplitWorkbench } from "./SplitWorkbench.tsx";

interface SharedBriefViewProps {
  token: string;
}

type SharedViewState =
  | { kind: "loading" }
  | { kind: "not_found" }
  | { kind: "error" }
  | { kind: "ready"; result: BriefResult };

export function SharedBriefView({ token }: SharedBriefViewProps) {
  const { lang, setLang, t, formatDate } = useI18n();
  const [state, setState] = useState<SharedViewState>({ kind: "loading" });
  const [reloadNonce, setReloadNonce] = useState(0);
  const [toasts, setToasts] = useState<Array<{ id: number; message: string }>>([]);

  const notify = useCallback((message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  // Ensure <meta name="robots" content="noindex"> while viewing a shared link.
  useEffect(() => {
    if (typeof document === "undefined") return;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    let created = false;
    const prevContent = meta?.getAttribute("content") ?? null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "robots");
      document.head.appendChild(meta);
      created = true;
    }
    meta.setAttribute("content", "noindex");
    return () => {
      if (!meta) return;
      if (created) {
        meta.remove();
      } else if (prevContent !== null) {
        meta.setAttribute("content", prevContent);
      } else {
        meta.removeAttribute("content");
      }
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: "loading" });

    void getSharedBrief(token, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setState({ kind: "ready", result });
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
          setState({ kind: "not_found" });
          return;
        }
        setState({ kind: "error" });
      });

    return () => controller.abort();
  }, [token, reloadNonce]);

  return (
    <div className="shared-shell" data-testid="shared-brief-view" aria-label={t("share.publicViewAria")}>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <a href="/" className="shared-brand-link" data-testid="shared-brand-link" aria-label={t("share.publicBackHome")}>
              <span className="brand-mark" aria-hidden="true">
                <ShieldCheck size={18} strokeWidth={2.1} />
              </span>
              <span className="brand-name">VeriBrief</span>
            </a>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="btn btn-sm btn-ghost shared-lang-toggle"
              data-testid="shared-lang-toggle"
              aria-label={t("lang.collapsedAria", { lang: lang.toUpperCase() })}
              onClick={() => setLang(lang === "vi" ? "en" : "vi")}
            >
              {lang === "vi" ? t("lang.vi") : t("lang.en")}
            </button>
            <a href="/" className="btn btn-sm" data-testid="shared-home-btn" aria-label={t("share.publicBackHome")}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>{t("share.publicBackHome")}</span>
            </a>
          </div>
        </div>
      </header>

      <div className="content-frame">
        <main id="main-workbench" className="view-section">
          {state.kind === "loading" && (
            <div
              className="editorial-surface article-card"
              data-testid="shared-brief-loading"
              aria-busy="true"
              aria-label={t("share.publicLoadingAria")}
            >
              <div className="skeleton-line" style={{ width: "36%", height: "16px" }} />
              <div className="skeleton-line" style={{ width: "80%", height: "28px" }} />
              <div className="skeleton-line" style={{ width: "100%", height: "16px" }} />
              <div className="skeleton-line" style={{ width: "90%", height: "16px" }} />
            </div>
          )}

          {state.kind === "not_found" && (
            <>
              <section
                className="editorial-surface article-card"
                data-testid="shared-brief-404"
                role="status"
              >
                <h1 className="article-headline">{t("share.publicNotFoundTitle")}</h1>
                <p className="feed-desc">{t("share.publicNotFoundDesc")}</p>
                <div>
                  <a href="/" className="btn btn-primary btn-sm" data-testid="shared-brief-home-link">
                    <ArrowLeft size={14} aria-hidden="true" />
                    <span>{t("share.publicBackHome")}</span>
                  </a>
                </div>
              </section>

              <aside className="editorial-surface shared-cta-bar" data-testid="shared-brief-cta">
                <div className="shared-cta-copy">
                  <ShieldCheck size={16} aria-hidden="true" />
                  <span>{t("share.publicCtaLead")}</span>
                </div>
                <a href="/" className="btn btn-primary btn-sm" data-testid="shared-brief-cta-link">
                  <span>{t("share.publicCtaAction")}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </a>
              </aside>
            </>
          )}

          {state.kind === "error" && (
            <section
              role="alert"
              className="status-banner error"
              data-testid="shared-brief-error"
            >
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong>{t("share.publicErrorTitle")}</strong>
                <p style={{ margin: "4px 0 10px" }}>{t("share.publicErrorDesc")}</p>
                <button
                  type="button"
                  className="btn btn-sm"
                  data-testid="shared-brief-retry"
                  onClick={() => setReloadNonce((n) => n + 1)}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{t("common.retry")}</span>
                </button>
              </div>
            </section>
          )}

          {state.kind === "ready" && (
            <>
              <div
                className="status-banner neutral shared-readonly-banner"
                role="status"
                data-testid="shared-brief-banner"
              >
                <Eye size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
                <div className="shared-banner-meta">
                  <strong>{t("share.publicBanner")}</strong>
                  <span className="feed-domain">
                    {t("share.publicCreatedAt", { date: formatDate(state.result.created_at) })}
                  </span>
                </div>
              </div>

              <SplitWorkbench
                key={state.result.run_id}
                result={state.result}
                readOnly
                onNotify={notify}
              />

              <aside className="editorial-surface shared-cta-bar" data-testid="shared-brief-cta">
                <div className="shared-cta-copy">
                  <ShieldCheck size={16} aria-hidden="true" />
                  <span>{t("share.publicCtaLead")}</span>
                </div>
                <a href="/" className="btn btn-primary btn-sm" data-testid="shared-brief-cta-link">
                  <span>{t("share.publicCtaAction")}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </a>
              </aside>
            </>
          )}
        </main>
      </div>

      <div className="toast-host" aria-live="polite" data-testid="toast-host">
        {toasts.map((toast) => (
          <div key={toast.id} role="status" className="toast-pill">
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
}
