"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { LOCALE_COOKIE } from "@/lib/i18n/server";
import { createClient } from "@/lib/supabase/server";

export type ProfileState = { ok?: boolean; error?: boolean };

const schema = z.object({
  display_name: z.string().trim().max(80).transform((v) => v || null),
  programme: z.string().trim().max(120).transform((v) => v || null),
  locale: z.enum(["fr", "en"]),
});

export async function saveProfile(_prev: ProfileState, form: FormData): Promise<ProfileState> {
  const parsed = schema.safeParse({
    display_name: String(form.get("display_name") ?? ""),
    programme: String(form.get("programme") ?? ""),
    locale: String(form.get("locale") ?? "fr"),
  });
  if (!parsed.success) return { error: true };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: true };

  const { error } = await supabase
    .from("profiles")
    .upsert({ id: auth.user.id, ...parsed.data, updated_at: new Date().toISOString() });
  if (error) return { error: true };

  (await cookies()).set(LOCALE_COOKIE, parsed.data.locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Records the uploaded photo's storage path (the upload itself runs in the browser). */
export async function setAvatar(path: string | null): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false };
  if (path && !path.startsWith(`${auth.user.id}/`)) return { ok: false };
  const { error } = await supabase
    .from("profiles")
    .upsert({ id: auth.user.id, avatar_path: path, updated_at: new Date().toISOString() });
  if (error) return { ok: false };
  revalidatePath("/app", "layout");
  return { ok: true };
}

const FILE_BUCKETS = ["cvs", "avatars"] as const;

type Bucket = ReturnType<Awaited<ReturnType<typeof createClient>>["storage"]["from"]>;

/** Every file under a folder, subfolders included (folders are listed with a null id). */
async function listFiles(bucket: Bucket, folder: string, depth = 0): Promise<string[] | null> {
  if (depth > 10) return null;
  const files: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await bucket.list(folder, { limit: 1000, offset });
    if (error) return null;
    for (const entry of data) {
      const path = `${folder}/${entry.name}`;
      if (entry.id) files.push(path);
      else {
        const nested = await listFiles(bucket, path, depth + 1);
        if (!nested) return null;
        files.push(...nested);
      }
    }
    if (data.length < 1000) return files;
  }
}

/**
 * Deletes the signed-in account on the server: every file in the user's
 * folders first (subfolders included), then the account itself (the
 * database refuses while files remain), then the session cookies.
 */
export async function deleteAccount(confirmation: string): Promise<{ error: true } | undefined> {
  if (!["SUPPRIMER", "DELETE"].includes(confirmation)) return { error: true };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: true };
  const folder = auth.user.id;

  for (const name of FILE_BUCKETS) {
    const bucket = supabase.storage.from(name);
    const files = await listFiles(bucket, folder);
    if (!files) return { error: true };
    for (let i = 0; i < files.length; i += 100) {
      const { error } = await bucket.remove(files.slice(i, i + 100));
      if (error) return { error: true };
    }
  }

  const { error } = await supabase.rpc("delete_my_account");
  if (error) return { error: true };

  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}
