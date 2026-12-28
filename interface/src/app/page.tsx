'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '@/lib/auth';
import api from '@/lib/api';
import { ChatMessage, Task, ScheduleBlock } from '@/types';
import { 
  Calendar, 
  Sparkles, 
  Clock, 
  CheckCircle2, 
  ArrowRight, 
  BookOpen, 
  Briefcase, 
  Heart, 
  Moon, 
  Zap,
  Send,
  Loader2,
  X,
  AlertCircle,
  MessageSquare,
  Shield,
  Bell
} from 'lucide-react';

/* ─── Constants ─── */
const SUGGESTIONS = [
  { text: "Plan my study week", icon: BookOpen },
  { text: "Organize my deadline", icon: Clock },
  { text: "Schedule my workout", icon: Zap },
  { text: "Remind me tomorrow", icon: Bell }
];

const PLACEHOLDERS = [
  "I have an exam next Friday and need 10 hours to study...",
  "Remind me to submit my assignment tomorrow at 5pm...",
  "Plan my week around school, work, and rest..."
];

/* ── Guest trial: treat chat as conversation, not always a task ── */
const TRIAL_GREETING_PATTERNS = [
  /^hi\b/i,
  /^hello\b/i,
  /^hey\b/i,
  /^hiya\b/i,
  /^yo\b/i,
  /^sup\b/i,
  /^greetings\b/i,
  /good (?:morning|afternoon|evening|day)\b/i,
  /^what's up\b/i,
];

const TRIAL_THANKS_PATTERNS = [
  /^thanks?\b/i,
  /^thank you\b/i,
  /^thx\b/i,
  /^ty\b/i,
  /^tysm\b/i,
  /^cheers\b/i,
];

const TRIAL_GOODBYE_PATTERNS = [
  /^bye\b/i,
  /^goodbye\b/i,
  /^see you\b/i,
  /^see ya\b/i,
  /^good night\b/i,
  /^later\b/i,
  /^cya\b/i,
];

