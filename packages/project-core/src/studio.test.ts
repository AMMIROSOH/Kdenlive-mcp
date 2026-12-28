import { describe, expect, it } from 'vitest';

import { createProject, newId } from './project.js';
import { projectSchema, type Clip, type Project } from './schema.js';
import {
  STUDIO_CLIP_COLORS,
  buildStudioClipDetail,
  buildStudioSnapshot,
  diffStudioSnapshots,
} from './studio.js';

function makeAsset(name: string, kind: 'video' | 'audio' | 'image') {
  return {
    id: newId(),
    name,
    kind,
    location: {
      kind: 'external' as const,
      path: `C:\\private\\media\\${name}`,
    },
    sha256: 'a'.repeat(64),
    probe: {
      durationFrames: 300,
      durationSeconds: 10,
      formatName: 'mp4',
      sizeBytes: 1024,
      video: null,
      audio: null,
    },
  };
}

function makeClip(
  assetId: string,
  name: string,
  timelineStart: number,
  sourceOut: number,
): Clip {
  return {
    id: newId(),
    assetId,
    name,
    timelineStart,
    sourceIn: 0,
    sourceOut,
    speed: { numerator: 1, denominator: 1 },
    transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
    crop: { top: 0, right: 0, bottom: 0, left: 0 },
    opacity: 1,
    audio: { volume: 1, pan: 0, muted: false },
    linkedClipIds: [],
    propertyKeyframes: {},
    effects: [],
  };
}

function sampleProject(): Project {
  const videoAsset = makeAsset('intro.mp4', 'video');
  const audioAsset = makeAsset('music.wav', 'audio');
  const videoTrackId = newId();
  const audioTrackId = newId();
  return projectSchema.parse({
    ...createProject('Studio projection'),
    assets: [videoAsset, audioAsset],
    tracks: [
      {
        id: videoTrackId,
        name: 'V1',
        kind: 'video',
        locked: false,
        syncLocked: false,
        muted: false,
        hidden: false,
        clips: [makeClip(videoAsset.id, 'Intro', 0, 150)],
      },
      {
        id: audioTrackId,
        name: 'A1',
        kind: 'audio',
        locked: false,
        syncLocked: false,
        muted: false,
        hidden: false,
        clips: [makeClip(audioAsset.id, 'Music', 0, 300)],
      },
    ],
  });
}

function advance(project: Project, changes: Partial<Project>): Project {
  return projectSchema.parse({
    ...project,
    ...changes,
    revision: project.revision + 1,
    updatedAt: new Date().toISOString(),
  });
}

