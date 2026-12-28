import { clipDuration } from './editing.js';
import { framesToTimecode } from './frame-math.js';
import type {
  Asset,
  Caption,
  Keyframe,
  Marker,
  Project,
  TextOverlay,
  Transition,
} from './schema.js';

/**
 * Kdenlive's default timeline clip colours under Breeze Dark. Derived from
 * Kdenlive's timelinecontroller.cpp defaults and kdenlivesettings.kcfg:
 * video = KColorScheme LinkText (#1d99f3), audio = thumbColor1 (#2ac1a0)
 * darkened 150 (HSV value), title = LinkText + NegativeText - 128,
 * image = NeutralText, slideshow = LinkText + NeutralText - 128.
 */
export const STUDIO_CLIP_COLORS = {
  video: '#1d99f3',
  audio: '#1c806a',
  image: '#f67400',
  title: '#775dc6',
  slideshow: '#938d73',
} as const;

export type StudioClipComponent = 'video' | 'audio' | 'image' | 'title';

export interface StudioClip {
  readonly id: string;
  readonly trackId: string;
  readonly assetId: string;
  readonly name: string;
  readonly component: StudioClipComponent;
  readonly assetKind: Asset['kind'] | 'text';
  readonly start: number;
  readonly end: number;
  readonly duration: number;
  readonly sourceIn: number;
  readonly sourceOut: number;
  readonly speed: { readonly numerator: number; readonly denominator: number };
  readonly linkedClipIds: readonly string[];
  readonly opacity: number;
  readonly volume: number;
  readonly muted: boolean;
  readonly effectCount: number;
  readonly color: string;
}

export interface StudioTrack {
  readonly id: string;
  readonly name: string;
  readonly kind: 'video' | 'audio';
  readonly locked: boolean;
  readonly muted: boolean;
  readonly hidden: boolean;
  readonly clips: readonly StudioClip[];
}

export interface StudioTransition {
  readonly id: string;
  readonly service: string;
  readonly trackId: string;
  readonly fromClipId: string;
  readonly toClipId: string;
  readonly start: number;
  readonly duration: number;
}

export interface StudioMarker {
  readonly id: string;
  readonly frame: number;
  readonly kind: Marker['kind'];
  readonly label: string;
  readonly color: string;
}

export interface StudioCaption {
  readonly id: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly style: Caption['style'];
}

export interface StudioText {
  readonly id: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly style: TextOverlay['style'];
}

export interface StudioAsset {
  readonly id: string;
  readonly name: string;
  readonly kind: Asset['kind'];
  readonly durationFrames: number | null;
  readonly durationSeconds: number | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly used: boolean;
  readonly clipCount: number;
}

export interface StudioKeyframe {
  readonly frame: number;
  readonly value: number | string | boolean;
  readonly interpolation: 'linear' | 'hold' | 'smooth';
}

export interface StudioEffectDetail {
  readonly id: string;
  readonly service: string;
  readonly enabled: boolean;
  readonly parameters: Readonly<Record<string, number | string | boolean>>;
  readonly keyframes: Readonly<Record<string, readonly StudioKeyframe[]>>;
}

export interface StudioClipDetail {
  readonly id: string;
  readonly name: string;
  readonly trackId: string;
  readonly trackName: string;
  readonly trackKind: 'video' | 'audio';
  readonly component: StudioClipComponent;
  readonly assetId: string;
  readonly timing: {
    readonly start: number;
    readonly end: number;
    readonly duration: number;
    readonly sourceIn: number;
    readonly sourceOut: number;
    readonly speed: {
      readonly numerator: number;
      readonly denominator: number;
    };
  };
  readonly properties: {
    readonly opacity: number;
    readonly transform: {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
      readonly rotation: number;
    };
    readonly crop: {
      readonly top: number;
      readonly right: number;
      readonly bottom: number;
      readonly left: number;
    };
    readonly audio: {
      readonly volume: number;
      readonly pan: number;
      readonly muted: boolean;
    };
    readonly linkedClipIds: readonly string[];
  };
  readonly source: {
    readonly id: string;
    readonly name: string;
    readonly kind: Asset['kind'];
    readonly durationFrames: number | null;
    readonly durationSeconds: number | null;
    readonly width: number | null;
    readonly height: number | null;
    readonly hasAudio: boolean;
    readonly codec: string | null;
  };
  readonly effects: readonly StudioEffectDetail[];
  readonly propertyKeyframes: Readonly<
    Record<string, readonly StudioKeyframe[]>
  >;
}

