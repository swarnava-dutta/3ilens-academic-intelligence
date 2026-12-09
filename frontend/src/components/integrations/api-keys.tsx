"use client";

import { useCallback, useState, type FormEvent } from "react";
import { ChevronDown, CircleCheck, CircleX, KeyRound, LoaderCircle, Plus, SearchCheck } from "lucide-react";
import { useHealth } from "@/components/app-shell";
import { fmtDateTime } from "@/components/owner/format";
import { EmptyNote, ErrorNote } from "@/components/owner/states";
import { Dialog, Notice, Panel, PanelSkeleton, Tag, btn, field, focusRing, label as labelCls } from "@/components/ui";
import { FALLBACK_INSTITUTION } from "@/components/workspace/format";
import { createApiKey, getApiKeys, getInstitutions, lmsPreview, revokeApiKey } from "@/lib/api";
import type { ApiKey, ApiKeyCreated, Institution, LmsResultRow } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { CopyButton } from "./copy-button";
import { LmsPreviewTable } from "./preview-table";

const PREVIEW_QUERY = { include_provisional: true, limit: 20 } as const;
const revokeCls = cn(btn.quiet, "text-danger not-disabled:hover:bg-danger-soft not-disabled:hover:text-danger-hover");

/** Institutions for the key scope (GET /api/institutions), else the health institution. */
function useInstitutions(): Institution[] {
  const { health } = useHealth();
  const { data } = useAsync(getInstitutions);
  if (data?.length) return data;
  return health?.institution ? [health.institution] : [];
}

