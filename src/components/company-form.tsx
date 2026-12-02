'use client';

/* eslint-disable @next/next/no-img-element -- aperçu d'un logo en « data URL » : next/image n'apporte rien ici */

import { useActionState, useRef, useState, useTransition } from 'react';
import { FormMessage } from '@/components/form-message';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { SubmitButton } from '@/components/ui/submit-button';
import { removeLogo, saveCompany, uploadLogo } from '@/services/company';
import type { CompanyRow } from '@/services/company-queries';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};
const LOGO_SIDE = 480;

/** Réduit l'image (480 px au plus) et la convertit en PNG, pour des documents légers. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LOGO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png'))), 'image/png'));
}

function LogoPanel({ logo, canEdit }: { logo: string | null; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();

  function choose(file: File | undefined) {
    if (!file) return;
    start(async () => {
      try {
        const png = await shrink(file);
        const form = new FormData();
        form.set('logo', new File([png], 'logo.png', { type: 'image/png' }));
        setState(await uploadLogo(form));
      } catch {
        setState({ error: 'Cette image ne peut pas être lue. Utilisez un fichier PNG ou JPEG.' });
      }
      if (input.current) input.current.value = '';
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">Logo</p>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-24 w-40 items-center justify-center rounded-lg border bg-white p-2">
          {logo ? <img src={logo} alt="Logo de l’entreprise" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">Aucun logo</span>}
        </div>
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <input ref={input} id="logo-file" type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(event) => choose(event.target.files?.[0])} />
            <Button type="button" variant="outline" pending={pending} onClick={() => input.current?.click()}>
              {logo ? 'Changer le logo' : 'Ajouter un logo'}
            </Button>
            {logo ? (
              <Button type="button" variant="ghost" disabled={pending} onClick={() => start(async () => setState(await removeLogo()))}>
                Retirer
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <FormMessage state={state} />
      <p className="text-xs text-muted-foreground">
        PNG ou JPEG, de préférence sur fond blanc ou transparent. Il est réduit automatiquement. Il figure en tête des factures A4, des tickets PDF, des états et des tickets imprimés sur le rouleau thermique (en noir et blanc : les logos très clairs ou très détaillés s’impriment mal).
      </p>
    </div>
  );
}

/** Fiche de l'entreprise : l'en-tête de tous les documents. */
export function CompanyForm({ company, logo, canEdit }: { company: CompanyRow; logo: string | null; canEdit: boolean }) {
  const [state, action] = useActionState(saveCompany, initial);
  const v = state.values;
  const f = state.fields;
  const val = (key: string, fallback: string | null) => v?.[key] ?? fallback ?? '';

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-bold">Fiche de l’entreprise</h2>
        <p className="text-sm text-muted-foreground">
          Ces informations forment l’en-tête de toutes les factures, tickets et états. L’adresse et le téléphone de chaque boutique se règlent dans « Boutiques ».
          Une facture déjà émise garde l’en-tête qu’elle avait ; les nouvelles utilisent cette fiche.
        </p>
      </div>
      <LogoPanel logo={logo} canEdit={canEdit} />
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <fieldset disabled={!canEdit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="co-name" name="name" label="Nom commercial" required defaultValue={val('name', company.name)} error={f?.name} />
            <Field id="co-legal" name="legalName" label="Raison sociale" defaultValue={val('legalName', company.legal_name)} error={f?.legalName} />
            <Field id="co-rccm" name="rccm" label="RCCM" defaultValue={val('rccm', company.rccm)} error={f?.rccm} />
            <Field id="co-nat" name="nationalId" label="Id. nationale" defaultValue={val('nationalId', company.national_id)} error={f?.nationalId} />
            <Field id="co-tax" name="taxNumber" label="Numéro d’impôt" defaultValue={val('taxNumber', company.tax_number)} error={f?.taxNumber} />
            <Field id="co-phone" name="phone" label="Téléphone" inputMode="tel" defaultValue={val('phone', company.phone)} error={f?.phone} />
            <Field id="co-email" name="email" label="Adresse e-mail" type="email" defaultValue={val('email', company.email)} error={f?.email} />
            <Field id="co-address" name="address" label="Adresse" defaultValue={val('address', company.address)} error={f?.address} />
          </div>
          <Field
            id="co-footer"
            name="receiptFooter"
            label="Message en bas des tickets et factures"
            hint="Par exemple : Merci de votre visite ! Échange sous 7 jours avec le ticket."
            defaultValue={val('receiptFooter', company.receipt_footer)}
            error={f?.receiptFooter}
          />
        </fieldset>
        {canEdit ? <SubmitButton pendingLabel="Enregistrement…">Enregistrer la fiche</SubmitButton> : <p className="text-sm text-muted-foreground">Seul un responsable des paramètres modifie la fiche.</p>}
      </form>
    </Card>
  );
}
