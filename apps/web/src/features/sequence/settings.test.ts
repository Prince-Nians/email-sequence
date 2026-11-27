import { describe, expect, it } from 'vitest';
import { defaultSettings, scheduleSummary, validateSettings } from './settings';

describe('campaign settings', () => {
  it('defaults are valid and summarize cleanly', () => {
    const s = defaultSettings('Asia/Kolkata');
    expect(validateSettings(s)).toEqual([]);
    expect(scheduleSummary(s)).toEqual(['Mon to Fri', '09:00 to 17:00', 'Asia/Kolkata', '30 emails a day']);
  });
  it('rejects empty days, inverted hours and bad limits with fixable messages', () => {
    const s = { ...defaultSettings(), days: [], startTime: '18:00', dailyLimit: 0 };
    expect(validateSettings(s)).toHaveLength(3);
    expect(validateSettings({ ...defaultSettings(), dailyLimit: 900 })[0]).toMatch(/500/);
  });
});
