'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import DashboardLayout from '@/components/shared/DashboardLayout';
import DayCalendar from '@/components/shared/DayCalendar';
import api from '@/lib/api';
import { formatDisplayDate, getTodayString, isValidDateString } from '@/lib/date';
import { Task } from '@/types';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import { PageSkeleton } from '@/components/shared/Skeleton';
import { useToast } from '@/components/shared/ToastProvider';
import {
  Plus,
  Trash2,
  Edit3,
  CheckCircle,
  Clock,
  AlertCircle,
  Loader2,
  Calendar,
  X,
  MessageSquare,
  PenLine,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

type Priority = 'low' | 'medium' | 'high';
type Status = 'pending' | 'in_progress' | 'completed';

type TaskFormState = {
  title: string;
  description: string;
  deadlineDate: string;
  deadlineTime: string;
  durationHours: number;
  durationMinutes: number;
  priority: Priority;
  status: Status;
  autoSchedule: boolean;
};

const EMPTY_FORM: TaskFormState = {
  title: '',
  description: '',
  deadlineDate: '',
  deadlineTime: '',
  durationHours: 1,
  durationMinutes: 0,
  priority: 'medium',
  status: 'pending',
  autoSchedule: true,
};

function minutesToParts(total: number | null | undefined) {
  const value = Math.max(0, Number(total) || 0);
  return {
    durationHours: Math.floor(value / 60),
    durationMinutes: value % 60,
  };
}

function partsToMinutes(hours: number, minutes: number) {
  const total = Math.max(0, (Number(hours) || 0) * 60 + (Number(minutes) || 0));
  return total > 0 ? total : null;
}

function formatDuration(minutes: number | null | undefined) {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function TasksPageLoading() {
  return (
    <DashboardLayout>
      <div className="flex h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </div>
    </DashboardLayout>
  );
}

export default function TasksPage() {
  return (
    <Suspense fallback={<TasksPageLoading />}>
      <TasksPageContent />
    </Suspense>
  );
}

function TasksPageContent() {
  const searchParams = useSearchParams();
  const { success, error: toastError } = useToast();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [formData, setFormData] = useState<TaskFormState>(EMPTY_FORM);
  const [selectedDate, setSelectedDate] = useState(getTodayString);

  const totalEstimatedMinutes = useMemo(
    () => partsToMinutes(formData.durationHours, formData.durationMinutes),
    [formData.durationHours, formData.durationMinutes]
  );

  useEffect(() => {
    fetchTasks();
  }, []);

  useEffect(() => {
    const dateParam = searchParams.get('date');
    if (dateParam && isValidDateString(dateParam)) {
      setSelectedDate(dateParam);
    }

    if (searchParams.get('new') === '1') {
      handleOpenCreate(dateParam && isValidDateString(dateParam) ? dateParam : undefined);
      return;
    }
    const editId = searchParams.get('edit');
    if (editId && tasks.length > 0) {
      const task = tasks.find((t) => t._id === editId);
      if (task) handleOpenEdit(task);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, tasks]);

  const markedDates = useMemo(() => {
    const dates = new Set<string>();
    tasks.forEach((task) => {
      if (task.deadlineDate) dates.add(task.deadlineDate);
    });
    return dates;
  }, [tasks]);

  const tasksForSelectedDay = useMemo(
    () => tasks.filter((task) => task.deadlineDate === selectedDate),
    [tasks, selectedDate]
  );

  const fetchTasks = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get('/tasks');
      setTasks(res.data?.data?.tasks || []);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to fetch tasks.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenCreate = (date?: string) => {
    setEditingTask(null);
    setFormData({
      ...EMPTY_FORM,
      deadlineDate: date || selectedDate,
    });
    setFormError(null);
    setSuccessMessage(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (task: Task) => {
    const parts = minutesToParts(task.estimatedMinutes);
    setEditingTask(task);
    setFormData({
      title: task.title,
      description: task.description || '',
      deadlineDate: task.deadlineDate || '',
      deadlineTime: task.deadlineTime || '',
      durationHours: parts.durationHours,
      durationMinutes: parts.durationMinutes,
      priority: task.priority,
      status: task.status,
      autoSchedule: false,
    });
    setFormError(null);
    setSuccessMessage(null);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setIsModalOpen(false);
    setFormError(null);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await api.delete(`/tasks/${deleteId}`);
      setTasks((prev) => prev.filter((t) => t._id !== deleteId));
      success('Task deleted');
      setDeleteId(null);
    } catch (err: any) {
      toastError('Could not delete task', err.message);
    } finally {
      setDeleting(false);
    }
  };

  const handleComplete = async (id: string) => {
    try {
      await api.patch(`/tasks/${id}/complete`);
      setTasks((prev) =>
        prev.map((t) => (t._id === id ? { ...t, status: 'completed' as const } : t))
      );
      success('Task marked complete');
    } catch (err: any) {
      toastError('Could not complete task', err.message);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const title = formData.title.trim();
    if (!title) {
      setFormError('Please enter a task title.');
      return;
    }

    if (formData.autoSchedule && !editingTask) {
      if (!formData.deadlineDate) {
        setFormError('Add a deadline date to auto-schedule, or turn auto-schedule off.');
        return;
      }
      if (!totalEstimatedMinutes) {
        setFormError('Add a duration to auto-schedule, or turn auto-schedule off.');
        return;
      }
    }

    const payload = {
      title,
      description: formData.description.trim(),
      deadlineDate: formData.deadlineDate || null,
      deadlineTime: formData.deadlineTime || null,
      estimatedMinutes: totalEstimatedMinutes,
      priority: formData.priority,
      ...(editingTask ? { status: formData.status } : {}),
      ...(!editingTask ? { autoSchedule: formData.autoSchedule } : {}),
    };

    try {
      setSaving(true);

      if (editingTask) {
        const res = await api.put(`/tasks/${editingTask._id}`, payload);
        if (res.data?.success && res.data?.data?.task) {
          setTasks((prev) =>
            prev.map((t) => (t._id === editingTask._id ? res.data.data.task : t))
          );
          setSuccessMessage('Task updated.');
          success('Task updated');
        }
      } else {
        const res = await api.post('/tasks', payload);
        if (res.data?.success && res.data?.data?.task) {
          setTasks((prev) => [res.data.data.task, ...prev]);
          const blocks = res.data?.data?.scheduleBlocks || [];
          const warning = res.data?.data?.warning;
          if (formData.autoSchedule && blocks.length > 0) {
            setSuccessMessage(
              `Task created and ${blocks.length} schedule block(s) added.`
            );
            success('Task created', `${blocks.length} schedule block(s) added.`);
          } else if (formData.autoSchedule && warning) {
            setSuccessMessage(`Task created. Schedule note: ${warning}`);
            success('Task created', warning);
          } else {
            setSuccessMessage('Task created. You can edit it anytime.');
            success('Task created');
          }
        }
      }

      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || 'Failed to save task.');
      toastError('Could not save task', err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-sans text-3xl font-extrabold tracking-tight text-slate-900">
              Tasks
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Pick a day on the calendar, then create tasks for that date — or let Chat add them.
            </p>
          </div>
          <button
            onClick={() => handleOpenCreate()}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-all duration-200 cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Add Task for {formatDisplayDate(selectedDate).split(',')[0]}
          </button>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border border-red-100 rounded-2xl flex items-center gap-3 text-sm text-red-700">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center justify-between gap-3 text-sm text-emerald-700">
            <div className="flex items-center gap-3">
              <CheckCircle className="h-5 w-5 shrink-0" />
              <span>{successMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-start">
          <DayCalendar
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            markedDates={markedDates}
            className="lg:sticky lg:top-6"
          />

          <div className="space-y-4 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-sans font-bold text-lg text-slate-900">
                  {formatDisplayDate(selectedDate)}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tasksForSelectedDay.length === 0
                    ? 'No tasks scheduled for this day'
                    : `${tasksForSelectedDay.length} task${tasksForSelectedDay.length === 1 ? '' : 's'} due this day`}
                </p>
              </div>
            </div>

        {loading ? (
          <PageSkeleton />
        ) : tasks.length === 0 ? (
          <div className="text-center py-16 bg-white border border-dashed border-slate-200 rounded-3xl px-6">
            <PenLine className="h-12 w-12 text-slate-300 mx-auto mb-4" />
            <h4 className="font-sans font-bold text-lg text-slate-900">No tasks yet</h4>
            <p className="text-sm text-slate-500 mt-2 max-w-md mx-auto">
              Pick a day on the calendar, then add a task for that date — or describe it in Chat.
            </p>
            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                onClick={() => handleOpenCreate()}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-all cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Create a custom task
              </button>
              <a
                href="/chat"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-all"
              >
                <MessageSquare className="h-4 w-4" /> Ask Chat instead
              </a>
            </div>
          </div>
        ) : tasksForSelectedDay.length === 0 ? (
          <div className="text-center py-16 bg-white border border-dashed border-slate-200 rounded-3xl px-6">
            <Calendar className="h-12 w-12 text-slate-300 mx-auto mb-4" />
            <h4 className="font-sans font-bold text-lg text-slate-900">Nothing on this day</h4>
            <p className="text-sm text-slate-500 mt-2 max-w-md mx-auto">
              No tasks are due on {formatDisplayDate(selectedDate)}. Create one for this day or pick another date.
            </p>
            <button
              onClick={() => handleOpenCreate()}
              className="mt-6 inline-flex items-center gap-2 px-5 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-all cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Add task for this day
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {tasksForSelectedDay.map((task) => (
              <motion.div
                key={task._id}
                layout
                className={`bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between hover:shadow-md transition-all duration-300 ${
                  task.status === 'completed' ? 'opacity-75 bg-slate-50/50' : ''
                }`}
              >
                <div className="space-y-3">
                  <div className="flex justify-between items-start gap-2">
                    <span
                      className={`text-[9px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                        task.priority === 'high'
                          ? 'bg-red-50 text-red-600 border border-red-100'
                          : task.priority === 'medium'
                            ? 'bg-blue-50 text-blue-700 border border-blue-100'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {task.priority} Priority
                    </span>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[9px] px-2 py-0.5 rounded-full font-semibold uppercase tracking-wider bg-slate-50 text-slate-500 border border-slate-100">
                        {task.source === 'chat' ? 'Chat' : 'Manual'}
                      </span>
                      <span
                        className={`text-[9px] px-2.5 py-0.5 rounded-full font-semibold capitalize tracking-wider ${
                          task.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                            : task.status === 'in_progress'
                              ? 'bg-blue-50 text-blue-600 border border-blue-100'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        {task.status.replace('_', ' ')}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h4
                      className={`text-sm font-semibold text-slate-900 ${
                        task.status === 'completed' ? 'line-through text-slate-400' : ''
                      }`}
                    >
                      {task.title}
                    </h4>
                    {task.description && (
                      <p className="text-xs text-slate-500 mt-1 line-clamp-3 leading-relaxed">
                        {task.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-4 mt-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 font-medium">
                    {task.deadlineDate ? (
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5 text-blue-500" />
                        Due: {task.deadlineDate} {task.deadlineTime || ''}
                      </span>
                    ) : (
                      <span>No deadline</span>
                    )}

                    {task.estimatedMinutes ? (
                      <span className="flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        Est: {formatDuration(task.estimatedMinutes)}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      onClick={() => handleOpenEdit(task)}
                      className="p-2 border border-slate-200 hover:border-blue-500 hover:bg-blue-50 text-slate-500 hover:text-blue-600 rounded-xl bg-white transition-all cursor-pointer"
                      title="Edit Task"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setDeleteId(task._id)}
                      className="p-2 border border-slate-200 hover:border-red-500 hover:bg-red-50 text-slate-500 hover:text-red-600 rounded-xl bg-white transition-all cursor-pointer"
                      title="Delete Task"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    {task.status !== 'completed' && (
                      <button
                        onClick={() => handleComplete(task._id)}
                        className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full shadow-sm hover:shadow transition-all flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle className="h-3.5 w-3.5" /> Complete
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
          </div>
        </div>

        <AnimatePresence>
          {isModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={closeModal}
                className="absolute inset-0 bg-slate-950/30 backdrop-blur-[2px]"
              />

              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-white rounded-3xl max-w-lg w-full border border-slate-200 shadow-xl overflow-hidden relative z-10 p-6 space-y-5 max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="font-sans font-bold text-xl text-slate-900">
                      {editingTask ? 'Edit task' : 'Create custom task'}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Set the title, how long it takes, when it&apos;s due, and priority.
                    </p>
                  </div>
                  <button
                    onClick={closeModal}
                    className="p-1 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                  {formError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-100 text-xs text-red-700 flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 uppercase tracking-wider">
                      Title <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={formData.title}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, title: e.target.value }))
                      }
                      className="mt-1 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white"
                      placeholder='e.g. Finish COMP 348 report'
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 uppercase tracking-wider">
                      Description
                    </label>
                    <textarea
                      value={formData.description}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, description: e.target.value }))
                      }
                      rows={2}
                      className="mt-1 block w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white resize-y"
                      placeholder="Optional notes or details..."
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-800 uppercase tracking-wider">
                        Deadline date
                      </label>
                      <input
                        type="date"
                        value={formData.deadlineDate}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, deadlineDate: e.target.value }))
                        }
                        className="mt-1 block w-full rounded-xl border border-slate-200 px-4 py-2 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-800 uppercase tracking-wider">
                        Deadline time
                      </label>
                      <input
                        type="time"
                        value={formData.deadlineTime}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, deadlineTime: e.target.value }))
                        }
                        className="mt-1 block w-full rounded-xl border border-slate-200 px-4 py-2 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 uppercase tracking-wider">
                      Estimated duration
                    </label>
                    <div className="mt-1 grid grid-cols-2 gap-3">
                      <div className="relative">
                        <input
                          type="number"
                          min={0}
                          value={formData.durationHours}
                          onChange={(e) =>
                            setFormData((prev) => ({
                              ...prev,
                              durationHours: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="block w-full rounded-xl border border-slate-200 px-4 py-2 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white pr-12"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold uppercase text-slate-400">
                          hours
                        </span>
                      </div>
                      <div className="relative">
                        <input
                          type="number"
                          min={0}
                          max={59}
                          value={formData.durationMinutes}
                          onChange={(e) =>
                            setFormData((prev) => ({
                              ...prev,
                              durationMinutes: Math.min(
                                59,
                                Math.max(0, Number(e.target.value) || 0)
                              ),
                            }))
                          }
                          className="block w-full rounded-xl border border-slate-200 px-4 py-2 text-sm focus:border-blue-500 focus:outline-none bg-slate-50/50 focus:bg-white pr-14"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold uppercase text-slate-400">
                          mins
                        </span>
                      </div>
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      Total: {formatDuration(totalEstimatedMinutes) || 'not set'}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-800 uppercase tracking-wider">
                        Priority
                      </label>
                      <select
                        value={formData.priority}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            priority: e.target.value as Priority,
                          }))
                        }
                        className="mt-1 block w-full rounded-xl border border-slate-200 px-4 py-2 text-sm focus:border-blue-500 focus:outline-none bg-white"
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </select>
                    </div>

                    {editingTask ? (
                      <div>
                        <label className="block text-xs font-semibold text-slate-800 uppercase tracking-wider">
                          Status
                        </label>
                        <select
                          value={formData.status}
                          onChange={(e) =>
                            setFormData((prev) => ({
                              ...prev,
                              status: e.target.value as Status,
                            }))
                          }
                          className="mt-1 block w-full rounded-xl border border-slate-200 px-4 py-2 text-sm focus:border-blue-500 focus:outline-none bg-white"
                        >
                          <option value="pending">Pending</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                        </select>
                      </div>
                    ) : (
                      <div className="flex items-end">
                        <label className="flex items-start gap-2.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={formData.autoSchedule}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                autoSchedule: e.target.checked,
                              }))
                            }
                            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          <span>
                            <span className="block text-xs font-semibold text-slate-800">
                              Auto-schedule
                            </span>
                            <span className="block text-[11px] text-slate-500 leading-snug">
                              Place blocks on your calendar if duration + deadline are set.
                            </span>
                          </span>
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={closeModal}
                      disabled={saving}
                      className="px-5 py-2.5 border border-slate-200 rounded-full text-xs font-semibold text-slate-500 hover:text-slate-850 hover:bg-slate-50 bg-white transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full shadow-sm hover:shadow transition-all cursor-pointer disabled:opacity-60"
                    >
                      {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {editingTask ? 'Save changes' : 'Create task'}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <ConfirmDialog
          open={Boolean(deleteId)}
          title="Delete this task?"
          description="The task will be removed from your list. Related schedule blocks may remain until regenerated."
          consequences={['This cannot be undone']}
          confirmLabel="Delete task"
          loading={deleting}
          onCancel={() => !deleting && setDeleteId(null)}
          onConfirm={handleDelete}
        />
      </div>
    </DashboardLayout>
  );
}
