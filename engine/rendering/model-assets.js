// Both views use the same document-relative URLs, including on subpath hosts.
// A newly added model can also be viewed before its first versioned build.
const revisions = typeof MACHINE_REVISIONS === 'undefined' ? {} : JSON.parse(MACHINE_REVISIONS);

function assetUrl(file) {
  const version = revisions[file];
  return './machines/' + file + (version ? '?v=' + version : '');
}

export const modelUrl = id => assetUrl(id + '.glb');
export const posterUrl = id => assetUrl(id + '.webp');
