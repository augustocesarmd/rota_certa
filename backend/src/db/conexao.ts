import pg from 'pg';
import { lerConfigBanco } from '../config.js';

// Colunas `date` voltam como texto ("2026-12-10"), sem conversão de fuso que mudaria o dia.
pg.types.setTypeParser(pg.types.builtins.DATE, (valor) => valor);

export type Banco = pg.Pool;
export type Executor = pg.Pool | pg.PoolClient;

export function criarBanco(url = lerConfigBanco().DATABASE_URL): Banco {
  return new pg.Pool({ connectionString: url, max: 5 });
}

/** Executa `operacao` numa transação: ou tudo é gravado, ou nada é. */
export async function emTransacao<T>(
  banco: Banco,
  operacao: (cliente: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const cliente = await banco.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await operacao(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  } finally {
    cliente.release();
  }
}
