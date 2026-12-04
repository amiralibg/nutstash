// Values handed from global-setup.ts to tests via inject().
declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export {};
