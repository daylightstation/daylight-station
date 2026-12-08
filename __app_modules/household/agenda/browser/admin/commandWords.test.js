import { describe, it, expect } from 'vitest';
import { describeChange, describeRefusal } from './commandWords.js';

describe('describeRefusal', () => {
  it('names a guest the people directory does not allow', () => {
    expect(describeRefusal('person_archived')).toMatch(/archived/);
    expect(describeRefusal('person_unknown')).toMatch(/no longer in the people list/);
    expect(describeRefusal('something_else')).toBe("That change couldn't be saved.");
  });
});

describe('describeChange', () => {
  const words = { rowTitle: () => 'Row', dateLabel: () => 'Tonight', seriesTitle: 'Night' };
  it('names who is here without naming a command', () => {
    expect(describeChange({ type: 'remove-person', date: 'd' }, words)).toBe('Took a guest off tonight');
    expect(describeChange({ type: 'set-away', date: 'd', away: true }, words)).toBe('Someone away tonight');
    expect(describeChange({ type: 'set-away', date: 'd', away: false }, words)).toBe('Someone back tonight');
  });
  it('names the person when the directory knows them', () => {
    const named = { ...words, personName: (person) => (person.id === 'x' ? 'Visitor' : null) };
    const person = { kind: 'guest', id: 'x' };
    expect(describeChange({ type: 'set-away', date: 'd', away: true, person }, named)).toBe('Visitor away tonight');
    expect(describeChange({ type: 'remove-person', date: 'd', person }, named)).toBe('Took Visitor off tonight');
    expect(describeChange({ type: 'add-person', date: 'd', person }, named)).toBe('Added Visitor tonight');
  });
});
