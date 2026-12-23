import { describe, expect, it } from 'vitest';
import { assertAdminPassword } from '../src/db/seed.js';
import { loadEnv } from '../src/env.js';

const production = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://exemplo/gigi',
  JWT_SECRET: 'um-segredo-de-teste-com-mais-de-32-caracteres',
  COOKIE_SECURE: 'true',
};
const EXAMPLE_PASSWORD = 'troque-esta-senha-de-admin';

describe('travas de produção', () => {
  it('sobe com a configuração certa', () => {
    expect(loadEnv(production).COOKIE_SECURE).toBe(true);
  });

  it('não sobe em produção com cookie de login inseguro', () => {
    expect(() => loadEnv({ ...production, COOKIE_SECURE: undefined })).toThrow(/COOKIE_SECURE/);
    expect(() => loadEnv({ ...production, COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
  });

  it('a senha de admin do .env.example só vale no banco de desenvolvimento', () => {
    expect(() => assertAdminPassword('postgres://exemplo/gigi', EXAMPLE_PASSWORD)).toThrow(/exemplo/);
    expect(() => assertAdminPassword('pglite:./.data/dev', EXAMPLE_PASSWORD)).not.toThrow();
    expect(() => assertAdminPassword('postgres://exemplo/gigi', 'curta')).toThrow(/12 caracteres/);
  });
});
