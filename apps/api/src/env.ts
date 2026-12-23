import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(3333),
  /** postgres://... ou, só em desenvolvimento, pglite:./pasta (banco embutido). */
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET precisa ter pelo menos 32 caracteres'),
  // Lista separada por vírgula, ex: "http://localhost:5173,https://gigi.com.br"
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:5173')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean)),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  RUN_MIGRATIONS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  // Mesma chave no site e na API: prova que o pedido veio pelo site, e só então o IP informado vale.
  // Vazia, a API aceita qualquer X-Forwarded-For (bom só em desenvolvimento).
  PROXY_SECRET: z
    .string()
    .optional()
    .transform((value) => value || undefined)
    .refine((value) => !value || value.length >= 32, 'PROXY_SECRET precisa ter pelo menos 32 caracteres'),
  // Aviso de reserva nova no WhatsApp da dona (CallMeBot). Sem os dois, o aviso fica desligado.
  CALLMEBOT_PHONE: z.string().optional(),
  CALLMEBOT_APIKEY: z.string().optional(),
  // Bot de reservas no WhatsApp (API oficial da Meta). Sem as quatro chaves, o bot fica desligado.
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  /** Quem pode pedir "hoje" e "amanhã" ao bot. Lista separada por vírgula. */
  WHATSAPP_OWNER_PHONES: z.string().default(''),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV !== 'production') return;
  if (env.DATABASE_URL.startsWith('pglite:')) {
    ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'Em produção use um PostgreSQL de verdade' });
  }
  if (env.JWT_SECRET.startsWith('troque')) {
    ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Troque o JWT_SECRET de exemplo antes de ir para produção' });
  }
  if (!env.COOKIE_SECURE) {
    ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'Em produção use COOKIE_SECURE=true (cookie de login só por HTTPS)' });
  }
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Variáveis de ambiente inválidas:\n${issues.join('\n')}`);
  }
  return parsed.data;
}
