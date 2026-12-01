// Types du harnais, pour les tests TypeScript qui interrogent la base.
export function createDatabase(): Promise<{
  admin<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}>;
