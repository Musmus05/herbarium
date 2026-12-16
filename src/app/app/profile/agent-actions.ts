"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { generateToken } from "@/lib/agents/tokens";
import { createClient } from "@/lib/supabase/server";

export type CreateKeyState = {
  key?: { id: string; token: string; name: string };
  error?: "generic" | "name" | "tooMany";
};

const EXPIRY_DAYS = { "30": 30, "90": 90, "365": 365, never: null } as const;

const schema = z.object({
  name: z.string().trim().min(1).max(40),
  scope: z.enum(["read", "write"]),
  expiry: z.enum(["30", "90", "365", "never"]),
});

/** Creates a key; the full key is returned once and only its hash is stored. */
export async function createAgentKey(_prev: CreateKeyState, form: FormData): Promise<CreateKeyState> {
  const parsed = schema.safeParse({
    name: String(form.get("name") ?? ""),
    scope: String(form.get("scope") ?? "read"),
    expiry: String(form.get("expiry") ?? "90"),
  });
  if (!parsed.success) return { error: parsed.error.issues.some((i) => i.path[0] === "name") ? "name" : "generic" };

  const supabase = await createClient();
  const days = EXPIRY_DAYS[parsed.data.expiry];
  const { token, hash, prefix } = generateToken();
  const { data, error } = await supabase.from("api_tokens").insert({
    name: parsed.data.name,
    scope: parsed.data.scope,
    token_hash: hash,
    prefix,
    expires_at: days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString(),
  }).select("id").single();
  if (error) return { error: error.message.includes("too_many_tokens") ? "tooMany" : "generic" };

  revalidatePath("/app/profile");
  return { key: { id: data.id, token, name: parsed.data.name } };
}

/** Deletes a key; the agent using it loses access at once. */
export async function revokeAgentKey(id: string): Promise<{ ok: boolean }> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase.from("api_tokens").delete().eq("id", id).select("id");
  if (error || !data?.length) return { ok: false };
  revalidatePath("/app/profile");
  return { ok: true };
}
