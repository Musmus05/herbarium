"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Field, fieldClass, ruledClass, StatusMark } from "@/components/ui";
import { SpecimenPlate } from "@/components/specimen-plate";
import { SpecimenLabel } from "@/components/specimen-label";
import { CHANNELS, FOLLOW_UP_DAYS, STATUSES, TYPES, type Application, type Cv, type InternshipType, type Status } from "@/lib/domain";
import { addDays, formatDay, todayIso } from "@/lib/dates";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import type { FormState } from "./actions";

type Props = {
  t: Pick<Dictionary, "form" | "type" | "status" | "channel" | "detail" | "meta">;
  locale: string;
  cvs: Cv[];
  application?: Application;
  /** Id of the record: the existing one, or the one the new record will get. */
  plantSeed: string;
  /** Accession number shown on the label and the submit ticket. */
  number: string;
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  cancelHref: string;
};

type Draft = { company: string; role: string; types: InternshipType[]; status: Status; applied: string; cv: string; city: string; country: string };

/**
 * The application form, filled in like a herbarium label: ruled blanks,
 * hand-cut type tags, and beside it the specimen being made, whose plant and
 * label follow what is typed.
 */
export function ApplicationForm({ t, locale, cvs, application: a, plantSeed, number, action, cancelHref }: Props) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  const formRef = useRef<HTMLFormElement>(null);
  const initialApplied = a ? (a.applied_on ?? "") : todayIso();
  const [applied, setApplied] = useState(initialApplied);
  const [appliedTouched, setAppliedTouched] = useState(Boolean(a?.applied_on));
  const [followUp, setFollowUp] = useState(
    a ? (a.follow_up_on ?? "") : initialApplied ? addDays(initialApplied, FOLLOW_UP_DAYS) : "",
  );
  const [followUpTouched, setFollowUpTouched] = useState(Boolean(a?.follow_up_on));

  // A draft has no date sent yet; it gets one (and a follow-up) once it goes out.
  function onStatus(next: Status) {
    if (appliedTouched) return;
    const day = next === "to_apply" ? "" : applied || (next === "withdrawn" ? "" : todayIso());
    setApplied(day);
    if (!followUpTouched) setFollowUp(day ? addDays(day, FOLLOW_UP_DAYS) : "");
  }
  const activeCvs = cvs.filter((cv) => !cv.archived || cv.id === a?.cv_id);
  // A new application suggests the latest CV; an existing one keeps its own (or none).
  const initialCv = a ? (a.cv_id ?? "") : (activeCvs[0]?.id ?? "");
  const [draft, setDraft] = useState<Draft>({
    company: a?.company ?? "",
    role: a?.role ?? "",
    types: a?.types ?? [],
    status: a?.status ?? "applied",
    applied: initialApplied,
    cv: initialCv,
    city: a?.city ?? "",
    country: a?.country ?? "",
  });

  const f = t.form;
  // After an error, the form shows what was submitted rather than the saved values.
  const values = state.values;
  const v = (name: string, saved: string | number | null | undefined) => values?.[name] ?? (saved == null ? "" : String(saved));
  const err = (name: string) => {
    const code = state.fieldErrors?.[name];
    return code ? (f.errors[code] ?? f.errors.invalid) : undefined;
  };
  const invalid = (name: string) => (state.fieldErrors?.[name] ? true : undefined);
  /** Links a field to its error, or else to its hint. */
  const describe = (name: string, hint = false) =>
    state.fieldErrors?.[name] ? `${name}-error` : hint ? `${name}-hint` : undefined;
  // Ticked types: what was submitted after an error, else the saved ones.
  const checkedTypes = values?.types !== undefined ? values.types.split(",") : (a?.types ?? []);
  const hasError = (...names: string[]) => names.some((n) => state.fieldErrors?.[n]);

  // Take the person to the first field to fix.
  useEffect(() => {
    if (!state.fieldErrors) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);

  function readDraft() {
    const data = new FormData(formRef.current!);
    const get = (k: string) => String(data.get(k) ?? "");
    setDraft({
      company: get("company"),
      role: get("role"),
      types: data.getAll("types").map(String) as InternshipType[],
      status: (get("status") || "applied") as Status,
      applied: get("applied_on"),
      cv: get("cv_id"),
      city: get("city"),
      country: get("country"),
    });
  }

  const place = [draft.city, draft.country].filter(Boolean).join(", ");
  const cvLabel = cvs.find((cv) => cv.id === draft.cv)?.label;

  return (
    <div className="mt-8 grid gap-12 lg:grid-cols-[minmax(0,1fr)_19rem] xl:gap-16">
      <form ref={formRef} action={formAction} onInput={readDraft} onChange={readDraft} className="grid max-w-3xl gap-10" noValidate>
        {!a && <input type="hidden" name="id" value={plantSeed} />}

        <Section title={f.essentials}>
          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
            <Field label={f.company} htmlFor="company" error={err("company")}>
              <input id="company" name="company" required maxLength={120} autoFocus={!a} defaultValue={v("company", a?.company)} aria-invalid={invalid("company")} aria-describedby={describe("company")} className={`${fieldClass} font-serif text-lg`} autoComplete="organization" />
            </Field>
            <Field label={f.role} htmlFor="role" error={err("role")}>
              <input id="role" name="role" required maxLength={160} defaultValue={v("role", a?.role)} aria-invalid={invalid("role")} aria-describedby={describe("role")} className={fieldClass} autoComplete="organization-title" />
            </Field>
          </div>

          <fieldset>
            <legend className="mb-3 text-sm font-medium text-ink">
              {f.type} <span className="font-normal text-ink-3">{f.typeHint}</span>
            </legend>
            <div className="flex flex-wrap gap-x-2 gap-y-2.5">
              {TYPES.map((type) => (
                <label key={type} className="cursor-pointer">
                  <input type="checkbox" name="types" value={type} defaultChecked={checkedTypes.includes(type)} className="peer sr-only" />
                  <span className="tag-cut inline-flex h-9 items-center border-[1.5px] border-rule-strong bg-sheet-raised/60 px-4 text-sm text-ink-2 hover:border-ink-3 hover:text-ink peer-checked:border-fern peer-checked:bg-fern peer-checked:text-fern-ink peer-checked:hover:border-fern peer-checked:hover:text-fern-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-tape">
                    {t.type[type]}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-3">
            <Field label={f.status} htmlFor="status">
              <select id="status" name="status" defaultValue={v("status", a?.status ?? "applied")} onChange={(e) => onStatus(e.target.value as Status)} className={fieldClass}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t.status[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={f.appliedOn} htmlFor="applied_on" error={err("applied_on")}>
              <input
                id="applied_on"
                name="applied_on"
                type="date"
                value={applied}
                onChange={(e) => {
                  setApplied(e.target.value);
                  setAppliedTouched(true);
                  if (!followUpTouched) setFollowUp(e.target.value ? addDays(e.target.value, FOLLOW_UP_DAYS) : "");
                }}
                aria-invalid={invalid("applied_on")}
                aria-describedby={describe("applied_on")}
                className={fieldClass}
              />
            </Field>
            <Field label={f.cv} htmlFor="cv_id">
              <select id="cv_id" name="cv_id" defaultValue={v("cv_id", initialCv)} className={fieldClass}>
                <option value="">{f.noCv}</option>
                {activeCvs.map((cv) => (
                  <option key={cv.id} value={cv.id}>
                    {cv.label}
                  </option>
                ))}
              </select>
              {cvs.length === 0 && (
                <Link href="/app/cvs" className="mt-1.5 inline-block text-sm text-action underline underline-offset-4">
                  {f.addCv}
                </Link>
              )}
            </Field>
          </div>
        </Section>

        <Collapsible title={f.details} defaultOpen={Boolean(a) || hasError("url", "city", "country", "contact_name", "contact_email", "start_on", "duration_months")}>
          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
            <Field label={f.channel} htmlFor="channel">
              <select id="channel" name="channel" defaultValue={v("channel", a?.channel ?? "job_board")} className={fieldClass}>
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {t.channel[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={f.url} htmlFor="url" error={err("url")} optional={f.optional}>
              <input id="url" name="url" type="url" inputMode="url" maxLength={500} defaultValue={v("url", a?.url)} aria-invalid={invalid("url")} aria-describedby={describe("url")} className={fieldClass} placeholder="https://" />
            </Field>
            <Field label={f.city} htmlFor="city" error={err("city")} optional={f.optional}>
              <input id="city" name="city" maxLength={80} defaultValue={v("city", a?.city)} aria-invalid={invalid("city")} aria-describedby={describe("city")} className={fieldClass} autoComplete="address-level2" />
            </Field>
            <Field label={f.country} htmlFor="country" error={err("country")} optional={f.optional}>
              <input id="country" name="country" maxLength={80} defaultValue={v("country", a?.country)} aria-invalid={invalid("country")} aria-describedby={describe("country")} className={fieldClass} autoComplete="country-name" />
            </Field>
            <Field label={f.contactName} htmlFor="contact_name" error={err("contact_name")} optional={f.optional}>
              <input id="contact_name" name="contact_name" maxLength={120} defaultValue={v("contact_name", a?.contact_name)} aria-invalid={invalid("contact_name")} aria-describedby={describe("contact_name")} className={fieldClass} />
            </Field>
            <Field label={f.contactEmail} htmlFor="contact_email" error={err("contact_email")} optional={f.optional}>
              <input id="contact_email" name="contact_email" type="email" maxLength={200} defaultValue={v("contact_email", a?.contact_email)} aria-invalid={invalid("contact_email")} aria-describedby={describe("contact_email")} className={fieldClass} />
            </Field>
            <Field label={f.startOn} htmlFor="start_on" error={err("start_on")} optional={f.optional}>
              <input id="start_on" name="start_on" type="date" defaultValue={v("start_on", a?.start_on)} aria-invalid={invalid("start_on")} aria-describedby={describe("start_on")} className={fieldClass} />
            </Field>
            <Field label={f.duration} htmlFor="duration_months" error={err("duration_months")} optional={f.optional}>
              <input id="duration_months" name="duration_months" type="number" min={1} max={24} inputMode="numeric" defaultValue={v("duration_months", a?.duration_months)} aria-invalid={invalid("duration_months")} aria-describedby={describe("duration_months")} className={fieldClass} />
            </Field>
          </div>
        </Collapsible>

        <Collapsible title={f.tracking} defaultOpen={Boolean(a) || hasError("follow_up_on", "answered_on", "notes", "feedback")}>
          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
            <Field label={f.followUpOn} htmlFor="follow_up_on" hint={f.followUpHint} error={err("follow_up_on")}>
              <input
                id="follow_up_on"
                name="follow_up_on"
                type="date"
                value={followUp}
                onChange={(e) => {
                  setFollowUp(e.target.value);
                  setFollowUpTouched(true);
                }}
                aria-invalid={invalid("follow_up_on")}
                aria-describedby={describe("follow_up_on", true)}
                className={fieldClass}
              />
            </Field>
            <Field label={f.answeredOn} htmlFor="answered_on" error={err("answered_on")} optional={f.optional}>
              <input id="answered_on" name="answered_on" type="date" defaultValue={v("answered_on", a?.answered_on)} aria-invalid={invalid("answered_on")} aria-describedby={describe("answered_on")} className={fieldClass} />
            </Field>
          </div>
          <Field label={f.notes} htmlFor="notes" hint={f.notesHint} error={err("notes")}>
            <textarea id="notes" name="notes" rows={4} maxLength={5000} defaultValue={v("notes", a?.notes)} aria-invalid={invalid("notes")} aria-describedby={describe("notes", true)} className={ruledClass} />
          </Field>
          <Field label={f.feedback} htmlFor="feedback" hint={f.feedbackHint} error={err("feedback")}>
            <textarea id="feedback" name="feedback" rows={4} maxLength={5000} defaultValue={v("feedback", a?.feedback)} aria-invalid={invalid("feedback")} aria-describedby={describe("feedback", true)} className={ruledClass} />
          </Field>
        </Collapsible>

        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-rule bg-sheet/95 px-4 py-4 backdrop-blur-sm sm:mx-0 sm:px-0">
          {/* The accession ticket, like the one in the rail. */}
          <button
            type="submit"
            disabled={pending}
            className="rail-ticket inline-flex h-12 cursor-pointer items-center gap-4 bg-action px-6 font-semibold text-fern-ink transition-[transform,background-color] duration-150 hover:-translate-y-px hover:bg-action-hover disabled:cursor-wait disabled:opacity-70"
          >
            <span>{pending ? f.saving : a ? f.save : f.create}</span>
            <span className="tnum border-l border-dashed border-fern-ink/40 pl-4 font-serif text-sm font-semibold text-fern-ink/80">N° {number}</span>
          </button>
          <Link href={cancelHref} className="text-sm text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-ink hover:decoration-ink">
            {f.cancel}
          </Link>
          <p aria-live="polite" className="text-sm text-danger">
            {state.error === "notFound" ? f.notFound : state.fieldErrors ? f.invalidFields : state.error ? f.error : ""}
          </p>
        </div>
      </form>

      {/* The specimen being made: its plant and label follow the form. */}
      <aside aria-label={f.preview}>
        <div className="lg:sticky lg:top-8">
          <div className="border border-rule-strong bg-sheet-raised p-4 shadow-sheet" style={{ borderRadius: 2 }}>
            <SpecimenPlate seed={plantSeed} status={draft.status} label={t.status[draft.status]} className="mx-auto max-w-[15rem] lg:max-w-none" />
            <SpecimenLabel
              className="mt-3 border-t-2 border-ink"
              heading={t.meta.title}
              number={number}
              title={draft.company || f.company}
              subtitle={draft.role || f.role}
              rows={[
                { label: t.detail.labelRows.type, value: (draft.types.length ? draft.types : (["other"] as const)).map((k) => t.type[k]).join(", ") },
                ...(place ? [{ label: t.detail.labelRows.place, value: place }] : []),
                { label: t.detail.labelRows.cv, value: cvLabel ?? "–" },
                { label: t.detail.labelRows.applied, value: formatDay(draft.applied || null, locale, "long") ?? t.detail.noDate },
                { label: t.detail.labelRows.status, value: <StatusMark status={draft.status} label={t.status[draft.status]} /> },
              ]}
            />
          </div>
        </div>
      </aside>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-7">
      <h2 className="font-serif text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Collapsible({ title, defaultOpen, children }: { title: string; defaultOpen: boolean; children: ReactNode }) {
  return (
    <details open={defaultOpen} className="group border-t border-dashed border-rule-strong pt-5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-serif text-xl font-semibold [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-5 text-ink-3 transition-transform duration-200 group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-6 grid gap-6">{children}</div>
    </details>
  );
}
