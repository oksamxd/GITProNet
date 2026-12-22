import Link from 'next/link';
import { CAMPAIGN_PROFESSIONAL_TARGET } from '@gitpronet/config';
import { SystemHealthPanel } from '@/components/health/system-health-panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function HomePage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
      <section className="rounded-xl border bg-card p-6 shadow-sm sm:p-10">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Phase 1 Foundation</Badge>
          <Badge variant="outline">India First · Multi-Country Architecture</Badge>
        </div>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          GITProNet Membership &amp; JANA Sponsorship Platform
        </h1>
        <p className="mt-3 max-w-3xl text-base text-muted-foreground">
          Digital infrastructure for professional and student registration, verification,
          self-funded and sponsored memberships, and locality-level coordination under the JANA
          Framework.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link href="/register">Start Registration (Placeholder)</Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href="/login">Member &amp; Partner Sign In</Link>
          </Button>
        </div>

        <div className="mt-6 rounded-md border bg-muted/50 p-4 text-xs text-muted-foreground">
          <strong className="text-foreground">Important Distinction:</strong> GITProNet membership,
          cooperative enrollment, and cooperative shareholding are separate statuses. Becoming a
          GITProNet member does not automatically confer cooperative shareholding, employment
          guarantees, or dividends. Campaign objective:{' '}
          {CAMPAIGN_PROFESSIONAL_TARGET.toLocaleString('en-IN')} verified professional memberships
          with one urban and one rural pilot project.
        </div>
      </section>

      <SystemHealthPanel />

      <section className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Member Workspace</CardTitle>
            <CardDescription>Professionals &amp; Students</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Profile management, verification status tracking, self-payment or sponsorship
              requests, receipts, and support cases.
            </p>
            <Button asChild variant="secondary" size="sm">
              <Link href="/member">Open Member Shell</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sponsor Workspace</CardTitle>
            <CardDescription>Individuals &amp; Organizations</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Purchase sponsorship packages, set locality or community preferences, and track
              aggregate allocation capacity without exposing private beneficiary data.
            </p>
            <Button asChild variant="secondary" size="sm">
              <Link href="/sponsor">Open Sponsor Shell</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Administrator Workspace</CardTitle>
            <CardDescription>Country, Coordinator &amp; Finance</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Member verification, country fees, geographic hierarchy management, allocation
              previews, reconciliation, and reporting.
            </p>
            <Button asChild variant="secondary" size="sm">
              <Link href="/admin">Open Admin Shell</Link>
            </Button>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
