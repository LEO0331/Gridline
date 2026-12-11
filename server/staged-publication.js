const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Same-directory staging ensures each individual replacement is an atomic rename.
// A cooperating writer cannot overlap; a caught replacement failure restores the
// exact preceding bytes. Git's artifact-only commit is the durable release boundary.
// Process death between renames is NOT a multi-file filesystem transaction.
async function replaceArtifacts(entries, { io = fs } = {}) {
  if (!entries.length || new Set(entries.map(entry => path.resolve(entry.path))).size !== entries.length) throw new Error('Invalid publication paths.');
  const paths = entries.map(entry => ({ ...entry, path: path.resolve(entry.path) }));
  for (const entry of paths) await io.mkdir(path.dirname(entry.path), { recursive: true });
  const lock = paths[0].path + '.publish-lock';
  await io.mkdir(lock); // EEXIST fails closed; never steal a live or abandoned lock.
  const token = randomUUID();
  const staged = paths.map(entry => ({ ...entry, stage: entry.path + '.' + token + '.stage', backup: entry.path + '.' + token + '.backup', existed: false, installed: false }));
  let retainRecovery = false;
  try {
    for (const entry of staged) {
      try { await io.copyFile(entry.path, entry.backup); entry.existed = true; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      await io.writeFile(entry.stage, entry.content, { flag: 'wx' });
      const actual = await io.readFile(entry.stage);
      if (!actual.equals(Buffer.from(entry.content))) throw new Error('Staged artifact verification failed.');
    }
    for (const entry of staged) {
      await io.rename(entry.stage, entry.path);
      entry.installed = true;
    }
  } catch (error) {
    const recoveryErrors = [];
    for (const entry of [...staged].reverse()) {
      if (!entry.installed) continue;
      try {
        if (entry.existed) await io.rename(entry.backup, entry.path);
        else await io.rm(entry.path);
      } catch (recovery) { recoveryErrors.push(recovery); }
    }
    if (recoveryErrors.length) {
      retainRecovery = true;
      throw new AggregateError([error, ...recoveryErrors], 'Artifact rollback failed; recovery files and lock retained.');
    }
    throw error;
  } finally {
    if (!retainRecovery) {
      for (const entry of staged) {
        await io.rm(entry.stage, { force: true });
        await io.rm(entry.backup, { force: true });
      }
      await io.rmdir(lock);
    }
  }
}
module.exports = { replaceArtifacts };
