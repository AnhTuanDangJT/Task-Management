'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import DashboardLayout from '@/components/shared/DashboardLayout';
import api from '@/lib/api';
import { formatBlockTime } from '@/lib/schedule';
import { Task, ScheduleBlock } from '@/types';
import { 
  Calendar as CalendarIcon, 
  CheckSquare, 
  MessageSquare, 
  TrendingUp, 
  Clock, 
  Play, 
  CheckCircle,
  Loader2,
  AlertCircle,
  Plus
} from 'lucide-react';
import { motion } from 'framer-motion';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';

export default function DashboardPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [todayBlocks, setTodayBlocks] = useState<ScheduleBlock[]>([]);
  const [stats, setStats] = useState({ completed: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      setError(null);
      
      const [tasksRes, todayRes] = await Promise.all([
        api.get('/tasks'),
        api.get('/schedule/today')
      ]);

      const fetchedTasks = tasksRes.data?.data?.tasks || [];
      const fetchedBlocks = todayRes.data?.data?.blocks || [];

      setTasks(fetchedTasks);
      setTodayBlocks(fetchedBlocks);

      // Compute simple stats
      const totalTasks = fetchedTasks.length;
      const completedTasks = fetchedTasks.filter((t: Task) => t.status === 'completed').length;
      setStats({ completed: completedTasks, total: totalTasks });
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  };

  const markBlockComplete = async (blockId: string) => {
    try {
      await api.patch(`/schedule/block/${blockId}/complete`);
      setTodayBlocks(prev => 
        prev.map(b => b._id === blockId ? { ...b, status: 'completed' } : b)
      );
    } catch (err: any) {
      alert(err.message || 'Failed to complete block.');
    }
  };

  // Chart data
  const chartData = [
    { name: 'Completed', value: stats.completed, color: '#2563eb' },
    { name: 'Pending', value: Math.max(0, stats.total - stats.completed), color: 'var(--dot, #e2e8f0)' }
  ];

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex h-[60vh] w-full items-center justify-center bg-slate-50">
          <div className="text-center space-y-3">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600 mx-auto" />
            <p className="text-slate-500 text-sm">Gathering tasks & schedules...</p>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="space-y-8">
        {/* Header Greeting */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-sans text-3xl font-extrabold tracking-tight text-slate-900">Your Schedule Space</h2>
            <p className="text-sm text-slate-500 mt-1">Here is your timeline overview and today’s plan.</p>
          </div>
          <Link 
            href="/chat" 
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-all duration-200"
          >
            <MessageSquare className="h-4 w-4" /> Chat with Assistant
          </Link>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border border-red-100 rounded-2xl flex items-center gap-3 text-sm text-red-700">
            <AlertCircle className="h-5 w-5" />
            <span>{error}</span>
          </div>
        )}

        {/* Dashboard Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* Left panel: Today's Plan */}
          <div className="lg:col-span-8 space-y-6">
            <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
                <div className="flex items-center gap-2">
                  <CalendarIcon className="h-5 w-5 text-blue-600" />
                  <h3 className="font-sans font-bold text-lg text-slate-900">Today’s Plan</h3>
                </div>
                <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-full">
                  {todayBlocks.length} scheduled blocks
                </span>
              </div>

              {todayBlocks.length === 0 ? (
                <div className="text-center py-12 space-y-4">
                  <Clock className="h-10 w-10 text-slate-300 mx-auto" />
                  <p className="text-sm text-slate-500">No scheduled blocks for today.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href="/tasks?new=1" className="text-xs font-semibold text-blue-600 hover:underline">
                      Add a task
                    </Link>
                    <Link href="/chat" className="text-xs font-semibold text-slate-600 hover:underline">
                      Ask Chat
                    </Link>
                  </div>
                  <p className="text-xs text-slate-500">Use the Chat Assistant to organize your sessions.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {todayBlocks.map((block) => (
                    <div 
                      key={block._id}
                      className={`flex items-center justify-between p-4 rounded-2xl border transition-all duration-200 ${
                        block.status === 'completed' 
                          ? 'bg-emerald-50/40 border-emerald-100 opacity-70' 
                          : 'bg-slate-50 border-slate-200 hover:border-blue-500/30'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <div className={`h-2.5 w-2.5 rounded-full ${
                          block.status === 'completed' ? 'bg-emerald-500' : 'bg-blue-600'
                        }`} />
                        <div>
                          <h4 className="text-sm font-semibold text-slate-900">{block.title}</h4>
                          <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                            <Clock className="h-3 w-3" /> {formatBlockTime(block) || 'All day'}
                            {block.durationMinutes ? ` (${block.durationMinutes} mins)` : ''}
                          </p>
                        </div>
                      </div>

                      {block.status !== 'completed' && (
                        <button
                          onClick={() => markBlockComplete(block._id)}
                          className="px-3.5 py-1.5 rounded-full border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50 text-xs font-semibold text-slate-600 hover:text-emerald-600 transition-all flex items-center gap-1 bg-white cursor-pointer"
                        >
                          <CheckCircle className="h-3.5 w-3.5" /> Complete
                        </button>
                      )}

                      {block.status === 'completed' && (
                        <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                          <CheckCircle className="h-3.5 w-3.5" /> Done
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Actions Shortcuts */}
            <div className="bg-slate-50 border border-slate-200 rounded-3xl p-6">
              <h3 className="font-sans font-bold text-md text-slate-900 mb-4">Quick actions</h3>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/tasks?new=1"
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 shadow-sm"
                >
                  <Plus className="h-3.5 w-3.5" /> Add task manually
                </Link>
                {[
                  "Plan my study week",
                  "Remind me tomorrow at 9 AM",
                  "Schedule exam preparation",
                  "Organize project deadline"
                ].map((chip) => (
                  <Link 
                    key={chip} 
                    href={`/chat?prompt=${encodeURIComponent(chip)}`}
                    className="px-4 py-2.5 bg-white border border-slate-200 hover:border-blue-500/40 rounded-full text-xs font-medium text-slate-800 hover:text-blue-700 transition-all flex items-center gap-1.5 shadow-sm"
                  >
                    <Play className="h-3 w-3 text-blue-600 fill-current" /> {chip}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Right panel: Metrics & Upcoming Tasks */}
          <div className="lg:col-span-4 space-y-8">
            {/* Progress Card */}
            <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm flex flex-col justify-between">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-4">
                <TrendingUp className="h-5 w-5 text-blue-600" />
                <h3 className="font-sans font-bold text-md text-slate-900">Completion</h3>
              </div>

              {stats.total === 0 ? (
                <div className="text-center py-6 text-xs text-slate-500 space-y-2">
                  <p>No tasks tracked yet.</p>
                  <Link href="/tasks?new=1" className="inline-flex text-blue-600 font-semibold hover:underline">
                    Create your first task
                  </Link>
                </div>
              ) : (
                <div className="flex flex-col items-center py-2">
                  <div className="h-[140px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={chartData}
                          cx="50%"
                          cy="50%"
                          innerRadius={45}
                          outerRadius={60}
                          paddingAngle={5}
                          dataKey="value"
                        >
                          {chartData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="text-center space-y-1">
                    <span className="text-2xl font-bold text-slate-900">
                      {Math.round((stats.completed / stats.total) * 100)}%
                    </span>
                    <p className="text-xs text-slate-500 font-medium">
                      {stats.completed} of {stats.total} tasks completed
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Upcoming Tasks */}
            <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                <div className="flex items-center gap-2">
                  <CheckSquare className="h-5 w-5 text-blue-600" />
                  <h3 className="font-sans font-bold text-md text-slate-900">Upcoming Tasks</h3>
                </div>
                <Link href="/tasks" className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline">
                  View all
                </Link>
              </div>

              <div className="space-y-3">
                {tasks.filter(t => t.status !== 'completed').slice(0, 4).length === 0 ? (
                  <div className="text-center py-6 space-y-2">
                    <p className="text-xs text-slate-500">No pending tasks.</p>
                    <Link href="/tasks?new=1" className="text-xs font-semibold text-blue-600 hover:underline">
                      Add one manually
                    </Link>
                  </div>
                ) : (
                  tasks
                    .filter(t => t.status !== 'completed')
                    .slice(0, 4)
                    .map((task) => (
                      <div key={task._id} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                        <div className="flex justify-between items-start">
                          <h4 className="text-xs font-semibold text-slate-900 truncate pr-2">{task.title}</h4>
                          <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                            task.priority === 'high' ? 'bg-red-50 text-red-600 border border-red-100' :
                            task.priority === 'medium' ? 'bg-blue-50 text-blue-700 border border-blue-100' : 'bg-gray-100 text-gray-600 border border-gray-200'
                          }`}>
                            {task.priority}
                          </span>
                        </div>
                        {task.deadlineDate && (
                          <p className="text-[10px] text-slate-500">
                            Due: {task.deadlineDate} {task.deadlineTime || ''}
                          </p>
                        )}
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>

        </div>
      </div>
    </DashboardLayout>
  );
}
