import type { Metadata } from 'next';
import { BranchEditor, NewBranchForm } from '@/components/branches-manager';
import { Badge } from '@/components/ui/badge';
import { findScreen } from '@/lib/navigation';
import { listBranches } from '@/services/organization';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Boutiques' };

export default async function Page() {
  const { organization } = await requirePermission('branches.manage');
  const branches = await listBranches(organization.id);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/branches').label}</h1>
        <Badge>{branches.length}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        Chaque boutique a son stock, sa caisse et ses ventes. Le code sert aux numéros de documents : il ne se
        modifie plus après la création.
      </p>
      <div className="space-y-3">
        {branches.map((branch) => (
          <BranchEditor key={branch.id} branch={branch} />
        ))}
      </div>
      <NewBranchForm />
    </div>
  );
}