function copyKeyframes(
  record: Readonly<Record<string, readonly Keyframe[]>>,
): Record<string, StudioKeyframe[]> {
  const result: Record<string, StudioKeyframe[]> = {};
  for (const [name, list] of Object.entries(record)) {
    result[name] = list.map((keyframe) => ({
      frame: keyframe.frame,
      value: keyframe.value,
      interpolation: keyframe.interpolation,
    }));
  }
  return result;
}

export function buildStudioClipDetail(
  project: Project,
  clipId: string,
): StudioClipDetail | null {
  const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]));
  for (const track of project.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip === undefined) continue;
    const asset = assetsById.get(clip.assetId);
    const component = clipComponent(asset, track.kind);
    const duration = clipDuration(clip);
    return {
      id: clip.id,
      name: clip.name,
      trackId: track.id,
      trackName: track.name,
      trackKind: track.kind,
      component,
      assetId: clip.assetId,
      timing: {
        start: clip.timelineStart,
        end: clip.timelineStart + duration,
        duration,
        sourceIn: clip.sourceIn,
        sourceOut: clip.sourceOut,
        speed: { ...clip.speed },
      },
      properties: {
        opacity: clip.opacity,
        transform: { ...clip.transform },
        crop: { ...clip.crop },
        audio: { ...clip.audio },
        linkedClipIds: [...clip.linkedClipIds],
      },
      source: {
        id: clip.assetId,
        name: asset?.name ?? clip.assetId,
        kind: asset?.kind ?? 'video',
        durationFrames: asset?.probe.durationFrames ?? null,
        durationSeconds: asset?.probe.durationSeconds ?? null,
        width: asset?.probe.video?.width ?? null,
        height: asset?.probe.video?.height ?? null,
        hasAudio:
          asset?.probe.audio !== null && asset?.probe.audio !== undefined,
        codec: asset?.probe.video?.codec ?? asset?.probe.audio?.codec ?? null,
      },
      effects: clip.effects.map((effect) => ({
        id: effect.id,
        service: effect.service,
        enabled: effect.enabled,
        parameters: { ...effect.parameters },
        keyframes: copyKeyframes(effect.keyframes),
      })),
      propertyKeyframes: copyKeyframes(clip.propertyKeyframes),
    };
  }
  return null;
}

export interface StudioSnapshot {
  readonly projectId: string;
  readonly name: string;
  readonly revision: number;
  readonly revisedAt: string;
  readonly frameRate: {
    readonly numerator: number;
    readonly denominator: number;
  };
  readonly width: number;
  readonly height: number;
  readonly audioSampleRate: number;
  readonly duration: number;
  readonly tracks: readonly StudioTrack[];
  readonly transitions: readonly StudioTransition[];
  readonly markers: readonly StudioMarker[];
  readonly captions: readonly StudioCaption[];
  readonly texts: readonly StudioText[];
  readonly assets: readonly StudioAsset[];
}

export interface StudioChip {
  readonly label: string;
  readonly before: string | null;
  readonly after: string | null;
}

export type StudioGesture =
  | 'add'
  | 'remove'
  | 'move'
  | 'trim'
  | 'split'
  | 'edit'
  | 'undo'
  | 'redo'
  | 'restore'
  | 'media'
  | 'transition'
  | 'marker'
  | 'caption'
  | 'text'
  | 'track'
  | 'other';

