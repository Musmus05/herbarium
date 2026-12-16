import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { DEMO_USER_ID } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";
import { defaultLocale, dictionaries, locales, type Locale } from "./dictionaries";

export const LOCALE_COOKIE = "locale";

const isLocale = (v: unknown): v is Locale => (locales as readonly unknown[]).includes(v);

/** The language saved in the signed-in person's profile, if any. */
const accountLocale = cache(async (): Promise<Locale | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const id = data?.claims?.sub;
  // The demo account is shared: each visitor keeps their own language.
  if (!id || id === DEMO_USER_ID) return null;
  const { data: profile } = await supabase.from("profiles").select("locale").eq("id", id).maybeSingle();
  return isLocale(profile?.locale) ? profile.locale : null;
});

/**
 * Signed in, the account's language wins (the same on every device); then
 * the language picked on this browser; then the browser's own language.
 */
export const getLocale = cache(async (): Promise<Locale> => {
  const account = await accountLocale();
  if (account) return account;

  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(stored)) return stored;

  const accept = (await headers()).get("accept-language") ?? "";
  const preferred = accept.split(",")[0]?.slice(0, 2).toLowerCase();
  return preferred === "en" ? "en" : defaultLocale;
});

export async function getDictionary() {
  const locale = await getLocale();
  return { locale, t: dictionaries[locale] };
}
