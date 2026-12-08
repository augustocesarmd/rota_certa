import { z } from 'zod';

const esquemaBanco = z.object({
  DATABASE_URL: z.string().min(1),
});

const esquemaPortal = z.object({
  PORTAL_URL: z.url(),
  PORTAL_LOGIN: z.string().min(1),
  PORTAL_SENHA: z.string().min(1),
  /** Cabeçalho X-RC-Client exigido pelo portal. No .env, para ajustar sem mexer no código. */
  PORTAL_CLIENTE: z.string().min(1).default('portal-web/3.4.1'),
});

/** Valida as variáveis de ambiente e para a aplicação com uma mensagem clara se faltar alguma. */
function lerVariaveis<T extends z.ZodType>(esquema: T): z.infer<T> {
  const resultado = esquema.safeParse(process.env);
  if (!resultado.success) {
    const nomes = resultado.error.issues.map((problema) => problema.path.join('.')).join(', ');
    throw new Error(`Variáveis de ambiente ausentes ou inválidas: ${nomes}`);
  }
  return resultado.data;
}

export function lerConfigBanco() {
  return lerVariaveis(esquemaBanco);
}

export function lerConfigPortal() {
  return lerVariaveis(esquemaPortal);
}
