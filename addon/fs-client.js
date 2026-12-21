/* This Source Code Form is subject to the Mozilla Public License, v. 2.0. */
'use strict';
const ArchiveIO = (() => {
  const api = messenger;
  const background = api.extension.getBackgroundPage() === window;
  const library = import(api.runtime.getURL('vendor/vfs-client/vfs-client.mjs'));
  const bridge = background ? Promise.all([library, import(api.runtime.getURL('vfs-bridge.mjs'))])
    .then(([vfs, { createBridge }]) => {
      vfs.init({ enableExternalProviders: true, configStorageKey: 'er-vfs-connections' });
      return createBridge(vfs, api.storage.local);
    }) : null;

  if (background) api.runtime.onMessage.addListener((request, sender) => {
    if (request?.type !== 'er-vfs-bridge' || sender.id !== api.runtime.id) return;
    return bridge.then(backend => backend.call(request.operation, ...request.args))
      .then(value => ({ ok: true, value }))
      .catch(error => ({ ok: false, error: String(error.message || error), detail: String(error.stack || '') }));
  });

  async function rpc(operation, ...args) {
    if (background) return (await bridge).call(operation, ...args);
    const result = await api.runtime.sendMessage({ type: 'er-vfs-bridge', operation, args });
    if (!result?.ok) {
      const error = Error(result?.error || 'VFS-Hintergrundprozess nicht verfügbar');
      error.detail = result?.detail || '';
      throw error;
    }
    return result.value;
  }

  async function pick(id) {
    if (background) throw Error('Ordner nur in den Einstellungen auswählen.');
    await rpc('bridgeInfo');
    const vfs = await library;
    return vfs.showDirectoryPicker({ id, opfsStorageName: 'Interner Thunderbird-Speicher (OPFS)' });
  }

  return {
    async call(operation, ...args) {
      if (operation === 'chooseFolder') {
        const entry = await pick('er-vfs-folder');
        if (!entry || !window.confirm('Ausgewählten VFS-Ordner als Archiv verwenden?\n' + entry.path)) return '';
        return rpc('register', entry);
      }
      if (operation === 'chooseLegacyArchive' || operation === 'chooseLegacySafety') {
        const entry = await pick('er-vfs-migration');
        if (!entry || !window.confirm('Ausgewählten Ordner für die Übernahme prüfen?\n' + entry.path)) return null;
        return operation === 'chooseLegacyArchive'
          ? rpc('register', entry, args[0]) : rpc('importSafety', entry, args[0]);
      }
      return rpc(operation, ...args);
    },
  };
})();
