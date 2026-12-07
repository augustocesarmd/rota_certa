import { IndicadorSincronizacao } from './IndicadorSincronizacao';

export function BarraSuperior({
  ultimaSincronizacao,
  ultimaGravacao,
}: {
  ultimaSincronizacao: string | null;
  ultimaGravacao: string | null;
}) {
  return (
    <header className="bg-petroleo text-white">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 md:px-6">
        <div className="flex items-baseline gap-3">
          <span className="text-lg font-semibold">RotaCerta</span>
          <h1 className="text-sm text-white/80">Entregas</h1>
        </div>
        <IndicadorSincronizacao
          ultimaSincronizacao={ultimaSincronizacao}
          ultimaGravacao={ultimaGravacao}
        />
      </div>
    </header>
  );
}
