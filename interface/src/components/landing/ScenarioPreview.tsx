'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Logo from '@/components/shared/Logo';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

type Entry = { day: string; time: string; title: string; state?: 'new' | 'offered' | 'leaving' };

// Plans already in the sample week, so each message has something to change.
const WEEK: Entry[] = [
  { day: 'Mon', time: '10am', title: 'Lecture' },
  { day: 'Tue', time: '1pm', title: 'Team sync' },
  { day: 'Fri', time: '5pm', title: 'Gym' },
];

const SCENARIOS: { id: string; name: string; message: string; reply: string; choices?: string[]; week: Entry[] }[] = [
  {
    id: 'add',
    name: 'Add a plan',
    message: 'study biology Thursday 2pm for 2 hours',
    reply: "Added 'Study biology': Thu at 2pm (2 h).",
    week: [...WEEK, { day: 'Thu', time: '2pm', title: 'Study biology', state: 'new' }],
  },
  {
    id: 'free',
    name: 'Find free time',
    message: 'when am I free for 2 hours this week?',
    reply: 'You are free Wed at 9am and Sat at 1pm. Reply with a number to book one.',
    choices: ['1', '2'],
    week: [
      ...WEEK,
      { day: 'Wed', time: '9am', title: 'Free 2 h', state: 'offered' },
      { day: 'Sat', time: '1pm', title: 'Free 2 h', state: 'offered' },
    ],
  },
  {
    id: 'move',
    name: 'Move a plan',
    message: 'move gym to Sunday 4pm',
    reply: "Change 'Gym' (Fri at 5pm): move it to Sun at 4pm?",
    choices: ['Yes', 'No'],
    week: [
      ...WEEK.filter((entry) => entry.title !== 'Gym'),
      { day: 'Fri', time: '5pm', title: 'Gym', state: 'leaving' },
      { day: 'Sun', time: '4pm', title: 'Gym', state: 'offered' },
    ],
  },
];

const ENTRY_STYLE = {
  saved: 'bg-white text-slate-700 ring-1 ring-slate-200',
  new: 'bg-blue-600 text-white',
  offered: 'border-2 border-dashed border-blue-500 bg-blue-50 text-blue-800',
  leaving: 'bg-slate-100 text-slate-500 line-through',
};

export default function ScenarioPreview() {
  const [activeId, setActiveId] = useState(SCENARIOS[0].id);
  const active = SCENARIOS.find((s) => s.id === activeId) ?? SCENARIOS[0];

  return (
    <section id="sample-week" className="mx-auto max-w-6xl scroll-mt-16 px-5 py-24">
      <h2 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">One message, and your week changes</h2>
      <p className="mt-3 max-w-md text-slate-600">Pick a message to see what happens to a sample week.</p>

      <div className="mt-10 grid gap-5 lg:grid-cols-[0.8fr_1.6fr]">
        <div className="flex flex-col gap-3">
          {SCENARIOS.map((scenario) => {
            const selected = scenario.id === active.id;
            return (
              <button
                key={scenario.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setActiveId(scenario.id)}
                className={`relative flex-1 rounded-3xl px-6 py-5 text-left transition active:scale-[0.99] ${
                  selected ? 'text-white' : 'bg-slate-100 text-slate-900 hover:bg-slate-200/70'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId="scenario-highlight"
                    className="absolute inset-0 rounded-3xl bg-slate-900 dark:bg-slate-700"
                    transition={{ type: 'spring', stiffness: 300, damping: 32 }}
                  />
                )}
                <span className="relative block text-lg font-semibold">{scenario.name}</span>
                <span className={`relative mt-1 block text-sm ${selected ? 'text-slate-300' : 'text-slate-600'}`}>
                  &ldquo;{scenario.message}&rdquo;
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col rounded-3xl bg-slate-50 p-5 ring-1 ring-slate-200 sm:p-7">
          <AnimatePresence mode="wait">
            <motion.div
              key={active.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="flex flex-1 flex-col"
              aria-live="polite"
            >
              <p className="ml-auto w-fit max-w-[85%] rounded-3xl bg-slate-900 dark:bg-slate-700 px-5 py-2.5 text-sm text-white">
                {active.message}
              </p>
              <div className="mt-3 flex items-start gap-3">
                <Logo className="mt-1 h-8 w-8 shrink-0" />
                <div>
                  <p className="rounded-3xl bg-white px-5 py-2.5 text-sm leading-relaxed text-slate-800 ring-1 ring-slate-200">
                    {active.reply}
                  </p>
                  {active.choices && (
                    <p className="mt-2 flex gap-2">
                      {active.choices.map((choice) => (
                        <span key={choice} className="rounded-full bg-white px-4 py-1 text-sm font-medium text-blue-700 ring-1 ring-blue-200">
                          {choice}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
              </div>

              <ul className="mt-auto grid gap-2 pt-8 md:grid-cols-7">
                {DAYS.map((day) => (
                  <li key={day} className="flex gap-3 rounded-2xl bg-slate-200/50 p-2 md:min-h-36 md:flex-col md:gap-2">
                    <span className="w-9 py-1 text-xs font-semibold text-slate-600 md:w-auto md:text-center">{day}</span>
                    <span className="flex flex-1 flex-col gap-2 md:flex-none">
                      {active.week
                        .filter((entry) => entry.day === day)
                        .map((entry) => (
                          <span key={entry.title} className={`rounded-xl px-2 py-1.5 text-xs leading-tight ${ENTRY_STYLE[entry.state ?? 'saved']}`}>
                            <span className="block font-semibold">{entry.time}</span>
                            {entry.title}
                          </span>
                        ))}
                    </span>
                  </li>
                ))}
              </ul>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
