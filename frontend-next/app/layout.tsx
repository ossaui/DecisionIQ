import type { Metadata } from 'next';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/red-hat-mono';
import 'material-symbols/outlined.css';
import './globals.css';
import { Providers } from '@/providers';

export const metadata: Metadata = {
  title: 'DecisionIQ — Universal Data Intelligence & Decision Engineering Platform',
  description: 'From untrusted data to trusted decisions. Statistical profiling, data trust, predictive ML, and decision engineering.',
};

const themeBootstrap = `try{var t=localStorage.getItem('diq_theme');document.documentElement.classList.toggle('dark',t!=='light')}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className="bg-light-surface text-light-on-surface dark:bg-dark-surface dark:text-dark-on-surface font-body antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
