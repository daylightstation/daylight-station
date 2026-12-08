import { describe, it, expect } from 'vitest';
import { describeRefusal } from './commandWords.js';

describe('describeRefusal', () => {
  it('names a guest the people directory does not allow', () => {
    expect(describeRefusal('person_archived')).toMatch(/archived/);
    expect(describeRefusal('person_unknown')).toMatch(/no longer in the people list/);
    expect(describeRefusal('something_else')).toBe("That change couldn't be saved.");
  });
});
