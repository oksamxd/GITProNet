import type { Metadata } from 'next';
import { AuthProvider } from '@/components/auth/auth-provider';
import { SiteHeader } from '@/components/shell/site-header';
import './globals.css';

export const metadata: Metadata = {
  title: 'GITProNet Membership & JANA Sponsorship Platform',
  description:
    'Centralized membership registration, verification, sponsorship funding, and local coordination platform.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background font-sans text-foreground">
        <AuthProvider>
          <SiteHeader />
          <main>{children}</main>
        </AuthProvider>
      </body>
    </html>
  );
}
