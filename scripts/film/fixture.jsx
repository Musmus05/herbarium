// The capture bundle imports the app UI, with an in-memory dataset instead of a server.
import { createRoot } from "react-dom/client";
import { dictionaries } from "../../src/lib/i18n/dictionaries";
import { ApplicationForm } from "../../src/app/app/applications/application-form";
import { PageHeader } from "../../src/components/ui";
import Applications from "../../src/app/app/applications/page";
import { example } from "./src/example";
import Overview from "../../src/app/app/page";
import Detail from "../../src/app/app/applications/[id]/page";
import { specimenScene } from "../../src/components/brush/scenes";
import { recordFrames } from "../../src/components/brush/record";

const locale = document.documentElement.lang;
const fr = locale === "fr";
const t = dictionaries[locale];
const id = "specimen-7";
const cvs = example.cvs[locale].map((label, i) => ({ id: String(i + 1), label }));
const application = {
  id,
  number: 18,
  company: example.company,
  role: example.role[locale],
  applied_on: "2027-03-02",
  follow_up_on: "2027-03-12",
  answered_on: "2027-03-13",
  type: "abroad",
  channel: "job_board",
  cv_id: "2",
  status: "interview",
  notes: fr ? "Présenter mon projet de supervision Linux." : "Present my Linux monitoring project.",
};
const events = [
  { id: 1, at: "2027-03-02", status: "applied" },
  { id: 2, at: "2027-03-12", status: "followed_up" },
  { id: 3, at: "2027-03-13", status: "interview", actor: "Claude" },
];
// Illustrative applications only. Each row keeps its own CV, dates and outcome.
const others = [
  ["Shopify", "DevOps", "DevOps", "interview", 3, "large_company", 1, 8],
  ["OVHcloud", "Infrastructure cloud", "Cloud infrastructure", "applied", 3, "large_company", 1, null, 14],
  ["Ubisoft", "Sécurité applicative", "Application security", "offer", 2, "large_company", 1, 11],
  ["Cisco", "Ingénierie réseaux", "Network engineering", "followed_up", 4, "abroad", 1, null, 15],
  ["Thales", "Sécurité des systèmes", "Systems security", "interview", 2, "large_company", 1, 9],
  ["Canonical", "Administration Linux", "Linux administration", "rejected", 1, "abroad", 1, 7],
  ["Datadog", "Observabilité", "Observability", "applied", 3, "abroad", 1],
  ["CGI", "Gestion des accès", "Access management", "interview", 2, "large_company", 1, 10],
  ["Orange", "Réseaux mobiles", "Mobile networks", "rejected", 4, "large_company", 1, 6],
  ["GitLab", "Intégration continue", "Continuous integration", "to_apply", 3, "abroad"],
  ["Scaleway", "Plateforme cloud", "Cloud platform", "applied", 3, "large_company", 1],
  ["Airbus", "Sécurité embarquée", "Embedded security", "withdrawn", 2, "large_company", 1],
  ["Bell Canada", "Opérations réseau", "Network operations", "to_apply", 4, "abroad"],
  ["Elastic", "Analyse des journaux", "Log analysis", "applied", 2, "abroad", 1],
  ["Cloudflare", "Sécurité réseau", "Network security", "no_answer", 4, "abroad", 1],
  ["Atos", "Systèmes Linux", "Linux systems", "applied", 1, "large_company", 1],
  ["Fortinet", "Analyse SOC", "SOC analysis", "rejected", 2, "abroad", 1, 5],
];
const day = (n) => (n ? "2027-03-" + String(n).padStart(2, "0") : null);
let afterInterview = false;
export const getApplications = async () => [
  afterInterview ? application : { ...application, status: "applied", answered_on: null },
  ...others.map(([company, french, english, status, cv, type, sent, answered, due], i) => ({
    id: String(17 - i),
    number: 17 - i,
    company,
    status,
    type,
    role: fr ? french : english,
    cv_id: sent ? String(cv) : null,
    channel: i % 2 ? "company_site" : "job_board",
    applied_on: day(sent),
    answered_on: day(answered),
    follow_up_on: day(due),
  })),
];
export const getCvs = async () => cvs;
let current;
export const getApplication = async () => current;
export const getAgentActivity = async () => [];
export const getDictionary = async () => ({ locale, t });
export const setStatus = async () => {};
export const deleteApplication = async () => {};
export default function Link(props) {
  return <a {...props} />;
}

const root = createRoot(document.querySelector("main"));
window.scene = async (scene) => {
  if (scene === "new")
    root.render(
      <>
        <PageHeader title={t.form.newTitle} />
        <ApplicationForm
          t={t}
          locale={locale}
          cvs={cvs}
          plantSeed={id}
          number="018"
          cancelHref="#"
          action={async () => ({})}
        />
      </>,
    );
  if (scene === "list" || scene === "interviews") {
    afterInterview = true;
    root.render(await Applications({ searchParams: scene === "list" ? {} : { status: "interview" } }));
  }
  if (scene === "overview") root.render(await Overview());
  if (["sent", "follow", "history"].includes(scene)) {
    const count = { sent: 1, follow: 2, history: 3 }[scene];
    current = {
      application: { ...application, status: events[count - 1].status },
      events: events.slice(0, count),
    };
    root.render(await Detail({ params: { id } }));
  }
  return application;
};
window.paint = async (stage) => {
  const frames = await recordFrames(specimenScene(id, stage, 540, 600), {
    width: 540,
    height: 600,
    frames: 24,
    density: 1.6,
    quality: 0.98,
    seed: id + "-" + stage,
  });
  return Promise.all(
    frames.map(async (b) => btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer())))),
  );
};
