import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
// The shared Lists table: its planner files are checked against `banned` only.
const shared = path.resolve(root, '../../../__capabilities/content-catalog/browser/admin');
const banned = /\b(fhe|hymn|spotlight|lesson|clip|singalong|plex|family-selector)\b/i;
const weekday = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i;
const governed = [
  'portable/occurrences.mjs',
  'portable/presence.mjs',
  'portable/resolveTable.mjs',
  'portable/programCommands.mjs',
  'server/domain/programContract.mjs',
  'server/adapters/YamlProgramStore.mjs',
  'server/application/OccurrenceWriter.mjs',
  'server/application/heldHistory.mjs',
  'server/application/AgendaProgramService.mjs',
  'server/application/ProgramMigration.mjs',
  '../../../__capabilities/content-catalog/server/application/services/ContentSequenceService.mjs',
];

const sharedGoverned = [];

describe('agenda code knows no series by name', () => {
  for (const file of sharedGoverned) {
    it(`shared table: ${file}`, () => {
      expect(readFileSync(path.join(shared, file), 'utf8')).not.toMatch(banned);
    });
  }
  for (const file of governed) {
    it(file, () => {
      const text = readFileSync(path.join(root, file), 'utf8');
      expect(text).not.toMatch(banned);
      if (!file.endsWith('occurrences.mjs')) {
        expect(text).not.toMatch(weekday);
      }
    });
  }
});