const TRIAL_SMALL_TALK_PATTERNS = [
  /^how are you\b/i,
  /^how(?:'s| is) it going/i,
  /^how you doing/i,
  /^(?:lol|haha|ok cool|sounds good|got it|makes sense)\b/i,
  /^are you there/i,
  /^you there\??$/i,
];

function hasTrialSchedulingSignal(text: string): boolean {
  const trimmed = text.trim();
  if (/^(how|what|who|can you|show me|guide me|help|instructions)/i.test(trimmed)) {
    return false;
  }
  return /\b(?:schedule|block|remind|deadline|calendar|fit in|set aside|exam|assignment|hours?|hrs?|hr\b|minutes?|mins?|\d+\s*h\b|\d+\s*m\b|due|task|study|homework|essay|workout|plan)\b/i.test(
    text
  );
}

function matchTrialConversationIntent(text: string): string | null {
  if (hasTrialSchedulingSignal(text)) return null;

  const checks: [string, RegExp[]][] = [
    ['thanks', TRIAL_THANKS_PATTERNS],
    ['goodbye', TRIAL_GOODBYE_PATTERNS],
    ['greeting', TRIAL_GREETING_PATTERNS],
    ['small_talk', TRIAL_SMALL_TALK_PATTERNS],
  ];

  for (const [intent, patterns] of checks) {
    if (patterns.some((pattern) => pattern.test(text))) return intent;
  }
  return null;
}

function buildTrialConversationReply(intent: string): string {
  switch (intent) {
    case 'thanks':
      return "You're welcome! Tell me what you'd like to schedule — try something like \"Plan my study week\" or \"Remind me tomorrow\".";
    case 'goodbye':
      return "Take care! Come back anytime you want to turn a task into a schedule.";
    case 'small_talk':
      return "I'm ready when you are. Describe something you need to do and I'll turn it into a clear schedule.";
    case 'greeting':
    default:
      return "Hey! I'm your schedule companion. Tell me what you need to do — exams, deadlines, workouts — and I'll turn it into a clear schedule.\n\nTry: \"Plan my study week\" or \"Remind me tomorrow\".";
  }
}

const STEPS = [
  { num: '01', title: 'Chat', desc: 'Describe your tasks in plain language — exams, deadlines, workouts, anything.', icon: MessageSquare, accent: 'gold' },
  { num: '02', title: 'Understand', desc: 'We parse deadlines, estimate durations, and map priorities automatically.', icon: Sparkles, accent: 'blue' },
  { num: '03', title: 'Schedule', desc: 'Optimal time blocks are generated around your availability and preferences.', icon: Calendar, accent: 'green' },
  { num: '04', title: 'Adjust', desc: 'Edit tasks anytime, confirm schedule blocks, and stay in control of your plan.', icon: CheckCircle2, accent: 'gold' },
];

const FEATURES = [
  { icon: Briefcase, title: 'Deep Work', desc: 'Protected focus blocks tailored to your peak productive hours.', accent: 'gold' },
  { icon: Heart, title: 'Health & Body', desc: 'Workouts, meals, and breathing sessions woven into your day.', accent: 'green' },
  { icon: Moon, title: 'Rest & Recovery', desc: 'Sleep patterns and evening wind-down time fully respected.', accent: 'blue' },
  { icon: Zap, title: 'Deadlines Met', desc: 'Critical dates are tracked and scheduled well ahead of time.', accent: 'gold' },
];

const satelliteThemes = {
  'Deep Work': {
    glow: 'from-blue-500/20 to-indigo-500/20',
    iconBg: 'bg-blue-50 border-blue-100 text-blue-600',
    borderHover: 'hover:border-blue-500/30'
  },
  'Health & Body': {
    glow: 'from-emerald-500/20 to-teal-500/20',
    iconBg: 'bg-emerald-50 border-emerald-100 text-emerald-600',
    borderHover: 'hover:border-emerald-500/30'
  },
  'Rest & Recovery': {
    glow: 'from-purple-500/20 to-indigo-500/20',
    iconBg: 'bg-purple-50 border-purple-100 text-purple-600',
    borderHover: 'hover:border-purple-500/30'
  },
  'Deadlines Met': {
    glow: 'from-amber-500/20 to-orange-500/20',
    iconBg: 'bg-amber-50 border-amber-100 text-amber-600',
    borderHover: 'hover:border-amber-500/30'
  }
};

const satellitePositions = [
  "top-0 left-0",
  "top-0 right-0",
  "bottom-0 left-0",
  "bottom-0 right-0"
];

const PREVIEW_CONTENT: Record<string, { userMsg: string; aiMsg: string; blocks: Array<{ time: string; title: string; tag: string; accent: string }> }> = {
  study: {
    userMsg: "I need to prepare for my Biology exam on Friday — about 10 hours total.",
    aiMsg: "Done! I've spread 10 study hours across Mon–Thu, avoiding your class blocks.",
    blocks: [
      { time: '09:00 – 11:00', title: 'Biology Exam Prep: Part 1', tag: 'Study', accent: 'blue' },
      { time: '14:00 – 15:30', title: 'Lab Report Review', tag: 'Study', accent: 'blue' },
      { time: '16:00 – 17:00', title: 'Active Recall Practice', tag: 'Review', accent: 'gold' },
    ]
  },
  work: {
    userMsg: "Product design due Wednesday. Need about 4 hours of deep focus.",
    aiMsg: "Scheduled two 2-hour deep work slots on Mon & Tue afternoons.",
    blocks: [
      { time: '10:00 – 12:00', title: 'Product Architecture Plan', tag: 'Deep Work', accent: 'gold' },
      { time: '13:30 – 14:30', title: 'Team Sync & Alignment', tag: 'Meeting', accent: 'blue' },
      { time: '15:00 – 17:00', title: 'Code Refactoring & Tests', tag: 'Work', accent: 'green' },
    ]
  },
  balance: {
    userMsg: "I want yoga each morning and a wind-down routine every evening.",
    aiMsg: "Reserved 45-min wellness blocks at 8 AM and quiet hours from 7 PM.",
    blocks: [
      { time: '08:00 – 08:45', title: 'Sunrise Yoga & Breathwork', tag: 'Health', accent: 'green' },
      { time: '12:00 – 13:00', title: 'Lunch & Walking Break', tag: 'Rest', accent: 'blue' },
      { time: '19:00 – 20:30', title: 'Reading & Tea Session', tag: 'Relax', accent: 'indigo' },
    ]
  }
};

/* ─── Accent Utilities ─── */
const accentDot = (a: string) =>
  a === 'blue' ? 'bg-blue-500' : a === 'green' ? 'bg-emerald-500' : 'bg-indigo-500';
const accentBadgeBg = (a: string) =>
  a === 'blue' ? 'bg-blue-50 text-blue-600 border border-blue-100' : a === 'green' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-indigo-50 text-indigo-600 border border-indigo-100';
const accentIconBg = (a: string) =>
  a === 'blue' ? 'bg-blue-50 border-blue-100 text-blue-600' : a === 'green' ? 'bg-emerald-50 border-emerald-100 text-emerald-600' : 'bg-indigo-50 border-indigo-100 text-indigo-600';

/* ═══════════════════════════════════════════════════════
   COMPONENT
   ═══════════════════════════════════════════════════════ */
export default function LandingPage() {
  const { user } = useAuth();

  /* ── Chat state ── */
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [showRegisterModal, setShowRegisterModal] = useState(false);

  /* ── Rotating placeholder ── */
  const [phIdx, setPhIdx] = useState(0);
  const [phText, setPhText] = useState('');
  const [phTyping, setPhTyping] = useState(true);
  const chatMessagesRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize height as user types
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, [inputValue]);

  // Support Enter to submit, Shift+Enter for new line
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend(inputValue);
    }
  };

  useEffect(() => {
    let t: NodeJS.Timeout;
    const full = PLACEHOLDERS[phIdx];
    if (phTyping) {
      t = phText.length < full.length
        ? setTimeout(() => setPhText(full.slice(0, phText.length + 1)), 50)
        : setTimeout(() => setPhTyping(false), 3000);
    } else {
      t = phText.length > 0
        ? setTimeout(() => setPhText(phText.slice(0, -1)), 25)
        : (() => { setPhIdx((i) => (i + 1) % PLACEHOLDERS.length); setPhTyping(true); return setTimeout(() => {}, 0); })();
    }
    return () => clearTimeout(t);
  }, [phText, phTyping, phIdx]);

  // Keep replies scrolling inside the chat panel — never jump the page
  useEffect(() => {
    if (messages.length === 0 && !isSending) return;
    const panel = chatMessagesRef.current;
    if (panel) {
      panel.scrollTo({ top: panel.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, isSending]);

  /* ── Send handler ── */
  const handleSend = async (text: string) => {
    if (!text.trim()) return;

    const userMessageCount = messages.filter((m) => m.role === 'user').length;
    if (!user && userMessageCount >= 3) {
      setShowRegisterModal(true);
      setApiError("You have reached the preview limit of 3 messages. Please register to continue.");
      return;
    }

    setMessages((p) => [...p, { role: 'user', content: text }]);
    setInputValue('');
    setIsSending(true);
    setApiError(null);

    if (user) {
      try {
        const res = await api.post('/chat/message', { content: text });
        if (res.data?.success && res.data?.data) {
          const { assistantMessage, task, scheduleBlocks, warning } = res.data.data;
          const content = typeof assistantMessage === 'string' ? assistantMessage : assistantMessage.content;
          setMessages((p) => [...p, { role: 'assistant', content, task, scheduleBlocks, warning }]);
        }
      } catch (err: any) {
        setApiError(err.message || 'Something went wrong.');
      } finally {
        setIsSending(false);
      }
    } else {
      setTimeout(() => {
        const limitWarning = userMessageCount === 2
          ? "You have reached the preview limit of 3 messages. Please register to save your schedule!"
          : null;

        const conversationIntent = matchTrialConversationIntent(text.trim());
        if (conversationIntent) {
          setMessages((p) => [...p, {
            role: 'assistant',
            content: buildTrialConversationReply(conversationIntent),
            warning: limitWarning
          }]);
          setIsSending(false);
          setTimeout(() => setShowRegisterModal(true), 10000);
          return;
        }

        const mockTask: Task = {
          _id: 'mock', userId: 'guest',
          title: text.length > 30 ? text.slice(0, 30) + '…' : text,
          description: 'Auto-estimated schedule allocation',
          deadlineDate: new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0],
          deadlineTime: '17:00', estimatedMinutes: 120,
          priority: 'medium', status: 'pending', source: 'chat'
        };
        const mockBlock: ScheduleBlock = {
          _id: 'mb1', userId: 'guest', taskId: 'mock',
          title: text.length > 20 ? text.slice(0, 20) + ' (Slot 1)' : 'Study Block 1',
          date: new Date(Date.now() + 86400000).toISOString().split('T')[0],
          startTime: '10:00', endTime: '12:00', durationMinutes: 120, status: 'scheduled'
        };
        setMessages((p) => [...p, {
          role: 'assistant',
          content: "Perfect! I've structured your calendar and locked in an optimal time block. Here's your preview:",
          task: mockTask, scheduleBlocks: [mockBlock],
          warning: limitWarning
        }]);
        setIsSending(false);
        setTimeout(() => setShowRegisterModal(true), 10000);
      }, 2000);
    }
  };

  /* ── Preview tab ── */
  const [previewTab, setPreviewTab] = useState<'study' | 'work' | 'balance'>('study');
  const preview = PREVIEW_CONTENT[previewTab];

  /* ═══════════════════════════════════════════════════════
     RENDER
     ═══════════════════════════════════════════════════════ */
  return (
    <div className="relative min-h-screen bg-slate-50 overflow-x-hidden text-slate-900 selection:bg-blue-100 selection:text-blue-700">

      {/* ── Animated Background ── */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[55%] h-[55%] rounded-full bg-blue-100/25 blur-[140px] animate-pulse" style={{ animationDuration: '8s' }} />
        <div className="absolute bottom-[15%] right-[-10%] w-[50%] h-[50%] rounded-full bg-indigo-100/25 blur-[130px] animate-pulse" style={{ animationDuration: '12s' }} />
        <div className="absolute top-[40%] right-[8%] w-[300px] h-[300px] rounded-full bg-slate-200/30 blur-[100px] animate-pulse" style={{ animationDuration: '10s' }} />
        <GlowingGrid />
        
        {/* Floating icons */}
        <motion.div animate={{ y: [0, -14, 0], rotate: [0, 4, 0] }} transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute top-[16%] left-[7%] p-3.5 rounded-2xl bg-white/95 border border-blue-100 hover:border-blue-300 shadow-[0_0_15px_rgba(59,130,246,0.06)] hover:shadow-[0_0_25px_rgba(59,130,246,0.18)] transition-all duration-300 hidden lg:block z-10">
          <Calendar className="h-5 w-5 text-blue-500/70" />
        </motion.div>
        <motion.div animate={{ y: [0, 16, 0], rotate: [0, -3, 0] }} transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut', delay: 1.5 }}
          className="absolute top-[50%] right-[7%] p-3 rounded-xl bg-white/95 border border-indigo-100 hover:border-indigo-300 shadow-[0_0_15px_rgba(99,102,241,0.06)] hover:shadow-[0_0_25px_rgba(99,102,241,0.18)] transition-all duration-300 hidden lg:block z-10">
          <Clock className="h-4.5 w-4.5 text-indigo-500/70" />
        </motion.div>
        <motion.div animate={{ y: [0, -11, 0] }} transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut', delay: 2.5 }}
          className="absolute bottom-[30%] left-[10%] p-3 rounded-2xl bg-white/95 border border-emerald-100 hover:border-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.06)] hover:shadow-[0_0_25px_rgba(16,185,129,0.18)] transition-all duration-300 hidden lg:block z-10">
          <CheckCircle2 className="h-4.5 w-4.5 text-emerald-500/70" />
        </motion.div>
      </div>

      {/* ────────────────────────────────────────────────────
          HEADER
          ──────────────────────────────────────────────────── */}
      <header className="relative z-10 max-w-7xl mx-auto w-full px-6 h-18 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-3 select-none">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white font-sans font-bold text-sm shadow-md">SR</div>
          <div>
            <h1 className="font-sans font-bold text-sm leading-tight tracking-tight text-slate-900">Schedule Responsibility</h1>
            <p className="text-[9px] text-blue-600 font-sans tracking-[0.2em] uppercase font-semibold">AI-Powered Planner</p>
          </div>
        </Link>
        <div className="flex items-center gap-3">
          {user ? (
            <Link href="/chat" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-full shadow-sm hover:shadow transition-all duration-200 hover:-translate-y-0.5">
              Chat Assistant
            </Link>
          ) : (
            <>
              <Link href="/login" className="text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors hidden sm:block">Login</Link>
              <Link href="/register" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-full shadow-sm hover:shadow transition-all duration-200 hover:-translate-y-0.5">
                Get Started
              </Link>
            </>
          )}
        </div>
      </header>

      {/* ────────────────────────────────────────────────────
          HERO — Chat-First Fold
          ──────────────────────────────────────────────────── */}
      <section className="relative z-10 flex flex-col items-center justify-start px-4 max-w-3xl mx-auto w-full min-h-[calc(85vh-72px)] text-center pt-8 pb-12">

        {/* Large Background Companion Robot Mascot */}
        <div className="absolute left-1/2 top-[31%] -translate-x-1/2 -translate-y-1/2 w-[340px] sm:w-[480px] md:w-[600px] h-[340px] sm:h-[480px] md:h-[600px] opacity-[0.14] md:opacity-[0.18] pointer-events-none z-0">
          <CompanionRobot />
        </div>

        {/* Headline */}
        <motion.h2 initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
          className="font-sans text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-tight leading-[1.1] mb-6 text-slate-900 relative z-10 mt-36 sm:mt-48">
          Your schedule, <br className="hidden sm:inline" />
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600">our responsibility.</span>
        </motion.h2>

        {/* Sub-text */}
        <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
          className="text-sm sm:text-base text-slate-600 max-w-md mx-auto leading-relaxed mb-8 relative z-10">
          Tell us what you need to do. We will turn it into a clear schedule.
        </motion.p>

        {/* ── Chat Input Box ── */}
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}
          className="w-full max-w-2xl z-10 relative">
          {!user && messages.filter(m => m.role === 'user').length >= 3 && (
            <div className="mb-4 p-4 bg-amber-50 border border-amber-200 text-xs text-amber-800 rounded-2xl flex items-center justify-center gap-2.5 shadow-sm">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 animate-bounce" />
              <span className="font-semibold text-center">You have reached the preview limit of 3 messages. Please register to save your schedule!</span>
            </div>
          )}
          <div className="bg-white/65 backdrop-blur-md border border-white/60 rounded-2xl shadow-[0_12px_40px_rgba(31,38,135,0.08)] p-2.5 hover:border-white/80 hover:shadow-[0_16px_48px_rgba(31,38,135,0.12)] focus-within:border-blue-500/40 focus-within:shadow-[0_16px_48px_rgba(37,99,235,0.15)] transition-all duration-300">
            <form onSubmit={(e) => { e.preventDefault(); handleSend(inputValue); }} className="flex items-end gap-2.5">
              <textarea
                ref={textareaRef}
                rows={1}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={!user && messages.filter(m => m.role === 'user').length >= 3 ? "Preview limit reached. Please register to continue." : phText}
                className="flex-1 bg-transparent px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:outline-none min-w-0 resize-none max-h-40 overflow-y-auto leading-relaxed"
                disabled={isSending || (!user && messages.filter(m => m.role === 'user').length >= 3)}
              />
              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden sm:inline-block text-[10px] text-slate-400 font-mono bg-white/40 border border-white/50 px-1.5 py-0.5 rounded select-none">
                  Enter ↵
                </span>
                <button
                  type="submit"
                  disabled={isSending || !inputValue.trim() || (!user && messages.filter(m => m.role === 'user').length >= 3)}
                  className="h-10 w-10 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 hover:shadow-[0_0_12px_rgba(59,130,246,0.3)] disabled:opacity-30 disabled:pointer-events-none text-white flex items-center justify-center transition-all shadow-md active:scale-95"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </form>
          </div>

          {/* Chips */}
          <div className="flex flex-wrap items-center justify-center gap-2 mt-3.5">
            {SUGGESTIONS.map(({ text, icon: Icon }) => (
              <button
                key={text}
                onClick={() => handleSend(text)}
                disabled={!user && messages.filter((m) => m.role === 'user').length >= 3}
                className="bg-white/40 backdrop-blur-md border border-white/50 hover:bg-white/60 hover:border-white/80 rounded-full text-[11px] font-medium text-slate-600 hover:text-slate-900 shadow-[0_2px_12px_rgba(0,0,0,0.01)] hover:shadow-[0_4px_16px_rgba(31,38,135,0.06)] active:scale-95 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 px-3.5 py-1.5"
              >
                <Icon className="h-3.5 w-3.5 text-blue-500/80" />
                <span>{text}</span>
              </button>
            ))}
          </div>
        </motion.div>

        {/* ── Live Chat Results ── */}
        <AnimatePresence>
          {(messages.length > 0 || isSending) && (
            <motion.div
              ref={chatMessagesRef}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="w-full max-w-2xl mt-6 text-left space-y-4 max-h-[min(42vh,360px)] overflow-y-auto overscroll-contain pr-1"
            >
              {messages.map((msg, i) => {
                const isUser = msg.role === 'user';
                return (
                  <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                    className="flex gap-3">
                    <div className={`shrink-0 h-7 w-7 rounded-lg flex items-center justify-center text-[10px] font-bold ${
                      isUser ? 'bg-slate-800 text-white' : 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white'
                    }`}>{isUser ? 'You' : 'SR'}</div>
                    <div className="flex-1 min-w-0 space-y-2.5">
                      <p className={`text-[11px] font-semibold ${isUser ? 'text-slate-800' : 'text-blue-700'}`}>
                        {isUser ? 'You' : 'Schedule Companion'}
                      </p>
                      <p className="text-sm text-slate-800 leading-relaxed">{msg.content}</p>

                      {msg.warning && (
                        <div className="p-2.5 bg-amber-50 border border-amber-100 text-[11px] text-amber-700 rounded-xl flex items-center gap-2">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" /><span>{msg.warning}</span>
                        </div>
                      )}

                      {(msg.task || (msg.scheduleBlocks && msg.scheduleBlocks.length > 0)) && (
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                          className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm space-y-3 text-xs">
                          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                            <span className="font-sans font-bold text-[11px] flex items-center gap-1.5 text-slate-900">
                              <Calendar className="h-3 w-3 text-blue-600" /> Generated Schedule
                            </span>
                            {!user && (
                              <button onClick={() => setShowRegisterModal(true)}
                                className="text-[10px] text-blue-600 font-semibold hover:underline flex items-center gap-0.5">
                                Save <ArrowRight className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                          {msg.task && (
                            <div>
                              <h5 className="font-semibold text-sm text-slate-900">{msg.task.title}</h5>
                              {msg.task.description && <p className="text-[11px] text-slate-500 mt-0.5">{msg.task.description}</p>}
                            </div>
                          )}
                          {msg.scheduleBlocks && msg.scheduleBlocks.length > 0 && (
                            <div className="space-y-1.5">
                              {msg.scheduleBlocks.map((b, bi) => (
                                <div key={bi} className="bg-slate-50 border border-slate-200 p-2.5 rounded-lg flex items-center justify-between">
                                  <div className="flex items-center gap-2.5">
                                    <div className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                                    <div>
                                      <p className="font-medium text-[11px] text-slate-800">{b.title}</p>
                                      <p className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
                                        <Clock className="h-2.5 w-2.5" /> {b.startTime} – {b.endTime}
                                      </p>
                                    </div>
                                  </div>
                                  <span className="text-[9px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full font-semibold">{b.date}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </motion.div>
                      )}
                    </div>
                  </motion.div>
                );
              })}

              {isSending && (
                <div className="flex gap-3">
                  <div className="shrink-0 h-7 w-7 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white text-[10px] font-bold">SR</div>
                  <div className="flex items-center gap-2 px-3.5 py-2.5 bg-slate-100 border border-slate-200 rounded-xl">
                    <div className="flex gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600/60 animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600/60 animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600/60 animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                    <span className="text-xs text-slate-500">thinking...</span>
                  </div>
                </div>
              )}

              {apiError && (
                <div className="ml-10 p-3 bg-red-50 border border-red-100 rounded-xl flex items-center gap-2 text-xs text-red-700">
                  <AlertCircle className="h-3.5 w-3.5" /><span>{apiError}</span>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* ════════════════════════════════════════════════════
          BELOW THE FOLD
          ════════════════════════════════════════════════════ */}
      <div className="relative z-10 border-t border-slate-200 bg-white">

        {/* ──────────── Section 1: Product Preview ──────────── */}
        <section className="max-w-6xl mx-auto w-full px-6 py-20">
          <div className="text-center max-w-lg mx-auto mb-12">
            <h3 className="font-sans text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 mt-3 mb-3">Chat → Schedule, Instantly</h3>
            <p className="text-sm text-slate-500 leading-relaxed">
              Pick a scenario to see how a single message becomes a structured weekly plan.
            </p>
          </div>

          {/* Tab Pills */}
          <div className="flex justify-center mb-8">
            <div className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-full gap-1">
              {(['study', 'work', 'balance'] as const).map((tab) => (
                <button key={tab} onClick={() => setPreviewTab(tab)}
                  className={`px-5 py-2 rounded-full text-xs font-semibold capitalize transition-all duration-200 ${
                    previewTab === tab ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'
                  }`}>
                  {tab === 'balance' ? 'Balance' : tab}
                </button>
              ))}
            </div>
          </div>

          {/* Split Card */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-0 bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">

            {/* Left — Chat Thread */}
            <div className="p-6 lg:p-8 bg-slate-50 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
              <div className="flex items-center gap-2 mb-6">
                <div className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                <span className="text-[10px] font-semibold text-blue-700 tracking-[0.15em] uppercase">Conversation</span>
              </div>

              <div className="flex-1 space-y-4 text-sm">
                {/* User bubble */}
                <div className="flex gap-2.5">
                  <div className="shrink-0 h-6 w-6 rounded-md bg-slate-800 text-white flex items-center justify-center text-[9px] font-bold mt-0.5">You</div>
                  <div className="bg-white p-3.5 rounded-2xl rounded-tl-sm border border-slate-200 text-slate-800 leading-relaxed">
                    {preview.userMsg}
                  </div>
                </div>
                {/* AI bubble */}
                <div className="flex gap-2.5">
                  <div className="shrink-0 h-6 w-6 rounded-md bg-blue-600 text-white flex items-center justify-center text-[9px] font-bold mt-0.5">SR</div>
                  <div className="bg-blue-600 text-white p-3.5 rounded-2xl rounded-tl-sm shadow-sm leading-relaxed">
                    {preview.aiMsg}
                  </div>
                </div>
              </div>

              <p className="text-[10px] text-slate-500 italic mt-6 flex items-center gap-1.5">
                <Shield className="h-3 w-3 text-blue-600" /> Schedules match your preferred hours & constraints.
              </p>
            </div>

            {/* Right — Generated Blocks */}
            <div className="p-6 lg:p-8 flex flex-col bg-white">
              <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-blue-600" />
                  <span className="font-sans font-bold text-sm text-slate-900">Generated Blocks</span>
                </div>
                <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full">Week View</span>
              </div>

              <div className="flex-1 space-y-2.5">
                <AnimatePresence mode="wait">
                  {preview.blocks.map((block, idx) => (
                    <motion.div key={block.title} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }}
                      transition={{ duration: 0.25, delay: idx * 0.08 }}
                      className="flex items-center justify-between p-3.5 bg-slate-50/60 border border-slate-200 rounded-xl hover:border-blue-500/20 transition-colors">
                      <div className="flex items-center gap-3">
                        <div className={`h-2 w-2 rounded-full ${accentDot(block.accent)}`} />
                        <div>
                          <h5 className="text-xs font-semibold text-slate-900">{block.title}</h5>
                          <p className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
                            <Clock className="h-2.5 w-2.5" /> {block.time}
                          </p>
                        </div>
                      </div>
                      <span className={`text-[9px] px-2 py-0.5 rounded-full font-semibold ${accentBadgeBg(block.accent)}`}>
                        {block.tag}
                      </span>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </section>

        {/* ──────────── Section 2: How It Works ──────────── */}
        <section id="how-it-works" className="max-w-7xl mx-auto w-full px-6 py-28 relative">
          <div className="text-center max-w-xl mx-auto mb-20 space-y-4">
            <span className="text-[12px] font-bold text-blue-600 tracking-[0.2em] uppercase">How It Works</span>
            <h3 className="font-sans text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-tight">Four Simple Steps</h3>
            <p className="text-base text-slate-500 leading-relaxed max-w-md mx-auto">
              No forms, no dragging. Just describe what you need to do — we handle the rest.
            </p>
          </div>

          <div className="space-y-16">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              const isEven = idx % 2 === 0;
              
              // Dynamic themes for each step card to provide rich border colors and surrounding halo glows
              const theme = step.accent === 'gold' ? {
                glow: 'shadow-[0_0_24px_rgba(245,158,11,0.06),_0_4px_12px_rgba(0,0,0,0.01)] hover:shadow-[0_0_36px_rgba(245,158,11,0.16),_0_12px_40px_rgba(245,158,11,0.06)] border-amber-200/80 hover:border-amber-400',
                badge: 'bg-amber-50 border-amber-100 text-amber-600',
                iconBg: 'bg-amber-50 border border-amber-100 text-amber-600',
                ambientBg: 'from-amber-100/20 to-orange-100/10'
              } : step.accent === 'green' ? {
                glow: 'shadow-[0_0_24px_rgba(16,185,129,0.06),_0_4px_12px_rgba(0,0,0,0.01)] hover:shadow-[0_0_36px_rgba(16,185,129,0.16),_0_12px_40px_rgba(16,185,129,0.06)] border-emerald-200/80 hover:border-emerald-400',
                badge: 'bg-emerald-50 border-emerald-100 text-emerald-600',
                iconBg: 'bg-emerald-50 border border-emerald-100 text-emerald-600',
                ambientBg: 'from-emerald-100/20 to-teal-100/10'
              } : { // default blue
                glow: 'shadow-[0_0_24px_rgba(59,130,246,0.06),_0_4px_12px_rgba(0,0,0,0.01)] hover:shadow-[0_0_36px_rgba(59,130,246,0.16),_0_12px_40px_rgba(59,130,246,0.06)] border-blue-200/80 hover:border-blue-400',
                badge: 'bg-blue-50 border-blue-100 text-blue-600',
                iconBg: 'bg-blue-50 border border-blue-100 text-blue-600',
                ambientBg: 'from-blue-100/20 to-indigo-100/10'
              };

              return (
                <motion.div
                  key={step.num}
                  initial={{ opacity: 0, y: 30 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-100px" }}
                  transition={{ duration: 0.6 }}
                  className={`bg-white border rounded-[32px] p-8 lg:p-12 ${theme.glow} transition-all duration-300 relative overflow-hidden`}
                >
                  {/* Decorative card glow elements */}
                  <div className={`absolute -top-12 -right-12 w-[180px] h-[180px] rounded-full bg-gradient-to-tr ${theme.ambientBg} blur-[60px] pointer-events-none`} />
                  <div className={`absolute -bottom-12 -left-12 w-[180px] h-[180px] rounded-full bg-gradient-to-br ${theme.ambientBg} blur-[60px] pointer-events-none`} />

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center relative z-10">
                    {/* Copy Column */}
                    <div className={`lg:col-span-5 space-y-5 ${isEven ? "lg:order-first" : "lg:order-last"}`}>
                      <div className={`inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full text-[10px] font-bold tracking-widest ${theme.badge} shadow-sm`}>
                        STEP {step.num}
                      </div>
                      <h4 className="font-sans font-extrabold text-3xl text-slate-900 flex items-center gap-3">
                        <span className={`h-10 w-10 rounded-xl ${theme.iconBg} flex items-center justify-center shrink-0`}>
                          <Icon className="h-5 w-5" />
                        </span>
                        {step.title}
                      </h4>
                      <p className="text-sm sm:text-base text-slate-500 leading-relaxed font-medium">
                        {step.desc}
                      </p>
                    </div>

                    {/* Clip Column */}
                    <div className="lg:col-span-7 h-[300px] flex items-center justify-center relative bg-slate-50 border border-slate-200/50 rounded-2xl p-4 overflow-hidden shadow-inner">
                      {/* Subtle Grid overlay inside the clip slot */}
                      <div className="absolute inset-0 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px] opacity-40 pointer-events-none" />
                      <div className="w-full h-full max-w-[440px] max-h-[260px] relative z-10">
                        {idx === 0 && <ChatClip />}
                        {idx === 1 && <UnderstandClip />}
                        {idx === 2 && <ScheduleClip />}
                        {idx === 3 && <AdjustClip />}
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* ──────────── Section 3: Lifestyle Balance ──────────── */}
        <section className="max-w-7xl mx-auto w-full px-6 py-24 border-t border-slate-100">
          <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-[40px] overflow-hidden shadow-md relative">
            
            {/* Ambient background glows inside the card */}
            <div className="absolute top-[20%] right-[-10%] w-[400px] h-[400px] rounded-full bg-blue-100/15 blur-[120px] pointer-events-none z-0" />
            <div className="absolute bottom-[20%] left-[10%] w-[400px] h-[400px] rounded-full bg-emerald-100/10 blur-[120px] pointer-events-none z-0" />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-0 relative z-10">
              
              {/* Left — Copy */}
              <div className="lg:col-span-5 p-8 lg:p-14 flex flex-col justify-center relative bg-white/40 border-b lg:border-b-0 lg:border-r border-slate-200/85 overflow-hidden">
                <div className="absolute top-[10%] left-[-20%] w-[250px] h-[250px] rounded-full bg-blue-100/10 blur-[90px] pointer-events-none" />
                <div className="relative z-10 space-y-7">
                  <h3 className="font-sans text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 leading-tight">
                    Designed for<br />
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600">personal balance</span>
                  </h3>
                  <p className="text-sm sm:text-base text-slate-500 leading-relaxed font-medium">
                    A great schedule isn&apos;t just about work. We protect your downtime, study focus, physical recovery, and sleep patterns equally.
                  </p>

                  <div className="space-y-5 pt-3">
                    {[
                      { icon: Heart, label: 'Health & exercise time reserved', accent: 'green', desc: 'Auto-allocates yoga, workout, or stretch sessions.' },
                      { icon: BookOpen, label: 'Exam prep & lecture blocks', accent: 'blue', desc: 'Ensures structured study timelines before deadlines.' },
                      { icon: Briefcase, label: 'Deep work targeting deadlines', accent: 'gold', desc: 'Protects distraction-free focus blocks for high-priority tasks.' },
                    ].map((item, i) => {
                      const I = item.icon;
                      return (
                        <motion.div 
                          key={item.label}
                          initial={{ opacity: 0, x: -20 }}
                          whileInView={{ opacity: 1, x: 0 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.5, delay: i * 0.1 }}
                          className="flex items-start gap-4 group/item cursor-default"
                        >
                          <div className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 ${accentIconBg(item.accent)} transition-transform duration-300 group-hover/item:scale-105 shadow-sm`}>
                            <I className="h-5 w-5" />
                          </div>
                          <div>
                            <span className="text-sm font-bold text-slate-800 block group-hover/item:text-blue-600 transition-colors">{item.label}</span>
                            <span className="text-xs text-slate-450 mt-0.5 block leading-normal">{item.desc}</span>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right — Interactive Hub */}
              <div className="lg:col-span-7 bg-slate-50/40 p-8 lg:p-14 flex items-center justify-center min-h-[460px] lg:min-h-[580px]">
                
                {/* Desktop Orbiting Container */}
                <div className="relative w-full h-[540px] max-w-[540px] mx-auto hidden md:block">
                  
                  {/* Concentric Orbit SVGs */}
                  <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 540 540">
                    {/* Inner orbit */}
                    <circle cx="270" cy="270" r="115" stroke="#cbd5e1" strokeWidth="1.5" strokeDasharray="5 5" fill="none" className="opacity-35" />
                    {/* Outer orbit */}
                    <circle cx="270" cy="270" r="195" stroke="#cbd5e1" strokeWidth="1.5" strokeDasharray="6 6" fill="none" className="opacity-35" />
                    
                    {/* Rotating path dots */}
                    <motion.circle 
                      cx="270" cy="270" r="115" 
                      stroke="url(#orbit-grad-1)" strokeWidth="3" strokeDasharray="30 220" fill="none"
                      animate={{ rotate: 360 }}
                      transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
                      className="origin-[270px_270px]"
                    />
                    <motion.circle 
                      cx="270" cy="270" r="195" 
                      stroke="url(#orbit-grad-2)" strokeWidth="3" strokeDasharray="45 400" fill="none"
                      animate={{ rotate: -360 }}
                      transition={{ duration: 25, repeat: Infinity, ease: "linear" }}
                      className="origin-[270px_270px]"
                    />
                    
                    <defs>
                      <linearGradient id="orbit-grad-1" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#3b82f6" stopOpacity="1" />
                        <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
                      </linearGradient>
                      <linearGradient id="orbit-grad-2" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#10b981" stopOpacity="1" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                  </svg>

                  {/* Pulsing Center Core */}
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 flex items-center justify-center">
                    <div className="w-24 h-24 rounded-full bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 flex items-center justify-center shadow-lg text-white font-sans font-bold text-xl border-[4px] border-white relative select-none">
                      SR
                      {/* Ambient ripples */}
                      <div className="absolute -inset-3 rounded-full bg-blue-500/20 blur-sm animate-pulse" />
                      <div className="absolute inset-0 rounded-full bg-blue-600/30 animate-ping opacity-75 pointer-events-none" />
                    </div>
                  </div>

                  {/* Satellite Cards */}
                  {FEATURES.map((feat, idx) => {
                    const FIcon = feat.icon;
                    const theme = satelliteThemes[feat.title as keyof typeof satelliteThemes] || satelliteThemes['Deep Work'];
                    const pos = satellitePositions[idx];
                    
                    return (
                      <motion.div
                        key={feat.title}
                        initial={{ opacity: 0, scale: 0.9 }}
                        whileInView={{ opacity: 1, scale: 1 }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.5, delay: idx * 0.1 }}
                        whileHover={{ scale: 1.05, y: idx < 2 ? -4 : 4 }}
                        className={`absolute ${pos} w-[240px] bg-white/90 backdrop-blur-md border border-slate-200 rounded-[28px] p-6 shadow-md hover:shadow-luxury-hover ${theme.borderHover} transition-all duration-300 z-20 group cursor-default`}
                      >
                        {/* Glowing background */}
                        <div className={`absolute -inset-2 bg-gradient-to-tr ${theme.glow} rounded-[30px] opacity-0 group-hover:opacity-100 blur-md transition-opacity duration-300 pointer-events-none`} />
                        
                        <div className="relative z-10 space-y-3">
                          <div className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 ${theme.iconBg} transition-transform duration-300 group-hover:scale-110 shadow-sm`}>
                            <FIcon className="h-5 w-5" />
                          </div>
                          <h5 className="font-sans font-bold text-sm sm:text-base text-slate-900">{feat.title}</h5>
                          <p className="text-xs text-slate-500 leading-relaxed font-medium">{feat.desc}</p>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>

                {/* Mobile Grid Layout */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 md:hidden relative z-20 w-full">
                  {FEATURES.map((feat, idx) => {
                    const FIcon = feat.icon;
                    const theme = satelliteThemes[feat.title as keyof typeof satelliteThemes] || satelliteThemes['Deep Work'];
                    
                    return (
                      <motion.div
                        key={feat.title}
                        initial={{ opacity: 0, y: 15 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.5, delay: idx * 0.1 }}
                        className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-[22px] p-5 flex items-start gap-4 shadow-sm"
                      >
                        <div className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 ${theme.iconBg} shadow-sm`}>
                          <FIcon className="h-5 w-5" />
                        </div>
                        <div className="space-y-1">
                          <h5 className="font-sans font-bold text-sm text-slate-900">{feat.title}</h5>
                          <p className="text-xs text-slate-500 leading-relaxed font-medium">{feat.desc}</p>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>

              </div>

            </div>
          </div>
        </section>



      </div>

      {/* ════════════════════════════════════════════════════
          REGISTRATION MODAL
          ════════════════════════════════════════════════════ */}
      <AnimatePresence>
        {showRegisterModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setShowRegisterModal(false)}
              className="absolute inset-0 bg-slate-950/40 backdrop-blur-md" />
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="relative bg-white border border-slate-200 max-w-sm w-full rounded-2xl p-6 shadow-xl z-10 space-y-5 text-center">
              <button onClick={() => setShowRegisterModal(false)}
                className="absolute top-3.5 right-3.5 text-slate-400 hover:text-slate-600 p-1 bg-slate-100 hover:bg-slate-200 rounded-full transition-colors">
                <X className="h-3.5 w-3.5" />
              </button>
              <div className="mx-auto h-11 w-11 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600">
                <Sparkles className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <h4 className="font-sans font-bold text-lg text-slate-900">Save Your Schedule</h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Create a free account to save your plan, manage tasks manually, and schedule around your hours.
                </p>
              </div>
              <div className="space-y-2">
                <Link href="/register" className="block w-full py-2.5 text-center bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow-sm transition-colors text-sm">
                  Create Free Account
                </Link>
                <Link href="/login" className="block w-full py-2.5 text-center bg-white text-slate-800 font-semibold rounded-xl border border-slate-200 transition-colors text-sm">
                  Login Instead
                </Link>
                <button onClick={() => setShowRegisterModal(false)} className="text-[11px] text-slate-400 hover:text-slate-600 font-medium mt-1 hover:underline">
                  Keep previewing
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── Footer ── */}
      <footer className="border-t border-slate-200 bg-slate-50 py-8 relative z-10">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-4">
          <div className="flex items-center gap-2">
            <div className="h-6 w-6 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white font-sans font-bold text-[9px]">SR</div>
            <span className="font-semibold text-slate-900">Schedule Responsibility</span>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-slate-800 transition-colors">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-slate-800 transition-colors">
              Terms
            </Link>
            <Link href="/login" className="hover:text-slate-800 transition-colors">
              Sign in
            </Link>
          </div>
          <p>© 2026 Schedule Responsibility</p>
        </div>
      </footer>
    </div>
  );
}

/* ─── Animated Step Clip Components ─── */
function ChatClip() {
  const [text, setText] = useState("");
  const fullText = "I need to study for Biology on Wednesday (6 hours) and go for a run.";
  
  useEffect(() => {
    let isMounted = true;
    let timeoutId: NodeJS.Timeout;
    let currentText = "";
    let index = 0;

    const type = () => {
      if (!isMounted) return;
      if (index < fullText.length) {
        currentText += fullText[index];
        setText(currentText);
        index++;
        timeoutId = setTimeout(type, 50);
      } else {
        timeoutId = setTimeout(() => {
          if (isMounted) {
            currentText = "";
            setText("");
            index = 0;
            timeoutId = setTimeout(type, 500);
          }
        }, 3000);
      }
    };

    timeoutId = setTimeout(type, 500);

    return () => {
      isMounted = false;
      clearTimeout(timeoutId);
    };
  }, []);

  return (
    <div className="w-full h-full bg-slate-50 border border-slate-100 rounded-2xl p-5 flex flex-col justify-between font-sans shadow-inner">
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-blue-500 animate-ping" />
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">User Input (Typing...)</span>
        </div>
        <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-sm text-slate-800 text-sm min-h-[80px] relative font-medium leading-relaxed">
          {text}
          <span className="w-1.5 h-4 bg-blue-600 inline-block ml-1 animate-pulse" />
        </div>
      </div>
      <div className="text-[10px] text-slate-400 text-center italic mt-4">
        You describe your goals naturally, just like speaking to an assistant.
      </div>
    </div>
  );
}

function UnderstandClip() {
  return (
    <div className="w-full h-full bg-slate-50 border border-slate-100 rounded-2xl p-5 flex flex-col justify-between font-sans shadow-inner">
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-indigo-500 animate-pulse" />
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Semantic Analysis</span>
        </div>
        
        <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-sm text-sm font-medium leading-relaxed text-slate-800">
          &quot;I need to{" "}
          <span className="bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded font-bold border border-blue-200">
            study for Biology
          </span>{" "}
          on{" "}
          <span className="bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded font-bold border border-purple-200">
            Wednesday
          </span>{" "}
          ({" "}
          <span className="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-bold border border-amber-200">
            6 hours
          </span>{" "}
          ) and go for a{" "}
          <span className="bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold border border-emerald-200">
            run
          </span>
          .&quot;
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[10px] border-b border-slate-100 pb-1.5">
            <span className="text-slate-400 font-semibold">Parsed Entity</span>
            <span className="text-slate-400 font-semibold">Classification</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700">study for Biology</span>
            <span className="text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-semibold border border-blue-100 text-[10px]">Task (Study)</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700">6 hours total</span>
            <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded font-semibold border border-amber-100 text-[10px]">Duration Est.</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700">Wednesday</span>
            <span className="text-purple-700 bg-purple-50 px-2 py-0.5 rounded font-semibold border border-purple-100 text-[10px]">Due Date</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700">run</span>
            <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-semibold border border-emerald-100 text-[10px]">Wellness (Recurring)</span>
          </div>
        </div>
      </div>
      <div className="text-[10px] text-slate-400 text-center italic mt-2">
        Our system parses your request, detecting tasks, durations, categories, and deadlines.
      </div>
    </div>
  );
}

function ScheduleClip() {
  const [step, setStep] = useState(0);

  useEffect(() => {
    let isMounted = true;
    let timeoutId: NodeJS.Timeout;

    const tick = () => {
      if (!isMounted) return;
      setStep(s => {
        const next = s + 1;
        if (next > 3) {
          timeoutId = setTimeout(() => {
            if (isMounted) {
              setStep(0);
              timeoutId = setTimeout(tick, 2000);
            }
          }, 6000);
          return s;
        } else {
          timeoutId = setTimeout(tick, 3000);
          return next;
        }
      });
    };

    timeoutId = setTimeout(tick, 2000);
    return () => {
      isMounted = false;
      clearTimeout(timeoutId);
    };
  }, []);

  const items = [
    { title: "Morning Run", time: "08:00 – 09:00", day: "Mon & Wed", type: "green" },
    { title: "Biology Study Block 1", time: "10:00 – 13:00", day: "Mon", type: "blue" },
    { title: "Biology Study Block 2", time: "14:00 – 17:00", day: "Tue", type: "blue" },
  ];

  return (
    <div className="w-full h-full bg-slate-50 border border-slate-100 rounded-2xl p-5 flex flex-col justify-between font-sans shadow-inner">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="h-3.5 w-3.5 text-emerald-500" />
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Auto-Scheduling Engine</span>
          </div>
          <span className="text-[9px] bg-slate-200/60 text-slate-500 px-2 py-0.5 rounded-full font-bold">Week View</span>
        </div>
        
        <div className="space-y-2 min-h-[160px]">
          {items.map((b, idx) => {
            const isVisible = step > idx;
            return (
              <AnimatePresence key={idx}>
                {isVisible && (
                  <motion.div
                    initial={{ opacity: 0, y: 15, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ duration: 0.4 }}
                    className="bg-white border border-slate-200 p-3 rounded-xl shadow-sm flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`h-2.5 w-2.5 rounded-full ${
                        b.type === "green" ? "bg-emerald-500" : "bg-blue-500"
                      }`} />
                      <div>
                        <p className="text-xs font-bold text-slate-800">{b.title}</p>
                        <p className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                          <Clock className="h-2.5 w-2.5" /> {b.time}
                        </p>
                      </div>
                    </div>
                    <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold border ${
                      b.type === "green" 
                        ? "bg-emerald-50 text-emerald-700 border-emerald-100" 
                        : "bg-blue-50 text-blue-700 border-blue-100"
                    }`}>
                      {b.day}
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>
            );
          })}
        </div>
      </div>
      <div className="text-[10px] text-slate-400 text-center italic mt-2">
        Task slots are placed around your busy calendar blocks and preferences.
      </div>
    </div>
  );
}

function AdjustClip() {
  return (
    <div className="w-full h-full bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-center gap-3 shadow-sm">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-slate-900">Biology revision</p>
          <span className="text-[10px] font-bold uppercase tracking-wide text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full">
            Editable
          </span>
        </div>
        <p className="text-xs text-slate-500 mt-1">Wed · 6 hours · High priority</p>
      </div>
      <div className="flex gap-2">
        <div className="flex-1 rounded-full bg-blue-600 text-white text-xs font-semibold py-2 text-center">
          Confirm schedule
        </div>
        <div className="flex-1 rounded-full border border-slate-200 text-slate-700 text-xs font-semibold py-2 text-center">
          Edit task
        </div>
      </div>
      <p className="text-[11px] text-slate-500 text-center">
        Stay in control — review before anything is locked in.
      </p>
    </div>
  );
}

function RemindClip() {
  const [notif, setNotif] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const run = () => {
      if (!isMounted) return;
      setNotif(prev => !prev);
      setTimeout(run, 3000);
    };
    const timer = setTimeout(run, 1000);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className="w-full h-full bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between font-sans text-white relative overflow-hidden shadow-2xl">
      <div className="flex flex-col items-center justify-center pt-2">
        <span className="text-3xl font-extralight tracking-tight text-white/90">09:55</span>
        <span className="text-[10px] font-semibold text-slate-400 tracking-wide uppercase mt-1">Monday, October 15</span>
      </div>

      <div className="flex-1 flex items-center justify-center min-h-[140px] px-2">
        <AnimatePresence>
          {notif && (
            <motion.div
              initial={{ opacity: 0, y: -40, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.9 }}
              transition={{ type: "spring", stiffness: 200, damping: 20 }}
              className="w-full bg-white/10 backdrop-blur-xl border border-white/15 p-4 rounded-2xl shadow-xl flex gap-3.5 text-slate-200"
            >
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shrink-0 shadow-md">
                <Bell className="h-4.5 w-4.5 text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-white">Schedule Responsibility</span>
                  <span className="text-[9px] text-white/40">now</span>
                </div>
                <h5 className="text-xs font-bold text-white mt-1">Biology study time starts in 5m!</h5>
                <p className="text-[10px] text-slate-300 leading-normal mt-0.5">Focus mode activated. Slack and other notifications muted for 2 hours.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="text-[10px] text-slate-400 text-center italic">
        Smart nudge notifications keep you aligned and minimize distractions.
      </div>
    </div>
  );
}

/* ─── Companion Robot Mascot Component ─── */
function CompanionRobot() {
  const robotRef = useRef<HTMLDivElement>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [eyeExpr, setEyeExpr] = useState<'normal' | 'happy' | 'blink'>('normal');
  const [isWaving, setIsWaving] = useState(false);
  const [center, setCenter] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      setMousePos({ x: e.clientX, y: e.clientY });
    };
    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, []);

  useEffect(() => {
    const updateCenter = () => {
      if (!robotRef.current) return;
      const rect = robotRef.current.getBoundingClientRect();
      setCenter({
        x: rect.left + rect.width / 2 + window.scrollX,
        y: rect.top + rect.height / 2 + window.scrollY
      });
    };

    updateCenter();
    const timer = setTimeout(updateCenter, 500);

    window.addEventListener('resize', updateCenter);
    window.addEventListener('scroll', updateCenter);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', updateCenter);
      window.removeEventListener('scroll', updateCenter);
    };
  }, []);

  useEffect(() => {
    const blinkInterval = setInterval(() => {
      if (eyeExpr === 'normal') {
        setEyeExpr('blink');
        setTimeout(() => setEyeExpr('normal'), 150);
      }
    }, 4000);
    return () => clearInterval(blinkInterval);
  }, [eyeExpr]);

  useEffect(() => {
    let isMounted = true;
    const waveLoop = () => {
      if (!isMounted) return;
      setIsWaving(true);
      setTimeout(() => {
        if (isMounted) setIsWaving(false);
      }, 1500);
      setTimeout(waveLoop, 10000);
    };
    const waveTimer = setTimeout(waveLoop, 4000);
    return () => {
      isMounted = false;
      clearTimeout(waveTimer);
    };
  }, []);

  useEffect(() => {
    if (isWaving) {
      setEyeExpr('happy');
      const timer = setTimeout(() => setEyeExpr('normal'), 1500);
      return () => clearTimeout(timer);
    }
  }, [isWaving]);

  const [eyeOffset, setEyeOffset] = useState({ x: 0, y: 0 });
  const [headRotate, setHeadRotate] = useState(0);

  useEffect(() => {
    if (center.x === 0 && center.y === 0) return;

    const dx = mousePos.x - (center.x - window.scrollX);
    const dy = mousePos.y - (center.y - window.scrollY);
    const angle = Math.atan2(dy, dx);

    const dist = Math.min(Math.sqrt(dx * dx + dy * dy), 300);
    const factor = dist / 300;

    setEyeOffset({
      x: Math.cos(angle) * 4 * factor,
      y: Math.sin(angle) * 2.5 * factor
    });

    const deg = (angle * 180) / Math.PI;
    let headAngle = deg;
    if (headAngle > 90) headAngle = 180 - headAngle;
    if (headAngle < -90) headAngle = -180 - headAngle;
    setHeadRotate(Math.max(-12, Math.min(12, headAngle / 4)));
  }, [mousePos, center]);

  return (
    <div ref={robotRef} className="w-full h-full select-none relative flex flex-col items-center">
      <motion.div
        animate={{ y: [0, -8, 0] }}
        transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
        className="w-full h-full relative"
      >
        <svg viewBox="0 0 100 130" className="w-full h-full drop-shadow-luxury">
          <defs>
            <linearGradient id="bodyGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="60%" stopColor="#e2e8f0" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <linearGradient id="metalGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#1d4ed8" />
            </linearGradient>
            <radialGradient id="eyeGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="100%" stopColor="#0891b2" stopOpacity="0.2" />
            </radialGradient>
            <filter id="glow">
              <feGaussianBlur stdDeviation="1.5" result="coloredBlur"/>
              <feMerge>
                <feMergeNode in="coloredBlur"/>
                <feMergeNode in="SourceGraphic"/>
              </feMerge>
            </filter>
          </defs>

          <path d="M 50 30 Q 50 15 55 12" stroke="#94a3b8" strokeWidth="2.5" fill="none" />
          <motion.circle 
            cx="55" cy="12" r="3.5" 
            fill="#22d3ee" 
            filter="url(#glow)"
            animate={{ opacity: [0.5, 1, 0.5] }}
            transition={{ duration: 2, repeat: Infinity }}
          />

          <motion.g
            animate={{ 
              x: [0, -3, 0],
              y: [0, 2, 0]
            }}
            transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
          >
            <rect x="18" y="65" width="6" height="12" rx="3" fill="#cbd5e1" />
            <circle cx="21" cy="79" r="3.5" fill="#3b82f6" />
          </motion.g>

          <motion.g
            animate={isWaving ? {
              rotate: [0, -20, 10, -20, 10, 0],
              y: [0, -5, -5, -5, -5, 0],
              x: [0, 2, 2, 2, 2, 0]
            } : {
              x: [0, 3, 0],
              y: [0, 2, 0]
            }}
            transition={isWaving ? { duration: 1.2, ease: "easeInOut" } : { duration: 3, repeat: Infinity, ease: "easeInOut", delay: 0.5 }}
            className="origin-[75px_70px]"
          >
            <rect x="76" y="65" width="6" height="12" rx="3" fill="#cbd5e1" />
            <circle cx="79" cy="79" r="3.5" fill="#3b82f6" />
          </motion.g>

          <g style={{ transform: `rotate(${headRotate}deg)`, transformOrigin: '50px 70px', transition: 'transform 0.15s ease-out' }}>
            <rect x="30" y="28" width="40" height="34" rx="16" fill="url(#bodyGrad)" stroke="#94a3b8" strokeWidth="1.5" />
            <rect x="36" y="36" width="28" height="18" rx="8" fill="#0f172a" />
            <path d="M 38 40 Q 50 38 62 40" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" opacity="0.15" fill="none" />
            
            <g style={{ transform: `translate(${eyeOffset.x}px, ${eyeOffset.y}px)`, transition: 'transform 0.1s ease-out' }}>
              {eyeExpr === 'normal' && (
                <>
                  <circle cx="45" cy="45" r="3" fill="#22d3ee" filter="url(#glow)" />
                  <circle cx="55" cy="45" r="3" fill="#22d3ee" filter="url(#glow)" />
                </>
              )}
              {eyeExpr === 'happy' && (
                <>
                  <path d="M 42 47 Q 45 42 48 47" stroke="#22d3ee" strokeWidth="2" strokeLinecap="round" fill="none" filter="url(#glow)" />
                  <path d="M 52 47 Q 55 42 58 47" stroke="#22d3ee" strokeWidth="2" strokeLinecap="round" fill="none" filter="url(#glow)" />
                </>
              )}
              {eyeExpr === 'blink' && (
                <>
                  <line x1="42" y1="45" x2="48" y2="45" stroke="#22d3ee" strokeWidth="1.5" strokeLinecap="round" filter="url(#glow)" />
                  <line x1="52" y1="45" x2="58" y2="45" stroke="#22d3ee" strokeWidth="1.5" strokeLinecap="round" filter="url(#glow)" />
                </>
              )}
            </g>

            <rect x="45" y="60" width="10" height="8" rx="2" fill="#64748b" />
            <rect x="26" y="66" width="48" height="42" rx="16" fill="url(#bodyGrad)" stroke="#94a3b8" strokeWidth="1.5" />
            
            <rect x="34" y="74" width="32" height="18" rx="6" fill="#f1f5f9" />
            <circle cx="40" cy="83" r="2" fill="#3b82f6" />
            <circle cx="46" cy="83" r="2" fill="#10b981" />
            <line x1="52" y1="83" x2="62" y2="83" stroke="#cbd5e1" strokeWidth="2" strokeLinecap="round" />
            <path d="M 38 90 L 44 90 L 46 86 L 48 94 L 50 90 L 62 90" stroke="#3b82f6" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" fill="none" />

            <ellipse cx="50" cy="109" rx="8" ry="3" fill="#64748b" />
            <motion.path 
              d="M 45 111 L 40 123 L 60 123 L 55 111 Z" 
              fill="url(#metalGrad)" 
              filter="url(#glow)"
              opacity="0.8"
              animate={{ 
                scaleY: [1, 1.25, 1],
                y: [0, 0.5, 0]
              }}
              transition={{ duration: 0.8, repeat: Infinity, ease: "easeInOut" }}
              className="origin-top"
            />
          </g>
        </svg>
      </motion.div>
    </div>
  );
}

/* ─── Glowing Proximity Grid Backdrop ─── */
function GlowingGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mouseRef = useRef({ x: -1000, y: -1000 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    let width = window.innerWidth;
    let height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const handleResize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.scale(dpr, dpr);
    };

    const handleMouseMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY };
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('mousemove', handleMouseMove);

    let animationFrameId: number;
    const spacing = 36; // Spacing for clean 2D mesh
    const maxDist = 120; // 120px hover radius

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      const cols = Math.ceil(width / spacing) + 1;
      const rows = Math.ceil(height / spacing) + 1;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const px = c * spacing;
          const py = r * spacing;

          const dx = px - mouseRef.current.x;
          const dy = py - mouseRef.current.y;
          const dist = Math.sqrt(dx * dx + dy * dy);

          let dotColor = 'rgba(148, 163, 184, 0.75)'; // Slate 400
          let dotRadius = 1.8;

          if (dist < maxDist) {
            const factor = (maxDist - dist) / maxDist;
            const easeFactor = Math.sin(factor * Math.PI / 2);

            // Scale up and turn blue to simulate "rising" up towards viewport
            if (factor > 0.2) {
              dotColor = 'rgba(37, 99, 235, 1.0)'; // Royal Blue 600
              dotRadius = 1.8 + easeFactor * 2.7; // scales up to 4.5px

              // Enable a gorgeous glowing bloom effect for active blue dots
              ctx.shadowBlur = 10;
              ctx.shadowColor = 'rgba(37, 99, 235, 0.85)';
            }
          }

          ctx.beginPath();
          ctx.arc(px, py, dotRadius, 0, Math.PI * 2);
          ctx.fillStyle = dotColor;
          ctx.fill();

          // Reset shadow so standard slate dots remain clean and crisp
          ctx.shadowBlur = 0;
        }
      }

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <canvas 
      ref={canvasRef} 
      className="absolute inset-0 w-full h-full z-0 pointer-events-none"
    />
  );
}
