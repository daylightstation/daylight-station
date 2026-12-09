#!/usr/bin/env node
// tools/cli/secrets.cli.mjs — secrets housekeeping. Never prints a value except `get`.
//
//   node tools/cli/secrets.cli.mjs status
//   node tools/cli/secrets.cli.mjs keygen
//   node tools/cli/secrets.cli.mjs encrypt [--apply]                 (needs secrets.encrypted.key in system.yml)
//   node tools/cli/secrets.cli.mjs get <system|household|user> <service> <field> [--user NAME] [--household ID]
//   node tools/cli/secrets.cli.mjs migrate-infisical [--apply]       (needs INFISICAL_* for an identity that can write)
//
// Data folder: /usr/src/app/data in the container, else $DAYLIGHT_BASE_PATH/data.

import path from 'node:path';
import { existsSync } from 'node:fs';
import { loadYamlFromPath } from '#system/utils/FileIO.mjs';
import { loadAuthTree } from '#adapters/secrets/authTree.mjs';
import { isEncrypted, ENCRYPTION_META } from '#adapters/secrets/encryptedValues.mjs';
import { resolveKey } from '#adapters/secrets/keySources.mjs';
import { resolveInfisicalSettings } from '#adapters/secrets/createSecretsProvider.mjs';
import { InfisicalClient } from '#adapters/secrets/InfisicalClient.mjs';
import { parseFolder } from '#adapters/secrets/secretNames.mjs';
import { openSecrets } from '#composition/secrets/openSecrets.mjs';
import { keygen, encryptTree } from './secrets/fileCommands.mjs';
import { planMigration, applyMigration } from './secrets/migrateToInfisical.mjs';

function dataDir() {
  if (existsSync('/.dockerenv')) return '/usr/src/app/data';
  if (!process.env.DAYLIGHT_BASE_PATH) throw new Error('Set DAYLIGHT_BASE_PATH to the directory holding data/');
  return path.join(process.env.DAYLIGHT_BASE_PATH, 'data');
}

function systemConfig(dir) {
  const file = path.join(dir, 'system', 'config', 'system.yml');
  return existsSync(file) ? (loadYamlFromPath(file) ?? {}) : {};
}

function flag(args, name) {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? null : (args[i + 1] ?? true);
}

async function status(dir) {
  const cfg = systemConfig(dir).secrets ?? {};
  let plainFiles = 0;
  let encryptedFiles = 0;
  const tree = loadAuthTree(dir, {
    readFile: (rel) => {
      const doc = loadYamlFromPath(path.join(dir, rel));
      if (doc && typeof doc === 'object') {
        const fields = Object.entries(doc).filter(([f]) => f !== ENCRYPTION_META);
        if (fields.some(([, v]) => !isEncrypted(v))) plainFiles += 1; else encryptedFiles += 1;
      }
      return doc;
    },
  });
  console.log(`provider:        ${cfg.provider ?? 'yaml'}`);
  if (cfg.encrypted?.key) console.log(`key source:      ${cfg.encrypted.key.source}`);
  console.log(`auth files:      ${tree.files.length} (${encryptedFiles} encrypted, ${plainFiles} with plain values)`);
}

async function migrate(dir, apply) {
  const cfg = systemConfig(dir).secrets?.infisical ?? {};
  const resolved = resolveInfisicalSettings(process.env, cfg, { dataDir: dir });
  if (!resolved.configured) throw new Error(`Infisical settings missing or invalid: ${[...resolved.missing, ...resolved.invalid].join(', ')}`);
  const client = new InfisicalClient(resolved.settings);
  const existing = {};
  for (const folder of await client.listFolders()) {
    if (!parseFolder(folder)) continue;
    existing[`/${folder}`] = Object.fromEntries((await client.listSecrets({ path: `/${folder}` })).map((s) => [s.name, s.value]));
  }
  const tree = loadAuthTree(dir, { readFile: (rel) => loadYamlFromPath(path.join(dir, rel)) });
  const { rows, values, errors } = planMigration(tree, existing);
  for (const r of rows) console.log(`${r.folder.padEnd(20)} ${r.name.padEnd(48)} ${r.action}`);
  for (const e of errors) console.error(`error: ${e}`);
  const missingFolders = [...new Set(rows.map((r) => r.folder))].filter((f) => !existing[f]);
  if (missingFolders.length) console.error(`create these folders in Infisical first: ${missingFolders.join(', ')}`);
  if (errors.length || (apply && missingFolders.length)) process.exitCode = 1;
  if (apply && !process.exitCode) console.log(`wrote ${await applyMigration(client, rows, values)} secrets`);
  else if (!apply) console.log('dry run — nothing written (add --apply)');
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case 'keygen':
      console.log(keygen());
      console.error('Store this key OUTSIDE the data folder (env var, key file elsewhere, or your password manager).');
      return;
    case 'status':
      return status(dataDir());
    case 'encrypt': {
      const dir = dataDir();
      const keyCfg = systemConfig(dir).secrets?.encrypted?.key;
      if (!keyCfg) throw new Error('Set secrets.encrypted.key in system/config/system.yml first');
      const key = await resolveKey(keyCfg, { dataDir: dir });
      const out = encryptTree({ dataDir: dir, key, apply: Boolean(flag(args, 'apply')) });
      for (const f of out.files) console.log(`${flag(args, 'apply') ? 'encrypted' : 'would encrypt'}  ${f}`);
      for (const b of out.backups) console.log(`plain-text backups remain: ${b} (delete them yourself once satisfied)`);
      if (!flag(args, 'apply')) console.log('dry run — nothing written (add --apply)');
      return;
    }
    case 'get': {
      const [scope, service, field] = args;
      const secrets = await openSecrets({ dataDir: dataDir() });
      const value = scope === 'system' ? secrets.getSystemAuth(service, field)
        : scope === 'household' ? secrets.getHouseholdAuth(service, flag(args, 'household') || null)?.[field]
          : scope === 'user' ? secrets.getUserAuth(service, flag(args, 'user') || null)?.[field]
            : undefined;
      if (value === undefined || value === null) { console.error(`not found: ${scope} ${service} ${field}`); process.exitCode = 1; return; }
      process.stdout.write(typeof value === 'string' ? `${value}\n` : `${JSON.stringify(value)}\n`);
      return;
    }
    case 'migrate-infisical':
      return migrate(dataDir(), Boolean(flag(args, 'apply')));
    default:
      console.error('usage: secrets.cli.mjs status | keygen | encrypt [--apply] | get <scope> <service> <field> | migrate-infisical [--apply]');
      process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exitCode = 1;
});
