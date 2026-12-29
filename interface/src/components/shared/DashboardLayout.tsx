'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { 
  LayoutDashboard, 
  MessageSquare, 
  CheckSquare, 
  Calendar, 
  Settings, 
  LogOut, 
  User as UserIcon,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Shield
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import ThemeToggle from '@/components/shared/ThemeToggle';
import Logo from '@/components/shared/Logo';
import NotificationBell from '@/components/shared/NotificationBell';

const DESKTOP_NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/tasks', label: 'Tasks', icon: CheckSquare },
  { href: '/schedule', label: 'Schedule', icon: Calendar },
  { href: '/preferences', label: 'Settings', icon: Settings },
];

const MOBILE_NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/tasks', label: 'Tasks', icon: CheckSquare },
  { href: '/chat', label: 'Chat', icon: MessageSquare, accent: true },
  { href: '/schedule', label: 'Schedule', icon: Calendar },
  { href: '/preferences', label: 'Settings', icon: Settings },
];

export default function DashboardLayout({ children, noPadding = false }: { children: React.ReactNode; noPadding?: boolean }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const [sidebarExpanded, setSidebarExpanded] = useState(false);

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-50">
        <div className="text-center space-y-4">
          <div className="relative">
            <div className="h-16 w-16 rounded-2xl bg-blue-600/10 border border-blue-500/20 flex items-center justify-center mx-auto">
              <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
            </div>
          </div>
          <p className="text-slate-500 font-sans text-sm">Organizing your workspace...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const userInitial = user.name?.charAt(0)?.toUpperCase() || 'U';

  return (
    <div className="flex h-screen bg-slate-50 font-sans text-slate-900 overflow-hidden">
      
      {/* Desktop Sidebar — sleek collapsible rail */}
      <aside 
        className={`hidden md:flex flex-col fixed inset-y-0 left-0 z-30 bg-slate-900 transition-all duration-300 ease-in-out ${
          sidebarExpanded ? 'w-56' : 'w-[72px]'
        }`}
      >
        {/* Brand area */}
        <div className="flex items-center justify-center h-16 border-b border-white/5">
          <Link href="/dashboard" className="flex items-center gap-2.5 overflow-hidden">
            <div className="h-9 w-9 shrink-0">
              <Logo className="h-full w-full" />
            </div>
            <AnimatePresence>
              {sidebarExpanded && (
                <motion.span
                  initial={{ opacity: 0, width: 0 }}
                  animate={{ opacity: 1, width: 'auto' }}
                  exit={{ opacity: 0, width: 0 }}
                  className="font-sans font-bold text-sm text-white whitespace-nowrap overflow-hidden"
                >
                  Schedule Resp.
                </motion.span>
              )}
            </AnimatePresence>
          </Link>
        </div>

        {/* Nav items */}
        <nav className="flex-1 flex flex-col items-center py-4 gap-1 px-2 w-full">
          {/* AI Companion Hero Link */}
          <div className="w-full px-2 mb-2">
            {sidebarExpanded && (
              <span className="text-[10px] font-bold text-slate-500 tracking-widest uppercase block mb-2 px-1">
                AI Companion
              </span>
            )}
            
            {(() => {
              const isActive = pathname === '/chat' || pathname.startsWith('/chat');
              const Icon = MessageSquare;
              return (
                <Link href="/chat" className="w-full block" title="AI Chat Assistant">
                  <div
                    className={`relative flex items-center rounded-xl transition-all duration-300 group ${
                      sidebarExpanded ? 'px-3.5 py-3 gap-3' : 'justify-center py-3'
                    } ${
                      isActive
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-500/10'
                        : 'bg-[#fff]/5 border border-white/10 text-slate-300 hover:text-white hover:bg-[#fff]/10 hover:border-blue-500/30'
                    }`}
                  >
                    <Icon className={`h-5 w-5 shrink-0 ${
                      isActive 
                        ? 'text-white' 
                        : 'text-blue-400 group-hover:text-blue-300 group-hover:animate-pulse'
                    }`} />
                    <AnimatePresence>
                      {sidebarExpanded && (
                        <motion.span
                          initial={{ opacity: 0, width: 0 }}
                          animate={{ opacity: 1, width: 'auto' }}
                          exit={{ opacity: 0, width: 0 }}
                          className="text-sm font-semibold whitespace-nowrap overflow-hidden flex items-center gap-1.5"
                        >
                          Chat Assistant
                          <Sparkles className="h-3 w-3 text-blue-300 shrink-0" />
                        </motion.span>
                      )}
                    </AnimatePresence>
                    
                    {/* Active indicator dot when collapsed */}
                    {isActive && !sidebarExpanded && (
                      <motion.div
                        layoutId="sidebar-dot"
                        className="absolute -right-1 top-1/2 -translate-y-1/2 h-1.5 w-1.5 rounded-full bg-blue-500"
                        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                      />
                    )}
                  </div>
                </Link>
              );
            })()}
          </div>

          {/* Divider */}
          <div className="h-px bg-[#fff]/5 w-4/5 my-3 shrink-0" />

          {/* Workspace Sections */}
          <div className="w-full px-2 flex-1 flex flex-col gap-1">
            {sidebarExpanded && (
              <span className="text-[10px] font-bold text-slate-500 tracking-widest uppercase block mb-2 px-1">
                Workspace
              </span>
            )}
            
            {(() => {
              const desktopItems = [
                ...DESKTOP_NAV_ITEMS,
                ...(user?.role === 'admin' ? [{ href: '/admin', label: 'Admin', icon: Shield }] : [])
              ];
              return desktopItems.map((item) => {
                const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} className="w-full" title={item.label}>
                    <div
                      className={`relative flex items-center rounded-xl transition-all duration-200 group ${
                        sidebarExpanded ? 'px-3 py-2.5 gap-3' : 'justify-center py-2.5'
                      } ${
                        isActive
                          ? 'bg-[#fff]/10 text-white'
                          : 'text-slate-400 hover:text-white hover:bg-[#fff]/5'
                      }`}
                    >
                      <Icon className={`h-5 w-5 shrink-0 ${
                        isActive 
                          ? 'text-white' 
                          : 'text-slate-400 group-hover:text-white'
                      }`} />
                      <AnimatePresence>
                        {sidebarExpanded && (
                          <motion.span
                            initial={{ opacity: 0, width: 0 }}
                            animate={{ opacity: 1, width: 'auto' }}
                            exit={{ opacity: 0, width: 0 }}
                            className="text-sm font-medium whitespace-nowrap overflow-hidden"
                          >
                            {item.label}
                          </motion.span>
                        )}
                      </AnimatePresence>
                      
                      {/* Active indicator dot when collapsed */}
                      {isActive && !sidebarExpanded && (
                        <motion.div
                          layoutId="sidebar-dot"
                          className="absolute -right-1 top-1/2 -translate-y-1/2 h-1.5 w-1.5 rounded-full bg-blue-50"
                          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                        />
                      )}
                    </div>
                  </Link>
                );
              });
            })()}
          </div>
        </nav>

        {/* Collapse Toggle */}
        <div className={`flex items-center justify-center gap-1 py-2 border-t border-white/5 ${sidebarExpanded ? '' : 'flex-col'}`}>
          <NotificationBell className="text-slate-400 hover:bg-[#fff]/5 hover:text-white" />
          <ThemeToggle className="text-slate-400 hover:bg-[#fff]/5 hover:text-white" />
          <button 
            onClick={() => setSidebarExpanded(!sidebarExpanded)}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-300 hover:bg-[#fff]/5 transition-all"
            title={sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {sidebarExpanded ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </div>

        {/* User avatar area */}
        <div className="p-3 border-t border-white/5">
          <div className={`flex items-center gap-2.5 ${sidebarExpanded ? '' : 'justify-center'}`}>
            <div className="h-9 w-9 shrink-0 rounded-xl bg-gradient-to-br from-blue-600/20 to-indigo-600/30 border border-blue-500/20 flex items-center justify-center text-blue-400 font-bold text-sm">
              {userInitial}
            </div>
            <AnimatePresence>
              {sidebarExpanded && (
                <motion.div
                  initial={{ opacity: 0, width: 0 }}
                  animate={{ opacity: 1, width: 'auto' }}
                  exit={{ opacity: 0, width: 0 }}
                  className="flex-1 min-w-0 overflow-hidden"
                >
                  <p className="text-xs font-medium text-white truncate">{user.name}</p>
                  <p className="text-[10px] text-slate-500 truncate">{user.email}</p>
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence>
              {sidebarExpanded && (
                <motion.button
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={logout}
                  title="Logout"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-[#fff]/5 transition-all shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col h-screen transition-all duration-300 ${
        sidebarExpanded ? 'md:pl-56' : 'md:pl-[72px]'
      }`}>
        {/* Mobile Top Bar */}
        <header className="md:hidden flex items-center justify-between h-14 px-4 bg-slate-900 sticky top-0 z-40">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="h-8 w-8">
              <Logo className="h-full w-full" />
            </div>
            <span className="font-sans font-bold text-sm text-white">Schedule Resp.</span>
          </Link>
          <div className="flex items-center gap-2">
            <NotificationBell className="text-slate-400 hover:text-white" />
            <ThemeToggle className="text-slate-400 hover:text-white" />
            <div className="h-8 w-8 rounded-lg bg-[#fff]/10 flex items-center justify-center text-blue-500 font-bold text-xs">
              {userInitial}
            </div>
            <button
              onClick={logout}
              className="p-1.5 text-white/40 hover:text-red-400 transition-colors"
              title="Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Content Panel */}
        <main className={`flex-1 overflow-auto pb-20 md:pb-0 ${
          noPadding ? '' : 'p-5 md:p-8 lg:p-10'
        }`}>
          {noPadding ? children : (
            <div className="max-w-7xl mx-auto w-full">
              {children}
            </div>
          )}
        </main>

        {/* Mobile Bottom Navigation — premium glassmorphic bar */}
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40">
          <div className="mx-3 mb-3 rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-white/5 shadow-[0_-8px_30px_rgba(0,0,0,0.15)] flex items-center justify-around px-1 py-2">
            {(() => {
              const mobileItems = [
                ...MOBILE_NAV_ITEMS,
                ...(user?.role === 'admin' ? [{ href: '/admin', label: 'Admin', icon: Shield }] : [])
              ];
              return mobileItems.map((item) => {
                const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
                const Icon = item.icon;
                
                if (item.accent) {
                  return (
                    <Link key={item.href} href={item.href} className="relative -top-4 flex flex-col items-center justify-center shrink-0 z-50">
                      <div
                        className={`h-14 w-14 rounded-full flex items-center justify-center transition-all duration-300 border-4 border-slate-50 ${
                          isActive
                            ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-500/20 scale-110'
                            : 'bg-slate-900 text-slate-400 border-slate-900 shadow-md hover:text-white'
                        }`}
                      >
                        <Icon className="h-6 w-6" />
                      </div>
                      <span className={`text-[9px] font-bold mt-1 ${
                        isActive ? 'text-blue-500' : 'text-white/40'
                      }`}>
                        {item.label}
                      </span>
                    </Link>
                  );
                }

                return (
                  <Link key={item.href} href={item.href} className="flex-1">
                    <div className="flex flex-col items-center justify-center py-1 gap-0.5">
                      <div
                        className={`p-2 rounded-xl transition-all duration-200 ${
                          isActive 
                            ? 'bg-[#fff]/10 text-white' 
                            : 'text-slate-400'
                        }`}
                      >
                        <Icon className="h-[18px] w-[18px]" />
                      </div>
                      <span className={`text-[9px] font-medium ${
                        isActive ? 'text-white' : 'text-slate-500'
                      }`}>
                        {item.label}
                      </span>
                    </div>
                  </Link>
                );
              });
            })()}
          </div>
        </nav>
      </div>
    </div>
  );
}
