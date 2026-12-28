import { describe, expect, it } from 'vitest';
import {
  createProject,
  type Clip,
  type Track,
} from '@kdenlive-mcp/project-core';

import { exportInterchange, parseInterchange } from './interchange.js';
import { buildImportPlan } from './plan.js';

function mixProject(kind: Track['kind']) {
  const project = createProject('Mix fixture', {
    id: '00000000-0000-4000-8000-000000000010',
    now: new Date('2026-08-22T00:00:00.000Z'),
  });
  const assetId = '00000000-0000-4000-8000-000000000011';
  project.assets.push({
    id: assetId,
    name: 'mix-source.mkv',
    kind: 'av',
    location: { kind: 'managed', path: 'media/mix-source.mkv' },
    sha256: 'b'.repeat(64),
    probe: {
      durationFrames: 200,
      durationSeconds: 200 / 30,
      formatName: 'matroska',
      sizeBytes: 1,
      video: {
        codec: 'ffv1',
        width: 1920,
        height: 1080,
        frameRate: { numerator: 30, denominator: 1 },
        variableFrameRate: false,
        rotation: 0,
        pixelFormat: 'yuv420p',
        colorPrimaries: 'bt709',
        colorTransfer: 'bt709',
        colorSpace: 'bt709',
      },
      audio: {
        codec: 'pcm_s16le',
        sampleRate: 48_000,
        channels: 2,
        channelLayout: 'stereo',
      },
    },
  });
  const makeClip = (
    suffix: string,
    timelineStart: number,
    sourceIn: number,
    sourceOut: number,
  ): Clip => ({
    id: `00000000-0000-4000-8000-0000000000${suffix}`,
    assetId,
    name: `Clip ${suffix}`,
    timelineStart,
    sourceIn,
    sourceOut,
    speed: { numerator: 1, denominator: 1 },
    transform: { x: 0, y: 0, width: 1, height: 1, rotation: 0 },
    crop: { top: 0, right: 0, bottom: 0, left: 0 },
    opacity: 1,
    audio: { volume: 1, pan: 0, muted: false },
    linkedClipIds: [],
    propertyKeyframes: {},
    effects: [],
  });
  const clips = [
    makeClip('21', 0, 10, 50),
    makeClip('22', 40, 10, 50),
    makeClip('23', 80, 10, 50),
  ];
  const track: Track = {
    id: '00000000-0000-4000-8000-000000000020',
    name: kind === 'video' ? 'V1' : 'A1',
    kind,
    locked: false,
    syncLocked: false,
    muted: false,
    hidden: false,
    clips,
  };
  project.tracks.push(track);
  const transition = (
    suffix: string,
    fromIndex: number,
    toIndex: number,
    start: number,
    duration: number,
    service = kind === 'video' ? 'luma' : 'mix',
  ) => ({
    id: `00000000-0000-4000-8000-0000000000${suffix}`,
    service,
    trackId: track.id,
    fromClipId: clips[fromIndex]?.id ?? '',
    toClipId: clips[toIndex]?.id ?? '',
    start,
    duration,
    parameters: {},
  });
  return { project, track, clips, transition };
}

function transitionBlock(contents: string, transitionId: string): string {
  return (
    new RegExp(
      `<transition id="mix-${transitionId}"[\\s\\S]*?</transition>`,
      'u',
    ).exec(contents)?.[0] ?? ''
  );
}

