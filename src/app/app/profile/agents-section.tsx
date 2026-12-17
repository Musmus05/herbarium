"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Check, Copy, KeyRound } from "lucide-react";
import { Button, Field, fieldClass } from "@/components/ui";
import { format, type Dictionary } from "@/lib/i18n/dictionaries";
import { accession } from "@/lib/domain";
import { createAgentKey, revokeAgentKey, type CreateKeyState } from "./agent-actions";

type Key = {
  id: string;
  name: string;
  prefix: string;
  scope: string;
  expires_at: string | null;
  last_used_at: string | null;
};

type Activity = {
  id: number;
  agent: string;
  action: string;
  summary: string;
  at: string;
  application: { id: string; number: number; company: string } | null;
};

const TAG =
  "tag-cut inline-flex h-9 items-center border-[1.5px] border-rule-strong bg-sheet-raised/60 px-4 text-sm text-ink-2 hover:border-ink-3 hover:text-ink peer-checked:border-fern peer-checked:bg-fern peer-checked:text-fern-ink peer-checked:hover:border-fern peer-checked:hover:bg-fern-hover peer-checked:hover:text-fern-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-tape";

function when(iso: string, locale: string) {
  return new Date(iso).toLocaleDateString(locale === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function whenTime(iso: string, locale: string) {
  return new Date(iso).toLocaleString(locale === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function CopyButton({ text, t }: { text: string; t: Dictionary["agents"] }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      className="h-9 px-3 text-sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      {done ? t.copied : t.copy}
    </Button>
  );
}

function Snippet({ title, code, t }: { title: string; code: string; t: Dictionary["agents"] }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-medium text-ink">{title}</h4>
        <CopyButton text={code} t={t} />
      </div>
      <pre className="overflow-x-auto rounded-md border border-rule bg-sheet px-3 py-2.5 font-mono text-[0.8125rem] leading-relaxed text-ink-2">
        {code}
      </pre>
    </div>
  );
}

export function AgentsSection({
  t,
  fieldLabels,
  statusLabels,
  locale,
  keys,
  activity,
  isDemo,
  origin,
}: {
  t: Dictionary["agents"];
  fieldLabels: Record<string, string>;
  statusLabels: Record<string, string>;
  locale: string;
  keys: Key[];
  activity: Activity[];
  isDemo: boolean;
  origin: string;
}) {
  const [state, action, pending] = useActionState<CreateKeyState, FormData>(createAgentKey, {});
  const [revoking, startRevoke] = useTransition();
  const [revokeFailed, setRevokeFailed] = useState(false);
  const url = `${origin}/api/mcp`;
  // Re-read the clock every minute and on return to the tab, so a key that
  // expires while the page is open shows as expired.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  // The new key stays on screen until hidden or revoked.
  const [hidden, setHidden] = useState<string | null>(null);
  const created = state.key && state.key.id !== hidden ? state.key : undefined;
  const claudeCode = created
    ? `claude mcp add --transport http herbarium ${url} \\\n  --header "Authorization: Bearer ${created.token}"`
    : "";
  const jsonConfig = created
    ? JSON.stringify(
        { mcpServers: { herbarium: { url, headers: { Authorization: `Bearer ${created.token}` } } } },
        null,
        2,
      )
    : "";

  function describe(e: Activity) {
    if (e.action === "set_status") {
      return e.summary
        .split(" → ")
        .map((k) => statusLabels[k] ?? k)
        .join(" → ");
    }
    if (e.action !== "update_application") return e.summary;
    return e.summary
      .split(", ")
      .map((k) => fieldLabels[k] ?? k)
      .join(", ");
  }

  return (
    <section aria-labelledby="agents" className="grid gap-8 border-t border-rule pt-8">
      <div>
        <h2 id="agents" className="font-serif text-xl font-semibold">
          {t.title}
        </h2>
        <p className="mt-2 max-w-[62ch] text-ink-2">{t.lede}</p>
        {isDemo && <p className="mt-2 text-sm text-ink-3">{t.demo}</p>}
      </div>

      <form action={action} className="grid gap-5" noValidate>
        <h3 className="font-semibold">{t.create}</h3>
        <div className="grid gap-5 sm:grid-cols-[1fr_auto]">
          <Field label={t.name} htmlFor="key-name" error={state.error === "name" ? t.errors.name : undefined}>
            <input
              id="key-name"
              name="name"
              maxLength={40}
              required
              placeholder={t.namePlaceholder}
              autoComplete="off"
              aria-invalid={state.error === "name" || undefined}
              className={fieldClass}
            />
          </Field>
          <Field label={t.expiry} htmlFor="key-expiry">
            <select id="key-expiry" name="expiry" defaultValue="90" className={fieldClass}>
              <option value="30">{t.days30}</option>
              <option value="90">{t.days90}</option>
              <option value="365">{t.year}</option>
              <option value="never">{t.never}</option>
            </select>
          </Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink">{t.access}</legend>
          <div className="flex flex-wrap gap-x-2 gap-y-2.5">
            {(["read", "write"] as const).map((scope) => (
              <label key={scope} className="cursor-pointer" title={scope === "read" ? t.readHint : t.writeHint}>
                <input type="radio" name="scope" value={scope} defaultChecked={scope === "read"} className="peer sr-only" />
                <span className={TAG}>
                  {scope === "read" ? t.read : t.write}
                  <span className="ml-2 opacity-70">· {scope === "read" ? t.readHint : t.writeHint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={pending}>
            <KeyRound className="size-4" aria-hidden /> {pending ? t.creating : t.createButton}
          </Button>
          {state.error && state.error !== "name" && (
            <p role="alert" className="text-sm text-danger">
              {t.errors[state.error]}
            </p>
          )}
        </div>
      </form>

      {created && (
        <div role="status" className="grid gap-5 border border-fern/45 bg-sheet-raised p-5 shadow-sheet" style={{ borderRadius: 2 }}>
          <div>
            <h3 className="font-semibold">{format(t.newKey, { name: created.name })}</h3>
            <p className="mt-1 max-w-[62ch] text-sm text-ink-2">{t.newKeyHint}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <code className="min-w-0 flex-1 break-all rounded-md border border-rule bg-sheet px-3 py-2 font-mono text-sm">
              {created.token}
            </code>
            <CopyButton text={created.token} t={t} />
          </div>
          <div className="grid gap-4 border-t border-rule pt-4">
            <div>
              <h3 className="font-semibold">{t.setup}</h3>
              <p className="mt-1 text-sm text-ink-2">{format(t.setupHint, { url })}</p>
            </div>
            <Snippet title="Claude Code" code={claudeCode} t={t} />
            <Snippet title="Cursor, VS Code, Windsurf (mcp.json)" code={jsonConfig} t={t} />
            <p className="max-w-[62ch] text-sm text-ink-3">{t.setupOther}</p>
          </div>
          <div>
            <Button type="button" variant="secondary" className="h-9 px-3 text-sm" onClick={() => setHidden(created.id)}>
              {t.hideKey}
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-3">
        <h3 className="font-semibold">{t.keys}</h3>
        {revokeFailed && (
          <p role="alert" className="text-sm text-danger">
            {t.errors.revoke}
          </p>
        )}
        {keys.length === 0 ? (
          <p className="text-sm text-ink-3">{t.noKeys}</p>
        ) : (
          <ul className="divide-y divide-rule border-y border-rule">
            {keys.map((k) => {
              const expired = k.expires_at !== null && new Date(k.expires_at).getTime() <= now;
              return (
                <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-medium">{k.name}</span>
                      <code className="font-mono text-sm text-ink-3">{k.prefix}…</code>
                      <span className="text-sm text-ink-2">{k.scope === "write" ? t.write : t.read}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-ink-3">
                      {k.last_used_at ? format(t.lastUsed, { date: when(k.last_used_at, locale) }) : t.neverUsed}
                      {" · "}
                      {expired ? (
                        <span className="text-danger">{t.expired}</span>
                      ) : k.expires_at ? (
                        format(t.expires, { date: when(k.expires_at, locale) })
                      ) : (
                        t.noExpiry
                      )}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="danger"
                    className="h-9 px-3 text-sm"
                    disabled={revoking}
                    onClick={() => {
                      if (window.confirm(format(t.revokeConfirm, { name: k.name }))) {
                        startRevoke(async () => {
                          const { ok } = await revokeAgentKey(k.id);
                          setRevokeFailed(!ok);
                          if (ok && state.key?.id === k.id) setHidden(k.id);
                        });
                      }
                    }}
                  >
                    {t.revoke}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="grid gap-3">
        <h3 className="font-semibold">{t.activity}</h3>
        {activity.length === 0 ? (
          <p className="text-sm text-ink-3">{t.noActivity}</p>
        ) : (
          <ol className="border-l border-rule-strong pl-5">
            {activity.map((e) => (
              <li key={e.id} className="relative pb-3 last:pb-0">
                <span aria-hidden className="absolute -left-[1.45rem] top-2 size-2 rounded-full bg-tape ring-4 ring-sheet" />
                <p className="text-[0.9375rem]">
                  <span className="font-medium">{e.agent}</span>{" "}
                  {t.did[e.action as keyof typeof t.did] ?? e.action}{" "}
                  {e.application ? (
                    <Link href={`/app/applications/${e.application.id}`} className="text-action underline">
                      N° {accession(e.application.number)} {e.application.company}
                    </Link>
                  ) : null}
                  <span className="text-ink-3"> · {describe(e)}</span>
                </p>
                <p className="tnum text-sm text-ink-3">{whenTime(e.at, locale)}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