export interface StudioDiff {
  readonly fromRevision: number | null;
  readonly toRevision: number;
  readonly operation: string;
  readonly gesture: StudioGesture;
  readonly summary: string;
  readonly chips: readonly StudioChip[];
  readonly addedClipIds: readonly string[];
  readonly removedClipIds: readonly string[];
  readonly movedClipIds: readonly string[];
  readonly trimmedClipIds: readonly string[];
  readonly changedClipIds: readonly string[];
  readonly addedTrackIds: readonly string[];
  readonly removedTrackIds: readonly string[];
  readonly transitionsChanged: boolean;
  readonly markersChanged: boolean;
  readonly captionsChanged: boolean;
  readonly textsChanged: boolean;
  readonly region: { readonly start: number; readonly end: number } | null;
}

const OPERATION_LABELS: Readonly<Record<string, string>> = {
  project_create: 'created the project',
  project_undo: 'undid the previous edit',
  project_redo: 'redid the last undone edit',
  checkpoint_restore: 'restored a checkpoint',
  media_import: 'imported media',
  timeline_add_track: 'added a track',
  timeline_add_clips: 'added clips',
  timeline_move_clips: 'moved clips',
  timeline_remove_clips: 'removed clips',
  timeline_split_clip: 'split a clip',
  timeline_trim_clip: 'trimmed a clip',
  timeline_slip_clip: 'slipped a clip',
  timeline_set_speed: 'changed clip speed',
  timeline_ripple_delete: 'ripple-deleted a range',
  clip_set_properties: 'adjusted clip properties',
  clip_set_keyframes: 'updated keyframes',
  clip_set_effects: 'updated effects',
  transition_edit: 'edited a transition',
  text_edit: 'edited text overlays',
  caption_edit: 'edited captions',
  caption_generate: 'generated captions',
  marker_edit: 'edited markers',
  interchange_import_apply: 'applied an import plan',
};

export function describeOperation(operation: string): string {
  return OPERATION_LABELS[operation] ?? operation.replaceAll('_', ' ');
}

function clipComponent(
  asset: Asset | undefined,
  trackKind: 'video' | 'audio',
): StudioClipComponent {
  if (trackKind === 'audio' || asset?.kind === 'audio') return 'audio';
  if (asset?.kind === 'image') return 'image';
  return 'video';
}

