// Both views use the same document-relative URLs, including on subpath hosts.
// A newly added model can also be viewed before its first versioned build.
const revisions = typeof MACHINE_REVISIONS === 'undefined' ? {} : JSON.parse(MACHINE_REVISIONS);

function assetUrl(file, versions = revisions) {
  const version = versions[file];
  return './machines/' + file + (version ? '?v=' + version : '');
}

export const modelUrl = (id, versions) => assetUrl(id + '.glb', versions);
export const posterUrl = id => assetUrl(id + '.webp');
