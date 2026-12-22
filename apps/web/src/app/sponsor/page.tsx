import { UserRole } from '@gitpronet/types';
import { WorkspacePlaceholder } from '@/components/shell/workspace-placeholder';

export default function SponsorWorkspacePage(): React.JSX.Element {
  return (
    <WorkspacePlaceholder
      title="Sponsor Workspace"
      roleLabel="Sponsor"
      phaseLabel="Scheduled: Phase 9"
      summary="Package purchasing, preference configuration, and aggregate sponsorship impact tracking."
      requiredRoles={[UserRole.SPONSOR]}
      workspacePath="/sponsor"
      plannedCapabilities={[
        'Select sponsorship package tiers (100, 200, 500, or 1,000 memberships)',
        'Set locality or community funding preferences',
        'Track funded, allocated, and remaining sponsorship capacity',
        'View payment receipts and country/locality progress summaries',
      ]}
      accessNote="Sponsors receive strictly aggregate beneficiary counts and progress metrics—never private beneficiary contact or restricted inclusion details."
    />
  );
}
