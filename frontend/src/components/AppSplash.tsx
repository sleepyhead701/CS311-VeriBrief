import { Loader2, ShieldCheck } from "lucide-react";
import { useI18n } from "../lib/i18n.ts";

export function AppSplash() {
  const { t } = useI18n();

  return (
    <div className="app-splash" data-testid="app-splash">
      <div className="app-splash-card" role="status" aria-live="polite" aria-label={t("common.loading")}>
        <span className="brand-mark app-splash-mark" aria-hidden="true">
          <ShieldCheck size={20} strokeWidth={2.1} />
        </span>
        <span className="brand-name app-splash-wordmark">VeriBrief</span>
        <div className="app-splash-status">
          <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span>{t("common.loading")}</span>
        </div>
      </div>
    </div>
  );
}
