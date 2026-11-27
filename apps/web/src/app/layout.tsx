import type { Metadata } from 'next';
import { Hedvig_Letters_Serif, Manrope } from 'next/font/google';
import Script from 'next/script';
import { DevMailTray } from '@/components/session/dev-mail-tray';
import './globals.css';

const display = Hedvig_Letters_Serif({ subsets: ['latin'], weight: '400', variable: '--font-display-serif', display: 'swap' });
const sans = Manrope({ subsets: ['latin'], variable: '--font-sans-body', display: 'swap' });

const THEME_INIT = `try{var t=localStorage.getItem('theme');if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t}catch(e){}`;

export const metadata: Metadata = {
  title: { default: 'NiansMail', template: '%s · NiansMail' },
  description: 'Multichannel outreach with a sequence engine you can trust.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable}`} suppressHydrationWarning>
      <body>
        <Script id="theme-init" strategy="beforeInteractive">{THEME_INIT}</Script>
        {children}
        <DevMailTray />
      </body>
    </html>
  );
}
