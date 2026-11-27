export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type Day = (typeof DAYS)[number];

export interface CampaignSettings {
  timezone: string;
  days: Day[];
  startTime: string; // HH:mm, local to `timezone`
  endTime: string;
  dailyLimit: number;
  stopOnReply: boolean;
  trackOpens: boolean;
  trackClicks: boolean;
}

/** Stop-on-bounce and stop-on-unsubscribe are not settings: the engine always enforces them. */
export function defaultSettings(timezone = 'UTC'): CampaignSettings {
  return {
    timezone, days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], startTime: '09:00', endTime: '17:00',
    dailyLimit: 30, stopOnReply: true, trackOpens: false, trackClicks: false,
  };
}

export function validateSettings(s: CampaignSettings): string[] {
  const errors: string[] = [];
  if (s.days.length === 0) errors.push('Choose at least one sending day.');
  if (s.startTime >= s.endTime) errors.push('The end time must be after the start time.');
  if (!Number.isInteger(s.dailyLimit) || s.dailyLimit < 1) errors.push('Set a daily limit of at least 1 email.');
  if (s.dailyLimit > 500) errors.push('A daily limit above 500 per campaign needs more mailboxes. Lower it or add mailboxes.');
  return errors;
}

export function scheduleSummary(s: CampaignSettings): string[] {
  const days = s.days.length === 7 ? 'Every day'
    : s.days.length === 5 && !s.days.includes('Sat') && !s.days.includes('Sun') ? 'Mon to Fri'
    : s.days.join(', ') || 'No days';
  return [days, `${s.startTime} to ${s.endTime}`, s.timezone, `${s.dailyLimit} emails a day`];
}
