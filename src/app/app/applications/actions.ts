"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { CHANNELS, STATUSES, TYPES, type Status } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";

/** A field error, translated by the form (dictionary form.errors). */
export type FieldError = "required" | "tooLong" | "url" | "email" | "duration" | "date" | "answerBeforeApplied" | "invalid";

export type FormState = {
  error?: "generic" | "notFound";
  fieldErrors?: Record<string, FieldError>;
  /** What was submitted, so the form shows it again after an error. */
  values?: Record<string, string>;
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const optionalDate = z
  .string()
  .trim()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/)
  .transform((v) => v || null);

const fields = z.object({
  company: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(160),
  // Ticked tags, sent as "research,abroad". None ticked: other.
  types: z
    .string()
    .transform((v) => [...new Set(v.split(",").filter(Boolean))])
    .pipe(z.array(z.enum(TYPES as [string, ...string[]])).max(TYPES.length))
    .transform((v) => (v.length ? v : ["other"])),
  status: z.enum(STATUSES as [string, ...string[]]),
  channel: z.enum(CHANNELS as [string, ...string[]]),
  city: optionalText(80),
  country: optionalText(80),
  url: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v || null))
    .pipe(z.string().url().nullable()),
  cv_id: z
    .string()
    .trim()
    .transform((v) => v || null)
    .pipe(z.string().uuid().nullable()),
  applied_on: optionalDate,
  follow_up_on: optionalDate,
  answered_on: optionalDate,
  start_on: optionalDate,
  duration_months: z
    .string()
    .trim()
    .transform((v) => (v ? Number(v) : null))
    .pipe(z.number().int().min(1).max(24).nullable()),
  contact_name: optionalText(120),
  contact_email: z
    .string()
    .trim()
    .transform((v) => v || null)
    .pipe(z.string().email().nullable()),
  notes: optionalText(5000),
  feedback: optionalText(5000),
});

const schema = fields.refine((v) => !v.answered_on || !v.applied_on || v.answered_on >= v.applied_on, {
  path: ["answered_on"],
  params: { reason: "answerBeforeApplied" },
});

function raw(form: FormData) {
  return Object.fromEntries(
    Object.keys(fields.shape).map((k) => [k, k === "types" ? form.getAll(k).map(String).join(",") : String(form.get(k) ?? "")]),
  );
}

const DATES = new Set(["applied_on", "follow_up_on", "answered_on", "start_on"]);

function errorFor(issue: z.core.$ZodIssue): FieldError {
  const key = String(issue.path[0]);
  if (issue.code === "custom") return "answerBeforeApplied";
  if (issue.code === "too_big" && key !== "duration_months") return "tooLong";
  if (key === "company" || key === "role") return "required";
  if (key === "url") return "url";
  if (key === "contact_email") return "email";
  if (key === "duration_months") return "duration";
  if (DATES.has(key)) return "date";
  return "invalid";
}

function fieldErrors(error: z.ZodError) {
  const out: Record<string, FieldError> = {};
  for (const issue of error.issues) out[String(issue.path[0])] ??= errorFor(issue);
  return out;
}

function isUuid(id: string) {
  return z.string().uuid().safeParse(id).success;
}

/** Database refusals the form can point at a field. */
function dbError(error: { code?: string; message: string }, values: Record<string, string>): FormState {
  if (error.code === "23514" && error.message.includes("answered_after_applied")) {
    return { fieldErrors: { answered_on: "answerBeforeApplied" }, values };
  }
  return { error: "generic", values };
}

type Parsed = z.infer<typeof schema>;
type Row = Omit<Parsed, "types" | "status" | "channel"> & {
  types: (typeof TYPES)[number][];
  status: Status;
  channel: (typeof CHANNELS)[number];
};

export async function createApplication(_prev: FormState, form: FormData): Promise<FormState> {
  const values = raw(form);
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), values };

  // The page draws the plant from this id before the record exists, so the
  // preview and the saved specimen are the same plant.
  const id = z.string().uuid().safeParse(form.get("id"));
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("applications")
    .insert({ ...(parsed.data as Row), ...(id.success ? { id: id.data } : {}) })
    .select("id")
    .single();
  if (error) return dbError(error, values);

  revalidatePath("/app", "layout");
  redirect(`/app/applications/${data.id}`);
}

export async function updateApplication(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const values = raw(form);
  if (!isUuid(id)) return { error: "notFound", values };
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase.from("applications").update(parsed.data as Row).eq("id", id).select("id");
  if (error) return dbError(error, values);
  // Nothing updated: deleted elsewhere, or not this person's.
  if (!data.length) return { error: "notFound", values };

  revalidatePath("/app", "layout");
  redirect(`/app/applications/${id}`);
}

export async function setStatus(id: string, status: Status): Promise<{ ok: boolean }> {
  if (!STATUSES.includes(status) || !isUuid(id)) return { ok: false };
  const supabase = await createClient();
  // A draft that goes out gets its date sent from the database (touch_application).
  const { data, error } = await supabase.from("applications").update({ status }).eq("id", id).select("id");
  if (error || !data.length) return { ok: false };
  revalidatePath("/app", "layout");
  return { ok: true };
}

export async function deleteApplication(id: string): Promise<{ ok: false }> {
  if (!isUuid(id)) return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase.from("applications").delete().eq("id", id).select("id");
  if (error || !data.length) return { ok: false };
  revalidatePath("/app", "layout");
  redirect("/app/applications");
}
