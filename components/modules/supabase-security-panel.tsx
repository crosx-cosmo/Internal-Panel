'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Lock,
  RefreshCw,
} from 'lucide-react';
import {
  ADMIN_ROLE_DEFINITIONS,
  PROVISIONED_ADMIN_ACCOUNTS,
  getClientSessionHeaders,
  roleHasPermission,
  type AdminRoleCode,
  type VerifiedAdminSession,
} from '@/lib/auth-rbac';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import { toast } from 'sonner';

interface ProvisionedAdminItem {
  id: string;
  email: string;
  fullName: string;
  roleCode: AdminRoleCode;
  roleDisplayName: string;
  department: string;
  accountStatus: string;
  twoFactorEnabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

interface ActiveSessionItem {
  sessionId: string;
  email: string;
  fullName: string;
  roleCode: AdminRoleCode;
  ipAddress: string;
  issuedAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

interface ServerAuditLogItem {
  id: string;
  actorEmail: string;
  actorRole: string;
  eventCategory: string;
  eventAction: string;
  targetResource: string;
  ipAddress: string;
  timestamp: string;
}

const ROLE_SELECT_OPTIONS = [
  { label: 'Super Administrator (super_admin · L5)', value: 'super_admin' },
  { label: 'Operations Administrator (admin · L4)', value: 'admin' },
  { label: 'Campaign & Attribution Ops (operations · L3)', value: 'operations' },
  { label: 'Treasury & INR Finance (finance · L3)', value: 'finance' },
  { label: 'Read-Only Executive Auditor (read_only · L1)', value: 'read_only' },
];

const INITIAL_PROVISIONED_ADMINS: ProvisionedAdminItem[] =
  PROVISIONED_ADMIN_ACCOUNTS.map((a) => ({
    id: a.id,
    email: a.email,
    fullName: a.fullName,
    roleCode: a.roleCode,
    roleDisplayName: ADMIN_ROLE_DEFINITIONS[a.roleCode].displayName,
    department: a.department,
    accountStatus: a.accountStatus,
    twoFactorEnabled: a.twoFactorEnabled,
    createdAt: a.createdAt,
    lastLoginAt: a.lastLoginAt,
  }));

export function SupabaseSecurityPanel({
  currentSession,
}: {
  currentSession: VerifiedAdminSession | null;
}) {
  const [admins, setAdmins] = useState<ProvisionedAdminItem[]>(
    INITIAL_PROVISIONED_ADMINS
  );
  const [sessions, setSessions] = useState<ActiveSessionItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<ServerAuditLogItem[]>([]);
  const [loading, setLoading] = useState(false);

  // New internal admin provisioning form state (super_admin only)
  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<AdminRoleCode>('operations');
  const [newDept, setNewDept] = useState('Campaign Operations');
  const [newPassword, setNewPassword] = useState('');
  const [provisioning, setProvisioning] = useState(false);

  const canManageAdmins = currentSession
    ? roleHasPermission(currentSession.roleCode, 'admins:manage')
    : false;

  const fetchSecurityTelemetry = useCallback(async () => {
    setLoading(true);
    try {
      const headers = getClientSessionHeaders();
      const authRes = await fetch('/api/auth', { cache: 'no-store', headers });
      const authData = await authRes.json();

      if (authData?.authenticated) {
        setAdmins(authData.provisionedAdmins || []);
        setSessions(authData.activeSessions || []);
        setAuditLogs(authData.auditLogs || []);
      }
    } catch {
      // Keep existing state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSecurityTelemetry();
  }, [fetchSecurityTelemetry]);

  const handleProvisionAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAdmins) {
      toast.error('Only Super Administrators can provision internal accounts.');
      return;
    }
    setProvisioning(true);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: getClientSessionHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'provision_admin',
          email: newEmail,
          fullName: newFullName,
          roleCode: newRole,
          department: newDept,
          password: newPassword,
          twoFactorEnabled: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        toast.error(data.error || 'Failed to provision administrator');
      } else {
        toast.success(`Provisioned ${data.admin.email} (${data.admin.roleDisplayName})`);
        setNewEmail('');
        setNewFullName('');
        setNewPassword('');
        fetchSecurityTelemetry();
      }
    } catch {
      toast.error('Network error while provisioning administrator');
    } finally {
      setProvisioning(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: getClientSessionHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'revoke_session',
          sessionId,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`Revoked session ${sessionId}`);
        fetchSecurityTelemetry();
      } else {
        toast.error(data.error || 'Could not revoke session');
      }
    } catch {
      toast.error('Failed to revoke session');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Status Banner */}
      <Card className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#D92D10] dark:text-[#FB7A24]">
              <ShieldCheck className="h-4 w-4" />
              <span>CrosX Access Control · Live Enforcement</span>
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              CrosX Operator Access Control &amp; 5-Tier RBAC
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manage provisioned internal administrators, active signed sessions, and security audit trails across admin.as.crosx.in.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchSecurityTelemetry}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Access State</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* Provisioned Internal Administrators & Provisioning Form */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Provisioned Internal Administrators</CardTitle>
            <CardDescription>
              CrosX has zero public registration. Only authorized administrators listed below can sign in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {admins.map((adm) => (
                <div
                  key={adm.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {adm.fullName}{' '}
                      <span className="font-mono text-[11px] font-normal text-[#D92D10] dark:text-[#FB7A24]">
                        · {adm.roleCode}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {adm.email} · {adm.department}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{adm.roleDisplayName}</span>
                    <span>·</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      {adm.accountStatus}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Super Admin Provisioning Form */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Provision Internal Operator</CardTitle>
            <CardDescription>
              Restricted to Super Administrators (clearance level 5). Enforces enterprise password policy.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!canManageAdmins ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-700 dark:text-amber-300 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Super Administrator Clearance Required</span>
                </div>
                <p className="text-[11px] opacity-90">
                  Your active role ({currentSession?.roleDisplayName || 'Operator'}) cannot provision new administrator accounts.
                </p>
              </div>
            ) : (
              <form onSubmit={handleProvisionAdmin} className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="prov-name">Full Name</Label>
                  <Input
                    id="prov-name"
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Enter operator full name"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="prov-email">Corporate Email</Label>
                  <Input
                    id="prov-email"
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="operator@as.crosx.in"
                    className="font-mono text-xs"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="prov-role">Assigned RBAC Role</Label>
                  <ThemedSelect
                    id="prov-role"
                    ariaLabel="Assigned RBAC Role"
                    value={newRole}
                    onValueChange={(v) => setNewRole(v as AdminRoleCode)}
                    options={ROLE_SELECT_OPTIONS}
                    searchable={false}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="prov-dept">Department</Label>
                  <Input
                    id="prov-dept"
                    value={newDept}
                    onChange={(e) => setNewDept(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="prov-pw">
                    Initial Temporary Password (min 10 chars, upper, lower, digit, symbol)
                  </Label>
                  <Input
                    id="prov-pw"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter strong temporary password"
                    className="font-mono text-xs"
                    required
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  className="w-full"
                  disabled={provisioning}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>
                    {provisioning ? 'Provisioning...' : 'Provision Operator Account'}
                  </span>
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Active Sessions & Immutable Security Audit Logs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Active Operator Sessions</CardTitle>
            <CardDescription>
              Server-tracked HTTP-only signed sessions with instant revocation.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {sessions.length === 0 ? (
                <div className="py-4 text-xs text-slate-500">
                  No active sessions recorded yet.
                </div>
              ) : (
                sessions.map((ses) => (
                  <div
                    key={ses.sessionId}
                    className="py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                        {ses.fullName} ({ses.roleCode})
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 truncate">
                        {ses.sessionId} · IP {ses.ipAddress}
                      </div>
                    </div>
                    <div className="shrink-0">
                      {ses.revokedAt ? (
                        <span className="text-[11px] text-rose-500 font-medium">
                          Revoked
                        </span>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleRevokeSession(ses.sessionId)}
                          className="h-7 text-[11px]"
                        >
                          Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Security &amp; Authentication Audit Log</CardTitle>
            <CardDescription>
              Chronological record of logins, RBAC checks, lockouts, and session events.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 text-xs space-y-0.5">
                  <div className="font-medium text-slate-900 dark:text-white">
                    {log.eventAction}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono flex items-center gap-2">
                    <span>{log.actorEmail}</span>
                    <span>·</span>
                    <span>{log.actorRole}</span>
                    <span>·</span>
                    <span>{log.ipAddress}</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
