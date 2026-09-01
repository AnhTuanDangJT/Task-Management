/** Format a schedule block's time for display (start-only or start–end). */
export function formatBlockTime(block: {
  startTime?: string | null;
  endTime?: string | null;
}): string {
  const { startTime, endTime } = block;
  if (startTime && endTime) return `${startTime} – ${endTime}`;
  if (startTime) return startTime;
  return '';
}
