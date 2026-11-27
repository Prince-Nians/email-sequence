'use client';

import { FileText, PenLine } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';

const OPTIONS = [
  { href: '/campaigns/new', icon: PenLine, title: 'Start from scratch', text: 'Build the sequence step by step with emails, waits and if/else branches.' },
  { href: '/templates', icon: FileText, title: 'Use a template', text: 'Begin with a saved email or a ready-made sequence.' },
];

export function CreateCampaign({ label = 'Create campaign' }: { label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{label}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Create a campaign" description="A campaign is a sequence of steps that each lead moves through on their own schedule.">
        <div className="grid gap-3 sm:grid-cols-2">
          {OPTIONS.map(({ href, icon: Icon, title, text }) => (
            <Link key={href} href={href} className="rounded-lg border border-line p-4 transition-colors hover:border-brand-500 hover:bg-brand-50/40">
              <span className="mb-3 grid size-9 place-items-center rounded-md bg-brand-50 text-brand-700"><Icon className="size-[18px]" aria-hidden /></span>
              <span className="block font-medium">{title}</span>
              <span className="mt-1 block text-sm text-ink-2">{text}</span>
            </Link>
          ))}
        </div>
      </Dialog>
    </>
  );
}