describe('studio projection', () => {
  it('projects tracks, clips, and Kdenlive clip colours without exposing media paths', () => {
    const project = sampleProject();
    const snapshot = buildStudioSnapshot(project);
    expect(snapshot.projectId).toBe(project.id);
    expect(snapshot.duration).toBe(300);
    expect(snapshot.tracks).toHaveLength(2);
    const videoClip = snapshot.tracks[0]?.clips[0];
    const audioClip = snapshot.tracks[1]?.clips[0];
    expect(videoClip).toMatchObject({
      name: 'Intro',
      start: 0,
      end: 150,
      duration: 150,
      component: 'video',
      color: STUDIO_CLIP_COLORS.video,
    });
    expect(audioClip).toMatchObject({
      name: 'Music',
      component: 'audio',
      color: STUDIO_CLIP_COLORS.audio,
    });
    expect(STUDIO_CLIP_COLORS).toMatchObject({
      video: '#1d99f3',
      audio: '#1c806a',
      title: '#775dc6',
      image: '#f67400',
    });
    expect(JSON.stringify(snapshot)).not.toContain('C:\\\\private');
    expect(JSON.stringify(snapshot)).not.toContain('private');
    expect(snapshot.assets).toEqual([
      expect.objectContaining({
        name: 'intro.mp4',
        used: true,
        clipCount: 1,
        durationFrames: 300,
      }),
      expect.objectContaining({
        name: 'music.wav',
        used: true,
        clipCount: 1,
      }),
    ]);
  });

  it('builds read-only clip inspector details with keyframes and no media paths', () => {
    const base = sampleProject();
    const track = base.tracks[0];
    const audioTrack = base.tracks[1];
    const clip = track?.clips[0];
    if (track === undefined || clip === undefined || audioTrack === undefined)
      throw new Error('Sample project layout is incomplete');
    const project = projectSchema.parse({
      ...base,
      tracks: [
        {
          ...track,
          clips: [
            {
              ...clip,
              propertyKeyframes: {
                opacity: [
                  { id: newId(), frame: 0, value: 0, interpolation: 'linear' },
                  { id: newId(), frame: 60, value: 1, interpolation: 'smooth' },
                ],
              },
              effects: [
                {
                  id: newId(),
                  service: 'brightness',
                  enabled: true,
                  parameters: { level: 1.1 },
                  keyframes: {
                    level: [
                      {
                        id: newId(),
                        frame: 0,
                        value: 0.8,
                        interpolation: 'linear',
                      },
                      {
                        id: newId(),
                        frame: 30,
                        value: 1.2,
                        interpolation: 'linear',
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
        audioTrack,
      ],
    });
    const detail = buildStudioClipDetail(project, clip.id);
    expect(detail).not.toBeNull();
    expect(detail).toMatchObject({
      id: clip.id,
      name: 'Intro',
      trackName: 'V1',
      timing: {
        start: 0,
        end: 150,
        duration: 150,
        sourceIn: 0,
        sourceOut: 150,
      },
      source: { name: 'intro.mp4', kind: 'video', durationFrames: 300 },
      properties: { opacity: 1, audio: { volume: 1, pan: 0, muted: false } },
    });
    expect(detail?.effects[0]?.service).toBe('brightness');
    expect(detail?.propertyKeyframes.opacity).toHaveLength(2);
    expect(JSON.stringify(detail)).not.toContain('private');
    expect(buildStudioClipDetail(project, newId())).toBeNull();
  });

  it('reports trim, move, add, and remove diffs with chips and regions', () => {
    const project = sampleProject();
    const before = buildStudioSnapshot(project);
    const track = project.tracks[0];
    const audioTrack = project.tracks[1];
    const clip = track?.clips[0];
    if (track === undefined || audioTrack === undefined || clip === undefined)
      throw new Error('Sample project layout is incomplete');
    const trimmedTrack = {
      ...track,
      clips: [{ ...clip, sourceOut: 100, timelineStart: 30 }],
    };
    const trimmedProject = advance(project, {
      tracks: [trimmedTrack, audioTrack],
    });
    const trimmedSnapshot = buildStudioSnapshot(trimmedProject);
    const diff = diffStudioSnapshots(
      before,
      trimmedSnapshot,
      'timeline_trim_clip',
    );
    expect(diff).toMatchObject({
      fromRevision: 0,
      toRevision: 1,
      operation: 'timeline_trim_clip',
      gesture: 'trim',
    });
    expect(diff.trimmedClipIds).toEqual([clip.id]);
    expect(diff.movedClipIds).toEqual([clip.id]);
    expect(diff.summary).toContain('trimmed');
    expect(diff.chips.some((chip) => chip.label === 'duration')).toBe(true);
    expect(diff.region).toEqual({ start: 0, end: 150 });

    const extraClip = makeClip(clip.assetId, 'Outro', 200, 50);
    const addedTrack = {
      ...trimmedTrack,
      clips: [...trimmedTrack.clips, extraClip],
    };
    const addedProject = advance(trimmedProject, {
      tracks: [addedTrack, audioTrack],
    });
    const addedDiff = diffStudioSnapshots(
      trimmedSnapshot,
      buildStudioSnapshot(addedProject),
      'timeline_add_clips',
    );
    expect(addedDiff.gesture).toBe('add');
    expect(addedDiff.addedClipIds).toEqual([extraClip.id]);
    expect(addedDiff.region).toEqual({ start: 200, end: 250 });

    const removedProject = advance(addedProject, {
      tracks: [{ ...addedTrack, clips: [extraClip] }, audioTrack],
    });
    const removedDiff = diffStudioSnapshots(
      buildStudioSnapshot(addedProject),
      buildStudioSnapshot(removedProject),
      'timeline_remove_clips',
    );
    expect(removedDiff.gesture).toBe('remove');
    expect(removedDiff.removedClipIds).toContain(clip.id);
  });

  it('summarises creative edits, undos, redos, and restores', () => {
    const project = sampleProject();
    const before = buildStudioSnapshot(project);
    const markerProject = advance(project, {
      markers: [
        {
          id: newId(),
          frame: 12,
          kind: 'chapter',
          label: 'Hook',
          color: '#3daee9',
        },
      ],
    });
    const markerDiff = diffStudioSnapshots(
      before,
      buildStudioSnapshot(markerProject),
      'marker_edit',
    );
    expect(markerDiff).toMatchObject({
      gesture: 'marker',
      markersChanged: true,
      summary: 'added 1 marker',
    });
    const next = buildStudioSnapshot(markerProject);
    expect(diffStudioSnapshots(next, next, 'project_undo').gesture).toBe(
      'undo',
    );
    expect(diffStudioSnapshots(next, next, 'project_redo').gesture).toBe(
      'redo',
    );
    expect(diffStudioSnapshots(next, next, 'checkpoint_restore').summary).toBe(
      'restored a checkpoint',
    );
  });

  it('summarises splits and speed changes instead of calling them trims', () => {
    const project = sampleProject();
    const before = buildStudioSnapshot(project);
    const track = project.tracks[0];
    const audioTrack = project.tracks[1];
    const clip = track?.clips[0];
    if (track === undefined || audioTrack === undefined || clip === undefined)
      throw new Error('Sample project layout is incomplete');
    const splitTrack = {
      ...track,
      clips: [
        { ...clip, sourceOut: 60 },
        makeClip(clip.assetId, 'Intro', 60, 150),
      ],
    };
    const splitProject = advance(project, {
      tracks: [splitTrack, audioTrack],
    });
    const splitDiff = diffStudioSnapshots(
      before,
      buildStudioSnapshot(splitProject),
      'timeline_split_clip',
    );
    expect(splitDiff.gesture).toBe('split');
    expect(splitDiff.summary).toBe('split “Intro”');

    const spedTrack = {
      ...track,
      clips: [
        {
          ...clip,
          sourceIn: 150,
          sourceOut: 300,
          speed: { numerator: 2, denominator: 1 },
        },
      ],
    };
    const spedProject = advance(project, { tracks: [spedTrack, audioTrack] });
    const spedDiff = diffStudioSnapshots(
      before,
      buildStudioSnapshot(spedProject),
      'timeline_set_speed',
    );
    expect(spedDiff.gesture).toBe('edit');
    expect(spedDiff.summary).toBe('changed speed of “Intro”');
  });
});
