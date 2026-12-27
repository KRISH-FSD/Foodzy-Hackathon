import {LanguageProvider} from '@/components/Language';
import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Twiggy Genie — MCP-Native AI Food Ordering',
  description:
    'Order food safely from any AI assistant or Twiggy Genie over Streamable HTTP MCP with deterministic diet, allergen, and confirmation guardrails.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased" suppressHydrationWarning><LanguageProvider>{children}</LanguageProvider></body>
    </html>
  );
}
