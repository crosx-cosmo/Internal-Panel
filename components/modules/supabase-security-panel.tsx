'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Database,
  ShieldCheck,
  Download,
  UserPlus,
  Lock,
  RefreshCw,
  CheckCircle2,
  KeyRound,
  LogOut,
  Clock,
} from 'lucide-react';
import {
  ADMIN_ROLE_DEFINITIONS,
  PROVISIONED_ADMIN_ACCOUNTS,
  SUPABASE_RELATIONAL_SCHEMA_CATALOG,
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
  const [statusNote, setStatusNote] = useState<string>(
    'Running on Provisioned Operational Vault (Supabase PostgreSQL schema & RLS ready in /crosx_supabase_setup.sql)'
  );
  const [dbMode, setDbMode] = useState<string>('provisioned_operational_vault');
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');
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
      const [authRes, syncRes] = await Promise.all([
        fetch('/api/auth', { cache: 'no-store', headers }),
        fetch('/api/supabase/sync', { cache: 'no-store', headers }),
      ]);
      const authData = await authRes.json();
      const syncData = await syncRes.json();

      if (authData?.authenticated) {
        setAdmins(authData.provisionedAdmins || []);
        setSessions(authData.activeSessions || []);
        setAuditLogs(authData.auditLogs || []);
      }
      if (syncData?.ok) {
        setStatusNote(syncData.statusNote);
        setDbMode(syncData.telemetry?.mode || 'provisioned_operational_vault');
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

  const filteredSchemaTables =
    moduleFilter === 'ALL'
      ? SUPABASE_RELATIONAL_SCHEMA_CATALOG
      : SUPABASE_RELATIONAL_SCHEMA_CATALOG.filter(
          (t) => t.moduleCode === moduleFilter
        );

  return (
    <div className="space-y-6">
      {/* Top Status & SQL Setup Download Banner */}
      <Card className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#D92D10] dark:text-[#FB7A24]">
              <Database className="h-4 w-4" />
              <span>
                {dbMode === 'live_supabase_postgres'
                  ? 'Live Supabase PostgreSQL Connected'
                  : 'Provisioned Operational Vault · Supabase SQL Schema Ready'}
              </span>
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Supabase PostgreSQL Architecture &amp; 5-Tier RBAC Enforcement
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {statusNote}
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
              <span>Verify Sync</span>
            </Button>
            <a
              href="/crosx_supabase_setup.sql"
              download="crosx_supabase_setup.sql"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#E03609] px-3 text-xs font-semibold text-white hover:bg-[#F2541B] transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download crosx_supabase_setup.sql</span>
            </a>
          </div>
        </div>
      </Card>

      {/* Provisioned Internal Administrators & Invitation Vault */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Provisioned Internal Administrators (admin_profiles)</CardTitle>
            <CardDescription>
              CrosX has zero public registration. Only administrators listed in this vault can authenticate.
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
                    placeholder="e.g. Siddharth Verma"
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
                    placeholder="siddharth.verma@crosx.io"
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
                    placeholder="CrosX#Ops2026!"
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

      {/* Complete 44-Table Relational Schema & RLS Inspector */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>
                Relational Database Schema &amp; Row Level Security Catalog ({SUPABASE_RELATIONAL_SCHEMA_CATALOG.length} Tables)
              </CardTitle>
              <CardDescription>
                Every table defined in crosx_supabase_setup.sql has RLS enabled and forced, with anonymous access revoked.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-lg">
              {(['ALL', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const).map(
                (mod) => (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => setModuleFilter(mod)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      moduleFilter === mod
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-[#E03609] dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {mod === 'ALL' ? 'All Modules' : `Mod ${mod}`}
                  </button>
                )
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                  <th className="py-2.5 pr-4 font-semibold">Module</th>
                  <th className="py-2.5 pr-4 font-semibold">Table Name</th>
                  <th className="py-2.5 pr-4 font-semibold">Primary Key</th>
                  <th className="py-2.5 pr-4 font-semibold">RLS Policy Enforcement</th>
                  <th className="py-2.5 font-semibold">Operational Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {filteredSchemaTables.map((spec) => (
                  <tr key={spec.tableName}>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-[11px] text-slate-500">
                      {spec.moduleCode} · {spec.moduleTitle}
                    </td>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      public.{spec.tableName}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {spec.primaryKey}
                    </td>
                    <td className="py-2.5 pr-4 text-[11px] text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      {spec.rlsPolicySummary}
                    </td>
                    <td className="py-2.5 text-slate-600 dark:text-slate-400">
                      {spec.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Active Sessions & Immutable Security Audit Logs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Active Operator Sessions (admin_sessions)</CardTitle>
            <CardDescription>
              Server-tracked HTTP-only signed sessions with instant revocation.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {sessions.length === 0 ? (
                <div className="py-4 text-xs text-slate-500">
                  No active sessions recorded in current server registry.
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
            <CardTitle>Security &amp; Authentication Audit Log (admin_audit_logs)</CardTitle>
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
