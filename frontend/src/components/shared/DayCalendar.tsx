'use client';

import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  buildMonthGrid,
  buildForwardYearRange,
  clampDayInMonth,
  getMonthLabel,
  getMonthShortLabels,
  getTodayString,
  getWeekdayLabels,
  getYearRangeStartForYear,
  hasMarkedInMonth,
  hasMarkedInYear,
  parseDateString,
  toDateString,
} from '@/lib/date';

type CalendarView = 'days' | 'months' | 'years';

type DayCalendarProps = {
  selectedDate: string;
  onSelectDate: (date: string) => void;
  /** Dates (YYYY-MM-DD) that have at least one item — shown as a dot. */
  markedDates?: Set<string>;
  className?: string;
};

export default function DayCalendar({
  selectedDate,
  onSelectDate,
  markedDates,
  className = '',
}: DayCalendarProps) {
  const today = getTodayString();
  const todayDate = useMemo(() => parseDateString(today), [today]);
  const currentYear = todayDate.getFullYear();

  const parsed = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    return { year: y, month: m - 1, day: d };
  }, [selectedDate]);

  const [viewMode, setViewMode] = React.useState<CalendarView>('days');
  const [viewYear, setViewYear] = React.useState(parsed.year);
  const [viewMonth, setViewMonth] = React.useState(parsed.month);
  const [yearRangeStart, setYearRangeStart] = React.useState(() =>
    getYearRangeStartForYear(parsed.year, currentYear)
  );

  React.useEffect(() => {
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
  }, [parsed.year, parsed.month]);

  const weeks = useMemo(
    () => buildMonthGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const yearOptions = useMemo(
    () => buildForwardYearRange(yearRangeStart, 12),
    [yearRangeStart]
  );

  const canGoPrevYear = viewYear > currentYear;
  const canGoPrevYearRange = yearRangeStart > currentYear;

  const goToPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goToNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToPrevYear = () => {
    if (canGoPrevYear) setViewYear((y) => Math.max(currentYear, y - 1));
  };
  const goToNextYear = () => setViewYear((y) => y + 1);

  const goToPrevYearRange = () => {
    if (canGoPrevYearRange) {
      setYearRangeStart((s) => Math.max(currentYear, s - 12));
    }
  };
  const goToNextYearRange = () => setYearRangeStart((s) => s + 12);

  const goToToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setYearRangeStart(getYearRangeStartForYear(now.getFullYear(), currentYear));
    setViewMode('days');
    onSelectDate(today);
  };

  const openMonthsView = () => {
    setViewYear(parsed.year);
    setViewMode('months');
  };

  const openYearsView = () => {
    setYearRangeStart(getYearRangeStartForYear(viewYear, currentYear));
    setViewMode('years');
  };

  const handleSelectMonth = (month: number) => {
    setViewMonth(month);
    setViewYear(viewYear);
    setViewMode('days');

    if (parsed.year === viewYear && parsed.month === month) return;

    const day = clampDayInMonth(viewYear, month, parsed.day);
    onSelectDate(toDateString(new Date(viewYear, month, day)));
  };

  const handleSelectYear = (year: number) => {
    setViewYear(year);
    setViewMode('months');
  };

  const headerLabel =
    viewMode === 'days'
      ? getMonthLabel(viewYear, viewMonth)
      : viewMode === 'months'
        ? String(viewYear)
        : `${yearOptions[0]} – ${yearOptions[yearOptions.length - 1]}`;

  const handleHeaderClick = () => {
    if (viewMode === 'days') openMonthsView();
    else if (viewMode === 'months') openYearsView();
  };

  const handlePrev = () => {
    if (viewMode === 'days') goToPrevMonth();
    else if (viewMode === 'months' && canGoPrevYear) goToPrevYear();
    else if (viewMode === 'years' && canGoPrevYearRange) goToPrevYearRange();
  };

  const handleNext = () => {
    if (viewMode === 'days') goToNextMonth();
    else if (viewMode === 'months') goToNextYear();
    else goToNextYearRange();
  };

  const prevLabel =
    viewMode === 'days'
      ? 'Previous month'
      : viewMode === 'months'
        ? 'Previous year'
        : 'Previous years';

  const nextLabel =
    viewMode === 'days'
      ? 'Next month'
      : viewMode === 'months'
        ? 'Next year'
        : 'Next years';

  return (
    <div
      className={`bg-white border border-slate-200 rounded-3xl p-5 shadow-sm ${className}`}
    >
      <div className="flex items-center justify-between mb-4">
        <button
          type="button"
          onClick={handleHeaderClick}
          className="font-sans font-bold text-sm text-slate-900 hover:text-blue-600 transition-colors cursor-pointer text-left"
          title={
            viewMode === 'days'
              ? 'Pick a month'
              : viewMode === 'months'
                ? 'Pick a year'
                : undefined
          }
        >
          {headerLabel}
          {viewMode !== 'years' && (
            <span className="block text-[10px] font-medium text-slate-400 mt-0.5">
              {viewMode === 'days' ? 'Tap to pick month' : 'Tap to pick year'}
            </span>
          )}
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={goToToday}
            className="px-2.5 py-1 text-[10px] font-semibold text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
          >
            Today
          </button>
          {viewMode === 'years' && (
            <button
              type="button"
              onClick={() => setViewMode('months')}
              className="px-2.5 py-1 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Back
            </button>
          )}
          <button
            type="button"
            onClick={handlePrev}
            disabled={
              (viewMode === 'months' && !canGoPrevYear) ||
              (viewMode === 'years' && !canGoPrevYearRange)
            }
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            aria-label={prevLabel}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleNext}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
            aria-label={nextLabel}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {viewMode === 'days' && (
        <>
          <div className="grid grid-cols-7 gap-1 mb-1">
            {getWeekdayLabels().map((label) => (
              <div
                key={label}
                className="text-center text-[10px] font-semibold uppercase tracking-wider text-slate-400 py-1"
              >
                {label}
              </div>
            ))}
          </div>

          <div className="space-y-1">
            {weeks.map((week, weekIdx) => (
              <div key={weekIdx} className="grid grid-cols-7 gap-1">
                {week.map((date, dayIdx) => {
                  if (!date) {
                    return <div key={dayIdx} className="aspect-square" />;
                  }

                  const dateStr = toDateString(date);
                  const isSelected = dateStr === selectedDate;
                  const isToday = dateStr === today;
                  const hasItems = markedDates?.has(dateStr);

                  return (
                    <button
                      key={dayIdx}
                      type="button"
                      onClick={() => onSelectDate(dateStr)}
                      className={`aspect-square rounded-xl text-xs font-semibold flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white shadow-sm'
                          : isToday
                            ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                            : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span>{date.getDate()}</span>
                      {hasItems && (
                        <span
                          className={`h-1 w-1 rounded-full ${
                            isSelected ? 'bg-white/90' : 'bg-blue-500'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </>
      )}

      {viewMode === 'months' && (
        <div className="grid grid-cols-3 gap-2">
          {getMonthShortLabels().map((label, month) => {
            const isSelected = parsed.year === viewYear && parsed.month === month;
            const isCurrentMonth =
              todayDate.getFullYear() === viewYear &&
              todayDate.getMonth() === month;
            const hasItems = hasMarkedInMonth(markedDates, viewYear, month);

            return (
              <button
                key={label}
                type="button"
                onClick={() => handleSelectMonth(month)}
                className={`py-3 rounded-xl text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-blue-600 text-white shadow-sm'
                    : isCurrentMonth
                      ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                      : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{label}</span>
                {hasItems && (
                  <span
                    className={`h-1 w-1 rounded-full ${
                      isSelected ? 'bg-white/90' : 'bg-blue-500'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {viewMode === 'years' && (
        <div className="grid grid-cols-3 gap-2">
          {yearOptions.map((year) => {
            const isSelected = parsed.year === year;
            const isCurrentYear = todayDate.getFullYear() === year;
            const hasItems = hasMarkedInYear(markedDates, year);

            return (
              <button
                key={year}
                type="button"
                onClick={() => handleSelectYear(year)}
                className={`py-3 rounded-xl text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-blue-600 text-white shadow-sm'
                    : isCurrentYear
                      ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                      : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{year}</span>
                {hasItems && (
                  <span
                    className={`h-1 w-1 rounded-full ${
                      isSelected ? 'bg-white/90' : 'bg-blue-500'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
