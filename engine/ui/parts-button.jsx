// During a simulation pause the control fieldset is locked. Offer the same
// read-only inspection from the pinned Run panel until motion resumes.
export function PartsButton({ model, inspect, disabled }) {
  const pieces = model.parts?.items;
  if (!pieces?.length) return null;
  return <button className="parts-button" disabled={disabled}
    onClick={() => inspect(pieces.at(-1))}>Parts · {pieces.length}</button>;
}
