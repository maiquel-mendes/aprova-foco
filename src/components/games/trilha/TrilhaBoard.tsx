import { TRILHA_MESSAGES, type TrilhaTile } from '../../../shared/games/trilha.ts';

interface TrilhaBoardProps {
  tiles: TrilhaTile[];
  position: number;
}

const COLS = 5;

/** Tabuleiro serpenteante 5×5 em CSS puro; nenhuma lib ou imagem externa. */
export function TrilhaBoard({ tiles, position }: TrilhaBoardProps) {
  const row = Math.floor((position - 1) / COLS);
  const slot = (position - 1) % COLS;
  const col = row % 2 === 0 ? slot : COLS - 1 - slot;
  return (
    <fieldset className="trilha-board" aria-label={TRILHA_MESSAGES.board}>
      {tiles.map((tile) => {
        const tileRow = Math.floor((tile.index - 1) / COLS);
        const tileSlot = (tile.index - 1) % COLS;
        const tileCol = tileRow % 2 === 0 ? tileSlot : COLS - 1 - tileSlot;
        const glyph = tile.kind === 'escada' ? '↗' : tile.kind === 'cobra' ? '↘' : '';
        return (
          <div
            key={tile.index}
            className={`trilha-cell trilha-cell--${tile.kind} ${tile.index === position ? 'trilha-cell--current' : ''}`}
            style={{ gridColumn: tileCol + 1, gridRow: COLS - tileRow }}
            title={
              tile.kind === 'escada'
                ? TRILHA_MESSAGES.ladder
                : tile.kind === 'cobra'
                  ? TRILHA_MESSAGES.snake
                  : `Casa ${tile.index}`
            }
          >
            <span className="trilha-cell__number">{tile.index}</span>
            {glyph && <span aria-hidden="true">{glyph}</span>}
          </div>
        );
      })}
      <div
        className="trilha-pawn"
        style={{ left: `${col * 20}%`, top: `${(COLS - 1 - row) * 20}%` }}
        aria-label={TRILHA_MESSAGES.pawn}
        role="img"
      >
        ♟
      </div>
    </fieldset>
  );
}
