'use client';

import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { BackupButton } from '@/components/backup-button';
import { useSync } from '@/components/sync-provider';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { clearPin, getPin, savePin } from '@/lib/offline/db';
import { createPin, PIN_FORMAT } from '@/lib/offline/pin';

/** Code PIN et copie de secours, réglés par la personne connectée sur cet appareil. */
export function DeviceSecurity() {
  const { userId } = useSync();
  const [hasPin, setHasPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    const subscription = liveQuery(() => getPin(userId)).subscribe({ next: (pin) => setHasPin(pin !== undefined) });
    return () => subscription.unsubscribe();
  }, [userId]);

  if (!userId) return null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const pin = String(data.get('new-pin') ?? '');
    setMessage(null);
    if (!PIN_FORMAT.test(pin)) return setError('Le code compte 4 à 8 chiffres.');
    if (pin !== String(data.get('confirm-pin') ?? '')) return setError('Les deux codes sont différents.');
    await savePin(userId!, await createPin(pin));
    form.reset();
    setError(null);
    setMessage('Code enregistré : il sera demandé pour ouvrir la caisse hors ligne et les données de l’appareil.');
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-bold">Sécurité de cet appareil</h2>
      <p className="text-sm text-muted-foreground">
        {hasPin ? 'Un code PIN protège les écrans hors connexion.' : 'Aucun code PIN : les écrans hors connexion s’ouvrent directement.'} Le code ne chiffre pas les
        données : gardez aussi le verrouillage du téléphone.
      </p>
      <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Field id="new-pin" label={hasPin ? 'Nouveau code' : 'Code PIN'} type="password" inputMode="numeric" autoComplete="off" required />
        <Field id="confirm-pin" label="Répétez le code" type="password" inputMode="numeric" autoComplete="off" required />
        <Button type="submit">Enregistrer le code</Button>
      </form>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {message ? <p role="status" className="text-sm">{message}</p> : null}
      <div className="flex flex-wrap gap-2">
        {hasPin ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => void clearPin(userId).then(() => setMessage('Code retiré.'))}>Retirer le code</Button>
        ) : null}
        <BackupButton />
      </div>
    </Card>
  );
}
