"use client";

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Lock, Pencil, Plus, Search } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { saveAccountAction, setAccountStatusAction } from "@/features/accounting/actions";
import { accountSchema } from "@/features/accounting/schemas";
import type { AccountsData } from "@/features/accounting/queries";
import { ACCOUNT_GROUPS, ACCOUNT_GROUP_KEYS } from "@/modules/coa/groups";
import { useRunAction } from "@/components/app/use-run-action";
import { NativeSelect, TextField, applyFieldErrors, useAccountName } from "@/components/app/form-bits";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Account = AccountsData["accounts"][number];
const CLASSES = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const;

/** Account list as a tree (groups → accounts), with search and filters done in the browser (the list is small). */
export function AccountsView({ accounts, canManage, canSeeHistory, advanced }: { accounts: Account[]; canManage: boolean; canSeeHistory: boolean; advanced: boolean }) {
  const t = useTranslations("accounts");
  const tc = useTranslations("common");
  const name = useAccountName();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [q, setQ] = useState("");
  const [cls, setCls] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<Account | null | "new">(null);

  const children = useMemo(() => {
    const m = new Map<string | null, Account[]>();
    for (const a of accounts) m.set(a.parentId, [...(m.get(a.parentId) ?? []), a]);
    return m;
  }, [accounts]);
  const needle = q.trim().toLowerCase();
  const matches = (a: Account) =>
    (!needle || a.code.toLowerCase().includes(needle) || a.name.toLowerCase().includes(needle) || a.nameGu.toLowerCase().includes(needle)) &&
    (!cls || a.accountClass === cls) && (!status || a.status === status);
  // A group stays visible when any account under it matches.
  const visible = (a: Account): boolean => matches(a) || (children.get(a.id) ?? []).some(visible);
  const roots = accounts.filter((a) => !a.parentId || !accounts.some((p) => p.id === a.parentId));

  const toggle = async (a: Account) => {
    const r = await run(() => setAccountStatusAction({ id: a.id, active: a.status !== "ACTIVE" }), { success: a.status === "ACTIVE" ? t("turnedOff") : t("turnedOn") });
    if (r.ok) router.refresh();
  };

  const row = (a: Account, depth: number): React.ReactNode => {
    if (!visible(a)) return null;
    const kids = children.get(a.id) ?? [];
    return (
      <li key={a.id}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-2.5" style={{ paddingInlineStart: `${depth * 1.25}rem` }}>
          <span className="w-14 shrink-0 text-sm tabular-nums text-muted-foreground">{a.code}</span>
          <span className={a.isGroup ? "min-w-0 flex-1 font-semibold" : "min-w-0 flex-1"}>
            {!a.isGroup && canSeeHistory && (advanced || a.groupKey === "cash" || a.groupKey === "bank") ? (
              <Link href={`/accounts/${a.id}`} className="text-primary underline-offset-4 hover:underline">{name(a)}</Link>
            ) : name(a)}
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            {a.isGroup ? <Badge variant="secondary">{t("group")}</Badge> : null}
            {a.isSystem ? <Badge variant="outline"><Lock className="size-3" aria-hidden />{t("system")}</Badge> : null}
            {a.status !== "ACTIVE" ? <StatusBadge tone="neutral">{tc("inactive")}</StatusBadge> : null}
            {advanced && a.postings ? <span className="text-xs text-muted-foreground">{t("postings", { count: a.postings })}</span> : null}
            {canManage ? (
              <>
                <Button variant="ghost" size="icon" onClick={() => setEditing(a)} aria-label={t("editAccount", { name: name(a) })}><Pencil className="size-4" aria-hidden /></Button>
                {!a.isGroup ? (
                  <Button variant="ghost" size="sm" disabled={pending || (a.status === "ACTIVE" && a.mapped)} title={a.mapped ? t("mappedHint") : undefined} onClick={() => toggle(a)}>
                    {a.status === "ACTIVE" ? t("turnOff") : t("turnOn")}
                  </Button>
                ) : null}
              </>
            ) : null}
          </span>
        </div>
        {kids.length ? <ul>{kids.map((k) => row(k, depth + 1))}</ul> : null}
      </li>
    );
  };

  const shown = roots.filter(visible);
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchPlaceholder")} aria-label={t("searchPlaceholder")} className="pl-8" />
        </div>
        <NativeSelect value={cls} onChange={(e) => setCls(e.target.value)} aria-label={t("kind")}>
          <option value="">{t("allKinds")}</option>
          {CLASSES.map((c) => <option key={c} value={c}>{t(`class_${c}`)}</option>)}
        </NativeSelect>
        <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("status")}>
          <option value="">{t("allStatuses")}</option>
          <option value="ACTIVE">{tc("active")}</option>
          <option value="INACTIVE">{tc("inactive")}</option>
        </NativeSelect>
        {canManage ? <Button onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden />{t("add")}</Button> : null}
      </div>
      {shown.length ? <ul aria-label={t("title")}>{shown.map((a) => row(a, 0))}</ul> : <EmptyState icon={Search} title={t("noMatch")} />}
      {editing ? <AccountDialog account={editing === "new" ? null : editing} accounts={accounts} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function AccountDialog({ account, accounts, onClose }: { account: Account | null; accounts: Account[]; onClose: () => void }) {
  const t = useTranslations("accounts");
  const tc = useTranslations("common");
  const name = useAccountName();
  const router = useRouter();
  const id = useId();
  const { run, pending } = useRunAction();
  const form = useForm<z.input<typeof accountSchema>, unknown, z.output<typeof accountSchema>>({
    resolver: zodResolver(accountSchema),
    defaultValues: account
      ? { id: account.id, code: account.code, name: account.name, nameGu: account.nameGu, groupKey: account.groupKey as never, parentId: account.parentId ?? "", description: account.description, isGroup: account.isGroup }
      : { code: "", name: "", nameGu: "", groupKey: "admin_overhead", parentId: "", description: "", isGroup: false },
  });
  const e = form.formState.errors;
  const groupKey = useWatch({ control: form.control, name: "groupKey" });
  const cls = ACCOUNT_GROUPS[groupKey as keyof typeof ACCOUNT_GROUPS]?.cls;
  const parents = accounts.filter((a) => a.isGroup && a.accountClass === cls && a.id !== account?.id);
  // Kind and group cannot change once an account has entries or is a built-in account (the server enforces this too).
  const locked = !!account && (account.isSystem || account.postings > 0);
  const onSubmit = form.handleSubmit(async (values) => {
    const r = await run(() => saveAccountAction(values), { success: tc("saved") });
    if (r.ok) { onClose(); router.refresh(); } else applyFieldErrors(r, form.setError);
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{account ? t("editTitle") : t("addTitle")}</DialogTitle>
            <DialogDescription>{t("dialogIntro")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id={`${id}-code`} label={t("code")} error={e.code?.message} hint={account?.isSystem ? t("systemCodeHint") : undefined}>
              <Input id={`${id}-code`} readOnly={account?.isSystem} aria-invalid={!!e.code} {...form.register("code")} />
            </TextField>
            <TextField id={`${id}-group`} label={t("groupLabel")} error={e.groupKey?.message} hint={locked ? t("lockedHint") : undefined}>
              {locked ? (
                <>
                  <Input id={`${id}-group`} readOnly value={`${t(`group_${groupKey as keyof typeof ACCOUNT_GROUPS}`)} · ${t(`class_${ACCOUNT_GROUPS[groupKey as keyof typeof ACCOUNT_GROUPS].cls}`)}`} />
                  <input type="hidden" {...form.register("groupKey")} />
                </>
              ) : (
                <NativeSelect id={`${id}-group`} className="h-9" {...form.register("groupKey")}>
                  {ACCOUNT_GROUP_KEYS.map((g) => <option key={g} value={g}>{t(`group_${g}`)} · {t(`class_${ACCOUNT_GROUPS[g].cls}`)}</option>)}
                </NativeSelect>
              )}
            </TextField>
            <TextField id={`${id}-name`} label={t("nameEn")} error={e.name?.message}>
              <Input id={`${id}-name`} aria-invalid={!!e.name} {...form.register("name")} />
            </TextField>
            <TextField id={`${id}-namegu`} label={t("nameGu")} optional error={e.nameGu?.message}>
              <Input id={`${id}-namegu`} lang="gu" {...form.register("nameGu")} />
            </TextField>
            <TextField id={`${id}-parent`} label={t("parent")} optional error={e.parentId?.message}>
              <NativeSelect id={`${id}-parent`} className="h-9" {...form.register("parentId")}>
                <option value="">{t("noParent")}</option>
                {parents.map((p) => <option key={p.id} value={p.id}>{p.code} · {name(p)}</option>)}
              </NativeSelect>
            </TextField>
            <div className="flex items-center gap-2 sm:mt-7">
              <Controller control={form.control} name="isGroup" render={({ field }) => (
                <Checkbox id={`${id}-isgroup`} checked={!!field.value} disabled={locked} onCheckedChange={(v) => field.onChange(v === true)} />
              )} />
              <label htmlFor={`${id}-isgroup`} className="text-sm">{t("isGroup")}</label>
            </div>
          </div>
          <TextField id={`${id}-desc`} label={t("description")} optional>
            <Textarea id={`${id}-desc`} rows={2} {...form.register("description")} />
          </TextField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{tc("cancel")}</Button>
            <Button type="submit" disabled={pending}>{pending ? tc("saving") : tc("save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
