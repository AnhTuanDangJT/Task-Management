'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/components/shared/ToastProvider';
import api from '@/lib/api';
import DashboardLayout from '@/components/shared/DashboardLayout';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import { 
  Users, 
  CheckSquare, 
  Calendar, 
  Shield, 
  Trash2, 
  ShieldAlert, 
  Search, 
  Loader2,
  RefreshCw,
  UserCheck,
  UserX,
  BrainCircuit,
  Download,
  Check,
  Ban,
  MessageSquareWarning,
  Sparkles,
  Square,
} from 'lucide-react';

interface UserData {
  _id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  onboardingCompleted: boolean;
  createdAt: string;
}

interface AdminStats {
  totalUsers: number;
  totalTasks: number;
  totalBlocks: number;
  onboardingCompletedCount: number;
  pendingNluFailures?: number;
}

interface NluFailureItem {
  _id: string;
  text: string;
  intent: 'unknown' | 'clarify';
  confidence: number | null;
  missingSlots: string[];
  clarifyReason?: string | null;
  source?: string | null;
  suggestedIntent?: string | null;
  labeledIntent?: string | null;
  labeledSlots?: {
    title?: string | null;
    estimatedMinutes?: number | null;
    deadlineDate?: string | null;
    priority?: string | null;
  } | null;
  llmSuggestion?: {
    intent?: string;
    confidence?: number;
    slots?: Record<string, unknown>;
  } | null;
  slots?: {
    title?: string | null;
    estimatedMinutes?: number | null;
    deadlineDate?: string | null;
    priority?: string | null;
  };
  status: 'pending' | 'labeled' | 'ignored';
  userId?: { _id: string; name: string; email: string } | null;
  createdAt: string;
}

interface NluFailureCounts {
  pending: number;
  pendingClarify: number;
  pendingUnknown: number;
}

