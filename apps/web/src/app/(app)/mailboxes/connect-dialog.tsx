'use client';

import { Mail, Server } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';

const PROVIDERS = [
  { icon: Mail, name: 'Google Workspace or Gmail', text: 'Connect with Google sign-in. No password is shared with us.' },
  { icon: Mail, name: 'Microsoft 365 or Outlook', text: 'Connect with Microsoft sign-in.' },
  { icon: Server, name: 'Other email (SMTP and IMAP)', text: 'Use your own mail server credentials.' },
];

export function ConnectMailbox() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Connect mailbox</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Connect a mailbox" description="Choose where your sending email account lives.">
        <ul className="grid gap-2">
          {PROVIDERS.map(({ icon: Icon, name, text }) => (
            <li key={name} className="flex items-center gap-3 rounded-lg border border-line p-3 opacity-70">
              <span className="grid size-9 place-items-center rounded-md bg-sunken text-ink-2"><Icon className="size-4" aria-hidden /></span>
              <span className="flex-1"><span className="block font-medium">{name}</span><span className="block text-sm text-ink-2">{text}</span></span>
              <Badge>Not available yet</Badge>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-ink-2">Mailbox connections arrive in milestone M4. They need Google and Microsoft app credentials, which have not been set up.</p>
      </Dialog>
    </>
  );
}
