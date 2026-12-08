import { describe, expect, it } from 'vitest';
import { clickCounter, fireEvent } from './harness.jsx';

describe('clickCounter', () => {
  it('counts every click the page receives, not only those made through it', async () => {
    const button = document.createElement('button');
    document.body.append(button);
    const clicks = clickCounter();
    fireEvent.click(button);
    button.click();
    await clicks.click(button);
    expect(clicks.count).toBe(3);
    button.remove();
  });
});
