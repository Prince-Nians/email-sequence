import type { Metadata } from 'next';
import { Hedvig_Letters_Serif, Manrope } from 'next/font/google';
import Script from 'next/script';
import { DevMailTray } from '@/components/session/dev-mail-tray';
import './globals.css';

const display = Hedvig_Letters_Serif({ subsets: ['latin'], weight: '400', variable: '--font-display-serif', display: 'swap' });
const sans = Manrope({ subsets: ['latin'], variable: '--font-sans-body', display: 'swap' });

// Light unless the visitor chose dark with the toggle. The system setting is deliberately not consulted.
const THEME_INIT = `var t='light';try{if(localStorage.getItem('theme')==='dark')t='dark'}catch(e){}document.documentElement.dataset.theme=t`;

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