export function buildStudioSnapshot(project: Project): StudioSnapshot {
  const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]));
  const tracks: StudioTrack[] = project.tracks.map((track) => ({
    id: track.id,
    name: track.name,
    kind: track.kind,
    locked: track.locked,
    muted: track.muted,
    hidden: track.hidden,
    clips: track.clips.map((clip) => {
      const asset = assetsById.get(clip.assetId);
      const component = clipComponent(asset, track.kind);
      const duration = clipDuration(clip);
      return {
        id: clip.id,
        trackId: track.id,
        assetId: clip.assetId,
        name: clip.name,
        component,
        assetKind: asset?.kind ?? 'video',
        start: clip.timelineStart,
        end: clip.timelineStart + duration,
        duration,
        sourceIn: clip.sourceIn,
        sourceOut: clip.sourceOut,
        speed: { ...clip.speed },
        linkedClipIds: [...clip.linkedClipIds],
        opacity: clip.opacity,
        volume: clip.audio.volume,
        muted: clip.audio.muted,
        effectCount: clip.effects.length,
        color:
          component === 'audio'
            ? STUDIO_CLIP_COLORS.audio
            : component === 'image'
              ? STUDIO_CLIP_COLORS.image
              : STUDIO_CLIP_COLORS.video,
      };
    }),
  }));
  let duration = 0;
  const assetClipCounts = new Map<string, number>();
  for (const track of tracks) {
    for (const clip of track.clips) {
      duration = Math.max(duration, clip.end);
      assetClipCounts.set(
        clip.assetId,
        (assetClipCounts.get(clip.assetId) ?? 0) + 1,
      );
    }
  }
  for (const text of project.texts) duration = Math.max(duration, text.end);
  for (const caption of project.captions)
    duration = Math.max(duration, caption.end);
  const transitions: StudioTransition[] = project.transitions.map(
    (transition: Transition) => ({
      id: transition.id,
      service: transition.service,
      trackId: transition.trackId,
      fromClipId: transition.fromClipId,
      toClipId: transition.toClipId,
      start: transition.start,
      duration: transition.duration,
    }),
  );
  return {
    projectId: project.id,
    name: project.name,
    revision: project.revision,
    revisedAt: project.updatedAt,
    frameRate: { ...project.settings.fps },
    width: project.settings.width,
    height: project.settings.height,
    audioSampleRate: project.settings.audioSampleRate,
    duration,
    tracks,
    transitions,
    markers: project.markers.map((marker) => ({
      id: marker.id,
      frame: marker.frame,
      kind: marker.kind,
      label: marker.label,
      color: marker.color,
    })),
    captions: project.captions.map((caption) => ({
      id: caption.id,
      start: caption.start,
      end: caption.end,
      text: caption.text,
      style: { ...caption.style },
    })),
    texts: project.texts.map((text) => ({
      id: text.id,
      start: text.start,
      end: text.end,
      text: text.text,
      style: { ...text.style },
    })),
    assets: project.assets.map((asset) => {
      const clipCount = assetClipCounts.get(asset.id) ?? 0;
      return {
        id: asset.id,
        name: asset.name,
        kind: asset.kind,
        durationFrames: asset.probe.durationFrames,
        durationSeconds: asset.probe.durationSeconds,
        width: asset.probe.video?.width ?? null,
        height: asset.probe.video?.height ?? null,
        used: clipCount > 0,
        clipCount,
      };
    }),
  };
}

function timecode(frames: number, snapshot: StudioSnapshot): string {
  return framesToTimecode(Math.max(0, frames), snapshot.frameRate);
}

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

function countByIds(ids: readonly string[]): number {
  return new Set(ids).size;
}

function emptyDiff(
  previous: StudioSnapshot | null,
  next: StudioSnapshot,
  operation: string,
): StudioDiff {
  return {
    fromRevision: previous?.revision ?? null,
    toRevision: next.revision,
    operation,
    gesture: 'other',
    summary: describeOperation(operation),
    chips: [],
    addedClipIds: [],
    removedClipIds: [],
    movedClipIds: [],
    trimmedClipIds: [],
    changedClipIds: [],
    addedTrackIds: [],
    removedTrackIds: [],
    transitionsChanged: false,
    markersChanged: false,
    captionsChanged: false,
    textsChanged: false,
    region: null,
  };
}

