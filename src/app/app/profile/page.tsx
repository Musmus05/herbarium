import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getDictionary } from "@/lib/i18n/server";
import { getAgentActivity, getAgentKeys, getProfile } from "@/lib/data";
import { PageHeader } from "@/components/ui";
import { IdentityForm } from "./identity-form";
import { SecurityForms } from "./security-forms";
import { DataSection } from "./data-section";
import { AgentsSection } from "./agents-section";

// The shared demo account (see the demo_account migration).
const DEMO_USER_ID = "11111111-1111-4111-8111-111111111111";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDictionary();
  return { title: t.profile.title };
}

export default async function ProfilePage() {
  const [{ locale, t }, data, keys, activity, h] = await Promise.all([
    getDictionary(),
    getProfile(),
    getAgentKeys(),
    getAgentActivity(),
    headers(),
  ]);
  if (!data) notFound();
  const { user, profile, avatarUrl } = data;
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const f = t.form;
  const fieldLabels: Record<string, string> = {
    company: f.company, role: f.role, type: f.type, status: f.status, channel: f.channel,
    city: f.city, country: f.country, url: f.url, cv_id: f.cv, applied_on: f.appliedOn,
    follow_up_on: f.followUpOn, answered_on: f.answeredOn, start_on: f.startOn,
    duration_months: f.duration, contact_name: f.contactName, contact_email: f.contactEmail,
    notes: f.notes, feedback: f.feedback,
  };

  return (
    <>
      <PageHeader title={t.profile.title} lede={t.profile.lede} />
      {user.id === DEMO_USER_ID && (
        <p role="note" className="mt-6 max-w-3xl rounded-md border border-tape/40 bg-sheet-raised px-4 py-3 text-sm text-ink-2">
          {t.profile.demo}
        </p>
      )}
      <div className="mt-8 grid max-w-3xl gap-12">
        <IdentityForm
          t={t.profile}
          userId={user.id}
          email={user.email ?? ""}
          avatarUrl={avatarUrl}
          avatarPath={profile?.avatar_path ?? null}
          displayName={profile?.display_name ?? ""}
          programme={profile?.programme ?? ""}
          locale={(profile?.locale as "fr" | "en" | null) ?? locale}
        />
        <SecurityForms t={t.profile} email={user.email ?? ""} />
        <AgentsSection
          t={t.agents}
          fieldLabels={fieldLabels}
          statusLabels={t.status}
          locale={locale}
          keys={keys}
          activity={activity}
          isDemo={user.id === DEMO_USER_ID}
          origin={origin}
        />
        <DataSection t={t.profile} />
      </div>
    </>
  );
}
