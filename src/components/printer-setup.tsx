'use client';

import { Printer } from 'lucide-react';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { PdfActions } from '@/components/pdf-actions';
import { PrintTicket } from '@/components/print-ticket';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loading } from '@/components/ui/spinner';
import { printReceipt } from '@/lib/printer/print';
import {
  columnsFor,
  parseProfile,
  readStoredProfile,
  saveProfile,
  subscribeProfile,
  type PrinterProfile,
} from '@/lib/printer/profile';
import { RAWBT_STORE_URL } from '@/lib/printer/rawbt';
import { layoutReceipt, toPlainText } from '@/lib/printer/receipt';
import { SAMPLE_RECEIPT } from '@/lib/printer/sample';
import { chromeVersion, detectPlatform, MIN_CHROME } from '@/lib/pwa/platform';
import { useAction } from '@/lib/use-action';
import { useUserAgent } from '@/lib/use-user-agent';

const BANNER = 'TICKET DE TEST';

function Choice<T extends string | number>({
  label, value, options, onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-center rounded-lg border border-input px-3 text-sm has-checked:border-primary has-checked:bg-primary has-checked:font-semibold has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name={label}
              className="sr-only"
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function PrinterSetup() {
  const stored = useSyncExternalStore(subscribeProfile, readStoredProfile, () => undefined);
  const { userAgent, touchPoints } = useUserAgent();
  const [sent, setSent] = useState(false);

  const android = detectPlatform(userAgent, touchPoints) === 'android';
  const ready = stored !== undefined && userAgent !== '';
  const profile = parseProfile(stored ?? null, android);

  const print = useCallback((current: PrinterProfile) => {
    setSent(false);
    printReceipt(SAMPLE_RECEIPT, current, BANNER);
    setSent(true);
  }, []);
  const { run, pending, error } = useAction(print);

  if (!ready) return <Loading label="Lecture des réglages…" />;

  const columns = columnsFor(profile.width);
  const preview = toPlainText(layoutReceipt(SAMPLE_RECEIPT, { columns, banner: BANNER }), columns);
  const update = (change: Partial<PrinterProfile>) => {
    setSent(false);
    saveProfile({ ...profile, ...change });
  };
  const version = chromeVersion(userAgent);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        {version !== null && version < MIN_CHROME ? (
          <p role="alert" className="rounded-lg bg-warning-muted px-3 py-2 text-sm text-warning">
            Ce navigateur est ancien (version {version}). Mettez Chrome à jour : la version {MIN_CHROME} au
            minimum est nécessaire pour un affichage correct.
          </p>
        ) : null}
        <Card className="space-y-4">
          <Choice
            label="Comment imprimer"
            value={profile.transport}
            onChange={(transport) => update({ transport })}
            options={[
              { value: 'rawbt', label: 'RawBT (POS Android)' },
              { value: 'system', label: 'Impression du système' },
            ]}
          />
          <Choice
            label="Largeur du papier"
            value={profile.width}
            onChange={(width) => update({ width })}
            options={[
              { value: 58, label: '58 mm' },
              { value: 80, label: '80 mm' },
            ]}
          />
          {profile.transport === 'rawbt' ? (
            <>
              <Choice
                label="Accents"
                value={profile.encoding}
                onChange={(encoding) => update({ encoding })}
                options={[
                  { value: 'ascii', label: 'Sans accents' },
                  { value: 'cp858', label: 'Accents (CP858)' },
                  { value: 'utf8', label: 'Accents (UTF-8)' },
                ]}
              />
              <Choice
                label="Couper le papier"
                value={profile.cut ? 'yes' : 'no'}
                onChange={(cut) => update({ cut: cut === 'yes' })}
                options={[
                  { value: 'no', label: 'Non' },
                  { value: 'yes', label: 'Oui' },
                ]}
              />
              <Choice
                label="Lignes vides en fin de ticket"
                value={profile.feed}
                onChange={(feed) => update({ feed })}
                options={[1, 3, 5].map((n) => ({ value: n, label: String(n) }))}
              />
            </>
          ) : null}
          <Button size="lg" className="w-full" pending={pending} onClick={() => run(profile)}>
            {pending ? null : <Printer aria-hidden className="size-5" />}
            {pending ? 'Envoi à l’imprimante…' : 'Imprimer un ticket de test'}
          </Button>
          {error ? <p role="alert" className="text-sm text-destructive">{error.title}</p> : null}
          {sent && profile.transport === 'rawbt' ? (
            <p role="status" className="rounded-lg bg-success-muted px-3 py-2 text-sm text-success">
              Ticket transmis au téléphone. L’application ne peut pas savoir s’il est sorti : vérifiez
              l’imprimante.
            </p>
          ) : null}
        </Card>
        {profile.transport === 'rawbt' ? (
          <Card className="space-y-2 text-sm">
            <h2 className="font-bold">Préparer le POS Android</h2>
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                Installez <a className="font-semibold underline" href={RAWBT_STORE_URL} target="_blank" rel="noreferrer">RawBT</a>{' '}
                sur le POS.
              </li>
              <li>Dans RawBT, choisissez l’imprimante du POS et faites son impression d’essai.</li>
              <li>Revenez ici et imprimez le ticket de test.</li>
              <li>Si les accents sont illisibles, changez le réglage « Accents ».</li>
            </ol>
          </Card>
        ) : null}
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-medium">Aperçu ({columns} caractères par ligne)</h2>
        {/* Papier : blanc dans les deux thèmes. */}
        <div className="overflow-x-auto">
          <pre className="w-fit rounded-sm bg-white px-3 py-4 font-mono text-[11px] leading-snug text-neutral-900 shadow-lg">
            {preview}
          </pre>
        </div>
        <PdfActions
          title="Ticket de test"
          fileName={`ticket-de-test-${profile.width}mm.pdf`}
          build={async () => (await import('@/lib/pdf/ticket')).ticketPdf(SAMPLE_RECEIPT, profile.width, BANNER)}
        />
      </div>
      <PrintTicket text={preview} />
    </div>
  );
}
