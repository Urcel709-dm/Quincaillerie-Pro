'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { createProduct, updateProduct } from '@/services/products';
import type { FormState } from '@/validations/auth';
import { COMMON_UNITS } from '@/validations/catalog';

const initial: FormState = {};

export type ProductFormValues = {
  id?: string;
  name: string;
  categoryId: string;
  sku: string;
  barcode: string;
  brand: string;
  unit: string;
  decimalsAllowed: boolean;
  salePrice: string;
  saleCurrency: 'CDF' | 'USD';
  purchasePrice: string;
  purchaseCurrency: 'CDF' | 'USD';
};

export const emptyProduct: ProductFormValues = {
  name: '',
  categoryId: '',
  sku: '',
  barcode: '',
  brand: '',
  unit: 'pièce',
  decimalsAllowed: false,
  salePrice: '',
  saleCurrency: 'CDF',
  purchasePrice: '',
  purchaseCurrency: 'CDF',
};

type Props = {
  product: ProductFormValues;
  categories: { id: string; name: string }[];
  /** Droit `prices.edit` : sans lui, les prix s'affichent mais ne se modifient pas. */
  canPrice: boolean;
  /** Droit `products.view_cost` : sans lui, le prix d'achat reste caché. */
  canCost: boolean;
  /** Produit archivé : fiche en lecture seule. */
  locked?: boolean;
};

function Currency({ id, name, defaultValue, disabled }: { id: string; name: string; defaultValue: string; disabled?: boolean }) {
  return (
    <Select id={id} name={name} label="Devise" defaultValue={defaultValue} disabled={disabled}>
      <option value="CDF">CDF (franc)</option>
      <option value="USD">USD (dollar)</option>
    </Select>
  );
}

export function ProductForm({ product, categories, canPrice, canCost, locked = false }: Props) {
  const editing = Boolean(product.id);
  const [state, action] = useActionState(editing ? updateProduct : createProduct, initial);
  const v = (name: keyof ProductFormValues) => (state.values?.[name] ?? String(product[name]));
  const f = state.fields ?? {};
  const priced = canPrice && !locked;

  return (
    <Card className="space-y-4">
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        {product.id ? <input type="hidden" name="id" value={product.id} /> : null}
        <fieldset disabled={locked} className="space-y-4">
          <Field id="name" label="Nom du produit" required defaultValue={v('name')} error={f.name} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select id="categoryId" label="Catégorie" defaultValue={v('categoryId')} error={f.categoryId}>
              <option value="">Sans catégorie</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
            <Field id="brand" label="Marque (facultatif)" defaultValue={v('brand')} error={f.brand} />
            <Field id="sku" label="Référence (facultatif)" defaultValue={v('sku')} error={f.sku}
              hint="Unique parmi les produits en service." />
            <Field id="barcode" label="Code-barres (facultatif)" inputMode="numeric" defaultValue={v('barcode')} error={f.barcode} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Field id="unit" label="Unité de stock" required list="common-units" defaultValue={v('unit')} error={f.unit}
                hint="L’unité dans laquelle le stock se compte." />
              <datalist id="common-units">
                {COMMON_UNITS.map((unit) => (
                  <option key={unit} value={unit} />
                ))}
              </datalist>
            </div>
            <label className="flex min-h-11 items-center gap-2 self-end rounded-lg border border-input px-3 text-sm">
              <input
                type="checkbox"
                name="decimalsAllowed"
                defaultChecked={state.values ? state.values.decimalsAllowed === 'on' : product.decimalsAllowed}
                className="size-4 accent-primary"
              />
              Vente par quantité décimale (mètres, kilos…)
            </label>
          </div>

          <div className="space-y-4 rounded-lg border p-4">
            <h2 className="font-bold">Prix</h2>
            <p className="text-sm text-muted-foreground">
              Les prix sont saisis à la main : l’application n’en calcule aucun.
              {!canPrice ? ' Vous pouvez les consulter, pas les modifier.' : ''}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="salePrice" label="Prix de vente" inputMode="decimal" disabled={!priced}
                defaultValue={v('salePrice')} error={f.salePrice} />
              {priced ? (
                <Currency id="saleCurrency" name="saleCurrency" defaultValue={v('saleCurrency')} />
              ) : (
                <input type="hidden" name="saleCurrency" value={product.saleCurrency} />
              )}
              {canCost ? (
                <>
                  <Field id="purchasePrice" label="Prix d’achat" inputMode="decimal" disabled={!priced}
                    defaultValue={v('purchasePrice')} error={f.purchasePrice}
                    hint="Visible seulement des personnes autorisées." />
                  {priced ? <Currency id="purchaseCurrency" name="purchaseCurrency" defaultValue={v('purchaseCurrency')} /> : null}
                </>
              ) : null}
            </div>
          </div>
        </fieldset>
        {locked ? null : (
          <SubmitButton pendingLabel="Enregistrement…">{editing ? 'Enregistrer' : 'Créer le produit'}</SubmitButton>
        )}
      </form>
    </Card>
  );
}
