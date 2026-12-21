// Sheet histories and loose pieces share immutable, completed laser passes.
// Serialise a pass only once, even after its original sheet has been removed.
function mapHistories(snapshot, convert) {
  const sheet = value => value && { ...value, history: value.history.map(convert) };
  return {
    ...snapshot, sheet: sheet(snapshot.sheet), sheets: snapshot.sheets.map(sheet),
    parts: snapshot.parts.map(part => ({
      ...part, stock: { ...part.stock, laser: sheet(part.stock.laser) },
    })),
  };
}

export function packJob(snapshot) {
  const records = [], indexes = new Map();
  const packed = mapHistories(snapshot, record => {
    if (!indexes.has(record)) indexes.set(record, records.push(record) - 1);
    return indexes.get(record);
  });
  return { ...packed, records, version: 2 };
}

export function unpackJob(snapshot) {
  if (!snapshot?.version) return snapshot; // Older sessions stored each history inline.
  if (snapshot.version !== 2) throw Error('Unknown D1 save version');
  return mapHistories(snapshot, index => {
    if (!Number.isInteger(index) || !snapshot.records[index]) throw Error('Missing laser pass');
    return snapshot.records[index];
  });
}