/** Runs lmsPreview with a secret held only in the caller's state (never stored or logged). */
function usePreview() {
  const [rows, setRows] = useState<LmsResultRow[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [running, setRunning] = useState(false);
  const run = useCallback(async (secret: string) => {
    setRunning(true);
    setError(null);
    setRows(null);
    try {
      setRows(await lmsPreview(secret, PREVIEW_QUERY));
    } catch (err) {
      setError(err);
    } finally {
      setRunning(false);
    }
  }, []);
  const reset = useCallback(() => {
    setRows(null);
    setError(null);
  }, []);
  return { rows, error, running, run, reset };
}

function CreateKeyDialog({
  open,
  onClose,
  institutions,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  institutions: Institution[];
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [institution, setInstitution] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The secret lives only here and is cleared on close.
  const [created, setCreated] = useState<ApiKeyCreated | null>(null);
  const preview = usePreview();

  function close() {
    setCreated(null);
    setName("");
    setInstitution("");
    setError(null);
    preview.reset();
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await createApiKey({ name: name.trim(), institution_id: institution ? Number(institution) : null });
      setCreated(res);
      onCreated();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={created ? "Key created" : "Create an API key"}
      description={created ? undefined : "One key for each LMS or ERP integration. You can revoke it at any time."}
      size="lg"
      footer={
        created ? (
          <div className="flex justify-end">
            <button type="button" className={btn.primary} onClick={close}>
              Done, I copied it
            </button>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <button type="button" className={btn.secondary} onClick={close}>
              Cancel
            </button>
            <button type="submit" form="create-key-form" className={btn.primary} disabled={saving || !name.trim()}>
              {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
              Create key
            </button>
          </div>
        )
      }
    >
      {created ? (
        <div className="space-y-4">
          <Notice tone="warn">Copy the secret now. Only its hash is stored, so it cannot be shown again.</Notice>
          <div>
            <label htmlFor="new-key-secret" className={cn(labelCls, "mb-1 block")}>
              Secret for &ldquo;{created.key.name}&rdquo;
            </label>
            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
              <input
                id="new-key-secret"
                readOnly
                value={created.secret}
                onFocus={(e) => e.currentTarget.select()}
                autoComplete="off"
                spellCheck={false}
                className={cn(field, "min-w-0 flex-1 basis-full font-mono sm:basis-auto sm:text-xs")}
              />
              <CopyButton text={created.secret} ariaLabel="Copy the secret" />
            </div>
          </div>
          <div>
            <button
              type="button"
              className={btn.secondary}
              onClick={() => void preview.run(created.secret)}
              disabled={preview.running}
            >
              {preview.running ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
              Preview the first 20 rows
            </button>
            <div className="mt-3" aria-live="polite">
              {preview.error ? <ErrorNote error={preview.error} prefix="Preview failed" /> : null}
              {preview.rows ? <LmsPreviewTable rows={preview.rows} /> : null}
            </div>
          </div>
        </div>
      ) : (
        <form id="create-key-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          <label className="block">
            <span className={cn(labelCls, "mb-1 block")}>Name</span>
            <input
              className={field}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              required
              placeholder="e.g. Moodle sync"
              autoFocus
            />
          </label>
          <label className="block">
            <span className={cn(labelCls, "mb-1 block")}>Institution scope</span>
            <select className={field} value={institution} onChange={(e) => setInstitution(e.target.value)}>
              <option value="">All institutions</option>
              {institutions.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </label>
          {error ? <ErrorNote error={error} prefix="Could not create the key" /> : null}
        </form>
      )}
    </Dialog>
  );
}

function RevokeDialog({ apiKey, onClose, onRevoked }: { apiKey: ApiKey | null; onClose: () => void; onRevoked: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function revoke() {
    if (!apiKey) return;
    setBusy(true);
    setError(null);
    try {
      await revokeApiKey(apiKey.id);
      onRevoked();
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={apiKey !== null}
      onClose={() => {
        setError(null);
        onClose();
      }}
      title={`Revoke "${apiKey?.name ?? ""}"?`}
      description="Integrations using this key stop working at once (HTTP 403). This cannot be undone."
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={btn.secondary} onClick={onClose}>
            Keep key
          </button>
          <button type="button" onClick={() => void revoke()} disabled={busy} className={btn.danger}>
            {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
            Revoke key
          </button>
        </div>
      }
    >
      <p className="text-sm text-fg">
        Key <span className="font-mono">{apiKey?.prefix}…</span> has been used {apiKey?.use_count ?? 0} times.
      </p>
      {error ? <ErrorNote error={error} className="mt-3" prefix="Could not revoke the key" /> : null}
    </Dialog>
  );
}

/** Pasted-key preview: a password field kept only in component state (never persisted). */
function PastePreview() {
  const [secret, setSecret] = useState("");
  const preview = usePreview();
  return (
    <div className="px-3 pb-3 sm:px-4"><Panel title="Check a key" icon={SearchCheck}>
      <p className="mt-0.5 text-dense text-fg-muted">
        Paste a key to see the first 20 rows the LMS receives, released and provisional. The key is not saved.
      </p>
      <form
        className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (secret.trim()) void preview.run(secret.trim());
        }}
      >
        <label className="block min-w-0 flex-1">
          <span className={cn(labelCls, "mb-1 block")}>API key</span>
          <input
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            className={cn(field, "font-mono")}
            placeholder="Paste the key"
          />
        </label>
        <div className="flex items-center gap-2">
          <button type="submit" className={btn.secondary} disabled={!secret.trim() || preview.running}>
            {preview.running ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
            Preview rows
          </button>
          {secret ? (
            <button
              type="button"
              className={btn.quiet}
              onClick={() => {
                setSecret("");
                preview.reset();
              }}
            >
              Clear
            </button>
          ) : null}
        </div>
      </form>
      <div className="mt-3" aria-live="polite">
        {preview.error ? <ErrorNote error={preview.error} prefix="Preview failed" /> : null}
        {preview.rows ? <LmsPreviewTable rows={preview.rows} /> : null}
      </div>
      <Notice className="mt-3">
        Demo sign-in only: any admin demo account can create and revoke keys, and the API behind this page is open in this proof of concept.
      </Notice>
    </Panel></div>
  );
}

function StatusTag({ k }: { k: ApiKey }) {
  return k.active ? (
    <Tag tone="ok" icon={CircleCheck}>
      Active
    </Tag>
  ) : (
    <Tag tone="neutral" icon={CircleX} title={k.revoked_at ? `Revoked ${fmtDateTime(k.revoked_at)}` : "Revoked"}>
      Revoked
    </Tag>
  );
}

/** API keys for the LMS export: list, create (secret shown once), revoke, and preview. */
export function ApiKeysCard({ className }: { className?: string } = {}) {
  const fetcher = useCallback(() => getApiKeys(), []);
  const { data, error, loading, reload } = useAsync(fetcher);
  const institutions = useInstitutions();
  const [creating, setCreating] = useState(false);
  const [allKeys, setAllKeys] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  const instName = (id: number | null) => {
    if (id === null) return "All institutions";
    const name = institutions.find((i) => i.id === id)?.name ?? `Institution ${id}`;
    return name === FALLBACK_INSTITUTION ? "Demo coaching institute" : name;
  };

  if (!data && loading) return <PanelSkeleton rows={3} label="Loading API keys" className={className} />;

  const keys = data ?? [];
  const active = keys.filter((k) => k.active).length;
  // One scope for every key: say it once instead of a column of the same value.
  const scopes = new Set(keys.map((k) => k.institution_id));
  const oneScope = keys.length > 0 && scopes.size === 1 ? instName(keys[0].institution_id) : null;
  const summary =
    keys.length === 0
      ? null
      : `${active} active, ${keys.length - active} revoked${oneScope ? `, all reading ${oneScope === "All institutions" ? "every institution" : oneScope}` : ""}.`;

  return (
    <Panel
      id="keys"
      titleId="keys-title"
      title="API keys"
      icon={KeyRound}
      description={`${summary ? `${summary} ` : ""}A secret is shown once; only its hash is stored.`}
      action={
        <button type="button" className={btn.primary} onClick={() => setCreating(true)}>
          <Plus className="size-4" strokeWidth={1.75} aria-hidden />
          Create key
        </button>
      }
      flush
      className={className}
    >
      {error ? (
        <div className="px-4 pb-4">
          <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} prefix="Could not load the API keys" />
        </div>
      ) : null}
      {data ? (
        keys.length === 0 ? (
          <div className="px-4 pb-4">
            <EmptyNote>No keys yet. Create one for each LMS or ERP that should read results.</EmptyNote>
          </div>
        ) : (
          <>
            <ul className="min-w-0 divide-y divide-line-soft px-3 pb-3 sm:px-4" aria-label="API keys">
              {(allKeys ? keys : keys.slice(0, 5)).map((k) => (
                <li key={k.id} className="min-w-0 py-2.5 text-dense first:pt-0">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <h4 className="break-words font-bold text-heading">{k.name}</h4>
                      <p className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-fg-muted">
                        <span className="break-all font-mono">{k.prefix}…</span>
                        <span aria-hidden>·</span>
                        <span className="break-words">{instName(k.institution_id)}</span>
                        <span aria-hidden>·</span>
                        <span className="tabular-nums">{k.use_count} uses</span>
                      </p>
                    </div>
                    <StatusTag k={k} />
                  </div>
                  <div className="mt-1 flex min-w-0 flex-wrap items-start justify-between gap-x-3">
                    <details className="group min-w-0 flex-1 text-xs">
                      <summary className={cn("inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-control font-semibold text-primary sm:min-h-6", focusRing)}>
                        <ChevronDown className="size-3.5 shrink-0 group-open:rotate-180" strokeWidth={1.75} aria-hidden />
                        Key details
                      </summary>
                      <dl className="grid min-w-0 gap-1 pb-2 text-fg-muted">
                        <div className="flex flex-wrap gap-x-2"><dt className="font-semibold text-heading">Created</dt><dd>{fmtDateTime(k.created_at)}</dd></div>
                        <div className="flex flex-wrap gap-x-2"><dt className="font-semibold text-heading">Last used</dt><dd>{k.last_used_at ? fmtDateTime(k.last_used_at) : "Never"}</dd></div>
                        {k.revoked_at ? <div className="flex flex-wrap gap-x-2"><dt className="font-semibold text-heading">Revoked</dt><dd>{fmtDateTime(k.revoked_at)}</dd></div> : null}
                      </dl>
                    </details>
                    {k.active ? <button type="button" onClick={() => setRevoking(k)} className={cn(revokeCls, "sm:h-6")} aria-label={`Revoke key ${k.name}`}>Revoke</button> : null}
                  </div>
                </li>
              ))}
            </ul>
            {keys.length > 5 ? <div className="px-4 pb-3"><button type="button" className={btn.quiet} aria-expanded={allKeys} onClick={() => setAllKeys((v) => !v)}>{allKeys ? "Show fewer" : `View all ${keys.length} keys`}</button></div> : null}
          </>
        )
      ) : null}

      <PastePreview />

      <CreateKeyDialog
        open={creating}
        onClose={() => setCreating(false)}
        institutions={institutions}
        onCreated={() => void reload()}
      />
      <RevokeDialog apiKey={revoking} onClose={() => setRevoking(null)} onRevoked={() => void reload()} />
    </Panel>
  );
}
