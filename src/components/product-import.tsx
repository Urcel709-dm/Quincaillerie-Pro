'use client';

import { useState, useTransition } from 'react';
import { FormMessage } from '@/components/form-message';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { parseCsv } from '@/lib/catalog/csv';
import { importTemplate, previewImport, type ImportPreview } from '@/lib/catalog/import';
import { importProducts } from '@/services/product-import';
import type { FormState } from '@/validations/auth';

const SHOWN = 8;

/** Les fichiers d'Excel français sont souvent en Windows-1252 : on essaie l'UTF-8, sinon celui-là. */
async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

function downloadTemplate() {
  const blob = new Blob([String.fromCharCode(0xfeff), importTemplate()], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'modele-import-produits.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export function ProductImport({ canPrice }: { canPrice: boolean }) {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<FormState>({});
  const [pending, start] = useTransition();

  async function choose(file: File | undefined) {
    setResult({});
    setPreview(null);
    if (!file) return;
    setFileName(file.name);
    if (/\.xlsx?$/i.test(file.name)) {
      setResult({ error: 'Les fichiers Excel ne sont pas encore lus. Dans Excel : Fichier › Enregistrer sous › CSV (séparateur : point-virgule).' });
      return;
    }
    try {
      setPreview(previewImport(parseCsv(await readText(file))));
    } catch {
      setResult({ error: 'Ce fichier ne peut pas être lu. Utilisez le modèle proposé.' });
    }
  }

  function send() {
    if (!preview || preview.rows.length === 0) return;
    const rows = preview.rows.map((entry) => entry.row);
    start(async () => {
      setResult(await importProducts(rows));
    });
  }

  const hasPrices = preview?.rows.some(({ row }) => row.salePrice || row.purchasePrice) ?? false;
  const done = Boolean(result.success);

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <h2 className="font-bold">1. Préparer le fichier</h2>
        <p className="text-sm text-muted-foreground">
          Un fichier CSV avec une ligne par produit. Seule la colonne « nom » est obligatoire. Les produits déjà
          présents (même référence ou même code-barres) sont ignorés : l’import n’en modifie aucun.
        </p>
        <Button variant="outline" size="sm" onClick={downloadTemplate}>Télécharger le modèle</Button>
      </Card>

      <Card className="space-y-3">
        <h2 className="font-bold">2. Choisir le fichier</h2>
        <label htmlFor="import-file" className="block text-sm font-medium">Fichier CSV</label>
        <input
          id="import-file"
          type="file"
          accept=".csv,text/csv,.txt"
          onChange={(event) => void choose(event.target.files?.[0])}
          disabled={pending}
          className="block w-full text-sm file:mr-3 file:h-11 file:rounded-lg file:border file:border-input file:bg-card file:px-4 file:text-sm file:font-semibold"
        />
        {fileName ? <p className="text-xs text-muted-foreground">{fileName}</p> : null}
      </Card>

      {preview ? (
        <Card className="space-y-3">
          <h2 className="font-bold">3. Vérifier et importer</h2>
          <p className="text-sm">
            <strong>{preview.rows.length}</strong> ligne{preview.rows.length > 1 ? 's' : ''} prête
            {preview.rows.length > 1 ? 's' : ''}
            {preview.problems.length > 0 ? (
              <>, <strong className="text-destructive">{preview.problems.length}</strong> à corriger</>
            ) : null}
            .
          </p>
          {preview.columns.length > 0 ? (
            <p className="text-xs text-muted-foreground">Colonnes reconnues : {preview.columns.join(', ')}.</p>
          ) : null}
          {preview.problems.length > 0 ? (
            <ul className="space-y-1 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {preview.problems.slice(0, 20).map((problem) => (
                <li key={`${problem.line}-${problem.message}`}>Ligne {problem.line} : {problem.message}</li>
              ))}
              {preview.problems.length > 20 ? <li>… et {preview.problems.length - 20} autres.</li> : null}
            </ul>
          ) : null}
          {preview.rows.length > 0 ? (
            <ul className="divide-y rounded-lg border text-sm">
              {preview.rows.slice(0, SHOWN).map(({ line, row }) => (
                <li key={line} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                  <span>{row.name}</span>
                  <span className="text-muted-foreground">
                    {[row.category, row.sku, row.salePrice ? `${row.salePrice} ${row.saleCurrency}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </li>
              ))}
              {preview.rows.length > SHOWN ? (
                <li className="px-3 py-2 text-muted-foreground">… et {preview.rows.length - SHOWN} autres.</li>
              ) : null}
            </ul>
          ) : null}
          {hasPrices && !canPrice ? (
            <p role="alert" className="text-sm text-destructive">
              Votre fichier contient des prix, mais vous n’avez pas le droit de les enregistrer.
            </p>
          ) : null}
          {preview.problems.length > 0 && preview.rows.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Les lignes à corriger ne seront pas importées. Corrigez le fichier puis rechargez-le, ou importez les
              lignes prêtes.
            </p>
          ) : null}
          <FormMessage state={result} />
          {done ? null : (
            <Button onClick={send} pending={pending} disabled={preview.rows.length === 0 || (hasPrices && !canPrice)}>
              {pending ? 'Import en cours…' : `Importer ${preview.rows.length} produit${preview.rows.length > 1 ? 's' : ''}`}
            </Button>
          )}
        </Card>
      ) : (
        <FormMessage state={result} />
      )}
    </div>
  );
}
