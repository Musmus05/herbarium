"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { locales, type Locale } from "@/lib/i18n/dictionaries";
import { LOCALE_COOKIE } from "@/lib/i18n/server";
import { DEMO_USER_ID } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";

export async function setLocale(locale: Locale) {
  if (!locales.includes(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  // Signed in: the choice is the account's, so it follows to other devices.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const id = data?.claims?.sub;
  if (id && id !== DEMO_USER_ID) await supabase.from("profiles").upsert({ id, locale, updated_at: new Date().toISOString() });
  revalidatePath("/", "layout");
}
