/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */

// The toolkit has no deadline for an accepted request on a live provider port.
export function withProviderDeadlines(vfs, timeoutMs = 45000) {
  async function call(operation, storageRef, args) {
    if (!storageRef) return vfs[operation](...args);

    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() => vfs[operation](...args)),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            const error = new Error('Archivordner nicht erreichbar: VFS-Anbieter hat nicht rechtzeitig geantwortet.');
            error.code = 'VFS_PROVIDER_TIMEOUT';
            reject(error);
            try {
              vfs.abort(storageRef);
            } catch (abortError) {
              console.warn('VFS-Abbruch konnte nicht übermittelt werden', abortError);
            }
          }, timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    list: (entry) => call('list', entry.storageRef, [entry]),
    addFolder: (entry) => call('addFolder', entry.storageRef, [entry]),
    readFile: (entry) => call('readFile', entry.storageRef, [entry]),
    writeFile: (entry, blob, options) => call('writeFile', entry.storageRef, [entry, blob, options]),
    moveFile: (from, to, options) => call('moveFile', from.storageRef, [from, to, options]),
    deleteFile: (entry) => call('deleteFile', entry.storageRef, [entry]),
    getStorageUsage: (storageRef) => call('getStorageUsage', storageRef, [storageRef]),
    getCapabilities: vfs.getCapabilities,
  };
}
