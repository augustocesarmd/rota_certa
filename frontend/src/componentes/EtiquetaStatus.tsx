import { aparenciaDoStatus } from '../util/status';

/** Etiqueta colorida de um status. Sempre com texto: a cor sozinha não informa. */
export function EtiquetaStatus({ status }: { status: string }) {
  const { rotulo, classes } = aparenciaDoStatus(status);
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${classes}`}
    >
      {rotulo}
    </span>
  );
}
