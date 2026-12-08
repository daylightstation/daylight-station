import { describe, expect, it, vi } from 'vitest';
import { programSender } from './useProgramOutbox.js';

function httpError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

describe('programSender', () => {
  it('sends runs of commands together and each undo on its own, in order', async () => {
    const calls = [];
    const client = {
      commands: vi.fn(async (_id, commands) => {
        calls.push(['commands', commands.map((command) => command.op_id)]);
        return { document: { revision: 2, applied: commands.map((command) => command.op_id), rejected: [] } };
      }),
      undo: vi.fn(async (_id, undoes, opId) => {
        calls.push(['undo', undoes, opId]);
        return { document: { revision: 3, applied: [opId], rejected: [] } };
      }),
    };
    const send = programSender(client, 'series-a');
    const result = await send([
      { op_id: 'a', type: 'set-cell' },
      { op_id: 'b', type: 'set-cell' },
      { op_id: 'c', type: 'undo', undoes: 'a' },
      { op_id: 'd', type: 'set-cell' },
    ]);
    expect(calls).toEqual([['commands', ['a', 'b']], ['undo', 'a', 'c'], ['commands', ['d']]]);
    expect(result.applied).toEqual(['a', 'b', 'c', 'd']);
    expect(result.revision).toBe(3);
  });

  it('a refusal becomes a rejected command with its message; a network error throws', async () => {
    const conflict = httpError(409, 'undo_conflict', 'Undo the later change first');
    const refusing = { undo: vi.fn(async () => { throw conflict; }) };
    const result = await programSender(refusing, 's')([{ op_id: 'u', type: 'undo', undoes: 'a' }]);
    expect(result.rejected).toEqual([{ op_id: 'u', code: 'undo_conflict', message: 'Undo the later change first' }]);
    const offline = { commands: vi.fn(async () => { throw new TypeError('Failed to fetch'); }) };
    await expect(programSender(offline, 's')([{ op_id: 'a', type: 'set-cell' }])).rejects.toThrow('Failed to fetch');
  });
});
