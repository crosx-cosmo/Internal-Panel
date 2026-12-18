'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useTheme } from 'next-themes';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  LayoutDashboard,
  Megaphone,
  PlusCircle,
  FileSpreadsheet,
  Repeat,
  DatabaseZap,
  Radar,
  Radio,
  Globe,
  ShieldCheck,
  FileCode2,
  FolderKanban,
  UserCircle,
  KeyRound,
  Settings,
  Search,
  Sun,
  Moon,
  Menu,
  ChevronRight,
  ChevronDown,
  Command,
  Bell,
  X,
  CreditCard,
  IndianRupee,
  LogOut,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { CrosXLogo } from './crosx-logo';
import { GeminiAiOperationsPanel } from './gemini-ai-panel';
import { MotionActionButton } from '@/components/ui/button';
import { useCrosXStore, type NavSectionId } from '@/lib/store-context';
import { useRouter } from 'next/navigation';
import {
  getClientSessionHeaders,
  saveClientSessionToken,
  type VerifiedAdminSession,
} from '@/lib/auth-rbac';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/controls';
import { CrosXWorkspaceSkeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

interface NavGroup {
  id: string;
  label: string;
  items: {
    id: NavSectionId;
    label: string;
    breadcrumb: string[];
    icon: React.ComponentType<{ className?: string }>;
  }[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'overview',
    label: 'Dashboard',
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        breadcrumb: ['Operations', 'Dashboard'],
        icon: LayoutDashboard,
      },
    ],
  },
  {
    id: 'campaign',
    label: 'Campaigns',
    items: [
      {
        id: 'campaign-all',
        label: 'All Campaigns',
        breadcrumb: ['Campaign', 'All Campaigns'],
        icon: Megaphone,
      },
      {
        id: 'campaign-create',
        label: 'Create Campaign',
        breadcrumb: ['Campaign', 'Create Campaign'],
        icon: PlusCircle,
      },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    items: [
      {
        id: 'reports-submission',
        label: 'Submission',
        breadcrumb: ['Reports', 'Submission Telemetry'],
        icon: FileSpreadsheet,
      },
      {
        id: 'reports-conversion',
        label: 'Conversion',
        breadcrumb: ['Reports', 'Conversion Ledger'],
        icon: Repeat,
      },
      {
        id: 'reports-crm',
        label: 'CRM Management',
        breadcrumb: ['Reports', 'CRM Management'],
        icon: DatabaseZap,
      },
    ],
  },
  {
    id: 'management',
    label: 'Tracker',
    items: [
      {
        id: 'management-tracker',
        label: 'Tracker',
        breadcrumb: ['Management', 'Attribution Tracker'],
        icon: Radar,
      },
    ],
  },
  {
    id: 'earning',
    label: 'Earning',
    items: [
      {
        id: 'earning-payments',
        label: 'Payments',
        breadcrumb: ['Earning', 'Payments'],
        icon: CreditCard,
      },
      {
        id: 'earning-revenue',
        label: 'Revenue',
        breadcrumb: ['Earning', 'Revenue'],
        icon: IndianRupee,
      },
    ],
  },
  {
    id: 'postback',
    label: 'Postback',
    items: [
      {
        id: 'postback-global',
        label: 'Global Postback',
        breadcrumb: ['Postback', 'Global S2S Configuration'],
        icon: Globe,
      },
      {
        id: 'postback-webhooks',
        label: 'Outbound Webhooks',
        breadcrumb: ['Postback', 'Real-Time Outbound Webhooks'],
        icon: Radio,
      },
      {
        id: 'postback-ip',
        label: 'IP Whitelist',
        breadcrumb: ['Postback', 'IP Whitelist'],
        icon: ShieldCheck,
      },
    ],
  },
  {
    id: 'template',
    label: 'Templates',
    items: [
      {
        id: 'template-all',
        label: 'All Templates',
        breadcrumb: ['Template', 'All Templates'],
        icon: FolderKanban,
      },
      {
        id: 'template-create',
        label: 'Create Template',
        breadcrumb: ['Template', 'Create Template'],
        icon: FileCode2,
      },
    ],
  },
  {
    id: 'administration',
    label: 'Settings',
    items: [
      {
        id: 'profile',
        label: 'Profile',
        breadcrumb: ['Administration', 'Operator Profile'],
        icon: UserCircle,
      },
      {
        id: 'api',
        label: 'API',
        breadcrumb: ['Administration', 'API Keys & Reference'],
        icon: KeyRound,
      },
      {
        id: 'settings',
        label: 'Settings',
        breadcrumb: ['Administration', 'System Settings'],
        icon: Settings,
      },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    backendSyncStatus,
    backendSyncError,
    retryBackendSync,
    activeSection,
    setActiveSection,
    campaigns,
    referrals,
    trackers,
    templates,
    payments,
    profile,
    updateProfile,
  } = useCrosXStore();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const prefersReducedMotion = useReducedMotion();
  const [sidebarDrawerOpen, setSidebarDrawerOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');

  // Server-verified session state
  const [verifiedSession, setVerifiedSession] =
    useState<VerifiedAdminSession | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    overview: true,
    campaign: true,
    reports: true,
    management: true,
    earning: true,
    postback: true,
    template: true,
    administration: true,
  });

  const updateProfileRef = useRef(updateProfile);
  useEffect(() => {
    updateProfileRef.current = updateProfile;
  });

  // Verify signed session with server on mount
  useEffect(() => {
    let active = true;
    const verifySession = async (attempt = 0): Promise<void> => {
      try {
        const res = await fetch('/api/auth', {
          cache: 'no-store',
          headers: getClientSessionHeaders(),
        });
        const data = await res.json().catch(() => null);
        if (!active) return;

        if (res.status === 401 || data?.authenticated === false) {
          saveClientSessionToken(null);
          router.replace('/login');
          return;
        }

        if (!res.ok || !data?.authenticated || !data?.session) {
          if (attempt < 1) {
            await new Promise((r) => setTimeout(r, 750));
            if (active) return verifySession(attempt + 1);
            return;
          }
          saveClientSessionToken(null);
          router.replace('/login');
          return;
        }

        const ses = data.session as VerifiedAdminSession;
        setVerifiedSession(ses);
        updateProfileRef.current({
          fullName: ses.fullName,
          email: ses.email,
          role: ses.roleDisplayName || 'Administrator',
          department: ses.department,
          timezone: ses.timezone,
          twoFactorEnabled: ses.twoFactorEnabled,
          ...(typeof data.avatarUrl === 'string' && data.avatarUrl
            ? { avatarUrl: data.avatarUrl }
            : {}),
        });
        setAuthChecking(false);
      } catch {
        if (attempt < 1 && active) {
          await new Promise((r) => setTimeout(r, 750));
          if (active) return verifySession(attempt + 1);
          return;
        }
        if (active) {
          router.replace('/login');
        }
      }
    };

    void verifySession(0);
    return () => {
      active = false;
    };
  }, [router]);

  const handleSignOut = async () => {
    try {
      const { getSupabaseBrowserClient } = await import('@/lib/supabase');
      const sb = getSupabaseBrowserClient();
      if (sb) {
        await sb.auth.signOut();
      }
      await fetch('/api/auth', {
        method: 'POST',
        headers: getClientSessionHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'logout' }),
      });
      toast.success('Signed out of CrosX Panel');
    } catch {
      // Redirect to login regardless
    }
    saveClientSessionToken(null);
    router.replace('/login');
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === 'Escape' && sidebarDrawerOpen) {
        setSidebarDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarDrawerOpen]);

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const allNavItems = NAV_GROUPS.flatMap((g) => g.items);
  const currentNav =
    allNavItems.find((item) => item.id === activeSection) ?? allNavItems[0];
  const currentGroup =
    NAV_GROUPS.find((g) => g.items.some((item) => item.id === activeSection)) ??
    NAV_GROUPS[0];

  const handleNavigate = (section: NavSectionId) => {
    setActiveSection(section);
    const parentGroup = NAV_GROUPS.find((g) =>
      g.items.some((item) => item.id === section)
    );
    if (parentGroup) {
      setExpandedGroups((prev) =>
        prev[parentGroup.id] ? prev : { ...prev, [parentGroup.id]: true }
      );
    }
    setSidebarDrawerOpen(false);
    setCommandOpen(false);
  };

  const filteredCommandNav = allNavItems.filter(
    (i) =>
      i.label.toLowerCase().includes(commandQuery.toLowerCase()) ||
      i.breadcrumb.join(' ').toLowerCase().includes(commandQuery.toLowerCase())
  );

  const filteredCommandCampaigns = campaigns
    .filter(
      (c) =>
        c.name.toLowerCase().includes(commandQuery.toLowerCase()) ||
        c.id.toLowerCase().includes(commandQuery.toLowerCase()) ||
        c.brand.toLowerCase().includes(commandQuery.toLowerCase())
    )
    .slice(0, 4);

  const getItemBadgeCount = (itemId: NavSectionId): number | null => {
    if (itemId === 'campaign-all') return campaigns.length;
    if (itemId === 'management-referral') return referrals.length;
    if (itemId === 'management-tracker') return trackers.length;
    if (itemId === 'earning-payments') return payments.length;
    if (itemId === 'template-all') return templates.length;
    return null;
  };

  const displayFullName = verifiedSession?.fullName || profile.fullName;
  const displayEmail = verifiedSession?.email || profile.email;
  const firstName =
    displayFullName.split(/[\s.@]+/)[0]?.replace(/^./, (c) => c.toUpperCase()) ||
    'Administrator';
  const displayInitials = displayFullName
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const SidebarDrawerContent = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-[#140F0D] border-r border-neutral-200/80 dark:border-neutral-800/90 select-none">
      <div className="flex-1 min-h-0 flex flex-col">
        {/* Brand Header */}
        <div className="flex h-16 shrink-0 items-center justify-between px-5 border-b border-neutral-200/80 dark:border-neutral-800/90">
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => handleNavigate('dashboard')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none rounded-md cursor-pointer"
          >
            <CrosXLogo />
          </MotionActionButton>
          <MotionActionButton
            type="button"
            motionPreset="icon"
            onClick={() => setSidebarDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-neutral-200 text-neutral-500 hover:bg-neutral-100 hover:text-[#111111] dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </MotionActionButton>
        </div>

        {/* Collapsible Navigation Groups */}
        <nav
          aria-label="Primary Sidebar Navigation"
          className="flex-1 space-y-2.5 px-3.5 py-4 overflow-y-auto"
        >
          {NAV_GROUPS.map((group) => {
            const isExpanded = !!expandedGroups[group.id];
            const hasActiveChild = group.items.some(
              (item) => item.id === activeSection
            );

            return (
              <div key={group.id} className="space-y-1">
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  aria-expanded={isExpanded}
                  aria-controls={`sidebar-group-${group.id}`}
                  onClick={() => toggleGroup(group.id)}
                  className={cn(
                    'group flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer',
                    hasActiveChild
                      ? 'text-[#111111] dark:text-[#F5F2EE]'
                      : 'text-neutral-600 hover:bg-neutral-100/70 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-white/[0.06] dark:hover:text-white'
                  )}
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={cn(
                      'h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400 transition-transform duration-200',
                      !isExpanded && '-rotate-90'
                    )}
                  />
                </MotionActionButton>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      id={`sidebar-group-${group.id}`}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 1 }
                          : { height: 0, opacity: 0 }
                      }
                      animate={
                        prefersReducedMotion
                          ? { opacity: 1 }
                          : { height: 'auto', opacity: 1 }
                      }
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { height: 0, opacity: 0 }
                      }
                      transition={{
                        duration: prefersReducedMotion ? 0 : 0.18,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="overflow-hidden space-y-1 pl-1"
                    >
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const isActive = activeSection === item.id;
                        const badgeCount = getItemBadgeCount(item.id);
                        return (
                          <MotionActionButton
                            key={item.id}
                            type="button"
                            motionPreset="subtle"
                            onClick={() => handleNavigate(item.id)}
                            className={cn(
                              'group flex w-full items-center justify-between rounded-full px-3.5 py-2.5 text-sm font-medium cursor-pointer whitespace-nowrap',
                              isActive
                                ? 'bg-gradient-to-r from-[#B9160A] to-[#EA4310] text-white shadow-xs font-semibold'
                                : 'text-neutral-700 hover:bg-neutral-100 hover:text-[#111111] dark:text-neutral-300 dark:hover:bg-white/[0.07] dark:hover:text-white'
                            )}
                          >
                            <span className="flex items-center gap-2.5 truncate">
                              <Icon
                                className={cn(
                                  'h-4 w-4 shrink-0',
                                  isActive
                                    ? 'text-white'
                                    : 'text-neutral-500 group-hover:text-neutral-800 dark:text-neutral-400 dark:group-hover:text-neutral-100'
                                )}
                              />
                              <span className="truncate">{item.label}</span>
                            </span>
                            {badgeCount !== null ? (
                              <span
                                className={cn(
                                  'font-mono text-xs tabular-nums',
                                  isActive
                                    ? 'text-white/95 font-semibold'
                                    : 'text-neutral-500 dark:text-neutral-400'
                                )}
                              >
                                {badgeCount}
                              </span>
                            ) : null}
                          </MotionActionButton>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </nav>
      </div>

      {/* Operator Footer */}
      <div className="border-t border-neutral-200/80 dark:border-neutral-800/90 p-3.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => handleNavigate('profile')}
            className="flex flex-1 min-w-0 items-center gap-3 rounded-2xl p-2 text-left transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800/60 cursor-pointer"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#111111] text-xs font-bold text-white">
              {profile.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profile.avatarUrl}
                  alt={displayFullName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                displayInitials
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-[#111111] dark:text-neutral-100">
                {displayFullName}
              </div>
              <div className="truncate text-xs font-mono text-neutral-500 dark:text-neutral-400">
                {displayEmail}
              </div>
            </div>
          </MotionActionButton>

          <MotionActionButton
            type="button"
            motionPreset="icon"
            onClick={handleSignOut}
            aria-label="Sign out of CrosX Campaign Platform"
            title="Sign Out"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-neutral-200 text-neutral-500 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 dark:border-neutral-800 dark:text-neutral-400 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </MotionActionButton>
        </div>
      </div>
    </div>
  );

  if (authChecking) {
    return <CrosXWorkspaceSkeleton />;
  }

  return (
    <div className="min-h-dvh w-full bg-[#F5F1EC] dark:bg-[#0D0908] text-[#111111] dark:text-neutral-100">
      {/* Collapsible Sidebar Drawer (Accessible from Top Bar Menu button on all viewports) */}
      <AnimatePresence>
        {sidebarDrawerOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setSidebarDrawerOpen(false)}
              className="fixed inset-0 z-40 bg-black/55 backdrop-blur-2xs"
            />
            <motion.aside
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              exit={{ x: -300 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="fixed inset-y-0 left-0 z-50 w-76 shadow-2xl"
            >
              {SidebarDrawerContent}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Signature CrosX Crimson -> Vermilion -> Warm Orange -> Cream Hero Shell */}
      <div className="crosx-hero-shell w-full pb-20 sm:pb-24">
        {/* Top Bar Contract inside Crimson Hero */}
        <header className="mx-auto max-w-[1520px] px-3 sm:px-6 lg:px-8 pt-3.5 sm:pt-5 flex items-center justify-between gap-2.5 sm:gap-4">
          {/* Left: Menu Trigger + Geometric White Brand Logo */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <MotionActionButton
              type="button"
              motionPreset="icon"
              aria-label="Open full module drawer"
              onClick={() => setSidebarDrawerOpen(true)}
              className="inline-flex h-10 w-10 sm:h-10.5 sm:w-10.5 items-center justify-center rounded-full bg-white/12 hover:bg-white/20 text-white backdrop-blur-md transition-colors cursor-pointer"
            >
              <Menu className="h-4.5 w-4.5" />
            </MotionActionButton>

            <MotionActionButton
              type="button"
              motionPreset="subtle"
              onClick={() => handleNavigate('dashboard')}
              className="cursor-pointer focus-visible:outline-none"
            >
              <CrosXLogo onDarkHero />
            </MotionActionButton>
          </div>

          {/* Center: Floating Translucent Pill Navigation Bar */}
          <nav
            aria-label="Top Primary Navigation"
            className="hidden lg:flex items-center gap-0.5 xl:gap-1 rounded-full bg-black/15 p-1.5 backdrop-blur-md border border-white/10"
          >
            {NAV_GROUPS.map((group) => {
              const isGroupActive = currentGroup.id === group.id;
              const targetSection = group.items[0].id;
              return (
                <MotionActionButton
                  key={group.id}
                  type="button"
                  motionPreset="subtle"
                  onClick={() => handleNavigate(targetSection)}
                  className={cn(
                    'relative rounded-full px-3 xl:px-4.5 py-2 text-[13px] xl:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap',
                    isGroupActive
                      ? 'text-white font-semibold'
                      : 'text-white/80 hover:text-white'
                  )}
                >
                  {isGroupActive && (
                    <motion.span
                      layoutId="crosx-active-top-nav-pill"
                      transition={{
                        type: 'spring',
                        stiffness: 380,
                        damping: 32,
                      }}
                      className="absolute inset-0 rounded-full bg-white/18 backdrop-blur-md shadow-xs border border-white/15"
                    />
                  )}
                  <span className="relative z-10">{group.label}</span>
                </MotionActionButton>
              );
            })}
          </nav>

          {/* Right: Command Search + Notification/Gemini Bell + Theme + Obsidian Profile Avatar Menu (with Logout Shortcut) */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <MotionActionButton
              type="button"
              motionPreset="subtle"
              aria-label="Quick search and command palette"
              onClick={() => setCommandOpen(true)}
              className="hidden sm:inline-flex h-10.5 items-center gap-2 rounded-full bg-white/12 hover:bg-white/20 px-4 text-sm text-white/90 backdrop-blur-md border border-white/10 transition-colors cursor-pointer"
            >
              <Search className="h-4 w-4" />
              <span className="hidden xl:inline font-medium">Search</span>
              <kbd className="hidden xl:inline-flex items-center rounded-full bg-black/25 px-2 py-0.5 font-mono text-xs text-white/85">
                ⌘K
              </kbd>
            </MotionActionButton>

            <MotionActionButton
              type="button"
              motionPreset="icon"
              aria-label="Open Gemini AI Operations Intelligence"
              onClick={() => setGeminiModalOpen(true)}
              className="inline-flex h-10.5 w-10.5 items-center justify-center rounded-full bg-white/14 hover:bg-white/22 text-white backdrop-blur-md border border-white/15 transition-colors cursor-pointer"
              title="Operations Intelligence & Alerts"
            >
              <Bell className="h-4.5 w-4.5" />
            </MotionActionButton>

            <MotionActionButton
              type="button"
              motionPreset="icon"
              aria-label="Toggle color theme"
              onClick={() =>
                setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
              }
              className="inline-flex h-10.5 w-10.5 items-center justify-center rounded-full bg-white/12 hover:bg-white/20 text-white backdrop-blur-md border border-white/10 transition-colors cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4.5 w-4.5 text-amber-300" />
              ) : (
                <Moon className="h-4.5 w-4.5 text-white" />
              )}
            </MotionActionButton>

            {/* Profile Icon Dropdown Menu with Operator Shortcuts & Logout */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  data-testid="top-profile-menu-trigger"
                  aria-label="Open operator profile & logout shortcuts"
                  title={`${displayFullName} (${displayEmail})`}
                  className="inline-flex h-10.5 items-center gap-2 rounded-full bg-[#111111] pl-1.5 pr-3 text-white text-sm font-bold shadow-lg ring-2 ring-white/25 hover:ring-white/40 transition-colors cursor-pointer focus-visible:outline-none"
                >
                  <span className="flex h-7.5 w-7.5 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#B9160A] to-[#EA4310] text-xs font-bold text-white shadow-xs">
                    {profile.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        data-testid="top-profile-avatar-img"
                        src={profile.avatarUrl}
                        alt={displayFullName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      displayInitials
                    )}
                  </span>
                  <span className="hidden sm:inline text-[13px] font-semibold text-white/95">
                    {firstName}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-white/70" />
                </MotionActionButton>
              </DropdownMenuTrigger>

              <DropdownMenuContent
                align="end"
                sideOffset={10}
                className="w-68 rounded-[24px] p-2 shadow-[0_26px_60px_-12px_rgba(24,8,4,0.32)]"
              >
                {/* Operator Identity Header inside Dropdown */}
                <div className="flex items-center gap-3 rounded-2xl bg-[#F8F5F0] dark:bg-neutral-900/90 px-3.5 py-3 mb-1.5 border border-black/[0.04] dark:border-white/[0.06]">
                  <div className="flex h-10.5 w-10.5 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#111111] text-sm font-bold text-white shadow-sm">
                    {profile.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={profile.avatarUrl}
                        alt={displayFullName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      displayInitials
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-[#111111] dark:text-white">
                      {displayFullName}
                    </div>
                    <div className="truncate text-xs font-mono text-neutral-500 dark:text-neutral-400">
                      {displayEmail}
                    </div>
                    <span className="mt-1 inline-flex items-center rounded-full bg-[#FFE4E0] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#B9160A] dark:bg-[#D92D10]/20 dark:text-[#FB7A24]">
                      Administrator
                    </span>
                  </div>
                </div>

                <DropdownMenuItem
                  onClick={() => handleNavigate('profile')}
                  className="justify-between"
                >
                  <span className="flex items-center gap-2.5">
                    <UserCircle className="h-4 w-4 text-[#EA4310]" />
                    <span>Operator Profile</span>
                  </span>
                  <kbd className="font-mono text-xs text-neutral-400">⌘P</kbd>
                </DropdownMenuItem>

                <DropdownMenuItem
                  onClick={() => handleNavigate('api')}
                  className="justify-between"
                >
                  <span className="flex items-center gap-2.5">
                    <KeyRound className="h-4 w-4 text-neutral-500" />
                    <span>API &amp; Security Keys</span>
                  </span>
                  <kbd className="font-mono text-xs text-neutral-400">⌘A</kbd>
                </DropdownMenuItem>

                <DropdownMenuItem
                  onClick={() => handleNavigate('settings')}
                  className="justify-between"
                >
                  <span className="flex items-center gap-2.5">
                    <Settings className="h-4 w-4 text-neutral-500" />
                    <span>System Settings</span>
                  </span>
                  <kbd className="font-mono text-xs text-neutral-400">⌘,</kbd>
                </DropdownMenuItem>

                <DropdownMenuSeparator />

                <DropdownMenuItem
                  data-testid="profile-dropdown-logout"
                  onClick={handleSignOut}
                  className="justify-between text-[#D92D10] focus:bg-rose-50 focus:text-rose-700 dark:text-rose-400 dark:focus:bg-rose-950/50 font-semibold"
                >
                  <span className="flex items-center gap-2.5">
                    <LogOut className="h-4 w-4" />
                    <span>Log Out of CrosX</span>
                  </span>
                  <kbd className="rounded-md bg-rose-100/80 dark:bg-rose-950 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#D92D10] dark:text-rose-300">
                    ⇧⌘Q
                  </kbd>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Sub-Navigation Pill Strip when current group has multiple sub-views */}
        {currentGroup.items.length > 1 && (
          <div className="mx-auto max-w-[1520px] px-3 sm:px-8 pt-3.5 flex items-center justify-start sm:justify-center">
            <div className="inline-flex max-w-full overflow-x-auto no-scrollbar items-center gap-1.5 rounded-full bg-black/20 p-1.5 backdrop-blur-md border border-white/15">
              {currentGroup.items.map((sub) => {
                const Icon = sub.icon;
                const isSubActive = activeSection === sub.id;
                const badgeCount = getItemBadgeCount(sub.id);
                return (
                  <MotionActionButton
                    key={sub.id}
                    type="button"
                    motionPreset="subtle"
                    onClick={() => handleNavigate(sub.id)}
                    className={cn(
                      'relative inline-flex items-center gap-2 rounded-full px-3.5 sm:px-4.5 py-2 text-[13px] sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
                      isSubActive
                        ? 'text-[#111111] font-semibold'
                        : 'text-white/85 hover:text-white'
                    )}
                  >
                    {isSubActive && (
                      <motion.span
                        layoutId="crosx-active-sub-nav-pill"
                        transition={{
                          type: 'spring',
                          stiffness: 420,
                          damping: 34,
                        }}
                        className="absolute inset-0 rounded-full bg-white shadow-xs"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4" />
                    <span className="relative z-10">{sub.label}</span>
                    {badgeCount !== null && (
                      <span
                        className={cn(
                          'relative z-10 font-mono text-xs tabular-nums',
                          isSubActive ? 'text-[#D92D10] font-bold' : 'text-white/75'
                        )}
                      >
                        ({badgeCount})
                      </span>
                    )}
                  </MotionActionButton>
                );
              })}
            </div>
          </div>
        )}

        {/* Hero Section: Clean Executive Welcome & Slogan on Dashboard */}
        {activeSection === 'dashboard' ? (
          <div className="mx-auto max-w-[1520px] px-4 sm:px-8 pt-6 sm:pt-8 pb-2">
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-3xl"
            >
              <p
                data-testid="dashboard-hero-slogan"
                className="text-sm sm:text-base font-medium text-white/90 tracking-normal"
              >
                Track Your Campaigns, Reports &amp; Revenue
              </p>
              <h1 className="mt-1.5 text-3xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08]">
                Welcome Back, {firstName}!
              </h1>
            </motion.div>
          </div>
        ) : (
          /* Compact Hero Header for Inner Operational Modules */
          <div className="mx-auto max-w-[1520px] px-3 sm:px-8 pt-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="inline-flex max-w-full overflow-x-auto no-scrollbar items-center gap-2 rounded-full bg-black/15 border border-white/12 px-4 py-2 text-xs sm:text-sm text-white/90 backdrop-blur-md self-start whitespace-nowrap">
                <span>CrosX</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-white/60" />
                <span>{currentNav.breadcrumb[0]}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-white/60" />
                <span className="font-semibold text-white">
                  {currentNav.breadcrumb[1]}
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  onClick={() => handleNavigate('dashboard')}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-white/15 hover:bg-white/25 border border-white/15 px-4.5 text-sm font-medium text-white backdrop-blur-md transition-colors cursor-pointer"
                >
                  <LayoutDashboard className="h-4 w-4" />
                  <span>Dashboard</span>
                </MotionActionButton>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Overlapping Bento Content Viewport — Zero-Unmount Instant One-Time SPA Container */}
      <main className="mx-auto max-w-[1560px] w-full px-2 sm:px-4 lg:px-6 -mt-12 sm:-mt-14 pb-16 min-w-0 relative z-10">
        {backendSyncStatus === 'loading' ? (
          <div
            data-testid="panel-data-loading"
            className="rounded-[24px] border border-white/70 bg-white/95 p-8 shadow-[0_20px_50px_-15px_rgba(40,12,4,0.1)] dark:border-white/10 dark:bg-[#130E0C]/95"
          >
            <div className="flex items-center gap-3 text-sm font-medium text-neutral-600 dark:text-neutral-300">
              <RefreshCw className="h-4 w-4 animate-spin text-[#E64123]" />
              <span>Loading live campaign, conversion, and revenue records...</span>
            </div>
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-28 rounded-2xl bg-neutral-100/90 animate-pulse dark:bg-white/5"
                />
              ))}
            </div>
          </div>
        ) : backendSyncStatus === 'error' ? (
          <div
            role="alert"
            data-testid="panel-data-error"
            className="rounded-[24px] border border-red-200 bg-white p-8 shadow-[0_20px_50px_-15px_rgba(40,12,4,0.12)] dark:border-red-500/30 dark:bg-[#17110F]"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                    Unable to Load Live Panel Data
                  </h2>
                  <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                    {backendSyncError ||
                      'Live records could not be fetched right now. Figures are hidden until the connection is restored.'}
                  </p>
                </div>
              </div>
              <MotionActionButton
                type="button"
                motionPreset="default"
                onClick={() => void retryBackendSync()}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-[#E64123] hover:bg-[#cf3519] px-5 text-sm font-medium text-white transition-colors cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Retry Now</span>
              </MotionActionButton>
            </div>
          </div>
        ) : (
          <div
            className={cn(
              'min-w-0',
              activeSection !== 'dashboard' &&
                'rounded-[20px] sm:rounded-[24px] border border-black/[0.06] bg-[#F7F4EF] p-3 sm:p-5 lg:p-6 shadow-[0_20px_50px_-15px_rgba(40,12,4,0.1)] dark:border-white/[0.1] dark:bg-[#140F0D]'
            )}
          >
            {children}
          </div>
        )}
      </main>

      {/* Gemini AI Studio Operations Modal */}
      <Dialog open={geminiModalOpen} onOpenChange={setGeminiModalOpen}>
        <DialogContent className="max-w-2xl rounded-[26px]">
          <DialogHeader>
            <DialogTitle>Operations Intelligence &amp; Telemetry</DialogTitle>
            <DialogDescription>
              Run server-side diagnostics on live CrosX campaigns, referral ledgers, Same-UPI fraud flags, and attribution trackers.
            </DialogDescription>
          </DialogHeader>
          <GeminiAiOperationsPanel defaultFocus="campaign_economics" />
        </DialogContent>
      </Dialog>

      {/* Command Palette Modal */}
      <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
        <DialogContent className="p-0 overflow-hidden max-w-lg rounded-[26px]">
          <DialogHeader className="sr-only">
            <DialogTitle>CrosX Command Palette</DialogTitle>
            <DialogDescription>
              Quickly jump to any module, campaign, report, or configuration page.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center border-b border-neutral-200 px-4 py-3.5 dark:border-neutral-800">
            <Command className="mr-2.5 h-4 w-4 text-neutral-400 shrink-0" />
            <input
              type="text"
              placeholder="Jump to module, campaign ID, referral, or tracker..."
              value={commandQuery}
              onChange={(e) => setCommandQuery(e.target.value)}
              className="w-full bg-transparent text-sm text-[#111111] placeholder:text-neutral-400 focus:outline-none dark:text-neutral-100"
              autoFocus
            />
          </div>
          <div className="max-h-80 overflow-y-auto p-2.5 space-y-3">
            <div>
              <div className="px-2.5 py-1 text-[11px] font-semibold text-neutral-400">
                Modules &amp; Navigation
              </div>
              {filteredCommandNav.map((item) => {
                const Icon = item.icon;
                return (
                  <MotionActionButton
                    key={item.id}
                    type="button"
                    motionPreset="subtle"
                    onClick={() => handleNavigate(item.id)}
                    className="flex w-full items-center justify-between rounded-2xl px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 text-neutral-400" />
                      <span>{item.label}</span>
                    </span>
                    <span className="text-[11px] text-neutral-400">
                      {item.breadcrumb.join(' / ')}
                    </span>
                  </MotionActionButton>
                );
              })}
            </div>

            {filteredCommandCampaigns.length > 0 && (
              <div>
                <div className="px-2.5 py-1 text-[11px] font-semibold text-neutral-400">
                  Active Campaigns
                </div>
                {filteredCommandCampaigns.map((camp) => (
                  <MotionActionButton
                    key={camp.id}
                    type="button"
                    motionPreset="subtle"
                    onClick={() => handleNavigate('campaign-all')}
                    className="flex w-full items-center justify-between rounded-2xl px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    <span className="truncate">{camp.name}</span>
                    <span className="font-mono text-[11px] text-neutral-400">
                      {camp.id} · {camp.brand}
                    </span>
                  </MotionActionButton>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
