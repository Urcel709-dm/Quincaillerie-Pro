'use client';

import { useCallback } from 'react';
import { useSync } from '@/components/sync-provider';
import type { PosAdapter, PosOutcome, PosSaleInput } from '@/components/pos';
import { commitLocalSale, latestRate, searchCustomersLocal, searchProductsLocal } from '@/lib/offline/db';
import { buildLocalSale } from '@/lib/offline/local-sale';
import { toDecimalString } from '@/lib/money';
import type { OutboxOp } from '@/lib/sync/model';

const NOT_READY =
  'Cet appareil n’est pas encore prêt pour le hors ligne : ouvrez la caisse une fois avec du réseau pour qu’il se prépare.';

const minor = (value: number) => toDecimalString(BigInt(Math.round(value * 100)));

/**
 * Garde une vente sur l'appareil : reçu provisoire + ligne de file d'attente, écrits
 * ensemble. L'identifiant de l'opération est celui de la vente : la ré-enregistrer ne la double pas.
 */
export function useQueueSale(): (input: PosSaleInput) => Promise<PosOutcome> {
  const { userId, device, profile, syncNow } = useSync();
  return useCallback(
    async (input) => {
      if (!userId || !device || !profile) return { error: NOT_READY };
      if (input.branchId !== device.branchId) {
        return { error: 'Cet appareil est préparé pour une autre boutique : vendez dans cette boutique ou préparez l’appareil dans « Synchronisation ».' };
      }
      try {
        const rate = await latestRate();
        const { sale } = await commitLocalSale((counter) => {
          const built = buildLocalSale({
            saleId: input.saleId,
            idempotencyKey: input.idempotencyKey,
            deviceCode: device.code,
            counter,
            soldAt: new Date(),
            currency: input.currency,
            customer: input.customer ? { id: input.customer.id, name: input.customer.name, phone: input.customer.phone } : null,
            customerName: input.customerName,
            dueDate: input.dueDate,
            discount: input.discount,
            items: input.items,
            payments: input.payments,
            rate: rate ? { id: rate.id, cdfPerUsd: rate.cdfPerUsd } : null,
            company: profile.company,
            branch: { name: profile.branch.name, address: profile.branch.address, phone: profile.branch.phone },
            cashier: profile.userName,
          });
          const op: OutboxOp = {
            opId: input.saleId,
            userId,
            type: 'sale.create',
            payload: built.payload,
            state: 'pending',
            attempts: 0,
            errorCode: null,
            lastError: null,
            createdAt: Date.now(),
            label: `Vente ${built.number}`,
          };
          return {
            op,
            sale: {
              saleId: input.saleId,
              opId: op.opId,
              userId,
              branchId: input.branchId,
              number: built.number,
              createdAt: op.createdAt,
              currency: input.currency,
              total: built.receipt.total,
              receipt: built.receipt,
            },
          };
        });
        void syncNow();
        return {
          sale: {
            id: sale.saleId,
            number: sale.number,
            total: minor(sale.receipt.total),
            paid: minor(sale.receipt.paid),
            balance: minor(sale.receipt.balance),
            currency: sale.currency,
            duplicate: false,
          },
          receipt: sale.receipt,
        };
      } catch {
        return { error: 'La vente n’a pas pu être gardée sur l’appareil (espace de stockage plein ou refusé ?). Ne la rendez pas au client avant de l’avoir vérifié.' };
      }
    },
    [userId, device, profile, syncNow],
  );
}

/** Recherche dans la copie locale du catalogue (stock estimé = serveur − ventes en attente). */
export const localSearch: Pick<PosAdapter, 'searchProducts' | 'searchCustomers'> = {
  searchProducts: searchProductsLocal,
  searchCustomers: searchCustomersLocal,
};
