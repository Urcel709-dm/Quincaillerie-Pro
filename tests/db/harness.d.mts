// Types du harnais, pour les tests TypeScript qui interrogent la base.
export type Harness = {
  admin<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  as<T = Record<string, unknown>>(userId: string, sql: string, params?: unknown[]): Promise<T[]>;
  rpc(userId: string, name: string, ...args: unknown[]): Promise<unknown>;
};
export type Shop = { owner: string; cashier: string; O: string; B: string; cement: string; customer: string };
export function createDatabase(options?: { until?: string }): Promise<Harness>;
export function seedShop(harness: Harness, prefix?: string): Promise<Shop>;
export function cashSale(shop: Shop, quantity?: number, extra?: Record<string, unknown>): { sale_id: string } & Record<string, unknown>;
