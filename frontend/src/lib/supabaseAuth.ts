import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n.ts";
import type { TranslateFn } from "./i18n.ts";

export interface AuthUser {
  id: string;
  email: string | null;
}

export type AuthStatus = "disabled" | "loading" | "signed_out" | "signed_in";

export type OAuthProvider = "google" | "azure";
export type OAuthErrorKey = "auth.oauth.cancelled" | "auth.oauth.failed" | "auth.oauth.callbackFailed";

export type MagicLinkOutcome = { ok: true } | { ok: false; message: string };
export type OAuthOutcome = { ok: true } | { ok: false; message: string };
export type SignOutOutcome = { ok: true; remotelyRevoked: boolean } | { ok: false };

export interface SupabaseAuthState {
  enabled: boolean;
  status: AuthStatus;
  user: AuthUser | null;
  accessToken: string | null;
  identityGeneration: number;
  signOutNotice: string | null;
  oauthError: OAuthErrorKey | null;
  clearOAuthError: () => void;
  getAccessToken: (userId: string) => Promise<string | null>;
  sendMagicLink: (email: string) => Promise<MagicLinkOutcome>;
  signInWithOAuth: (provider: OAuthProvider) => Promise<OAuthOutcome>;
  signOut: () => Promise<SignOutOutcome>;
}

