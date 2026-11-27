import { Check } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';

const ROWS = [
  { when: 'A lead replies after a follow-up is scheduled', us: ['Follow-up cancelled before it sends', 'Checked again at send time'], mm: 'Sends unless you remove them in time', sheet: 'Sends unless you remember' },
  { when: 'A lead unsubscribes mid-sequence', us: ['Stopped everywhere, immediately', 'Applies to the whole workspace'], mm: 'Often stops only that campaign', sheet: 'Depends on someone updating the sheet' },
  { when: 'A worker crashes while sending', us: ['Resumes without a duplicate', 'Each lead’s progress is saved'], mm: 'May skip or resend', sheet: 'You find out later' },
  { when: 'Sending hours', us: ['Lead’s time zone, daylight saving aware', 'Weekends and windows respected'], mm: 'Often one fixed time zone', sheet: 'Whenever you press send' },
  { when: 'Open tracking', us: ['Labelled as an estimate', 'Off unless you turn it on'], mm: 'Usually shown as fact', sheet: 'Not tracked' },
  { when: 'A variable like {{company}} is empty', us: ['Send is blocked and you are told', 'Fallbacks are required'], mm: 'May send the blank or the raw tag', sheet: 'You spot it, or you do not' },
];

export function Comparison() {
  return (
    <div>
      <div className="overflow-x-auto rounded-[28px] border border-line bg-surface shadow-card">
        <table className="w-full min-w-[820px] border-collapse text-left">
          <caption className="sr-only">How NiansMail is designed to behave compared with what simple tools commonly do</caption>
          <thead>
            <tr>
              <td className="w-[26%] p-0" />
              <th scope="col" className="w-[30%] bg-sunken px-6 pb-4 pt-6 align-bottom">
                <span className="inline-flex items-center gap-2.5 rounded-full bg-gradient-to-r from-brand-700 to-brand-500 py-2 pl-2.5 pr-4 text-sm font-semibold text-white"><LogoMark className="size-5" />NiansMail</span>
              </th>
              <th scope="col" className="px-6 pb-4 pt-6 align-bottom text-[15px] font-medium text-ink-2">Basic mail-merge tools</th>
              <th scope="col" className="px-6 pb-4 pt-6 align-bottom text-[15px] font-medium text-ink-2">Spreadsheets and manual follow-ups</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.when} className="border-t border-line">
                <th scope="row" className="px-6 py-6 align-top font-display text-[22px] font-normal leading-[1.2] tracking-[-0.01em]">{r.when}</th>
                <td className="bg-sunken px-6 py-6 align-top">
                  <span className="flex gap-3"><Check className="mt-0.5 size-5 shrink-0 rounded-full bg-ink p-1 text-canvas" aria-hidden /><span><span className="block font-semibold leading-snug">{r.us[0]}</span><span className="mt-1 block text-sm text-ink-2">{r.us[1]}</span></span></span>
                </td>
                <td className="px-6 py-6 align-top text-ink-2">{r.mm}</td>
                <td className="px-6 py-6 align-top text-ink-2">{r.sheet}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 max-w-3xl text-sm text-ink-3">The NiansMail column describes how it is designed to behave; the sequence engine is still being built. The other columns describe what simple tools commonly do, not any specific product.</p>
    </div>
  );
}