interface TrainProgressStatus {
  running: boolean;
  stage: string;
  stageLabel: string;
  percent: number;
  detail: string;
  iteration: number | null;
  totalIterations: number | null;
  result: {
    queued?: number;
    addedToLabeling?: number;
    addedToConversation?: number;
    cleared?: boolean;
  } | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

function sameUserId(a?: string | null, b?: string | null) {
  return Boolean(a && b && String(a) === String(b));
}

export default function AdminPage() {
  const { user } = useAuth();
  const { success, error, info } = useToast();
  
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<UserData[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<UserData | null>(null);

  const [failures, setFailures] = useState<NluFailureItem[]>([]);
  const [failureCounts, setFailureCounts] = useState<NluFailureCounts>({
    pending: 0,
    pendingClarify: 0,
    pendingUnknown: 0,
  });
  const [failureStatus, setFailureStatus] = useState<'pending' | 'labeled' | 'ignored' | 'all'>('pending');
  const [failureIntent, setFailureIntent] = useState<'all' | 'unknown' | 'clarify'>('all');
  const [failureSearch, setFailureSearch] = useState('');
  const [failuresLoading, setFailuresLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [failureActionId, setFailureActionId] = useState<string | null>(null);
  const [showAllFailures, setShowAllFailures] = useState(false);
  const [trainConfirmOpen, setTrainConfirmOpen] = useState(false);
  const [training, setTraining] = useState(false);
  const [cancellingTrain, setCancellingTrain] = useState(false);
  const [trainProgress, setTrainProgress] = useState<TrainProgressStatus | null>(null);
  const trainToastRef = useRef<'done' | 'error' | 'cancelled' | null>(null);
  const sawTrainingRunRef = useRef(false);
  const [trainingIntents, setTrainingIntents] = useState<string[]>([]);
  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>({});
  const [prelabeling, setPrelabeling] = useState(false);

  const fetchFailures = useCallback(async () => {
    setFailuresLoading(true);
    try {
      const res = await api.get('/admin/nlu-failures', {
        params: {
          status: failureStatus,
          intent: failureIntent === 'all' ? undefined : failureIntent,
          search: failureSearch || undefined,
          limit: 50,
        },
      });
      if (res.data?.success) {
        setFailures(res.data.data.items || []);
        setFailureCounts(res.data.data.counts || {
          pending: 0,
          pendingClarify: 0,
          pendingUnknown: 0,
        });
      }
    } catch (err: any) {
      error(err.message || 'Failed to load unrecognized chats');
    } finally {
      setFailuresLoading(false);
    }
  }, [failureStatus, failureIntent, failureSearch]);

  const fetchAdminData = async () => {
    setLoading(true);
    try {
      const [statsRes, usersRes] = await Promise.all([
        api.get('/admin/stats'),
        api.get('/admin/users')
      ]);
      
      if (statsRes.data?.success) {
        setStats(statsRes.data.data.stats);
      }
      if (usersRes.data?.success) {
        setUsers(usersRes.data.data.users);
      }
    } catch (err: any) {
      error(err.message || 'Failed to load administrative data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'admin') {
      fetchAdminData();
    }
  }, [user]);

  useEffect(() => {
    if (user?.role !== 'admin') return;
    api.get('/admin/nlu-failures/intents').then((res) => {
      if (res.data?.success) {
        setTrainingIntents(res.data.data.intents || []);
      }
    }).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (user?.role !== 'admin') return;
    setShowAllFailures(false);
    const t = setTimeout(() => {
      fetchFailures();
    }, failureSearch ? 250 : 0);
    return () => clearTimeout(t);
  }, [user, fetchFailures, failureSearch]);

  const applyTrainStatus = useCallback(async (status: TrainProgressStatus) => {
    setTrainProgress(status);
    setTraining(!!status.running);

    if (status.running) {
      sawTrainingRunRef.current = true;
      trainToastRef.current = null;
      return;
    }

    if (status.stage === 'done' && status.result && sawTrainingRunRef.current) {
      if (trainToastRef.current !== 'done') {
        trainToastRef.current = 'done';
        sawTrainingRunRef.current = false;
        success(
          'Model trained successfully',
          `Used ${status.result.queued || 0} chats (+${status.result.addedToLabeling || 0} labeling, +${status.result.addedToConversation || 0} conversation). Queue cleared.`
        );
        setTrainConfirmOpen(false);
        setFailures([]);
        setFailureCounts({ pending: 0, pendingClarify: 0, pendingUnknown: 0 });
        setShowAllFailures(false);
        const statsRes = await api.get('/admin/stats');
        if (statsRes.data?.success) setStats(statsRes.data.data.stats);
        await fetchFailures();
      }
    } else if (status.stage === 'error' && sawTrainingRunRef.current) {
      if (trainToastRef.current !== 'error') {
        trainToastRef.current = 'error';
        sawTrainingRunRef.current = false;
        error(status.error || status.detail || 'Training failed');
        setTrainConfirmOpen(false);
      }
    } else if (status.stage === 'cancelled' && sawTrainingRunRef.current) {
      if (trainToastRef.current !== 'cancelled') {
        trainToastRef.current = 'cancelled';
        sawTrainingRunRef.current = false;
        info('Training cancelled — chats are still in the queue');
        setCancellingTrain(false);
        await fetchFailures();
        const statsRes = await api.get('/admin/stats');
        if (statsRes.data?.success) setStats(statsRes.data.data.stats);
      }
    }
  }, [success, error, info, fetchFailures]);

  const pollTrainStatus = useCallback(async () => {
    try {
      const res = await api.get('/admin/nlu-failures/train/status');
      if (res.data?.success && res.data.data?.status) {
        await applyTrainStatus(res.data.data.status);
        return res.data.data.status as TrainProgressStatus;
      }
    } catch {
      // ignore transient poll errors
    }
    return null;
  }, [applyTrainStatus]);

  // Resume progress UI if training is already running (e.g. after refresh)
  useEffect(() => {
    if (user?.role !== 'admin') return;
    pollTrainStatus();
  }, [user, pollTrainStatus]);

  // Poll while training
  useEffect(() => {
    if (!training) return;
    const id = setInterval(() => {
      pollTrainStatus();
    }, 1000);
    return () => clearInterval(id);
  }, [training, pollTrainStatus]);

  // Client-side access guard (must stay after all hooks)
  if (!user || user.role !== 'admin') {
    return (
      <DashboardLayout>
        <div className="flex min-h-[70vh] flex-col items-center justify-center text-center p-6 bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-3xl shadow-sm">
          <div className="h-16 w-16 rounded-2xl bg-rose-50 border border-rose-100 flex items-center justify-center mb-6">
            <ShieldAlert className="h-8 w-8 text-rose-500" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight mb-2">Access Denied</h2>
          <p className="text-slate-500 max-w-sm text-sm leading-relaxed mb-6">
            You must be logged in as an administrator to view this console. If you believe this is an error, please contact support.
          </p>
        </div>
      </DashboardLayout>
    );
  }

  const handleToggleRole = async (targetUser: UserData) => {
    const newRole = targetUser.role === 'admin' ? 'user' : 'admin';
    setActionLoadingId(targetUser._id);
    try {
      const res = await api.put(`/admin/users/${targetUser._id}/role`, { role: newRole });
      if (res.data?.success) {
        success(`Successfully updated ${targetUser.name}'s role to ${newRole}`);
        setUsers(prev => prev.map(u => u._id === targetUser._id ? { ...u, role: newRole } : u));
        fetchAdminData();
      } else {
        error(res.data?.message || 'Failed to update user role');
      }
    } catch (err: any) {
      error(err.message || 'Failed to update user role');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleDeleteUser = async () => {
    if (!pendingDelete) return;

    const { _id: targetUserId, name: userName } = pendingDelete;
    if (sameUserId(targetUserId, user.id)) {
      error('You cannot delete your own admin account');
      setPendingDelete(null);
      return;
    }

    setActionLoadingId(targetUserId);
    try {
      const res = await api.delete(`/admin/users/${targetUserId}`);
      if (res.data?.success) {
        success(`Successfully deleted user ${userName} and all associated data`);
        setUsers(prev => prev.filter(u => !sameUserId(u._id, targetUserId)));
        setPendingDelete(null);
        fetchAdminData();
      } else {
        error(res.data?.message || 'Failed to delete user');
      }
    } catch (err: any) {
      error(err.message || 'Failed to delete user');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleFailureStatus = async (id: string, status: 'labeled' | 'ignored' | 'pending') => {
    setFailureActionId(id);
    try {
      const res = await api.patch(`/admin/nlu-failures/${id}`, { status });
      if (res.data?.success) {
        success(status === 'labeled' ? 'Marked as labeled for training' : status === 'ignored' ? 'Ignored from training queue' : 'Restored to pending');
        if (failureStatus === 'all') {
          setFailures(prev => prev.map(f => f._id === id ? { ...f, status } : f));
        } else {
          setFailures(prev => prev.filter(f => f._id !== id));
        }
        fetchFailures();
        const statsRes = await api.get('/admin/stats');
        if (statsRes.data?.success) setStats(statsRes.data.data.stats);
      } else {
        error(res.data?.message || 'Failed to update item');
      }
    } catch (err: any) {
      error(err.message || 'Failed to update item');
    } finally {
      setFailureActionId(null);
    }
  };

  const getSuggestedIntent = (item: NluFailureItem) =>
    item.labeledIntent || item.llmSuggestion?.intent || item.suggestedIntent || '';

  const handleSaveLabel = async (id: string) => {
    const labeledIntent = labelDrafts[id];
    if (!labeledIntent) {
      error('Pick a training intent first');
      return;
    }
    setFailureActionId(id);
    try {
      const res = await api.patch(`/admin/nlu-failures/${id}`, {
        labeledIntent,
        status: 'labeled',
      });
      if (res.data?.success) {
        success('Training intent saved');
        setFailures((prev) =>
          prev.map((f) =>
            f._id === id ? { ...f, labeledIntent, status: 'labeled' as const } : f
          )
        );
        fetchFailures();
      } else {
        error(res.data?.message || 'Failed to save label');
      }
    } catch (err: any) {
      error(err.message || 'Failed to save label');
    } finally {
      setFailureActionId(null);
    }
  };

  const handlePrelabel = async () => {
    setPrelabeling(true);
    try {
      const res = await api.post('/admin/nlu-failures/prelabel', { limit: 25 });
      if (res.data?.success) {
        const { processed, updated } = res.data.data || {};
        success(`LLM pre-labeled ${updated ?? 0} of ${processed ?? 0} pending chats`);
        fetchFailures();
      } else {
        error(res.data?.message || 'Pre-label failed');
      }
    } catch (err: any) {
      error(err.message || 'Pre-label failed — is NLU_LLM_ENABLED=1 and OPENAI_API_KEY set?');
    } finally {
      setPrelabeling(false);
    }
  };

  const handleExportFailures = async () => {
    setExporting(true);
    try {
      const res = await api.get('/admin/nlu-failures/export', {
        params: { status: failureStatus === 'all' ? 'pending' : failureStatus },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nlu-training-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      success('Downloaded training CSV — merge into labeling-template.csv, then run ml:prepare / ml:train');
    } catch (err: any) {
      error(err.message || 'Failed to export CSV');
    } finally {
      setExporting(false);
    }
  };

  const handleTrainFromQueue = async () => {
    try {
      const res = await api.post('/admin/nlu-failures/train', {});
      if (res.data?.success) {
        const status = res.data.data?.status as TrainProgressStatus | undefined;
        if (status) {
          setTrainProgress(status);
          setTraining(true);
        } else {
          setTraining(true);
        }
        setTrainConfirmOpen(false);
        trainToastRef.current = null;
        sawTrainingRunRef.current = true;
        info('Training started — watch the progress bar below');
        await pollTrainStatus();
      } else {
        error(res.data?.message || 'Could not start training');
      }
    } catch (err: any) {
      error(err.message || 'Could not start training');
      setTraining(false);
    }
  };

  const handleCancelTraining = async () => {
    if (!training || cancellingTrain) return;
    setCancellingTrain(true);
    try {
      const res = await api.post('/admin/nlu-failures/train/cancel', {});
      if (res.data?.success && res.data.data?.status) {
        await applyTrainStatus(res.data.data.status);
      } else {
        error(res.data?.message || 'Could not cancel training');
        setCancellingTrain(false);
      }
    } catch (err: any) {
      error(err.message || 'Could not cancel training');
      setCancellingTrain(false);
    }
  };

  const filteredUsers = users.filter(u => 
    u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    u.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const pendingTraining = stats?.pendingNluFailures ?? failureCounts.pending;

  return (
    <DashboardLayout>
      <div className="space-y-8 pb-10">
        
        {/* Header section */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 flex items-center gap-2.5">
              <Shield className="h-7 w-7 text-blue-600" />
              Admin Console
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              System diagnostics, user control, and NLU training queue.
            </p>
          </div>
          <button 
            onClick={() => {
              fetchAdminData();
              fetchFailures();
            }}
            disabled={loading}
            className="self-start sm:self-center px-4 py-2 border border-slate-200 hover:border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 transition-all flex items-center gap-2 shadow-sm"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Data
          </button>
        </div>

        {loading && !stats ? (
          <div className="flex min-h-[40vh] items-center justify-center">
            <div className="text-center space-y-4">
              <Loader2 className="h-10 w-10 animate-spin text-blue-600 mx-auto" />
              <p className="text-slate-500 text-sm">Gathering environment diagnostics...</p>
            </div>
          </div>
        ) : (
          <>
            {/* Stats Dashboard */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
              
              <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-[0_4px_20px_rgba(0,0,0,0.01)] flex items-start gap-4">
                <div className="h-12 w-12 rounded-xl bg-blue-50 border border-blue-100/50 flex items-center justify-center text-blue-600 shrink-0">
                  <Users className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-slate-400 block uppercase tracking-wider">Total Users</span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-slate-900">{stats?.totalUsers || 0}</span>
                    {stats && stats.totalUsers > 0 && (
                      <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-100 rounded-full px-2 py-0.5">
                        {((stats.onboardingCompletedCount / stats.totalUsers) * 100).toFixed(0)}% onboarded
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-[0_4px_20px_rgba(0,0,0,0.01)] flex items-start gap-4">
                <div className="h-12 w-12 rounded-xl bg-amber-50 border border-amber-100/50 flex items-center justify-center text-amber-600 shrink-0">
                  <CheckSquare className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-slate-400 block uppercase tracking-wider">Tasks Created</span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-slate-900">{stats?.totalTasks || 0}</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-[0_4px_20px_rgba(0,0,0,0.01)] flex items-start gap-4">
                <div className="h-12 w-12 rounded-xl bg-emerald-50 border border-emerald-100/50 flex items-center justify-center text-emerald-600 shrink-0">
                  <Calendar className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-slate-400 block uppercase tracking-wider">Scheduled Blocks</span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-slate-900">{stats?.totalBlocks || 0}</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-[0_4px_20px_rgba(0,0,0,0.01)] flex items-start gap-4">
                <div className="h-12 w-12 rounded-xl bg-violet-50 border border-violet-100/50 flex items-center justify-center text-violet-600 shrink-0">
                  <BrainCircuit className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-slate-400 block uppercase tracking-wider">Training Queue</span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-slate-900">{pendingTraining}</span>
                    <span className="text-[10px] font-bold text-violet-600 bg-violet-50 border border-violet-100 rounded-full px-2 py-0.5">
                      pending
                    </span>
                  </div>
                </div>
              </div>

            </div>

            {/* NLU Training Queue */}
            <div className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_4px_20px_rgba(0,0,0,0.01)] overflow-hidden">
              {(training || (trainProgress && trainProgress.stage !== 'idle')) && (
                <div className={`px-5 py-4 border-b ${
                  trainProgress?.stage === 'error' || trainProgress?.stage === 'cancelled'
                    ? 'bg-rose-50/80 border-rose-100'
                    : trainProgress?.stage === 'done'
                      ? 'bg-emerald-50/80 border-emerald-100'
                      : 'bg-violet-50/70 border-violet-100'
                }`}>
                  <div className="flex items-start justify-between gap-3 mb-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        {training ? <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-600" /> : null}
                        {trainProgress?.stageLabel || 'Training…'}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed break-words">
                        {trainProgress?.detail || 'Working…'}
                      </p>
                      {trainProgress?.iteration != null && trainProgress?.totalIterations != null && (
                        <p className="text-[10px] font-mono text-violet-700 mt-1">
                          Iteration {trainProgress.iteration}/{trainProgress.totalIterations}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {training && (
                        <button
                          type="button"
                          onClick={handleCancelTraining}
                          disabled={cancellingTrain}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold border border-rose-200 text-rose-700 bg-white hover:bg-rose-50 disabled:opacity-50 transition-all"
                          title="Stop training and keep chats in the queue"
                        >
                          {cancellingTrain ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Square className="h-3 w-3 fill-current" />
                          )}
                          {cancellingTrain ? 'Cancelling…' : 'Cancel'}
                        </button>
                      )}
                      <span className={`text-sm font-extrabold tabular-nums ${
                        trainProgress?.stage === 'error' || trainProgress?.stage === 'cancelled'
                          ? 'text-rose-700'
                          : trainProgress?.stage === 'done'
                            ? 'text-emerald-700'
                            : 'text-violet-700'
                      }`}>
                        {Math.round(trainProgress?.percent ?? 0)}%
                      </span>
                    </div>
                  </div>
                  <div className="h-2.5 rounded-full bg-white/80 border border-slate-200/80 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ease-out ${
                        trainProgress?.stage === 'error' || trainProgress?.stage === 'cancelled'
                          ? 'bg-rose-500'
                          : trainProgress?.stage === 'done'
                            ? 'bg-emerald-500'
                            : 'bg-gradient-to-r from-violet-500 to-indigo-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, trainProgress?.percent ?? 0))}%` }}
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {['merging', 'preparing', 'training', 'saving', 'clearing', 'done'].map((stage) => {
                      const order = ['starting', 'merging', 'preparing', 'training', 'saving', 'clearing', 'done'];
                      const current = trainProgress?.stage || 'starting';
                      const currentIdx = order.indexOf(current);
                      const stageIdx = order.indexOf(stage);
                      const active = current === stage;
                      const completed = currentIdx > stageIdx || current === 'done';
                      return (
                        <span
                          key={stage}
                          className={`px-2 py-0.5 rounded-full text-[9px] font-semibold border capitalize ${
                            active
                              ? 'bg-violet-600 text-white border-violet-600'
                              : completed
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
                                : 'bg-white text-slate-400 border-slate-200'
                          }`}
                        >
                          {stage}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="p-5 border-b border-slate-100 bg-slate-50/50 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                    <MessageSquareWarning className="h-4 w-4 text-violet-600" />
                    Unrecognized Chat Queue
                  </h3>
                  <p className="text-xs text-slate-450 mt-0.5">
                    Label intents before training. Unknown-only rows are skipped. Auto-train runs when enough safe items are queued (see NLU_AUTO_TRAIN_* in .env).
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                  <div className="relative w-full sm:w-56">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={failureSearch}
                      onChange={(e) => setFailureSearch(e.target.value)}
                      placeholder="Search chat text..."
                      className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:outline-none focus:border-violet-500/50"
                    />
                  </div>
                  <select
                    value={failureStatus}
                    onChange={(e) => setFailureStatus(e.target.value as typeof failureStatus)}
                    className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:outline-none"
                  >
                    <option value="pending">Pending</option>
                    <option value="labeled">Labeled</option>
                    <option value="ignored">Ignored</option>
                    <option value="all">All statuses</option>
                  </select>
                  <select
                    value={failureIntent}
                    onChange={(e) => setFailureIntent(e.target.value as typeof failureIntent)}
                    className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:outline-none"
                  >
                    <option value="all">All intents</option>
                    <option value="unknown">Unknown</option>
                    <option value="clarify">Needs clarify</option>
                  </select>
                  <button
                    type="button"
                    onClick={handlePrelabel}
                    disabled={prelabeling || training || failures.length === 0}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-indigo-200 text-indigo-700 bg-white hover:bg-indigo-50 disabled:opacity-40 transition-all"
                    title="Use LLM to suggest intents for pending chats (requires OPENAI_API_KEY)"
                  >
                    {prelabeling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BrainCircuit className="h-3.5 w-3.5" />}
                    {prelabeling ? 'Pre-labeling…' : 'LLM Pre-label'}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportFailures}
                    disabled={exporting || training || failures.length === 0}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-violet-200 text-violet-700 bg-white hover:bg-violet-50 disabled:opacity-40 transition-all"
                    title="Download labeling-template format CSV with suggested training intents"
                  >
                    {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    Download CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrainConfirmOpen(true)}
                    disabled={training || pendingTraining === 0}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-40 transition-all"
                    title="Convert queue → train model → clear queue"
                  >
                    {training ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {training ? 'Training…' : 'Train'}
                  </button>
                </div>
              </div>

              <div className="px-5 py-2.5 border-b border-slate-100 flex flex-wrap gap-3 text-[11px] text-slate-500">
                <span><strong className="text-slate-800">{failureCounts.pending}</strong> pending</span>
                <span className="text-slate-300">·</span>
                <span><strong className="text-slate-800">{failureCounts.pendingUnknown}</strong> unknown</span>
                <span className="text-slate-300">·</span>
                <span><strong className="text-slate-800">{failureCounts.pendingClarify}</strong> clarify</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 text-[10px] font-bold text-slate-400 tracking-wider uppercase bg-slate-50/20">
                      <th className="px-6 py-4">Chat text</th>
                      <th className="px-6 py-4">Logged as</th>
                      <th className="px-6 py-4">Train as</th>
                      <th className="px-6 py-4">Confidence</th>
                      <th className="px-6 py-4">Missing slots</th>
                      <th className="px-6 py-4">User</th>
                      <th className="px-6 py-4">When</th>
                      <th className="px-6 py-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {failuresLoading && failures.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center py-10">
                          <Loader2 className="h-6 w-6 animate-spin text-violet-600 mx-auto" />
                        </td>
                      </tr>
                    ) : failures.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center py-10 text-xs text-slate-450">
                          No unrecognized chats in this filter. New unknowns appear here automatically when users chat.
                        </td>
                      </tr>
                    ) : (
                      (showAllFailures ? failures : failures.slice(0, 4)).map((item) => {
                        const busy = failureActionId === item._id;
                        return (
                          <tr key={item._id} className="hover:bg-slate-50/40 transition-colors text-xs text-slate-700">
                            <td className="px-6 py-4 max-w-xs">
                              <p className="font-medium text-slate-800 leading-relaxed break-words">{item.text}</p>
                              {item.slots?.title && (
                                <p className="text-[10px] text-slate-400 mt-1">Hint title: {item.slots.title}</p>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                item.intent === 'unknown'
                                  ? 'bg-rose-50 text-rose-700 border-rose-100'
                                  : 'bg-amber-50 text-amber-700 border-amber-100'
                              }`}>
                                {item.intent}
                              </span>
                              {item.status !== 'pending' && (
                                <span className="ml-1.5 text-[10px] text-slate-400 font-medium">{item.status}</span>
                              )}
                            </td>
                            <td className="px-6 py-4 min-w-[140px]">
                              <select
                                value={labelDrafts[item._id] ?? getSuggestedIntent(item) ?? ''}
                                onChange={(e) =>
                                  setLabelDrafts((prev) => ({ ...prev, [item._id]: e.target.value }))
                                }
                                className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-[11px] bg-white focus:outline-none focus:border-violet-400"
                              >
                                <option value="">— pick intent —</option>
                                {trainingIntents.map((intent) => (
                                  <option key={intent} value={intent}>
                                    {intent}
                                  </option>
                                ))}
                              </select>
                              {item.llmSuggestion?.intent && !item.labeledIntent && (
                                <p className="text-[10px] text-indigo-500 mt-1">
                                  LLM: {item.llmSuggestion.intent}
                                  {item.llmSuggestion.confidence != null
                                    ? ` (${Math.round(item.llmSuggestion.confidence * 100)}%)`
                                    : ''}
                                </p>
                              )}
                              {item.suggestedIntent && !item.labeledIntent && !item.llmSuggestion?.intent && (
                                <p className="text-[10px] text-slate-400 mt-1">Heuristic: {item.suggestedIntent}</p>
                              )}
                              {item.labeledIntent && (
                                <p className="text-[10px] text-emerald-600 mt-1 font-medium">Saved: {item.labeledIntent}</p>
                              )}
                            </td>
                            <td className="px-6 py-4 font-mono text-[11px] text-slate-500">
                              {item.confidence != null ? `${(item.confidence * 100).toFixed(0)}%` : '—'}
                            </td>
                            <td className="px-6 py-4">
                              {item.missingSlots?.length ? (
                                <div className="flex flex-wrap gap-1">
                                  {item.missingSlots.map((slot) => (
                                    <span key={slot} className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-600 font-medium">
                                      {slot}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-6 py-4 text-[11px] text-slate-500">
                              {item.userId && typeof item.userId === 'object'
                                ? item.userId.name || item.userId.email
                                : '—'}
                            </td>
                            <td className="px-6 py-4 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                              {item.createdAt
                                ? new Date(item.createdAt).toLocaleString(undefined, {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : '—'}
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleSaveLabel(item._id)}
                                  title="Save training intent"
                                  className="px-2 py-1 border border-violet-100 text-violet-700 hover:bg-violet-50 rounded-lg text-[10px] font-semibold disabled:opacity-40 transition-all"
                                >
                                  Save
                                </button>
                                {item.status !== 'labeled' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleFailureStatus(item._id, 'labeled')}
                                    title="Mark as labeled for training"
                                    className="p-1.5 border border-emerald-100 text-emerald-600 hover:bg-emerald-50 rounded-lg disabled:opacity-40 transition-all"
                                  >
                                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                  </button>
                                )}
                                {item.status !== 'ignored' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleFailureStatus(item._id, 'ignored')}
                                    title="Ignore (do not use for training)"
                                    className="p-1.5 border border-slate-200 text-slate-500 hover:bg-slate-50 rounded-lg disabled:opacity-40 transition-all"
                                  >
                                    <Ban className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {item.status !== 'pending' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleFailureStatus(item._id, 'pending')}
                                    title="Restore to pending"
                                    className="px-2 py-1 border border-violet-100 text-violet-600 hover:bg-violet-50 rounded-lg text-[10px] font-semibold disabled:opacity-40 transition-all"
                                  >
                                    Restore
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {failures.length > 4 && (
                <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/40 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAllFailures((v) => !v)}
                    className="text-xs font-semibold text-violet-700 hover:text-violet-900 px-3 py-1.5 rounded-lg hover:bg-violet-50 transition-colors"
                  >
                    {showAllFailures
                      ? 'Show less'
                      : `Show more (${failures.length - 4} more)`}
                  </button>
                </div>
              )}
            </div>

            {/* Users list section */}
            <div className="bg-white border border-slate-200/85 rounded-2xl shadow-[0_4px_20px_rgba(0,0,0,0.01)] overflow-hidden">
              
              <div className="p-5 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">User Directory</h3>
                  <p className="text-xs text-slate-450 mt-0.5">Manage user profiles, permissions, and database records.</p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by name or email..."
                    className="w-full pl-9.5 pr-4 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:outline-none focus:border-blue-500/50 focus:shadow-[0_0_12px_rgba(37,99,235,0.06)] transition-all"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 text-[10px] font-bold text-slate-400 tracking-wider uppercase bg-slate-50/20">
                      <th className="px-6 py-4">User Details</th>
                      <th className="px-6 py-4">Joined Date</th>
                      <th className="px-6 py-4">Onboarding</th>
                      <th className="px-6 py-4">Role</th>
                      <th className="px-6 py-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="text-center py-10 text-xs text-slate-450">
                          {users.length === 0 ? 'No registered users found.' : 'No users match your search query.'}
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((item) => {
                        const isSelf = sameUserId(item._id, user.id);
                        const isActionLoading = sameUserId(actionLoadingId, item._id);
                        
                        return (
                          <tr key={item._id} className="hover:bg-slate-50/40 transition-colors text-xs text-slate-700">
                            <td className="px-6 py-4">
                              <div>
                                <p className="font-bold text-slate-800 text-sm flex items-center gap-1.5">
                                  {item.name}
                                  {isSelf && (
                                    <span className="text-[9px] bg-blue-50 text-blue-600 border border-blue-100 px-1.5 py-0.5 rounded font-semibold">
                                      You
                                    </span>
                                  )}
                                </p>
                                <p className="text-slate-450 text-[11px] mt-0.5">{item.email}</p>
                              </div>
                            </td>
                            
                            <td className="px-6 py-4 text-slate-500 font-mono text-[11px]">
                              {item.createdAt ? new Date(item.createdAt).toLocaleDateString(undefined, {
                                year: 'numeric',
                                month: 'short',
                                day: 'numeric'
                              }) : '—'}
                            </td>
                            
                            <td className="px-6 py-4">
                              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                                item.onboardingCompleted 
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
                                  : 'bg-amber-50 text-amber-700 border-amber-100'
                              }`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${item.onboardingCompleted ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                                {item.onboardingCompleted ? 'Completed' : 'Pending'}
                              </span>
                            </td>
                            
                            <td className="px-6 py-4">
                              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                                item.role === 'admin' 
                                  ? 'bg-blue-50 text-blue-700 border-blue-100'
                                  : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}>
                                <Shield className="h-3 w-3 shrink-0" />
                                {item.role === 'admin' ? 'Admin' : 'User'}
                              </span>
                            </td>
                            
                            <td className="px-6 py-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleToggleRole(item)}
                                  disabled={isSelf || isActionLoading}
                                  title={isSelf ? 'You cannot change your own role' : item.role === 'admin' ? 'Demote to regular user' : 'Promote to administrator'}
                                  className={`p-1.5 rounded-lg border transition-all ${
                                    item.role === 'admin'
                                      ? 'border-amber-200 text-amber-600 hover:bg-amber-50/50'
                                      : 'border-blue-100 text-blue-600 hover:bg-blue-50/50'
                                  } disabled:opacity-30 disabled:pointer-events-none`}
                                >
                                  {item.role === 'admin' ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setPendingDelete(item)}
                                  disabled={isSelf || isActionLoading}
                                  title={isSelf ? 'You cannot delete your own account' : 'Delete user account'}
                                  className="p-1.5 border border-rose-100 text-rose-500 hover:text-rose-700 hover:bg-rose-50/50 rounded-lg disabled:opacity-30 disabled:pointer-events-none transition-all"
                                >
                                  {isActionLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin text-rose-500" />
                                  ) : (
                                    <Trash2 className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

            </div>
          </>
        )}

      </div>

      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete this account?"
        description={
          pendingDelete
            ? `Permanently delete ${pendingDelete.name} (${pendingDelete.email}) and all of their data.`
            : ''
        }
        consequences={[
          'Tasks, schedule blocks, chats, and preferences will be removed',
          'This action cannot be undone',
        ]}
        confirmLabel="Delete account"
        loading={!!actionLoadingId && sameUserId(actionLoadingId, pendingDelete?._id)}
        onCancel={() => {
          if (!actionLoadingId) setPendingDelete(null);
        }}
        onConfirm={handleDeleteUser}
      />

      <ConfirmDialog
        open={trainConfirmOpen}
        title="Train the AI now?"
        description={`Train on labeled/suggested intents (${pendingTraining} in queue). Unknown-only rows are skipped and stay in the queue for review.`}
        consequences={[
          'Examples are merged into labeling / conversation templates',
          'You will see live stage + percentage progress on this page',
          'The unrecognized chat queue will be cleared afterward',
        ]}
        confirmLabel="Train now"
        loading={false}
        tone="default"
        onCancel={() => setTrainConfirmOpen(false)}
        onConfirm={handleTrainFromQueue}
      />
    </DashboardLayout>
  );
}