export function diffStudioSnapshots(
  previous: StudioSnapshot | null,
  next: StudioSnapshot,
  operation = 'edit',
): StudioDiff {
  if (previous === null) {
    return {
      ...emptyDiff(previous, next, operation),
      summary: `opened ${next.name} at revision ${String(next.revision)}`,
    };
  }
  const previousClips = new Map<string, StudioClip>();
  for (const track of previous.tracks) {
    for (const clip of track.clips) previousClips.set(clip.id, clip);
  }
  const nextClips = new Map<string, StudioClip>();
  for (const track of next.tracks) {
    for (const clip of track.clips) nextClips.set(clip.id, clip);
  }
  const addedClipIds: string[] = [];
  const removedClipIds: string[] = [];
  const movedClipIds: string[] = [];
  const trimmedClipIds: string[] = [];
  const changedClipIds: string[] = [];
  const chips: StudioChip[] = [];
  const clipChanges: {
    readonly name: string;
    readonly gesture: 'add' | 'remove' | 'move' | 'trim' | 'edit';
    readonly start: number;
    readonly end: number;
  }[] = [];
  const regions: { readonly start: number; readonly end: number }[] = [];
  const extendRegion = (start: number, end: number): void => {
    const safeStart = Math.max(0, start);
    regions.push({ start: safeStart, end: Math.max(safeStart, end) });
  };

  for (const [id, clip] of nextClips) {
    const before = previousClips.get(id);
    if (before === undefined) {
      addedClipIds.push(id);
      clipChanges.push({
        name: clip.name,
        gesture: 'add',
        start: clip.start,
        end: clip.end,
      });
      extendRegion(clip.start, clip.end);
      if (chips.length < 6) {
        chips.push({
          label: 'start',
          before: null,
          after: timecode(clip.start, next),
        });
        chips.push({
          label: 'duration',
          before: null,
          after: timecode(clip.duration, next),
        });
      }
      continue;
    }
    const moved =
      before.trackId !== clip.trackId || before.start !== clip.start;
    const trimmed =
      before.end !== clip.end ||
      before.duration !== clip.duration ||
      before.sourceIn !== clip.sourceIn ||
      before.sourceOut !== clip.sourceOut;
    const changed =
      before.name !== clip.name ||
      stableJson(before.speed) !== stableJson(clip.speed) ||
      before.opacity !== clip.opacity ||
      before.volume !== clip.volume ||
      before.muted !== clip.muted ||
      before.effectCount !== clip.effectCount;
    if (moved) {
      movedClipIds.push(id);
      clipChanges.push({
        name: clip.name,
        gesture: 'move',
        start: clip.start,
        end: clip.end,
      });
      if (chips.length < 6)
        chips.push({
          label: 'start',
          before: timecode(before.start, previous),
          after: timecode(clip.start, next),
        });
    }
    if (trimmed) {
      trimmedClipIds.push(id);
      clipChanges.push({
        name: clip.name,
        gesture: 'trim',
        start: clip.start,
        end: clip.end,
      });
      if (chips.length < 6) {
        chips.push({
          label: 'duration',
          before: timecode(before.duration, previous),
          after: timecode(clip.duration, next),
        });
        chips.push({
          label: 'source',
          before: `${String(before.sourceIn)}–${String(before.sourceOut)}`,
          after: `${String(clip.sourceIn)}–${String(clip.sourceOut)}`,
        });
      }
    }
    if (changed) {
      changedClipIds.push(id);
      clipChanges.push({
        name: clip.name,
        gesture: 'edit',
        start: clip.start,
        end: clip.end,
      });
      if (chips.length < 6) {
        if (before.opacity !== clip.opacity)
          chips.push({
            label: 'opacity',
            before: String(before.opacity),
            after: String(clip.opacity),
          });
        if (before.muted !== clip.muted)
          chips.push({
            label: 'muted',
            before: String(before.muted),
            after: String(clip.muted),
          });
        if (stableJson(before.speed) !== stableJson(clip.speed))
          chips.push({
            label: 'speed',
            before: `${String(before.speed.numerator)}/${String(before.speed.denominator)}`,
            after: `${String(clip.speed.numerator)}/${String(clip.speed.denominator)}`,
          });
        if (before.effectCount !== clip.effectCount)
          chips.push({
            label: 'effects',
            before: String(before.effectCount),
            after: String(clip.effectCount),
          });
      }
    }
    if (moved || trimmed || changed)
      extendRegion(
        Math.min(before.start, clip.start),
        Math.max(before.end, clip.end),
      );
  }
  for (const [id, clip] of previousClips) {
    if (nextClips.has(id)) continue;
    removedClipIds.push(id);
    clipChanges.push({
      name: clip.name,
      gesture: 'remove',
      start: clip.start,
      end: clip.end,
    });
    extendRegion(clip.start, clip.end);
    if (chips.length < 6)
      chips.push({
        label: 'removed',
        before: `${clip.name} @ ${timecode(clip.start, previous)}`,
        after: null,
      });
  }

  const previousTrackIds = new Set(previous.tracks.map((track) => track.id));
  const nextTrackIds = new Set(next.tracks.map((track) => track.id));
  const addedTrackIds = [...nextTrackIds].filter(
    (id) => !previousTrackIds.has(id),
  );
  const removedTrackIds = [...previousTrackIds].filter(
    (id) => !nextTrackIds.has(id),
  );
  const previousTracks = new Map(
    previous.tracks.map((track) => [track.id, track]),
  );
  const nextTracks = new Map(next.tracks.map((track) => [track.id, track]));
  const trackChanged: string[] = [];
  for (const [id, track] of nextTracks) {
    const before = previousTracks.get(id);
    if (before === undefined) continue;
    if (
      before.name !== track.name ||
      before.kind !== track.kind ||
      before.locked !== track.locked ||
      before.muted !== track.muted ||
      before.hidden !== track.hidden
    )
      trackChanged.push(id);
  }

  const compareById = <T extends { readonly id: string }>(
    before: readonly T[],
    after: readonly T[],
  ): { added: number; removed: number; updated: number } => {
    const beforeMap = new Map(before.map((item) => [item.id, item]));
    const afterMap = new Map(after.map((item) => [item.id, item]));
    let added = 0;
    let removed = 0;
    let updated = 0;
    for (const [id, item] of afterMap) {
      const old = beforeMap.get(id);
      if (old === undefined) added += 1;
      else if (stableJson(old) !== stableJson(item)) updated += 1;
    }
    for (const id of beforeMap.keys()) if (!afterMap.has(id)) removed += 1;
    return { added, removed, updated };
  };
  const transitions = compareById(previous.transitions, next.transitions);
  const markers = compareById(previous.markers, next.markers);
  const captions = compareById(previous.captions, next.captions);
  const texts = compareById(previous.texts, next.texts);
  const transitionsChanged =
    transitions.added + transitions.removed + transitions.updated > 0;
  const markersChanged = markers.added + markers.removed + markers.updated > 0;
  const captionsChanged =
    captions.added + captions.removed + captions.updated > 0;
  const textsChanged = texts.added + texts.removed + texts.updated > 0;

  const result: StudioDiff = {
    ...emptyDiff(previous, next, operation),
    addedClipIds,
    removedClipIds,
    movedClipIds,
    trimmedClipIds,
    changedClipIds,
    addedTrackIds,
    removedTrackIds,
    transitionsChanged,
    markersChanged,
    captionsChanged,
    textsChanged,
    chips: chips.slice(0, 6),
    region:
      regions.length === 0
        ? null
        : {
            start: Math.min(...regions.map((region) => region.start)),
            end: Math.max(...regions.map((region) => region.end)),
          },
  };

  if (operation === 'project_undo') {
    return {
      ...result,
      gesture: 'undo',
      summary: 'undid the previous edit',
    };
  }
  if (operation === 'project_redo') {
    return {
      ...result,
      gesture: 'redo',
      summary: 'redid the last undone edit',
    };
  }
  if (operation === 'checkpoint_restore') {
    return { ...result, gesture: 'restore', summary: 'restored a checkpoint' };
  }

  const primary = clipChanges[0];
  const uniqueClipChanges = clipChanges.filter(
    (change, index) =>
      clipChanges.findIndex(
        (other) =>
          other.name === change.name && other.gesture === change.gesture,
      ) === index,
  );
  const clipCount = countByIds([
    ...addedClipIds,
    ...removedClipIds,
    ...movedClipIds,
    ...trimmedClipIds,
    ...changedClipIds,
  ]);
  let gesture: StudioGesture = 'other';
  let summary = describeOperation(operation);

  if (primary !== undefined) {
    const name =
      uniqueClipChanges.length === 1
        ? `“${primary.name}”`
        : `${String(clipCount)} clips`;
    if (operation === 'timeline_split_clip') {
      gesture = 'split';
      summary = `split “${primary.name}”`;
    } else if (operation === 'timeline_set_speed') {
      gesture = 'edit';
      summary = `changed speed of “${primary.name}”`;
    } else if (trimmedClipIds.length > 0) {
      gesture = 'trim';
      const firstTrimmedId = trimmedClipIds[0];
      const clip =
        firstTrimmedId === undefined
          ? undefined
          : nextClips.get(firstTrimmedId);
      summary =
        trimmedClipIds.length === 1 && clip !== undefined
          ? `trimmed “${clip.name}” to ${timecode(clip.end, next)}`
          : `trimmed ${String(trimmedClipIds.length)} clips`;
    } else if (movedClipIds.length > 0) {
      gesture = 'move';
      const firstMovedId = movedClipIds[0];
      const clip =
        firstMovedId === undefined ? undefined : nextClips.get(firstMovedId);
      summary =
        movedClipIds.length === 1 && clip !== undefined
          ? `moved “${clip.name}” to ${timecode(clip.start, next)}`
          : `moved ${String(movedClipIds.length)} clips`;
    } else if (removedClipIds.length > 0) {
      gesture = 'remove';
      summary =
        removedClipIds.length === 1
          ? `removed ${name}`
          : `removed ${String(removedClipIds.length)} clips`;
    } else if (addedClipIds.length > 0) {
      gesture = 'add';
      summary =
        addedClipIds.length === 1
          ? `added ${name}`
          : `added ${String(addedClipIds.length)} clips`;
    } else if (changedClipIds.length > 0) {
      gesture = 'edit';
      summary = `${describeOperation(operation)} on ${name}`;
    }
  } else if (addedTrackIds.length > 0 || removedTrackIds.length > 0) {
    gesture = 'track';
    summary =
      addedTrackIds.length > 0
        ? `added ${String(addedTrackIds.length)} track${addedTrackIds.length === 1 ? '' : 's'}`
        : `removed ${String(removedTrackIds.length)} track${removedTrackIds.length === 1 ? '' : 's'}`;
  } else if (trackChanged.length > 0) {
    gesture = 'track';
    summary = `${describeOperation(operation)} on a track`;
  } else if (transitionsChanged) {
    gesture = 'transition';
    summary = `${transitions.added > 0 ? 'added' : transitions.removed > 0 ? 'removed' : 'updated'} a transition`;
  } else if (markersChanged) {
    gesture = 'marker';
    const verb =
      markers.added > 0 ? 'added' : markers.removed > 0 ? 'removed' : 'updated';
    summary = `${verb} ${String(Math.max(markers.added, markers.removed, markers.updated))} marker${Math.max(markers.added, markers.removed, markers.updated) === 1 ? '' : 's'}`;
  } else if (captionsChanged) {
    gesture = 'caption';
    const verb =
      captions.added > 0
        ? 'added'
        : captions.removed > 0
          ? 'removed'
          : 'updated';
    summary = `${verb} ${String(Math.max(captions.added, captions.removed, captions.updated))} caption${Math.max(captions.added, captions.removed, captions.updated) === 1 ? '' : 's'}`;
  } else if (textsChanged) {
    gesture = 'text';
    const verb =
      texts.added > 0 ? 'added' : texts.removed > 0 ? 'removed' : 'updated';
    summary = `${verb} ${String(Math.max(texts.added, texts.removed, texts.updated))} text overlay${Math.max(texts.added, texts.removed, texts.updated) === 1 ? '' : 's'}`;
  } else if (
    stableJson(previous) ===
    stableJson({
      ...next,
      revision: previous.revision,
      revisedAt: previous.revisedAt,
    })
  ) {
    summary = 'no visible change';
  }

  return { ...result, gesture, summary };
}
