export function focusTimeMarks(session) {
  if (!['COMPLETED', 'EARLY_COMPLETED'].includes(session.status) || !(session.plannedDuration > 0)) return 0;
  const fraction = Math.min(1, Math.max(0, (session.actualDuration ?? 0) / session.plannedDuration));
  return Math.round(fraction * 100) / 10;
}
