'use client';

import { useActionState, useState, useTransition } from 'react';
import { DeviceSecurity } from '@/components/device-security';
import { FormMessage } from '@/components/form-message';
import { useSync } from '@/components/sync-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { retryOp } from '@/lib/offline/db';
import { STATE_LABELS, type OutboxOp } from '@/lib/sync/model';
import { resolveOperation, type ServerConflict } from '@/services/sync';
import type { FormState } from '@/validations/auth';

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });
const initial: FormState = {};

type Branch = { id: string; code: string; name: string };

function DeviceCard({ branches }: { branches: Branch[] }) {
  const { device, profile, online, syncing, syncNow, prepare, error, signInNeeded } = useSync();
  const [branchId, setBranchId] = useState(device?.branchId ?? branches[0]?.id ?? '');
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ready = device ? branches.find((branch) => branch.id === device.branchId) : undefined;

  return (
    <Card className="space-y-3">
      <h2 className="font-bold">Cet appareil</h2>
      {device ? (
        <p className="text-sm">
          Prêt pour le hors ligne : boutique <strong>{ready ? `${ready.code} · ${ready.name}` : profile?.branch.name}</strong>, code appareil{' '}
          <strong>{device.code}</strong>. Les numéros provisoires commencent par ce code.{' '}
          <a href="/local" className="font-semibold underline">Consulter les données gardées ici</a>.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Pas encore préparé : choisissez la boutique puis préparez l’appareil (réseau nécessaire).</p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        {branches.length > 1 ? (
          <div className="min-w-48">
            <Select id="sync-branch" name="branch" label="Boutique de cet appareil" value={branchId} onChange={(event) => setBranchId(event.target.value)}>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>
              ))}
            </Select>
          </div>
        ) : null}
        <Button
          variant="outline"
          disabled={!online || !branchId || (device?.branchId === branchId && !!profile)}
          pending={pending}
          onClick={() =>
            start(async () => {
              const result = await prepare(branchId);
              setMessage(result.ok ? 'Appareil préparé : le catalogue est copié sur cet appareil.' : result.error);
            })
          }
        >
          {device ? 'Préparer pour cette boutique' : 'Préparer l’appareil'}
        </Button>
        <Button onClick={() => void syncNow()} pending={syncing} disabled={!online || !device}>Synchroniser maintenant</Button>
      </div>
      {!online ? <p className="text-sm text-muted-foreground">Hors ligne : la synchronisation reprendra dès le retour du réseau.</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}{signInNeeded ? ' Reconnectez-vous puis revenez ici.' : ''}</p> : null}
      {message ? <p role="status" className="text-sm">{message}</p> : null}
    </Card>
  );
}

const STATE_TONE: Record<OutboxOp['state'], string> = {
  pending: 'text-muted-foreground',
  syncing: 'text-muted-foreground',
  synced: 'text-success',
  conflict: 'text-destructive',
  rejected: 'text-destructive',
  discarded: 'text-muted-foreground',
};

function LocalQueue() {
  const { ops, userId } = useSync();
  const [retrying, start] = useTransition();
  const shown = [...ops].filter((op) => op.state !== 'discarded').sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
  return (
    <Card className="space-y-3">
      <h2 className="font-bold">Opérations de cet appareil</h2>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">Rien en attente : tout est envoyé.</p>
      ) : (
        <ul className="divide-y text-sm">
          {shown.map((op) => (
            <li key={op.opId} className="flex flex-wrap items-start justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="block font-semibold">{op.label}</span>
                <span className="block text-xs text-muted-foreground">
                  {when.format(new Date(op.createdAt))}
                  {op.userId !== userId ? ' · autre compte : reconnectez-vous avec celui-ci pour l’envoyer' : ''}
                </span>
                {op.lastError ? <span className="block text-xs text-destructive">{op.errorCode ? `${op.errorCode} · ` : ''}{op.lastError}</span> : null}
              </span>
              <span className="flex items-center gap-2">
                <span className={`text-xs font-semibold ${STATE_TONE[op.state]}`}>{STATE_LABELS[op.state]}</span>
                {op.state === 'conflict' || op.state === 'rejected' ? (
                  <Button size="sm" variant="outline" disabled={retrying} onClick={() => start(async () => retryOp(op.opId))}>Relancer</Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Un conflit ou un refus n’efface rien : l’opération reste ici. « Relancer » la renvoie telle quelle ; pour une dérogation (stock ou prix), un responsable l’arbitre ci-dessous.
      </p>
    </Card>
  );
}

function ResolveForm({ conflict }: { conflict: ServerConflict }) {
  const [state, action] = useActionState(resolveOperation, initial);
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span>
          <span className="block font-semibold">{conflict.summary}</span>
          <span className="block text-xs text-muted-foreground">{conflict.author} · {when.format(new Date(conflict.receivedAt))}</span>
          <span className="block text-sm text-destructive">{conflict.errorCode ? `${conflict.errorCode} · ` : ''}{conflict.message ?? 'Refusée.'}</span>
        </span>
        <Badge>{conflict.status === 'conflict' ? 'Conflit' : 'Refusée'}</Badge>
      </div>
      <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
        <input type="hidden" name="op" value={conflict.id} />
        <Select id={`act-${conflict.id}`} name="action" label="Décision" defaultValue="retry">
          <option value="retry">Réessayer tel quel</option>
          <option value="accept">Accepter malgré le problème (dérogation)</option>
          <option value="discard">Abandonner</option>
        </Select>
        <Field id={`note-${conflict.id}`} name="note" label="Commentaire (obligatoire)" defaultValue={state.values?.note} error={state.fields?.note} />
        <SubmitButton variant="outline" pendingLabel="Arbitrage…">Valider</SubmitButton>
        <div className="sm:col-span-3"><FormMessage state={state} /></div>
      </form>
    </li>
  );
}

function ServerConflicts({ conflicts }: { conflicts: ServerConflict[] }) {
  return (
    <Card className="space-y-3">
      <h2 className="font-bold">Conflits à arbitrer</h2>
      {conflicts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun conflit en attente.</p>
      ) : (
        <ul className="divide-y">{conflicts.map((conflict) => <ResolveForm key={conflict.id} conflict={conflict} />)}</ul>
      )}
      <p className="text-xs text-muted-foreground">
        Chaque décision est enregistrée avec votre nom et votre commentaire. « Accepter » autorise un stock négatif ou un prix hors règle pour cette seule opération.
      </p>
    </Card>
  );
}

export function SyncScreen({ branches, conflicts, canResolve }: { branches: Branch[]; conflicts: ServerConflict[]; canResolve: boolean }) {
  return (
    <div className="space-y-4">
      <DeviceCard branches={branches} />
      <LocalQueue />
      <DeviceSecurity />
      {canResolve ? <ServerConflicts conflicts={conflicts} /> : null}
    </div>
  );
}
