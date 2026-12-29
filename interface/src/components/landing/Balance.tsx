'use client';

import { motion } from 'framer-motion';
import { Briefcase, CalendarCheck, Heart, Moon } from 'lucide-react';

const reveal = (delay: number) => ({
  initial: { opacity: 0, y: 20 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.3 },
  transition: { duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] as const },
});

const DUE = [
  { title: 'Lab report', when: 'Monday' },
  { title: 'Essay draft', when: 'Wednesday' },
  { title: 'Biology exam', when: 'Friday' },
];

// A sample day from 9am to 6pm; widths are hours.
const DAY = [
  { label: 'Lecture', hours: 2, free: false },
  { label: 'Free', hours: 2, free: true },
  { label: 'Work', hours: 3, free: false },
  { label: 'Free', hours: 2, free: true },
];

export default function Balance() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-24">
      <h2 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
        Designed for <span className="text-blue-600">personal balance</span>
      </h2>
      <p className="mt-3 max-w-lg text-slate-600">
        Keep study, work, exercise and rest in one place, so you can see what is crowding out what.
      </p>

      <div className="mt-10 grid gap-4 md:grid-cols-6">
        <motion.article {...reveal(0)} className="rounded-3xl bg-blue-600 p-8 text-white md:col-span-4">
          <CalendarCheck className="h-7 w-7" strokeWidth={1.75} />
          <h3 className="mt-5 text-2xl font-semibold">Deadlines stay in view</h3>
          <p className="mt-2 max-w-sm text-blue-100">
            Say &ldquo;lab report due Monday&rdquo;. It stays on your list until you mark it done.
          </p>
          <ul className="mt-7 grid gap-2 sm:grid-cols-3">
            {DUE.map((item) => (
              <li key={item.title} className="rounded-2xl bg-[#fff]/15 px-4 py-3">
                <span className="block text-sm font-semibold">{item.title}</span>
                <span className="block text-xs text-blue-100">due {item.when}</span>
              </li>
            ))}
          </ul>
        </motion.article>

        <motion.article {...reveal(0.08)} className="flex flex-col rounded-3xl bg-blue-50 p-8 md:col-span-2">
          <Heart className="h-7 w-7 text-blue-600" strokeWidth={1.75} />
          <h3 className="mt-5 text-2xl font-semibold text-slate-900">Exercise gets a time</h3>
          <p className="mt-2 text-slate-600">Put it on the calendar next to everything else.</p>
          <p className="mt-auto pt-7">
            <span className="inline-block rounded-2xl bg-white px-4 py-2.5 text-sm text-slate-800 ring-1 ring-blue-100">
              gym Friday 5pm for 1 hour
            </span>
          </p>
        </motion.article>

        <motion.article {...reveal(0)} className="rounded-3xl bg-slate-100 p-8 md:col-span-2">
          <Moon className="h-7 w-7 text-blue-600" strokeWidth={1.75} />
          <h3 className="mt-5 text-2xl font-semibold text-slate-900">Rest counts too</h3>
          <p className="mt-2 text-slate-600">
            Add a quiet evening like any other plan. Repeating plans aren&apos;t supported yet.
          </p>
        </motion.article>

        <motion.article {...reveal(0.08)} className="rounded-3xl p-8 ring-1 ring-slate-200 md:col-span-4">
          <Briefcase className="h-7 w-7 text-blue-600" strokeWidth={1.75} />
          <h3 className="mt-5 text-2xl font-semibold text-slate-900">Find room to focus</h3>
          <p className="mt-2 max-w-md text-slate-600">
            Ask when you are free and it looks for gaps inside your working hours.
          </p>
          <div className="mt-7 flex gap-1.5" role="img" aria-label="A sample day with two free two-hour gaps">
            {DAY.map((part, i) => (
              <span
                key={i}
                style={{ flexGrow: part.hours }}
                className={`basis-0 rounded-xl py-3 text-center text-xs font-semibold ${
                  part.free ? 'border-2 border-dashed border-blue-500 bg-blue-50 text-blue-800' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {part.label}
              </span>
            ))}
          </div>
          <p className="mt-2 flex justify-between text-xs text-slate-500">
            <span>9am</span>
            <span>6pm</span>
          </p>
        </motion.article>
      </div>
    </section>
  );
}