describe('interchange core', () => {
  it('exports deterministic, provenance-preserving Kdenlive and OTIO documents', () => {
    const project = createProject('Unicode آزمون');
    const kdenlive = exportInterchange(project, 'kdenlive');
    const otio = exportInterchange(project, 'otio');
    expect(exportInterchange(project, 'kdenlive').contents).toBe(
      kdenlive.contents,
    );
    expect(parseInterchange(kdenlive.contents, 'kdenlive').project).toEqual(
      project,
    );
    expect(parseInterchange(otio.contents, 'otio').project).toEqual(project);
  });

  it('writes captions as an editable ASS sidecar and Kdenlive subtitle filter', () => {
    const project = createProject('Captioned', {
      id: '00000000-0000-4000-8000-000000000001',
      now: new Date('2026-08-22T00:00:00.000Z'),
    });
    project.captions.push({
      id: '00000000-0000-4000-8000-000000000002',
      start: 30,
      end: 90,
      text: 'Visible, {caption}\n\u0641\u0627\u0631\u0633\u06cc',
      style: { preset: 'default', position: 'bottom' },
    });

    const exported = exportInterchange(project, 'kdenlive', {
      captionFileName: 'Captioned.kdenlive.ass',
    });
    expect(exported.contents).toContain(
      '<property name="mlt_service">avfilter.subtitles</property>',
    );
    expect(exported.contents).toContain(
      '<property name="av.filename">Captioned.kdenlive.ass</property>',
    );
    expect(exported.contents).toContain(
      '<property name="av.alpha">1</property>',
    );
    expect(exported.contents).not.toContain('qtext');
    expect(exported.contents).not.toContain('caption0');
    expect(exported.sidecars).toHaveLength(1);
    expect(exported.sidecars[0]).toMatchObject({
      role: 'captions',
      fileName: 'Captioned.kdenlive.ass',
    });
    expect(exported.sidecars[0]?.contents).toContain('PlayResX: 1920');
    expect(exported.sidecars[0]?.contents).toContain('PlayResY: 1080');
    expect(exported.sidecars[0]?.contents).toContain(
      'Dialogue: 0,0:00:01.00,0:00:03.00',
    );
    expect(exported.sidecars[0]?.contents).toContain(
      'Visible, \\{caption\\}\\N\u0641\u0627\u0631\u0633\u06cc',
    );
    expect(exported.sidecars[0]?.sha256).toMatch(/^[a-f0-9]{64}$/u);
  });

  it('uses a stable fallback style for unsupported caption presets and keeps ASS timings safe', () => {
    const project = createProject('Fractional');
    project.settings = {
      ...project.settings,
      fps: { numerator: 30_000, denominator: 1_001 },
    };
    project.captions.push({
      id: '00000000-0000-4000-8000-000000000003',
      start: 1,
      end: 2,
      text: 'One frame',
      style: { preset: 'brand-custom', position: 'top' },
    });
    const exported = exportInterchange(project, 'kdenlive');
    expect(exported.fidelity).toContainEqual(
      expect.objectContaining({ code: 'KDENLIVE_CAPTION_PRESET_FALLBACK' }),
    );
    expect(exported.sidecars[0]?.contents).toContain(
      'Dialogue: 0,0:00:00.03,0:00:00.07',
    );
    expect(exported.sidecars[0]?.contents).toContain('MCP_default_top_');
  });

  it('writes the MLT media root and warns about transitions that cannot be exported', () => {
    const project = createProject('Rooted');
    project.captions.push({
      id: '00000000-0000-4000-8000-000000000008',
      start: 0,
      end: 30,
      text: 'Rooted caption',
      style: { preset: 'default', position: 'bottom' },
    });
    const exported = exportInterchange(project, 'kdenlive', {
      mediaRoot: 'C:/projects/rooted',
      captionFileName: 'Rooted.kdenlive.ass',
      captionFilterPath: 'artifacts/Rooted.kdenlive.ass',
    });
    expect(exported.contents).toContain(
      '<mlt LC_NUMERIC="C" version="7.43.0" producer="main_bin" root="C:/projects/rooted">',
    );
    expect(exported.contents).toContain(
      '<property name="av.filename">artifacts/Rooted.kdenlive.ass</property>',
    );
    expect(exported.sidecars[0]?.fileName).toBe('Rooted.kdenlive.ass');
    expect(exported.contents).toContain(
      '<property name="kdenlive:docproperties.kdenliveversion">26.12.0</property>',
    );
    expect(exported.targetVersion).toBe('Kdenlive 26.12.x / document 1.1');
    project.transitions.push({
      id: '00000000-0000-4000-8000-000000000004',
      service: 'luma',
      trackId: '00000000-0000-4000-8000-000000000005',
      fromClipId: '00000000-0000-4000-8000-000000000006',
      toClipId: '00000000-0000-4000-8000-000000000007',
      start: 0,
      duration: 10,
      parameters: {},
    });
    const withTransition = exportInterchange(project, 'kdenlive');
    expect(withTransition.fidelity).toContainEqual(
      expect.objectContaining({
        code: 'KDENLIVE_TRANSITION_NOT_EXPORTED',
        entityId: '00000000-0000-4000-8000-000000000004',
      }),
    );
  });

  it('exports a supported transition as a native Kdenlive same-track mix', () => {
    const { project, transition } = mixProject('video');
    const mix = transition('31', 0, 1, 30, 20);
    project.transitions.push(mix);
    const exported = exportInterchange(project, 'kdenlive');
    expect(exported.fidelity).not.toContainEqual(
      expect.objectContaining({ code: 'KDENLIVE_TRANSITION_NOT_EXPORTED' }),
    );
    expect(exported.fidelity).not.toContainEqual(
      expect.objectContaining({
        code: 'KDENLIVE_TRANSITION_INSUFFICIENT_HANDLES',
      }),
    );
    expect(exported.contents).toContain('<playlist id="playlist0">');
    expect(exported.contents).toContain('in="10" out="59"');
    expect(exported.contents).toContain('<blank length="30"/>');
    expect(exported.contents).toContain('in="0" out="49"');
    const block = transitionBlock(exported.contents, mix.id);
    expect(block).toContain('in="30" out="50"');
    expect(block).toContain('<property name="a_track">0</property>');
    expect(block).toContain('<property name="b_track">1</property>');
    expect(block).toContain('<property name="mlt_service">luma</property>');
    expect(block).toContain('<property name="kdenlive_id">luma</property>');
    expect(block).toContain('<property name="kdenlive:mixcut">10</property>');
    expect(parseInterchange(exported.contents, 'kdenlive').project).toEqual(
      project,
    );
  });

  it('alternates mix layers for chained transitions and supports audio mixes', () => {
    const video = mixProject('video');
    video.project.transitions.push(
      video.transition('32', 0, 1, 30, 20),
      video.transition('33', 1, 2, 70, 20),
    );
    const exported = exportInterchange(video.project, 'kdenlive');
    const first = transitionBlock(
      exported.contents,
      video.transition('32', 0, 1, 30, 20).id,
    );
    const second = transitionBlock(
      exported.contents,
      video.transition('33', 1, 2, 70, 20).id,
    );
    expect(first).toContain('<property name="a_track">0</property>');
    expect(first).toContain('<property name="b_track">1</property>');
    expect(second).toContain('<property name="a_track">1</property>');
    expect(second).toContain('<property name="b_track">0</property>');
    expect(exported.contents).toContain('in="0" out="59"');

    const audio = mixProject('audio');
    const audioMix = audio.transition('34', 0, 1, 30, 20, 'mix');
    audio.project.transitions.push(audioMix);
    const audioExport = exportInterchange(audio.project, 'kdenlive');
    expect(audioExport.fidelity).toEqual([]);
    const audioBlock = transitionBlock(audioExport.contents, audioMix.id);
    expect(audioBlock).toContain('<property name="a_track">0</property>');
    expect(audioBlock).toContain('<property name="b_track">1</property>');
    expect(audioBlock).toContain('<property name="mlt_service">mix</property>');
    expect(audioBlock).toContain('<property name="kdenlive_id">mix</property>');
    expect(audioBlock).toContain('<property name="reverse">0</property>');
    expect(audioBlock).toContain(
      '<property name="accepts_blanks">1</property>',
    );
    expect(audioBlock).toContain(
      '<property name="kdenlive:mixcut">10</property>',
    );
  });

  it('keeps a hard cut and warns when transition handles are insufficient', () => {
    const fixture = mixProject('video');
    const asset = fixture.project.assets[0];
    if (asset === undefined) throw new Error('fixture asset missing');
    fixture.project.assets[0] = {
      ...asset,
      probe: { ...asset.probe, durationFrames: 52 },
    };
    const mix = fixture.transition('35', 0, 1, 30, 20);
    fixture.project.transitions.push(mix);
    const exported = exportInterchange(fixture.project, 'kdenlive');
    expect(exported.fidelity).toContainEqual(
      expect.objectContaining({
        code: 'KDENLIVE_TRANSITION_INSUFFICIENT_HANDLES',
        entityId: mix.id,
      }),
    );
    expect(transitionBlock(exported.contents, mix.id)).toBe('');
    expect(exported.contents).toContain('in="10" out="49"');
  });

  it('extends an unknown-duration producer to cover transition handles', () => {
    const fixture = mixProject('video');
    const asset = fixture.project.assets[0];
    if (asset === undefined) throw new Error('fixture asset missing');
    fixture.project.assets[0] = {
      ...asset,
      probe: { ...asset.probe, durationFrames: null },
    };
    const [first, second] = fixture.clips;
    if (first === undefined || second === undefined)
      throw new Error('fixture clips missing');
    first.sourceIn = 100;
    first.sourceOut = 140;
    second.sourceIn = 110;
    second.sourceOut = 150;
    const mix = fixture.transition('37', 0, 1, 30, 20);
    fixture.project.transitions.push(mix);
    const exported = exportInterchange(fixture.project, 'kdenlive');
    expect(exported.fidelity).toEqual([]);
    expect(exported.contents).toContain(
      '<producer id="producer0" in="0" out="149">',
    );
  });

  it('warns for transition services that Kdenlive cannot export natively', () => {
    const fixture = mixProject('video');
    const mix = fixture.transition('36', 0, 1, 30, 20, 'frei0r.cairoblend');
    fixture.project.transitions.push(mix);
    const exported = exportInterchange(fixture.project, 'kdenlive');
    expect(exported.fidelity).toContainEqual(
      expect.objectContaining({
        code: 'KDENLIVE_TRANSITION_NOT_EXPORTED',
        entityId: mix.id,
      }),
    );
    expect(transitionBlock(exported.contents, mix.id)).toBe('');
  });

  it('rejects XML entity declarations and foreign round-trips', () => {
    expect(() =>
      parseInterchange('<!DOCTYPE x [<!ENTITY x "boom">]><mlt/>', 'kdenlive'),
    ).toThrow(/DTD/u);
    const current = createProject('Current');
    const foreign = parseInterchange(
      exportInterchange(createProject('Foreign'), 'otio').contents,
      'otio',
    );
    expect(
      buildImportPlan({ mode: 'roundtrip', current, parsed: foreign }).canApply,
    ).toBe(false);
  });

  it('parses adversarial Kdenlive property markup in linear time', () => {
    const project = createProject('Adversarial');
    const exported = exportInterchange(project, 'kdenlive').contents;
    const marker = '<property name="kdenlive_mcp.project">';
    const markerStart = exported.indexOf(marker);
    const closingStart = exported.indexOf('</property>', markerStart);
    const truncated = exported.slice(0, closingStart);
    const repeated = marker.repeat(20_000);

    const started = performance.now();
    const parsed = parseInterchange(repeated, 'kdenlive');
    const elapsed = performance.now() - started;

    expect(parsed.project.name).toBe('Imported Kdenlive project');
    expect(elapsed).toBeLessThan(1000);
    expect(parseInterchange(truncated, 'kdenlive').project.name).toBe(
      'Imported Kdenlive project',
    );
    const withWhitespace = exported.replace(
      marker,
      '<property\n\tname="kdenlive_mcp.project">',
    );
    expect(parseInterchange(withWhitespace, 'kdenlive').project).toEqual(
      project,
    );
  });
});