interface SupabaseEnvConfig {
  url: string;
  anonKey: string;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export const AUTH_URL_PARAMS: readonly string[] = [
  "access_token",
  "refresh_token",
  "expires_at",
  "expires_in",
  "token_type",
  "type",
  "provider_token",
  "provider_refresh_token",
  "code",
  "sb_flow_id",
  "error",
  "error_code",
  "error_description",
];

const AUTH_PARAM_SET = new Set<string>(AUTH_URL_PARAMS);

export function readOAuthRedirectError(
  loc: Pick<Location, "search" | "hash">,
): OAuthErrorKey | null {
  const searchParams = new URLSearchParams(loc.search || "");
  const rawHash = (loc.hash || "").replace(/^#/, "");
  const hashParams = rawHash.includes("=") ? new URLSearchParams(rawHash) : new URLSearchParams();

  const error = searchParams.get("error") ?? hashParams.get("error");
  const errorCode = searchParams.get("error_code") ?? hashParams.get("error_code");
  const errorDescription =
    searchParams.get("error_description") ?? hashParams.get("error_description");

  if (error === null && errorCode === null && errorDescription === null) {
    return null;
  }

  const normalizedError = (error ?? "").trim().toLowerCase();
  const normalizedCode = (errorCode ?? "").trim().toLowerCase();
  if (normalizedError === "access_denied" || normalizedCode === "access_denied") {
    return "auth.oauth.cancelled";
  }

  return "auth.oauth.failed";
}

export function scrubAuthParams(rawUrl: string): string {
  const isAbsolute = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(rawUrl);
  let parsed: URL;
  try {
    parsed = isAbsolute ? new URL(rawUrl) : new URL(rawUrl, "https://veribrief.invalid");
  } catch {
    return rawUrl;
  }

  let changed = false;
  for (const key of AUTH_URL_PARAMS) {
    if (parsed.searchParams.has(key)) {
      parsed.searchParams.delete(key);
      changed = true;
    }
  }

  const rawHash = parsed.hash.replace(/^#/, "");
  if (rawHash.length > 0 && rawHash.includes("=")) {
    const hashParams = new URLSearchParams(rawHash);
    let hashChanged = false;
    for (const key of Array.from(hashParams.keys())) {
      if (AUTH_PARAM_SET.has(key)) {
        hashParams.delete(key);
        hashChanged = true;
      }
    }
    if (hashChanged) {
      changed = true;
      const nextHash = hashParams.toString();
      parsed.hash = nextHash ? `#${nextHash}` : "";
    }
  }

  if (!changed) {
    return rawUrl;
  }

  return isAbsolute
    ? `${parsed.origin}${parsed.pathname}${parsed.search}${parsed.hash}`
    : `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

function readSupabaseConfig(): SupabaseEnvConfig | null {
  const url = String(import.meta.env.VITE_SUPABASE_URL ?? "").trim();
  const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();
  if (!url || !anonKey) {
    return null;
  }
  try {
    const parsed = new URL(url);
    const allowedProtocol =
      parsed.protocol === "https:" ||
      (parsed.protocol === "http:" && LOCAL_HOSTS.has(parsed.hostname));
    if (!allowedProtocol || parsed.username || parsed.password || parsed.search || parsed.hash) {
      return null;
    }
  } catch {
    return null;
  }
  return { url, anonKey };
}

let cachedClientPromise: Promise<SupabaseClient> | null = null;
let cachedConfigKey = "";

// Exact redirect URLs use the SDK's fixed verifier key across navigations.
const PKCE_FLOW_STORAGE = /-auth-token-(?:flows|flow-[a-f0-9]{32})-code-verifier$/;

export function isSupabaseAuthConfigured(): boolean {
  return readSupabaseConfig() !== null;
}

async function getSupabaseClient(): Promise<SupabaseClient | null> {
  const config = readSupabaseConfig();
  if (!config) {
    return null;
  }
  const key = `${config.url}\n${config.anonKey}`;
  if (cachedClientPromise && cachedConfigKey === key) {
    return cachedClientPromise;
  }
  cachedConfigKey = key;
  cachedClientPromise = import("@supabase/supabase-js").then(({ createClient }) => {
    const memory = new Map<string, string>();
    return createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
        storage: {
          getItem(key) {
            if (PKCE_FLOW_STORAGE.test(key)) return memory.get(key) ?? null;
            try { return memory.get(key) ?? window.localStorage.getItem(key); }
            catch { return memory.get(key) ?? null; }
          },
          setItem(key, value) {
            if (PKCE_FLOW_STORAGE.test(key)) {
              memory.set(key, value);
              return;
            }
            try { window.localStorage.setItem(key, value); memory.delete(key); }
            catch { memory.set(key, value); }
          },
          removeItem(key) {
            memory.delete(key);
            if (PKCE_FLOW_STORAGE.test(key)) return;
            try { window.localStorage.removeItem(key); }
            catch { /* Storage is unavailable. */ }
          },
        },
      },
    });
  });
  return cachedClientPromise;
}

function mapMagicLinkError(message: string, t: TranslateFn): string {
  const lower = message.toLowerCase();
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return t("auth.rateLimit");
  }
  if (lower.includes("invalid email") || lower.includes("unable to validate email")) {
    return t("auth.invalidEmail");
  }
  if (lower.includes("network") || lower.includes("fetch")) {
    return t("auth.networkError");
  }
  return t("auth.sendFailed");
}

function extractSessionState(session: Session | null): {
  user: AuthUser | null;
  accessToken: string | null;
} {
  if (!session?.user?.id || !session.access_token) {
    return { user: null, accessToken: null };
  }
  return {
    user: {
      id: session.user.id,
      email: session.user.email ?? null,
    },
    accessToken: session.access_token,
  };
}

export function scrubBrowserLocation(): void {
  if (typeof window === "undefined" || typeof window.history?.replaceState !== "function") {
    return;
  }
  const current = window.location.href;
  const scrubbed = scrubAuthParams(current);
  if (scrubbed !== current) {
    window.history.replaceState(window.history.state, "", scrubbed);
  }
}

export function useSupabaseAuth(serverAuthAllowed: boolean | null): SupabaseAuthState {
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;

  const configured = isSupabaseAuthConfigured();
  const enabled = configured && serverAuthAllowed !== false;

  const [status, setStatus] = useState<AuthStatus>(() => (enabled ? "loading" : "disabled"));
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const identity = useRef({ userId: null as string | null, generation: 0 });
  const [identityGeneration, setIdentityGeneration] = useState(0);
  const [signOutNotice, setSignOutNotice] = useState<string | null>(null);
  const [oauthError, setOAuthError] = useState<OAuthErrorKey | null>(() =>
    typeof window !== "undefined" ? readOAuthRedirectError(window.location) : null,
  );
  const authScope = useRef<AbortSignal | null>(null);

  const clearOAuthError = useCallback(() => {
    setOAuthError(null);
  }, []);

  const applySession = useCallback((session: Session | null, nextStatus?: AuthStatus) => {
    const next = extractSessionState(session);
    const userId = next.user?.id ?? null;
    if (next.user) {
      setOAuthError(null);
    }
    if (identity.current.userId !== userId) {
      identity.current = { userId, generation: identity.current.generation + 1 };
      setIdentityGeneration(identity.current.generation);
      setSignOutNotice(null);
    }
    setUser(next.user);
    setAccessToken(next.accessToken);
    setStatus(nextStatus ?? (next.user ? "signed_in" : "signed_out"));
  }, []);

  useEffect(() => {
    if (!signOutNotice) return;
    const timer = window.setTimeout(() => setSignOutNotice(null), 3400);
    return () => window.clearTimeout(timer);
  }, [signOutNotice]);

  useEffect(() => {
    if (!enabled) {
      applySession(null, "disabled");
      scrubBrowserLocation();
      return;
    }
    if (serverAuthAllowed === null) return;

    const hasCodeCallback = new URLSearchParams(window.location.search).has("code")
      && readOAuthRedirectError(window.location) === null;
    const scope = new AbortController();
    authScope.current = scope.signal;
    let unsubscribe: (() => void) | null = null;
    setStatus("loading");
    const updateSession = (session: Session | null) => {
      if (!scope.signal.aborted) applySession(session);
    };

    void getSupabaseClient()
      .then((client) => {
        if (scope.signal.aborted) return;
        if (!client) {
          applySession(null, "disabled");
          return;
        }
        let receivedAuthEvent = false;
        const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
          receivedAuthEvent = true;
          updateSession(session);
        });
        unsubscribe = () => listener.subscription.unsubscribe();
        return client.auth.getSession().then(
          ({ data }) => {
            if (!receivedAuthEvent) updateSession(data.session);
          },
          () => {
            if (!receivedAuthEvent) updateSession(null);
          },
        );
      })
      .catch(() => {
        updateSession(null);
      })
      .finally(() => {
        if (scope.signal.aborted) return;
        if (hasCodeCallback && identity.current.userId === null) {
          setOAuthError("auth.oauth.callbackFailed");
        }
        scrubBrowserLocation();
      });

    return () => {
      scope.abort();
      unsubscribe?.();
    };
  }, [applySession, enabled, serverAuthAllowed]);

  const getAccessToken = useCallback(async (userId: string): Promise<string | null> => {
    if (!enabled) return null;
    try {
      const client = await getSupabaseClient();
      const session = (await client?.auth.getSession())?.data.session;
      return session?.user.id === userId ? session.access_token : null;
    } catch {
      return null;
    }
  }, [enabled]);

  const sendMagicLink = useCallback(
    async (rawEmail: string): Promise<MagicLinkOutcome> => {
      clearOAuthError();
      if (!enabled) {
        return { ok: false, message: tRef.current("auth.notEnabled") };
      }
      const client = await getSupabaseClient();
      if (!client) {
        return { ok: false, message: tRef.current("auth.missingConfig") };
      }
      const email = rawEmail.trim();
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
      try {
        const { error } = await client.auth.signInWithOtp({
          email,
          options: {
            shouldCreateUser: true,
            ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
          },
        });
        if (error) {
          return { ok: false, message: mapMagicLinkError(error.message, tRef.current) };
        }
        return { ok: true };
      } catch {
        return {
          ok: false,
          message: tRef.current("auth.connectRetry"),
        };
      }
    },
    [enabled, clearOAuthError],
  );

  const signInWithOAuth = useCallback(
    async (provider: OAuthProvider): Promise<OAuthOutcome> => {
      clearOAuthError();
      if (!enabled) {
        return { ok: false, message: tRef.current("auth.notEnabled") };
      }
      const client = await getSupabaseClient();
      if (!client) {
        return { ok: false, message: tRef.current("auth.missingConfig") };
      }
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : undefined;
      const options: { redirectTo?: string; scopes?: string } = {};
      if (redirectTo) {
        options.redirectTo = redirectTo;
      }
      if (provider === "azure") {
        options.scopes = "email";
      }
      try {
        const { error } = await client.auth.signInWithOAuth({
          provider,
          options,
        });
        if (error) {
          return { ok: false, message: tRef.current("auth.oauth.failed") };
        }
        return { ok: true };
      } catch {
        return { ok: false, message: tRef.current("auth.oauth.failed") };
      }
    },
    [enabled, clearOAuthError],
  );

  const signOut = useCallback(async (): Promise<SignOutOutcome> => {
    const started = identity.current;
    const scope = authScope.current;
    const isCurrent = () => scope && !scope.aborted && (
      identity.current === started ||
      (identity.current.userId === null && identity.current.generation === started.generation + 1)
    );
    const fail = (): SignOutOutcome => {
      if (isCurrent()) setSignOutNotice(tRef.current("auth.signOutFailed"));
      return { ok: false };
    };

    if (!started.userId || !isCurrent()) return { ok: false };
    try {
      const client = await getSupabaseClient();
      if (identity.current !== started || scope?.aborted) return { ok: false };
      if (!client) return fail();
      let remotelyRevoked = false;
      try {
        const { error } = await client.auth.signOut({ scope: "local" });
        remotelyRevoked = !error;
      } catch {
        // The SDK removes the device session before attempting remote revocation.
      }
      if (!isCurrent()) return { ok: false };
      const { data, error } = await client.auth.getSession();
      if (data.session && data.session.user.id !== started.userId) return { ok: false };
      if (!isCurrent() || error || data.session) return fail();
      if (identity.current === started) applySession(null);
      setSignOutNotice(
        remotelyRevoked
          ? tRef.current("auth.signOutOk")
          : tRef.current("auth.signOutLocalOnly"),
      );
      return { ok: true, remotelyRevoked };
    } catch {
      return fail();
    }
  }, [applySession]);

  return {
    enabled,
    status,
    user,
    accessToken,
    identityGeneration,
    signOutNotice,
    oauthError,
    clearOAuthError,
    getAccessToken,
    sendMagicLink,
    signInWithOAuth,
    signOut,
  };
}
