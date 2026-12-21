import { translate } from "./i18n.ts";
import type { Lang } from "./i18n.ts";
import type { ProfileDetails } from "./presets.ts";

// Keep these in sync with the API limits in core/models.py.
export const PROFILE_TOPIC_LIMIT = 30;
export const PROFILE_TOPIC_LENGTH = 100;
export const PROFILE_SOURCE_LIMIT = 50;
export const PROFILE_LANGUAGE_LIMIT = 50;

export const INTEREST_LIMIT_MESSAGE = translate("vi", "profile.limit.maxInterests", {
  limit: PROFILE_TOPIC_LIMIT,
});
export const EXCLUDE_LIMIT_MESSAGE = translate("vi", "profile.limit.maxExcludes", {
  limit: PROFILE_TOPIC_LIMIT,
});
export const SOURCE_LIMIT_MESSAGE = translate("vi", "profile.limit.maxSources", {
  limit: PROFILE_SOURCE_LIMIT,
});

export function interestLimitMessage(lang: Lang = "vi"): string {
  return translate(lang, "profile.limit.maxInterests", { limit: PROFILE_TOPIC_LIMIT });
}

export function excludeLimitMessage(lang: Lang = "vi"): string {
  return translate(lang, "profile.limit.maxExcludes", { limit: PROFILE_TOPIC_LIMIT });
}

export function sourceLimitMessage(lang: Lang = "vi"): string {
  return translate(lang, "profile.limit.maxSources", { limit: PROFILE_SOURCE_LIMIT });
}

const LIVE_CONTENT_KINDS = new Set<string>(["full_text", "abstract", "feed_summary", "release_notes"]);

export function profileListIssue(
  { interests, excludes, filters }: Pick<ProfileDetails, "interests" | "excludes" | "filters">,
  lang: Lang = "vi",
): string | null {
  if (interests.length === 0) return translate(lang, "profile.limit.minInterests");
  if (interests.length > PROFILE_TOPIC_LIMIT) return interestLimitMessage(lang);
  if (excludes.length > PROFILE_TOPIC_LIMIT) return excludeLimitMessage(lang);
  if ([...interests, ...excludes].some((topic) => {
    const length = Array.from(topic).length;
    return length === 0 || length > PROFILE_TOPIC_LENGTH;
  })) {
    return translate(lang, "profile.limit.topicLength", { limit: PROFILE_TOPIC_LENGTH });
  }
  if ((filters?.source_ids.length ?? 0) > PROFILE_SOURCE_LIMIT) return sourceLimitMessage(lang);
  if ((filters?.languages.length ?? 0) > PROFILE_LANGUAGE_LIMIT) {
    return translate(lang, "profile.limit.maxLanguages", { limit: PROFILE_LANGUAGE_LIMIT });
  }
  if (filters?.content_kinds.some((kind) => !LIVE_CONTENT_KINDS.has(kind))) {
    return translate(lang, "profile.limit.invalidContentKind");
  }
  return null;
}

export function profileRepairNotice(issue: string, lang: Lang = "vi"): string {
  return translate(lang, "profile.limit.repairPrefix", { issue });
}
