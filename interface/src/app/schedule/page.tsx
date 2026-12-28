'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import DashboardLayout from '@/components/shared/DashboardLayout';
import api from '@/lib/api';
import { formatBlockTime } from '@/lib/schedule';
import { ScheduleBlock, Task } from '@/types';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import { PageSkeleton } from '@/components/shared/Skeleton';
import { useToast } from '@/components/shared/ToastProvider';
import { 
  Calendar as CalendarIcon, 
  Clock, 
  CheckCircle, 
  Trash2, 
  RefreshCw,
  Loader2,
  AlertCircle,
  Plus,
  MessageSquare
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function SchedulePage() {
  const { success, error: toastError, info } = useToast();
  const [blocks, setBlocks] = useState<ScheduleBlock[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [viewMode, setViewMode] = useState<'today' | 'week'>('week');
  const [selectedTaskToRegen, setSelectedTaskToRegen] = useState<string>('');
  
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteBlockId, setDeleteBlockId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    fetchData();
  }, [viewMode]);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError(null);
      
      const endpoint = viewMode === 'today' ? '/schedule/today' : '/schedule/week';
      const [scheduleRes, tasksRes] = await Promise.all([
        api.get(endpoint),
        api.get('/tasks')
      ]);

      setBlocks(scheduleRes.data?.data?.blocks || []);
      
      const allTasks = tasksRes.data?.data?.tasks || [];
      // Keep only pending or in_progress tasks for regeneration dropdown
      setTasks(allTasks.filter((t: Task) => t.status !== 'completed'));
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to load schedule.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteBlock = async (id: string) => {
    try {
      await api.patch(`/schedule/block/${id}/complete`);
      setBlocks(prev => 
        prev.map(b => b._id === id ? { ...b, status: 'completed' } : b)
      );
      success('Block completed');
    } catch (err: any) {
      toastError('Could not complete block', err.message);
    }
  };

  const handleDeleteBlock = async () => {
    if (!deleteBlockId) return;
    setDeleting(true);
    try {
      await api.delete(`/schedule/block/${deleteBlockId}`);
      setBlocks(prev => prev.filter(b => b._id !== deleteBlockId));
      success('Block removed');
      setDeleteBlockId(null);
    } catch (err: any) {
      toastError('Could not delete block', err.message);
    } finally {
      setDeleting(false);
    }
  };

  const handleRegenerate = async () => {
    if (!selectedTaskToRegen) {
      info('Select a task first', 'Choose which task should get a fresh schedule.');
      return;
    }
    try {
      setRegenerating(true);
      setError(null);
      await api.post(`/schedule/regenerate/${selectedTaskToRegen}`);
      
      const endpoint = viewMode === 'today' ? '/schedule/today' : '/schedule/week';
      const res = await api.get(endpoint);
      setBlocks(res.data?.data?.blocks || []);
      
      success('Schedule regenerated');
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to regenerate schedule.');
      toastError('Regenerate failed', err.message);
    } finally {
      setRegenerating(false);
    }
  };

  // Group blocks by date for Week View
  const getGroupedBlocks = () => {
    const groups: Record<string, ScheduleBlock[]> = {};
    blocks.forEach(block => {
      if (!groups[block.date]) {
        groups[block.date] = [];
      }
      groups[block.date].push(block);
    });
    return groups;
  };

  const grouped = getGroupedBlocks();
  const sortedDates = Object.keys(grouped).sort();

  return (
    <DashboardLayout>
      <div className="space-y-8">
        
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-sans text-3xl font-extrabold tracking-tight text-slate-900">Personal Schedule</h2>
            <p className="text-sm text-slate-500 mt-1">Review your allocated study, focus, and health slots.</p>
          </div>

          {/* Toggle buttons */}
          <div className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-full self-start">
            <button
              onClick={() => setViewMode('today')}
              className={`px-5 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'today' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Today
            </button>
            <button
              onClick={() => setViewMode('week')}
              className={`px-5 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'week' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              This Week
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border border-red-100 rounded-2xl flex items-center gap-3 text-sm text-red-700">
            <AlertCircle className="h-5 w-5" />
            <span>{error}</span>
          </div>
        )}

        {/* Regenerator Dashboard Card */}
        {tasks.length > 0 && (
          <div className="bg-slate-50 border border-slate-200 rounded-3xl p-5 flex flex-col sm:flex-row items-center gap-4">
            <div className="flex-1 space-y-1 w-full text-center sm:text-left">
              <h4 className="font-sans font-bold text-md text-slate-900">Scheduler Sync</h4>
              <p className="text-xs text-slate-500">Need to reschedule a specific task due to changing deadlines?</p>
            </div>
            
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <select
                value={selectedTaskToRegen}
                onChange={(e) => setSelectedTaskToRegen(e.target.value)}
                className="block w-full sm:w-60 rounded-xl border border-slate-200 px-4 py-2.5 text-xs focus:border-blue-500 focus:outline-none bg-white"
              >
                <option value="">Select a task...</option>
                {tasks.map(t => (
                  <option key={t._id} value={t._id}>{t.title}</option>
                ))}
              </select>
              <button
                onClick={handleRegenerate}
                disabled={regenerating || !selectedTaskToRegen}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 shadow-sm shrink-0 cursor-pointer"
              >
                {regenerating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                <span>Sync</span>
              </button>
            </div>
          </div>
        )}

        {/* Calendar Grid View */}
        {loading ? (
          <PageSkeleton />
        ) : blocks.length === 0 ? (
          <div className="text-center py-16 bg-white border border-dashed border-slate-200 rounded-3xl px-6">
            <CalendarIcon className="h-12 w-12 text-slate-300 mx-auto mb-4" />
            <h4 className="font-sans font-bold text-lg text-slate-900">
              {viewMode === 'today' ? 'Nothing on today\'s calendar' : 'No blocks this week'}
            </h4>
            <p className="text-sm text-slate-500 mt-2 max-w-md mx-auto">
              Create a task with a duration and deadline, or ask Chat to schedule something for you.
            </p>
            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                href="/tasks?new=1"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
              >
                <Plus className="h-4 w-4" /> Add a task
              </Link>
              <Link
                href="/chat"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
              >
                <MessageSquare className="h-4 w-4" /> Ask Chat
              </Link>
            </div>
          </div>
        ) : viewMode === 'today' ? (
          /* Today Timeline View */
          <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-4">
              <CalendarIcon className="h-5 w-5 text-blue-600" />
              <h3 className="font-sans font-bold text-lg text-slate-900">Today’s Schedule</h3>
            </div>
            
            <div className="space-y-3">
              {blocks.map((block) => (
                <div 
                  key={block._id}
                  className={`flex items-center justify-between p-4 rounded-2xl border transition-all ${
                    block.status === 'completed' 
                      ? 'bg-emerald-50/40 border-emerald-100 opacity-85' 
                      : 'bg-slate-50 border-slate-200 hover:border-blue-500/20'
                  }`}
                >
                  <div className="flex items-center gap-4">
                    <Clock className="h-4 w-4 text-blue-600" />
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">{block.title}</h4>
                      <p className="text-xs text-slate-500 mt-0.5">{formatBlockTime(block) || 'All day'}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {block.status !== 'completed' && (
                      <button
                        onClick={() => handleCompleteBlock(block._id)}
                        className="p-1.5 rounded-full hover:bg-emerald-50 text-slate-450 hover:text-emerald-600 transition-colors cursor-pointer"
                        title="Mark Completed"
                      >
                        <CheckCircle className="h-5 w-5" />
                      </button>
                    )}
                    <button
                      onClick={() => setDeleteBlockId(block._id)}
                      className="p-1.5 rounded-full hover:bg-red-50 text-slate-450 hover:text-red-650 transition-colors cursor-pointer"
                      title="Delete Block"
                    >
                      <Trash2 className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Week View Grouped by Dates */
          <div className="space-y-8">
            {sortedDates.map((dateString) => {
              const dayBlocks = grouped[dateString];
              // Parse day of week name
              const parsedDate = new Date(dateString + 'T00:00:00');
              const dayName = DAYS_OF_WEEK[parsedDate.getDay()];
              
              return (
                <div key={dateString} className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-2">
                    <div className="flex items-baseline gap-2">
                      <h3 className="font-sans font-bold text-lg text-slate-900">{dayName}</h3>
                      <span className="text-xs text-slate-500 font-medium">{dateString}</span>
                    </div>
                    <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full">
                      {dayBlocks.length} items
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {dayBlocks.map((block) => (
                      <div 
                        key={block._id}
                        className={`p-4 rounded-2xl border flex flex-col justify-between h-[120px] transition-all hover:shadow-sm ${
                          block.status === 'completed' 
                            ? 'bg-emerald-50/40 border-emerald-100 opacity-80' 
                            : 'bg-slate-50 border-slate-200 hover:border-blue-500/20'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-xs font-bold text-slate-900 line-clamp-2">{block.title}</h4>
                            <div className="flex gap-1 shrink-0">
                              {block.status !== 'completed' && (
                                <button
                                  onClick={() => handleCompleteBlock(block._id)}
                                  className="p-1 rounded-full hover:bg-emerald-50 text-slate-450 hover:text-emerald-600 cursor-pointer"
                                >
                                  <CheckCircle className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                  onClick={() => setDeleteBlockId(block._id)}
                                  className="p-1 rounded-full hover:bg-red-50 text-slate-450 hover:text-red-650 cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                          <p className="text-[10px] text-slate-500 mt-1.5 flex items-center gap-1">
                            <Clock className="h-3 w-3" /> {formatBlockTime(block) || 'All day'}
                          </p>
                        </div>

                        <div className="flex justify-between items-center mt-3">
                          <span className={`text-[9px] px-2.5 py-0.5 rounded-full font-semibold border ${
                            block.status === 'completed' 
                              ? 'bg-emerald-50 text-emerald-600 border-emerald-100' 
                              : 'bg-blue-50 text-blue-700 border-blue-100'
                          }`}>
                            {block.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <ConfirmDialog
          open={Boolean(deleteBlockId)}
          title="Remove this schedule block?"
          description="The time block will be deleted from your calendar. The task itself will stay in your task list."
          confirmLabel="Remove block"
          loading={deleting}
          onCancel={() => !deleting && setDeleteBlockId(null)}
          onConfirm={handleDeleteBlock}
        />
      </div>
    </DashboardLayout>
  );
}
