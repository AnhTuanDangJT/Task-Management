'use client';

import React, { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { motion, AnimatePresence, useScroll, useMotionValueEvent } from 'framer-motion';
import { ArrowDown, Calendar, Sparkles, Clock, CheckCircle2, MessageSquare, Bell } from 'lucide-react';
import ScenarioPreview from '@/components/landing/ScenarioPreview';
import Balance from '@/components/landing/Balance';

const STEPS = [
  { num: '01', title: 'Chat', desc: 'Describe your tasks in plain language: exams, deadlines, workouts, anything.', icon: MessageSquare },
  { num: '02', title: 'Understand', desc: 'We parse deadlines, estimate durations, and map priorities automatically.', icon: Sparkles },
  { num: '03', title: 'Schedule', desc: 'Optimal time blocks are generated around your availability and preferences.', icon: Calendar },
  { num: '04', title: 'Adjust', desc: 'Edit tasks anytime, confirm schedule blocks, and stay in control of your plan.', icon: CheckCircle2 },
];

// A step waits until it is a quarter of the way up the screen. Its text arrives first, then its animation box.
const slideIn = (from: number, delay: number) => ({
  hidden: { opacity: 0, x: from, y: 40 },
  shown: { opacity: 1, x: 0, y: 0, transition: { duration: 0.7, delay, ease: [0.16, 1, 0.3, 1] as const } },
});

export default function Sections() {
  return (
    <div className="border-t border-slate-200 bg-white">
        <ScenarioPreview />

        <HowItWorks />

        <Balance />
    </div>
  );
}

const CLIPS = [ChatClip, UnderstandClip, ScheduleClip, AdjustClip];

// Pinning needs room for a heading and a whole step, and it is movement, so it is off for reduced motion.
const PINNED_QUERY = '(min-width: 1024px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)';
const watchPinned = (onChange: () => void) => {
  const query = window.matchMedia(PINNED_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

function StepsHeading() {
  return (
    <div className="mb-10">
      <h2 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
        Four <span className="text-blue-600">Simple Steps</span>
      </h2>
      <p className="mt-3 max-w-lg text-slate-600">
        No forms, no dragging. Just describe what you need to do and we handle the rest.
      </p>
    </div>
  );
}

function StepCopy({ index }: { index: number }) {
  const { title, desc, icon: Icon } = STEPS[index];
  return (
    <>
      <p className="text-sm font-semibold text-blue-600">Step {index + 1}</p>
      <h3 className="flex items-center gap-3 text-2xl font-semibold text-slate-900">
        <Icon className="h-7 w-7 shrink-0 text-blue-600" strokeWidth={1.75} />
        {title}
      </h3>
      <p className="max-w-md leading-relaxed text-slate-600">{desc}</p>
    </>
  );
}

// Desktop: the section holds still and scrolling moves from one step to the next, forwards or back.
function PinnedSteps() {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const { scrollYProgress } = useScroll({ target: track, offset: ['start 64px', 'end end'] });
  useMotionValueEvent(scrollYProgress, 'change', (progress) => {
    setActive(Math.max(0, Math.min(STEPS.length - 1, Math.floor(progress * STEPS.length))));
  });

  const goTo = (index: number) => {
    const el = track.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 64;
    const distance = el.offsetHeight - (window.innerHeight - 64);
    window.scrollTo({ top: top + (distance * (index + 0.5)) / STEPS.length, behavior: 'smooth' });
  };

  // An instant jump, so the other steps do not flash past on the way.
  const skip = () => {
    const el = track.current;
    if (el) window.scrollTo({ top: el.getBoundingClientRect().bottom + window.scrollY - 64, behavior: 'instant' });
  };

  const Clip = CLIPS[active];

  return (
    <div ref={track} style={{ height: `${STEPS.length * 75}vh` }}>
      <div className="sticky top-16 mx-auto flex h-[calc(100dvh-4rem)] w-full max-w-6xl flex-col justify-center px-5">
        <div className="flex items-end justify-between gap-6">
          <StepsHeading />
          <button
            type="button"
            onClick={skip}
            className="mb-10 flex shrink-0 items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:text-blue-600 hover:ring-blue-600 active:scale-[0.98]"
          >
            Skip steps
            <ArrowDown className="h-4 w-4" />
          </button>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={active}
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -40 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="grid grid-cols-12 items-center gap-8"
          >
            <div className="col-span-5 space-y-5">
              <StepCopy index={active} />
            </div>
            <div className="col-span-7 flex h-[320px] items-center justify-center">
              <div className="h-full w-full max-w-[520px]">
                <Clip />
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
        <div className="mt-8 flex gap-3">
          {STEPS.map((step, index) => (
            <button
              key={step.num}
              type="button"
              onClick={() => goTo(index)}
              aria-current={index === active ? 'step' : undefined}
              className="group flex-1 text-left"
            >
              <span className={`block h-1 rounded-full transition-colors ${index <= active ? 'bg-blue-600' : 'bg-slate-200'}`} />
              <span className={`mt-2 block text-sm font-medium ${index === active ? 'text-slate-900' : 'text-slate-500'} group-hover:text-blue-600`}>
                {index + 1}. {step.title}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Phones, short screens and reduced motion: all four steps, each arriving as you reach it.
function StackedSteps() {
  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-24">
      <StepsHeading />
      <div className="space-y-16">
        {STEPS.map((step, index) => {
          const Clip = CLIPS[index];
          const from = index % 2 === 0 ? -60 : 60;
          return (
            <motion.div
              key={step.num}
              initial="hidden"
              whileInView="shown"
              viewport={{ once: true, margin: '0px 0px -25% 0px' }}
              className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12"
            >
              <motion.div variants={slideIn(from, 0)} className="space-y-5 lg:col-span-5">
                <StepCopy index={index} />
              </motion.div>
              <motion.div variants={slideIn(-from, 0.25)} className="flex h-[320px] items-center justify-center lg:col-span-7">
                <div className="h-full w-full max-w-[520px]">
                  <Clip />
                </div>
              </motion.div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

function HowItWorks() {
  const pinned = useSyncExternalStore(watchPinned, () => window.matchMedia(PINNED_QUERY).matches, () => false);
  return (
    <section id="how-it-works" className="relative scroll-mt-16">
      {pinned ? <PinnedSteps /> : <StackedSteps />}
    </section>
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
              className="w-full bg-[#fff]/10 backdrop-blur-xl border border-white/15 p-4 rounded-2xl shadow-xl flex gap-3.5 text-slate-200"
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
