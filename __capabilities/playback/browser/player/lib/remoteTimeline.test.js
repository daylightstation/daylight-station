import { describe, expect, it } from 'vitest';
import {
  applyRemoteCommand,
  initialRemoteState,
  isRemoteTimeline,
  projectPositionMs,
  reduceRemoteMessage,
  seekCommandFor,
} from './remoteTimeline.js';

const intake = {
  id: 'intake:phone-1', assetId: 'intake:phone-1', mediaUrl: '/api/v1/intake/phone-1/stream',
  format: 'audio', title: 'Test Book', duration: 36000, isLive: true, resumable: false,
  metadata: {
    timeline: 'remote', transport: 'remote', intakeId: 'phone-1', artist: 'Test Author', album: 'Test Book',
    positionMs: 1957420, durationMs: 36000000, playbackState: 'paused',
  },
};

describe('remote timeline state', () => {
  it('recognises a remote-timeline item by its metadata', () => {
    expect(isRemoteTimeline(intake)).toBe(true);
    expect(isRemoteTimeline({ format: 'audio', metadata: {} })).toBe(false);
    expect(isRemoteTimeline(null)).toBe(false);
  });

  it('starts from the play response metadata', () => {
    const s = initialRemoteState(intake, 1000);
    expect(s).toMatchObject({ sourceId: 'phone-1', transport: 'paused', positionMs: 1957420, durationMs: 36000000 });
    expect(s.track).toEqual({ title: 'Test Book', artist: 'Test Author', album: 'Test Book' });
  });

  it('holds still while paused and projects forward on the local clock while playing', () => {
    const paused = initialRemoteState(intake, 1000);
    expect(projectPositionMs(paused, 61000)).toBe(1957420);
    const playing = { ...paused, transport: 'playing' };
    expect(projectPositionMs(playing, 3500)).toBe(1959920);
  });

  it('never projects past the end', () => {
    const s = { ...initialRemoteState(intake, 0), transport: 'playing', positionMs: 35999000 };
    expect(projectPositionMs(s, 10000)).toBe(36000000);
  });

  it('re-anchors on a pushed sample, using the receive time rather than sampledAt', () => {
    const s = initialRemoteState(intake, 0);
    const next = reduceRemoteMessage(s, {
      type: 'intake.session.progressed',
      data: { sourceId: 'phone-1', transport: 'playing', positionMs: 2000000, sampledAt: 999999999999,
        track: { title: 'Test Book', artist: 'Test Author', album: 'Test Book', durationMs: 36000000 } },
    }, 5000);
    expect(projectPositionMs(next, 7000)).toBe(2002000);
  });

  it('takes a new track from a changed session', () => {
    const s = initialRemoteState(intake, 0);
    const next = reduceRemoteMessage(s, {
      type: 'intake.session.changed',
      data: { sourceId: 'phone-1', transport: 'playing', positionMs: 0,
        track: { title: 'Other Book', artist: 'Other Author', album: 'Other Album', durationMs: 5000000 } },
    }, 0);
    expect(next.track).toEqual({ title: 'Other Book', artist: 'Other Author', album: 'Other Album' });
    expect(next.durationMs).toBe(5000000);
  });

  it('ignores another source', () => {
    const s = initialRemoteState(intake, 0);
    expect(reduceRemoteMessage(s, { type: 'intake.session.progressed', data: { sourceId: 'other', positionMs: 1 } }, 0)).toBe(s);
  });

  it('ends stopped where it was, still showing', () => {
    const s = { ...initialRemoteState(intake, 0), transport: 'playing' };
    const ended = reduceRemoteMessage(s, { type: 'intake.session.ended', data: { sourceId: 'phone-1' } }, 4000);
    expect(ended).toMatchObject({ transport: 'stopped', ended: true, positionMs: 1961420 });
    expect(projectPositionMs(ended, 90000)).toBe(1961420);
  });

  it('shows a command before the phone confirms it', () => {
    const s = initialRemoteState(intake, 0);
    expect(applyRemoteCommand(s, 'play', 0).transport).toBe('playing');
    expect(applyRemoteCommand(s, 'next', 0).positionMs).toBe(1972420);
    expect(applyRemoteCommand(s, 'previous', 0).positionMs).toBe(1942420);
    expect(applyRemoteCommand({ ...s, positionMs: 3000 }, 'previous', 0).positionMs).toBe(0);
    const playing = applyRemoteCommand(s, 'play', 0);
    expect(applyRemoteCommand(playing, 'pause', 2000)).toMatchObject({ transport: 'paused', positionMs: 1959420 });
  });

  it('turns a seek into one 15 s step in its direction', () => {
    expect(seekCommandFor(10)).toBe('next');
    expect(seekCommandFor(-600)).toBe('previous');
    expect(seekCommandFor(0)).toBe(null);
    expect(seekCommandFor(NaN)).toBe(null);
  });
});
