"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useRunAction } from "@/components/app/use-run-action";
import { useRouter } from "@/i18n/navigation";
import { resetPasswordAction, setMembershipActiveAction, setMembershipSitesAction, updateMembershipAction } from "@/features/users/actions";
import { TempPasswordDialog } from "../temp-password-dialog";

type Member = { id: string; name: string; isActive: boolean; allSites: boolean; roleKeys: string[]; siteIds: string[] };
type RoleOption = { key: string; name: string; requiresMfa: boolean };
type SiteOption = { id: string; code: string; name: string };

function toggle(list: string[], value: string, on: boolean) {
  return on ? [...new Set([...list, value])] : list.filter((v) => v !== value);
}

export function MemberEditor({ member, roles, sites }: { member: Member; roles: RoleOption[]; sites: SiteOption[] }) {
  const t = useTranslations();
  const router = useRouter();
  const { run, pending } = useRunAction();
  const [roleKeys, setRoleKeys] = useState(member.roleKeys);
  const [allSites, setAllSites] = useState(member.allSites);
  const [siteIds, setSiteIds] = useState(member.siteIds);
  const [temp, setTemp] = useState<string | null>(null);

  const rolesDirty = allSites !== member.allSites || [...roleKeys].sort().join() !== [...member.roleKeys].sort().join();
  const sitesDirty = [...siteIds].sort().join() !== [...member.siteIds].sort().join();

  async function saveRoles() {
    const r = await run(() => updateMembershipAction({ membershipId: member.id, roleKeys, allSites }), { success: t("users.rolesSaved") });
    if (r.ok) router.refresh();
  }
  async function saveSites() {
    const r = await run(() => setMembershipSitesAction({ membershipId: member.id, siteIds }), { success: t("users.siteAccessSaved") });
    if (r.ok) router.refresh();
  }
  async function setActive(active: boolean) {
    const r = await run(() => setMembershipActiveAction({ membershipId: member.id, active }), { success: t("users.statusSaved") });
    if (r.ok) router.refresh();
  }
  async function resetPassword() {
    const r = await run(() => resetPasswordAction({ membershipId: member.id }));
    if (r.ok) setTemp(r.data.tempPassword);
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("users.roles")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-2 sm:grid-cols-2">
            {roles.map((r) => (
              <Label key={r.key} className="flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 font-normal has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5">
                <Checkbox checked={roleKeys.includes(r.key)} onCheckedChange={(v) => setRoleKeys((k) => toggle(k, r.key, v === true))} />
                <span className="flex-1">{r.name}</span>
                {r.requiresMfa ? <ShieldCheck className="size-4 text-muted-foreground" aria-label={t("roles.mfaRequired")} /> : null}
              </Label>
            ))}
          </div>
          <div className="flex items-start gap-3">
            <Switch id="m-allsites" checked={allSites} onCheckedChange={setAllSites} />
            <div className="grid gap-1">
              <Label htmlFor="m-allsites">{t("users.allSites")}</Label>
              <p className="text-sm text-muted-foreground">{t("users.allSitesHelp")}</p>
            </div>
          </div>
          <div>
            <Button onClick={saveRoles} disabled={pending || !rolesDirty || roleKeys.length === 0}>{t("common.save")}</Button>
          </div>
        </CardContent>
      </Card>

      {!allSites ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("users.siteAccess")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {sites.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("users.noSites")}</p>
            ) : (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  {sites.map((s) => (
                    <Label key={s.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 font-normal">
                      <Checkbox checked={siteIds.includes(s.id)} onCheckedChange={(v) => setSiteIds((ids) => toggle(ids, s.id, v === true))} />
                      <span className="font-mono text-xs text-muted-foreground">{s.code}</span>
                      <span className="truncate">{s.name}</span>
                    </Label>
                  ))}
                </div>
                <div>
                  <Button onClick={saveSites} disabled={pending || !sitesDirty}>{t("common.save")}</Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("users.status")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {member.isActive ? (
            <ConfirmDialog
              trigger={<Button variant="destructive" disabled={pending}>{t("users.deactivate")}</Button>}
              title={t("users.deactivate")}
              description={t("users.deactivateConfirm", { name: member.name })}
              confirmLabel={t("users.deactivate")}
              destructive
              onConfirm={() => setActive(false)}
            />
          ) : (
            <Button variant="outline" disabled={pending} onClick={() => void setActive(true)}>{t("users.activate")}</Button>
          )}
          <ConfirmDialog
            trigger={<Button variant="outline" disabled={pending}>{t("users.resetPassword")}</Button>}
            title={t("users.resetPassword")}
            description={t("users.resetConfirm", { name: member.name })}
            confirmLabel={t("users.resetPassword")}
            destructive
            onConfirm={resetPassword}
          />
        </CardContent>
      </Card>
      <TempPasswordDialog value={temp} name={member.name} onClose={() => setTemp(null)} />
    </>
  );
}
