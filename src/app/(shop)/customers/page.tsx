import type { Metadata } from 'next';
import { PartyForm } from '@/components/party-form';
import { PartyList } from '@/components/party-list';
import { Badge } from '@/components/ui/badge';
import { findScreen } from '@/lib/navigation';
import { listCustomers } from '@/services/parties-queries';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Clients' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('customers.view');
  const params = await searchParams;
  const q = one(params.q).trim();
  const archived = one(params.archived) === '1';
  const customers = await listCustomers(organization.id, { q, archived });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/customers').label}</h1>
        <Badge>{customers.length}</Badge>
      </div>
      <PartyList base="/customers" parties={customers} q={q} archived={archived} empty="Aucun client trouvé." />
      {organization.permissions.includes('customers.manage') ? <PartyForm kind="customer" /> : null}
    </div>
  );
}
