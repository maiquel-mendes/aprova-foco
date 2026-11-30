import { GAMES_COPY } from '../../shared/games/games-copy.ts';

interface SubjectPickerProps {
  subjects: string[];
  value: string | null;
  onChange: (subject: string | null) => void;
  hint?: string;
  disabled?: boolean;
}

/** Seletor único dos jogos do hub: Aleatório é sempre o padrão. */
export function SubjectPicker({
  subjects,
  value,
  onChange,
  hint,
  disabled = false,
}: SubjectPickerProps) {
  return (
    <label className="games-picker">
      <span className="games-picker__label">{GAMES_COPY.pickerLabel}</span>
      <select
        className="games-picker__select"
        value={value ?? ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value || null)}
      >
        <option value="">{GAMES_COPY.random}</option>
        {subjects.map((subject) => (
          <option key={subject} value={subject}>
            {subject}
          </option>
        ))}
      </select>
      {hint && <span className="games-picker__hint">{hint}</span>}
    </label>
  );
}
