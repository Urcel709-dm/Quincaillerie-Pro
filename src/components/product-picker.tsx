'use client';

import { useEffect, useState, useTransition } from 'react';
import { formatQty } from '@/lib/stock';
import { searchStockProducts, type PickedProduct } from '@/services/stock';

/** Recherche d'un produit par nom, référence, code-barres ou marque ; le choix remonte par `onPick`. */
export function ProductPicker({
  branchId,
  onPick,
  label = 'Ajouter un produit',
}: {
  branchId: string;
  onPick: (product: PickedProduct) => void;
  label?: string;
}) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<PickedProduct[]>([]);
  const [, start] = useTransition();

  useEffect(() => {
    const query = term.trim();
    if (!query || !branchId) return;
    // Une pause de frappe avant d'interroger le serveur ; une saisie plus récente annule la précédente.
    let current = true;
    const timer = setTimeout(() => {
      start(async () => {
        const found = await searchStockProducts(branchId, query);
        if (current) setResults(found);
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [term, branchId]);

  return (
    <div className="space-y-2">
      <label htmlFor="picker" className="block text-sm font-medium">{label}</label>
      <input
        id="picker"
        type="search"
        value={term}
        onChange={(event) => setTerm(event.target.value)}
        placeholder="Nom, référence, code-barres"
        autoComplete="off"
        className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {term.trim() && results.length > 0 ? (
        <ul className="divide-y rounded-lg border bg-card text-sm">
          {results.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(product);
                  setTerm('');
                  setResults([]);
                }}
                className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted"
              >
                <span>
                  <span className="block font-semibold">{product.name}</span>
                  {product.sku ? <span className="block text-xs text-muted-foreground">{product.sku}</span> : null}
                </span>
                <span className="text-xs text-muted-foreground">{formatQty(product.quantity)} {product.unit}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : term.trim() ? (
        <p className="text-xs text-muted-foreground">Aucun résultat pour l’instant.</p>
      ) : null}
    </div>
  );
}
