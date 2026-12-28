import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  BUILTIN_EXPORT_PROFILES,
  PreviewPipeline,
  RenderJobManager,
  MeltExecutionCoordinator,
  MeltBusyError,
  compileProject,
  consumerArguments,
  profileCatalog,
  resolveRuntimeExecutable,
  SpawnCommandExecutor,
  verifyOutput,
  type PreviewArtifact,
  type RenderJob,
  type VerificationReport,
} from '@kdenlive-mcp/render-core';
import {
  FfprobeRunner,
  MediaIngestor,
  ProjectStore,
  buildStudioClipDetail,
  buildStudioSnapshot,
  commitEdit,
  createProject,
  describeOperation,
  diffStudioSnapshots,
  queryTimeline,
  validateProject,
  type EditResult,
  type Project,
  type ProjectSettings,
  type StudioClipDetail,
  type StudioDiff,
  type StudioSnapshot,
  type TimelineQueryOptions,
} from '@kdenlive-mcp/project-core';
import {
  buildImportPlan,
  exportInterchange,
  parseInterchange,
  type ImportPlan,
  type ImportPlanMode,
  type InterchangeFormat,
} from '@kdenlive-mcp/interchange-core';
import {
  diagnoseTimeline,
  type DiagnosticOptions,
  type TimelineDiagnosticReport,
} from '@kdenlive-mcp/diagnostics-core';
import {
  SpawnCommandRunner,
  probeCapabilities,
} from '@kdenlive-mcp/runtime-probe';

import { ProjectEventBus, type StudioJobView } from './studio-events.js';
import { StudioMailbox, type StudioWaitResult } from './studio-mailbox.js';

interface ProjectHandle {
  readonly id: string;
  readonly root: string;
  readonly store: ProjectStore;
}

interface JobMetadata {
  readonly projectId: string;
  readonly durationFrames: number;
  readonly fps: Project['settings']['fps'];
  readonly width?: number;
  readonly height?: number;
  readonly verify: boolean;
}

const MEDIA_CACHE_MAX_BYTES = 64 * 1024 * 1024;

function contains(root: string, candidate: string): boolean {
  const normalizedRoot =
    process.platform === 'win32' ? root.toLowerCase() : root;
  const normalizedCandidate =
    process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const child = relative(normalizedRoot, normalizedCandidate);
  return (
    child === '' ||
    (!child.startsWith(`..${sep}`) && child !== '..' && !isAbsolute(child))
  );
}

class JobOwnershipStore {
  readonly #database: DatabaseSync;

  constructor(path: string) {
    this.#database = new DatabaseSync(path);
    this.#database.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS job_owners(
        job_id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        metadata_json TEXT NOT NULL
      );
    `);
  }

  set(jobId: string, clientId: string, metadata: JobMetadata): void {
    this.#database
      .prepare(
        'INSERT INTO job_owners(job_id,client_id,metadata_json) VALUES(?,?,?)',
      )
      .run(jobId, clientId, JSON.stringify(metadata));
  }

  assert(jobId: string, clientId: string): JobMetadata {
    const row = this.#database
      .prepare('SELECT client_id,metadata_json FROM job_owners WHERE job_id=?')
      .get(jobId) as
      | { readonly client_id: string; readonly metadata_json: string }
      | undefined;
    if (row === undefined) throw new Error(`Job not found: ${jobId}`);
    if (row.client_id !== clientId)
      throw new Error('Job belongs to another client');
    return JSON.parse(row.metadata_json) as JobMetadata;
  }

  ids(clientId: string): string[] {
    const rows = this.#database
      .prepare(
        'SELECT job_id FROM job_owners WHERE client_id=? ORDER BY job_id',
      )
      .all(clientId) as unknown as { readonly job_id: string }[];
    return rows.map((row) => row.job_id);
  }

  metadata(jobId: string): JobMetadata | null {
    const row = this.#database
      .prepare('SELECT metadata_json FROM job_owners WHERE job_id=?')
      .get(jobId) as { readonly metadata_json: string } | undefined;
    return row === undefined
      ? null
      : (JSON.parse(row.metadata_json) as JobMetadata);
  }

  close(): void {
    this.#database.close();
  }
}

interface StoredInterchangePlan {
  readonly id: string;
  readonly clientId: string;
  readonly projectId: string | null;
  readonly expectedRevision: number | null;
  readonly destinationPath: string | null;
  readonly destinationName: string | null;
  readonly plan: ImportPlan;
}

class InterchangeStore {
  readonly #database: DatabaseSync;

  constructor(path: string) {
    this.#database = new DatabaseSync(path);
    this.#database.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS interchange_plans(
        id TEXT PRIMARY KEY, client_id TEXT NOT NULL, project_id TEXT,
        expected_revision INTEGER, destination_path TEXT, destination_name TEXT,
        plan_json TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS interchange_artifacts(
        id TEXT PRIMARY KEY, client_id TEXT NOT NULL, path TEXT NOT NULL,
        format TEXT NOT NULL, created_at TEXT NOT NULL
      );
    `);
  }

  putPlan(plan: StoredInterchangePlan): void {
    this.#database
      .prepare(
        `INSERT INTO interchange_plans(id,client_id,project_id,expected_revision,destination_path,destination_name,plan_json,created_at) VALUES(?,?,?,?,?,?,?,?)`,
      )
      .run(
        plan.id,
        plan.clientId,
        plan.projectId,
        plan.expectedRevision,
        plan.destinationPath,
        plan.destinationName,
        JSON.stringify(plan.plan),
        new Date().toISOString(),
      );
  }

  plan(id: string, clientId: string): StoredInterchangePlan {
    const row = this.#database
      .prepare('SELECT * FROM interchange_plans WHERE id=?')
      .get(id) as
      | {
          readonly id: string;
          readonly client_id: string;
          readonly project_id: string | null;
          readonly expected_revision: number | null;
          readonly destination_path: string | null;
          readonly destination_name: string | null;
          readonly plan_json: string;
        }
      | undefined;
    if (row === undefined) throw new Error(`Interchange plan not found: ${id}`);
    if (row.client_id !== clientId)
      throw new Error('Interchange plan belongs to another client');
    return {
      id: row.id,
      clientId: row.client_id,
      projectId: row.project_id,
      expectedRevision: row.expected_revision,
      destinationPath: row.destination_path,
      destinationName: row.destination_name,
      plan: JSON.parse(row.plan_json) as ImportPlan,
    };
  }

  discard(id: string, clientId: string): void {
    const result = this.#database
      .prepare('DELETE FROM interchange_plans WHERE id=? AND client_id=?')
      .run(id, clientId);
    if (result.changes !== 1)
      throw new Error(`Interchange plan not found: ${id}`);
  }

  putArtifact(
    id: string,
    clientId: string,
    path: string,
    format: InterchangeFormat,
  ): void {
    this.#database
      .prepare(
        'INSERT INTO interchange_artifacts(id,client_id,path,format,created_at) VALUES(?,?,?,?,?)',
      )
      .run(id, clientId, path, format, new Date().toISOString());
  }

  artifact(
    id: string,
    clientId: string,
  ): { readonly path: string; readonly format: InterchangeFormat } {
    const row = this.#database
      .prepare(
        'SELECT client_id,path,format FROM interchange_artifacts WHERE id=?',
      )
      .get(id) as
      | {
          readonly client_id: string;
          readonly path: string;
          readonly format: InterchangeFormat;
        }
      | undefined;
    if (row === undefined)
      throw new Error(`Interchange artifact not found: ${id}`);
    if (row.client_id !== clientId)
      throw new Error('Interchange artifact belongs to another client');
    return { path: row.path, format: row.format };
  }

  close(): void {
    this.#database.close();
  }
}

export interface TimelineDiagnosticJob {
  readonly id: string;
  readonly kind: 'timeline-diagnostic';
  readonly status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  readonly progress: number;
  readonly projectId: string;
  readonly revision: number;
  readonly reportUri: string;
  readonly error: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

class TimelineDiagnosticStore {
  readonly #database: DatabaseSync;
  constructor(path: string) {
    this.#database = new DatabaseSync(path);
    this.#database.exec(
      'PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS timeline_diagnostic_jobs(id TEXT PRIMARY KEY,client_id TEXT NOT NULL,project_id TEXT NOT NULL,revision INTEGER NOT NULL,status TEXT NOT NULL,report_json TEXT,error TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);',
    );
  }
  submit(
    clientId: string,
    project: Project,
    options: DiagnosticOptions,
  ): TimelineDiagnosticJob {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.#database
      .prepare(
        'INSERT INTO timeline_diagnostic_jobs(id,client_id,project_id,revision,status,report_json,error,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
      )
      .run(
        id,
        clientId,
        project.id,
        project.revision,
        'queued',
        null,
        null,
        now,
        now,
      );
    queueMicrotask(() => {
      try {
        const report = diagnoseTimeline(project, options);
        this.#database
          .prepare(
            'UPDATE timeline_diagnostic_jobs SET status=?,report_json=?,updated_at=? WHERE id=?',
          )
          .run(
            'succeeded',
            JSON.stringify(report),
            new Date().toISOString(),
            id,
          );
      } catch (cause) {
        this.#database
          .prepare(
            'UPDATE timeline_diagnostic_jobs SET status=?,error=?,updated_at=? WHERE id=?',
          )
          .run(
            'failed',
            cause instanceof Error
              ? cause.message.slice(0, 2000)
              : String(cause),
            new Date().toISOString(),
            id,
          );
      }
    });
    return this.get(id, clientId);
  }
  get(id: string, clientId: string): TimelineDiagnosticJob {
    const row = this.#database
      .prepare('SELECT * FROM timeline_diagnostic_jobs WHERE id=?')
      .get(id) as
      | {
          readonly id: string;
          readonly client_id: string;
          readonly project_id: string;
          readonly revision: number;
          readonly status: TimelineDiagnosticJob['status'];
          readonly error: string | null;
          readonly created_at: string;
          readonly updated_at: string;
        }
      | undefined;
    if (row === undefined)
      throw new Error(`Timeline diagnostic job not found: ${id}`);
    if (row.client_id !== clientId)
      throw new Error('Timeline diagnostic job belongs to another client');
    return {
      id: row.id,
      kind: 'timeline-diagnostic',
      status: row.status,
      progress:
        row.status === 'succeeded' ? 1 : row.status === 'queued' ? 0 : 0.5,
      projectId: row.project_id,
      revision: row.revision,
      reportUri: `kdenlive://timeline-diagnostics/${row.id}`,
      error: row.error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
  has(id: string): boolean {
    return (
      this.#database
        .prepare('SELECT 1 FROM timeline_diagnostic_jobs WHERE id=?')
        .get(id) !== undefined
    );
  }
  ids(clientId: string): string[] {
    return (
      this.#database
        .prepare(
          'SELECT id FROM timeline_diagnostic_jobs WHERE client_id=? ORDER BY created_at',
        )
        .all(clientId) as { readonly id: string }[]
    ).map((row) => row.id);
  }
  report(id: string, clientId: string): TimelineDiagnosticReport {
    const row = this.#database
      .prepare(
        'SELECT client_id,status,report_json FROM timeline_diagnostic_jobs WHERE id=?',
      )
      .get(id) as
      | {
          readonly client_id: string;
          readonly status: string;
          readonly report_json: string | null;
        }
      | undefined;
    if (row === undefined)
      throw new Error(`Timeline diagnostic job not found: ${id}`);
    if (row.client_id !== clientId)
      throw new Error('Timeline diagnostic job belongs to another client');
    if (row.status !== 'succeeded' || row.report_json === null)
      throw new Error('Timeline diagnostic report is not ready');
    return JSON.parse(row.report_json) as TimelineDiagnosticReport;
  }
  cancel(id: string, clientId: string): TimelineDiagnosticJob {
    this.get(id, clientId);
    this.#database
      .prepare(
        "UPDATE timeline_diagnostic_jobs SET status='cancelled',updated_at=? WHERE id=? AND status IN ('queued','running')",
      )
      .run(new Date().toISOString(), id);
    return this.get(id, clientId);
  }
  close(): void {
    this.#database.close();
  }
}

export interface WorkspaceOptions {
  readonly allowedRoots: readonly string[];
  readonly stateRoot: string;
  readonly meltPath?: string;
  readonly ffmpegPath?: string;
}

export class WorkspaceService {
  readonly allowedRoots: readonly string[];
  readonly stateRoot: string;
  readonly events = new ProjectEventBus();
  readonly mailbox: StudioMailbox;
  readonly #projects = new Map<string, ProjectHandle>();
  readonly #jobs: RenderJobManager;
  readonly #owners: JobOwnershipStore;
  readonly #previews: PreviewPipeline;
  readonly #interchange: InterchangeStore;
  readonly #timelineDiagnostics: TimelineDiagnosticStore;
  readonly #jobProjects = new Map<string, string>();
  readonly #jobVerifications = new Map<
    string,
    {
      readonly checkedAt: string;
      readonly report: {
        readonly valid: boolean;
        readonly diagnostics: VerificationReport['diagnostics'];
        readonly metrics: VerificationReport['metrics'];
      };
    }
  >();
  readonly #mediaExecutor = new SpawnCommandExecutor();
  readonly #ffmpegPath: string;
  readonly #mediaCacheDir: string;
  readonly #mediaJobs = new Map<string, Promise<unknown>>();
  #mediaQueue: Promise<void> = Promise.resolve();
  #runner: Promise<void> | null = null;
  #capabilities: ReturnType<typeof probeCapabilities> | null = null;

  private constructor(options: WorkspaceOptions) {
    this.allowedRoots = options.allowedRoots.map((root) => resolve(root));
    this.stateRoot = resolve(options.stateRoot);
    this.#ffmpegPath = options.ffmpegPath ?? resolveRuntimeExecutable('ffmpeg');
    this.#mediaCacheDir = join(this.stateRoot, 'preview-cache', 'studio-media');
    this.mailbox = new StudioMailbox(this.events);
    const meltCoordinator = new MeltExecutionCoordinator({
      lockPath: join(this.stateRoot, 'melt.lock'),
    });
    this.#jobs = new RenderJobManager(join(this.stateRoot, 'render-jobs'), {
      ...(options.meltPath === undefined ? {} : { meltPath: options.meltPath }),
      meltCoordinator,
      onChange: (job) => {
        this.#publishJob(job);
      },
    });
    this.#owners = new JobOwnershipStore(
      join(this.stateRoot, 'ownership.sqlite'),
    );
    this.#interchange = new InterchangeStore(
      join(this.stateRoot, 'interchange.sqlite'),
    );
    this.#timelineDiagnostics = new TimelineDiagnosticStore(
      join(this.stateRoot, 'timeline-diagnostics.sqlite'),
    );
    this.#previews = new PreviewPipeline(
      join(this.stateRoot, 'preview-cache'),
      {
        ...(options.meltPath === undefined
          ? {}
          : { meltPath: options.meltPath }),
        ...(options.ffmpegPath === undefined
          ? {}
          : { ffmpegPath: options.ffmpegPath }),
        meltCoordinator,
      },
    );
  }

  static async create(options: WorkspaceOptions): Promise<WorkspaceService> {
    if (options.allowedRoots.length === 0)
      throw new Error('At least one allowed root is required');
    await mkdir(options.stateRoot, { recursive: true });
    const service = new WorkspaceService(options);
    await service.#jobs.initialize();
    service.#scheduleJobs();
    return service;
  }

  async close(): Promise<void> {
    await this.#runner;
    this.mailbox.close();
    for (const handle of this.#projects.values()) handle.store.close();
    this.#projects.clear();
    this.#jobs.close();
    this.#owners.close();
    this.#interchange.close();
    this.#timelineDiagnostics.close();
  }

  resolveAllowed(path: string): string {
    const candidate = resolve(path);
    if (!this.allowedRoots.some((root) => contains(root, candidate))) {
      throw new Error(`Path is outside configured roots: ${path}`);
    }
    return candidate;
  }

  async createProject(input: {
    readonly path: string;
    readonly name: string;
    readonly settings?: ProjectSettings;
  }): Promise<Project> {
    const root = this.resolveAllowed(input.path);
    const project = createProject(input.name, {
      ...(input.settings === undefined ? {} : { settings: input.settings }),
    });
    const store = await ProjectStore.create(root, project);
    this.#projects.set(project.id, { id: project.id, root, store });
    const created = store.getProject();
    this.events.registerProject(created, 'created');
    return created;
  }

  async openProject(path: string): Promise<Project> {
    const root = this.resolveAllowed(path);
    const store = await ProjectStore.open(root);
    const project = store.getProject();
    const previous = this.#projects.get(project.id);
    if (previous !== undefined) {
      store.close();
      return previous.store.getProject();
    }
    this.#projects.set(project.id, { id: project.id, root, store });
    this.events.registerProject(project, 'opened');
    return project;
  }

  project(projectId: string): Project {
    return this.#handle(projectId).store.getProject();
  }

  projectRoot(projectId: string): string {
    return this.#handle(projectId).root;
  }

  async validate(projectId: string) {
    return await validateProject(this.project(projectId));
  }

  timeline(projectId: string, options: TimelineQueryOptions) {
    return queryTimeline(this.project(projectId), options);
  }

  async mutate(
    projectId: string,
    expectedRevision: number,
    clientId: string,
    operation: string,
    edit: (project: Project) => Promise<EditResult>,
  ) {
    const handle = this.#handle(projectId);
    const result = await edit(handle.store.getProject());
    const committed = await commitEdit(handle.store, result, {
      expectedRevision,
      assistantId: clientId,
      operation,
    });
    this.events.publishRevision(committed.project, operation);
    return committed;
  }

  checkpoint(projectId: string, name: string): void {
    this.#handle(projectId).store.createCheckpoint(name);
  }

  async restoreCheckpoint(
    projectId: string,
    name: string,
    expectedRevision: number,
    clientId: string,
  ) {
    const restored = await this.#handle(projectId).store.restoreCheckpoint(
      name,
      {
        expectedRevision,
        assistantId: clientId,
        operation: 'checkpoint_restore',
      },
    );
    this.events.publishRevision(restored.project, 'checkpoint_restore');
    return restored;
  }

  async undo(projectId: string, expectedRevision: number, clientId: string) {
    const undone = await this.#handle(projectId).store.undo(
      clientId,
      expectedRevision,
    );
    this.events.publishRevision(undone.project, 'project_undo');
    return undone;
  }

  async redo(projectId: string, expectedRevision: number, clientId: string) {
    const redone = await this.#handle(projectId).store.redo(
      clientId,
      expectedRevision,
    );
    this.events.publishRevision(redone.project, 'project_redo');
    return redone;
  }

  async importMedia(input: {
    readonly projectId: string;
    readonly expectedRevision: number;
    readonly clientId: string;
    readonly paths: readonly string[];
    readonly mode: 'external' | 'managed';
  }) {
    const handle = this.#handle(input.projectId);
    const ingestor = new MediaIngestor(
      new FfprobeRunner(resolveRuntimeExecutable('ffprobe'), 'mcp-server-v1'),
    );
    const imported = await ingestor.importIntoProject(
      handle.store.getProject(),
      input.paths,
      {
        allowedRoots: this.allowedRoots,
        cache: handle.store,
        mode: input.mode,
        projectRoot: handle.root,
        maxDepth: 16,
        maxFiles: 1_000,
      },
    );
    const committed = await handle.store.mutate(() => imported.project, {
      expectedRevision: input.expectedRevision,
      assistantId: input.clientId,
      operation: 'media_import',
      changedIds: imported.imported.map((asset) => asset.id),
    });
    this.events.publishRevision(committed.project, 'media_import');
    return {
      ...committed,
      imported: imported.imported,
      duplicates: imported.duplicates,
    };
  }

  async submitExport(input: {
    readonly projectId: string;
    readonly profileId: string;
    readonly outputName: string;
    readonly clientId: string;
    readonly maxAttempts?: number;
  }): Promise<RenderJob> {
    const handle = this.#handle(input.projectId);
    const project = handle.store.getProject();
    const profile = BUILTIN_EXPORT_PROFILES.find(
      (candidate) => candidate.id === input.profileId,
    );
    if (profile === undefined || profile.delivery !== 'media') {
      const validProfileIds = BUILTIN_EXPORT_PROFILES.filter(
        (candidate) => candidate.delivery === 'media',
      ).map((candidate) => candidate.id);
      throw new Error(
        `Unknown media export profile: ${input.profileId}. Valid profile IDs: ${validProfileIds.join(', ')}`,
      );
    }
    const outputPath = this.#artifactPath(
      handle,
      input.outputName,
      profile.extension,
    );
    const compiled = await compileProject(project, {
      projectRoot: handle.root,
    });
    const job = this.#jobs.submit({
      kind: 'export',
      xml: compiled.xml,
      durationFrames: compiled.durationFrames,
      outputPath,
      consumerArguments: consumerArguments(profile, outputPath, project),
      maxAttempts: input.maxAttempts ?? 1,
      meltArguments: [],
    });
    this.#owners.set(job.id, input.clientId, {
      projectId: input.projectId,
      durationFrames: compiled.durationFrames,
      fps: project.settings.fps,
      width: profile.video?.width ?? project.settings.width,
      height: profile.video?.height ?? project.settings.height,
      verify: true,
    });
    this.#trackJob(job, input.projectId);
    this.#scheduleJobs();
    return job;
  }

  async submitPreview(input: {
    readonly projectId: string;
    readonly clientId: string;
    readonly kind: 'frame' | 'range' | 'audio';
    readonly start: number;
    readonly end?: number;
  }): Promise<RenderJob> {
    if (this.#jobs.hasActiveExports()) throw new MeltBusyError();
    const handle = this.#handle(input.projectId);
    const project = handle.store.getProject();
    const compiled = await compileProject(project, {
      projectRoot: handle.root,
    });
    const end = input.end ?? input.start + 1;
    if (input.start < 0 || end <= input.start || end - input.start > 1_800) {
      throw new RangeError('Preview range must contain 1 to 1800 frames');
    }
    const id = randomUUID();
    const extension =
      input.kind === 'frame'
        ? '.png'
        : input.kind === 'audio'
          ? '.wav'
          : '.mp4';
    const outputPath = this.#artifactPath(handle, `preview-${id}`, extension);
    const consumerArguments =
      input.kind === 'frame'
        ? [
            `avformat:${outputPath}`,
            'f=image2',
            'vcodec=png',
            `vframes=${String(input.start + 1)}`,
            'update=1',
          ]
        : input.kind === 'audio'
          ? [`avformat:${outputPath}`, 'f=wav', 'acodec=pcm_s16le', 'vn=1']
          : [
              `avformat:${outputPath}`,
              'f=mp4',
              'vcodec=libx264',
              'acodec=aac',
              's=640x360',
              `r=${String(
                project.settings.fps.numerator /
                  project.settings.fps.denominator,
              )}`,
              'crf=28',
              'preset=veryfast',
            ];
    const job = this.#jobs.submit({
      kind: 'preview',
      xml: compiled.xml,
      durationFrames:
        input.kind === 'frame' ? input.start + 1 : end - input.start,
      outputPath,
      consumerArguments,
      // MLT can render blank frames when seeking directly into a still-image
      // producer. For frame previews, render forward and keep the final image.
      meltArguments:
        input.kind === 'frame'
          ? [`out=${String(input.start)}`]
          : [`in=${String(input.start)}`, `out=${String(end - 1)}`],
      maxAttempts: 1,
    });
    this.#owners.set(job.id, input.clientId, {
      projectId: input.projectId,
      durationFrames: end - input.start,
      fps: project.settings.fps,
      verify: false,
    });
    this.#trackJob(job, input.projectId);
    this.#scheduleJobs();
    return job;
  }

  async directPreview(input: {
    readonly projectId: string;
    readonly kind: 'waveform' | 'contact-sheet';
    readonly start?: number;
    readonly end?: number;
    readonly frames?: readonly number[];
  }) {
    if (this.#jobs.hasActiveExports()) throw new MeltBusyError();
    const handle = this.#handle(input.projectId);
    const project = handle.store.getProject();
    if (input.kind === 'waveform') {
      return await this.#previews.renderWaveform(
        project,
        { start: input.start ?? 0, end: input.end ?? 300 },
        { projectRoot: handle.root },
      );
    }
    return await this.#previews.renderContactSheet(
      project,
      input.frames ?? [0],
      {
        projectRoot: handle.root,
      },
    );
  }

  job(clientId: string, jobId: string): RenderJob | TimelineDiagnosticJob {
    if (this.#timelineDiagnostics.has(jobId))
      return this.#timelineDiagnostics.get(jobId, clientId);
    this.#owners.assert(jobId, clientId);
    return this.#jobs.get(jobId);
  }

  jobs(clientId: string): (RenderJob | TimelineDiagnosticJob)[] {
    return [
      ...this.#owners.ids(clientId).map((id) => this.#jobs.get(id)),
      ...this.#timelineDiagnostics
        .ids(clientId)
        .map((id) => this.#timelineDiagnostics.get(id, clientId)),
    ];
  }

  diagnostic(clientId: string, jobId: string): unknown {
    this.#owners.assert(jobId, clientId);
    return this.#jobs.diagnostic(jobId);
  }

  cancelJob(
    clientId: string,
    jobId: string,
  ): RenderJob | TimelineDiagnosticJob {
    if (this.#timelineDiagnostics.has(jobId))
      return this.#timelineDiagnostics.cancel(jobId, clientId);
    this.#owners.assert(jobId, clientId);
    return this.#jobs.cancel(jobId);
  }

  async verification(clientId: string, jobId: string) {
    const metadata = this.#owners.assert(jobId, clientId);
    const job = this.#jobs.get(jobId);
    if (job.status !== 'succeeded') throw new Error('Job has not succeeded');
    if (!metadata.verify) return null;
    return await verifyOutput(job.outputPath, {
      durationFrames: metadata.durationFrames,
      fps: metadata.fps,
      ...(metadata.width === undefined ? {} : { width: metadata.width }),
      ...(metadata.height === undefined ? {} : { height: metadata.height }),
      requireAudio: true,
      requireVideo: true,
    });
  }

  async readArtifact(clientId: string, jobId: string): Promise<Buffer> {
    this.#owners.assert(jobId, clientId);
    const job = this.#jobs.get(jobId);
    if (job.status !== 'succeeded') throw new Error('Artifact is not ready');
    const details = await stat(job.outputPath);
    if (details.size > 32 * 1024 * 1024)
      throw new Error('Artifact exceeds 32 MiB resource limit');
    return await readFile(job.outputPath);
  }

  catalog() {
    return profileCatalog();
  }

  async capabilities() {
    this.#capabilities ??= probeCapabilities({
      runner: new SpawnCommandRunner(),
    });
    return await this.#capabilities;
  }

  async writeCaptionExport(
    projectId: string,
    outputName: string,
    contents: string,
    extension: '.srt' | '.vtt',
  ) {
    const handle = this.#handle(projectId);
    const path = this.#artifactPath(handle, outputName, extension);
    await mkdir(join(handle.root, 'artifacts'), { recursive: true });
    await writeFile(path, contents, 'utf8');
    return { path };
  }

  submitTimelineDiagnostics(input: {
    readonly projectId: string;
    readonly clientId: string;
    readonly options?: DiagnosticOptions;
  }): TimelineDiagnosticJob {
    return this.#timelineDiagnostics.submit(
      input.clientId,
      this.project(input.projectId),
      input.options ?? {},
    );
  }

  timelineDiagnosticReport(
    clientId: string,
    jobId: string,
  ): TimelineDiagnosticReport {
    return this.#timelineDiagnostics.report(jobId, clientId);
  }

  async exportInterchange(input: {
    readonly projectId: string;
    readonly clientId: string;
    readonly format: InterchangeFormat;
    readonly outputName: string;
  }) {
    const handle = this.#handle(input.projectId);
    const extension = input.format === 'kdenlive' ? '.kdenlive' : '.otio';
    const path = this.#artifactPath(handle, input.outputName, extension);
    const captionFileName = `${basename(path)}.ass`;
    const exported = exportInterchange(
      handle.store.getProject(),
      input.format,
      {
        captionFileName,
        captionFilterPath: relative(
          handle.root,
          join(dirname(path), captionFileName),
        ).replaceAll(sep, '/'),
        mediaRoot: handle.root.replaceAll(sep, '/'),
      },
    );
    await mkdir(join(handle.root, 'artifacts'), { recursive: true });
    const sidecars = exported.sidecars.map((sidecar) => {
      if (basename(sidecar.fileName) !== sidecar.fileName)
        throw new Error('Interchange sidecar filename must not contain a path');
      return { ...sidecar, path: join(dirname(path), sidecar.fileName) };
    });
    const pending = [
      ...sidecars.map((sidecar) => ({
        path: sidecar.path,
        contents: sidecar.contents,
      })),
      { path, contents: exported.contents },
    ].map((item) => ({
      ...item,
      temporary: `${item.path}.${randomUUID()}.tmp`,
    }));
    try {
      for (const item of pending)
        await writeFile(item.temporary, item.contents, 'utf8');
      for (const item of pending) await rename(item.temporary, item.path);
    } catch (error) {
      await Promise.all(
        pending.map(async (item) => await rm(item.temporary, { force: true })),
      );
      throw error;
    }
    const artifactId = randomUUID();
    this.#interchange.putArtifact(
      artifactId,
      input.clientId,
      path,
      input.format,
    );
    return {
      artifactId,
      path,
      artifactUri: `kdenlive://interchange/artifacts/${artifactId}`,
      sourceRevision: handle.store.getProject().revision,
      targetVersion: exported.targetVersion,
      sha256: exported.sha256,
      sidecars: sidecars.map((sidecar) => ({
        role: sidecar.role,
        path: sidecar.path,
        sha256: sidecar.sha256,
      })),
      fidelity: exported.fidelity,
    };
  }

  async createInterchangePlan(input: {
    readonly clientId: string;
    readonly sourcePath: string;
    readonly format: InterchangeFormat;
    readonly mode: ImportPlanMode;
    readonly projectId?: string;
    readonly expectedRevision?: number;
    readonly destinationPath?: string;
    readonly destinationName?: string;
  }) {
    const sourcePath = this.resolveAllowed(input.sourcePath);
    const contents = await readFile(sourcePath, 'utf8');
    const parsed = parseInterchange(contents, input.format);
    const current =
      input.projectId === undefined ? undefined : this.project(input.projectId);
    if (
      input.mode === 'roundtrip' &&
      (current === undefined || input.expectedRevision === undefined)
    )
      throw new TypeError(
        'Round-trip import requires projectId and expectedRevision',
      );
    if (
      input.mode === 'new-project' &&
      (input.destinationPath === undefined ||
        input.destinationName === undefined)
    )
      throw new TypeError(
        'New-project import requires destinationPath and destinationName',
      );
    const plan = buildImportPlan({
      mode: input.mode,
      ...(current === undefined ? {} : { current }),
      parsed,
    });
    const id = randomUUID();
    const destinationPath =
      input.destinationPath === undefined
        ? null
        : this.resolveAllowed(input.destinationPath);
    this.#interchange.putPlan({
      id,
      clientId: input.clientId,
      projectId: input.projectId ?? null,
      expectedRevision: input.expectedRevision ?? null,
      destinationPath,
      destinationName: input.destinationName ?? null,
      plan,
    });
    return { id, resourceUri: `kdenlive://interchange/plans/${id}`, ...plan };
  }

  interchangePlan(clientId: string, planId: string) {
    return this.#interchange.plan(planId, clientId);
  }

  async applyInterchangePlan(input: {
    readonly clientId: string;
    readonly planId: string;
    readonly expectedRevision?: number;
  }) {
    const stored = this.#interchange.plan(input.planId, input.clientId);
    if (!stored.plan.canApply)
      throw new Error(
        'INTERCHANGE_IDENTITY_MISMATCH: import plan cannot be applied',
      );
    if (stored.plan.mode === 'roundtrip') {
      if (
        stored.projectId === null ||
        stored.expectedRevision === null ||
        input.expectedRevision !== stored.expectedRevision
      )
        throw new Error(
          'Interchange plan revision does not match the reviewed revision',
        );
      const applied = await this.#handle(stored.projectId).store.mutate(
        () => stored.plan.project,
        {
          expectedRevision: input.expectedRevision,
          assistantId: input.clientId,
          operation: 'interchange_import_apply',
          changedIds: [stored.plan.project.id],
          warnings: stored.plan.fidelity.map((item) => item.code),
        },
      );
      this.events.publishRevision(applied.project, 'interchange_import_apply');
      return applied;
    }
    if (stored.destinationPath === null || stored.destinationName === null)
      throw new Error('Interchange plan has no destination');
    const imported = {
      ...structuredClone(stored.plan.project),
      id: randomUUID(),
      revision: 0,
      name: stored.destinationName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const store = await ProjectStore.create(stored.destinationPath, imported);
    const project = store.getProject();
    this.#projects.set(project.id, {
      id: project.id,
      root: stored.destinationPath,
      store,
    });
    this.events.registerProject(project, 'created');
    return project;
  }

  discardInterchangePlan(clientId: string, planId: string): void {
    this.#interchange.discard(planId, clientId);
  }

  async readInterchangeArtifact(
    clientId: string,
    artifactId: string,
  ): Promise<Buffer> {
    const artifact = this.#interchange.artifact(artifactId, clientId);
    const details = await stat(artifact.path);
    if (details.size > 32 * 1024 * 1024)
      throw new Error('Artifact exceeds 32 MiB resource limit');
    return await readFile(artifact.path);
  }

  studioState(projectId?: string) {
    const state = this.events.state(projectId);
    return {
      ...state,
      chat: this.mailbox.history(),
      preview: this.studioPreviewAvailability(),
      settings: { rangeQuality: '480p' as const },
    };
  }

  studioPostMessage(input: {
    readonly projectId?: string;
    readonly text: string;
    readonly target?: {
      readonly kind: 'clip' | 'frame';
      readonly clipId: string | null;
      readonly frame: number;
      readonly timecode: string;
      readonly label: string;
    } | null;
  }) {
    return this.mailbox.postUserMessage({
      text: input.text,
      projectId: input.projectId ?? null,
      target: input.target ?? null,
    });
  }

  studioSay(input: { readonly projectId?: string; readonly text: string }) {
    return this.mailbox.agentSay({
      text: input.text,
      projectId: input.projectId ?? null,
    });
  }

  studioStatus(text: string) {
    return this.events.setExplicitStatus(text);
  }

  async studioWait(input: {
    readonly projectId?: string;
    readonly timeoutSeconds?: number;
    readonly signal?: AbortSignal;
  }): Promise<StudioWaitResult> {
    return await this.mailbox.wait({
      ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
      ...(input.timeoutSeconds === undefined
        ? {}
        : { timeoutMs: input.timeoutSeconds * 1000 }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
  }

  studioPreviewAvailability(): {
    readonly melt: boolean;
    readonly ffmpeg: boolean;
  } {
    return {
      melt: existsSync(resolveRuntimeExecutable('melt')),
      ffmpeg: existsSync(resolveRuntimeExecutable('ffmpeg')),
    };
  }

  #studioProject(
    projectId: string,
    selector: { readonly revision?: number; readonly checkpoint?: string },
  ): { readonly handle: ProjectHandle; readonly project: Project } {
    const handle = this.#handle(projectId);
    if (selector.checkpoint !== undefined) {
      const project = handle.store.projectAtCheckpoint(selector.checkpoint);
      if (project === null)
        throw new RangeError(`Checkpoint not found: ${selector.checkpoint}`);
      return { handle, project };
    }
    if (selector.revision !== undefined) {
      const project = handle.store.projectAtRevision(selector.revision);
      if (project === null)
        throw new RangeError(
          `Revision not found: ${String(selector.revision)}`,
        );
      return { handle, project };
    }
    return { handle, project: handle.store.getProject() };
  }

  studioRevisions(projectId: string): {
    readonly projectId: string;
    readonly currentRevision: number;
    readonly revisions: readonly {
      readonly revision: number;
      readonly operation: string;
      readonly at: string;
      readonly summary: string;
    }[];
    readonly checkpoints: readonly {
      readonly name: string;
      readonly revision: number;
      readonly at: string;
    }[];
  } {
    const handle = this.#handle(projectId);
    const revisions = handle.store.listRevisions(200).map((entry) => {
      const record = this.events.revisionRecord(projectId, entry.revision);
      return {
        revision: entry.revision,
        operation: entry.operation,
        at: entry.createdAt,
        summary: record?.diff.summary ?? describeOperation(entry.operation),
      };
    });
    return {
      projectId,
      currentRevision: handle.store.getProject().revision,
      revisions,
      checkpoints: handle.store.listCheckpoints().map((checkpoint) => ({
        name: checkpoint.name,
        revision: checkpoint.revision,
        at: checkpoint.createdAt,
      })),
    };
  }

  studioSnapshotAt(
    projectId: string,
    selector: { readonly revision?: number; readonly checkpoint?: string },
  ): {
    readonly projectId: string;
    readonly revision: number;
    readonly checkpoint: string | null;
    readonly snapshot: StudioSnapshot;
    readonly diff: StudioDiff | null;
  } {
    const handle = this.#handle(projectId);
    const resolved = this.#studioProject(projectId, selector);
    const snapshot = buildStudioSnapshot(resolved.project);
    let diff: StudioDiff | null = null;
    if (selector.checkpoint === undefined) {
      const previous =
        resolved.project.revision > 0
          ? handle.store.projectAtRevision(resolved.project.revision - 1)
          : null;
      const summary = handle.store
        .listRevisions(1000)
        .find((entry) => entry.revision === resolved.project.revision);
      diff = diffStudioSnapshots(
        previous === null ? null : buildStudioSnapshot(previous),
        snapshot,
        summary?.operation ?? 'revision',
      );
    }
    return {
      projectId,
      revision: snapshot.revision,
      checkpoint: selector.checkpoint ?? null,
      snapshot,
      diff,
    };
  }

  studioClipDetail(
    projectId: string,
    clipId: string,
    selector: { readonly revision?: number; readonly checkpoint?: string } = {},
  ): StudioClipDetail {
    const { project } = this.#studioProject(projectId, selector);
    const detail = buildStudioClipDetail(project, clipId);
    if (detail === null) throw new RangeError(`Clip not found: ${clipId}`);
    return detail;
  }

  async studioVerifyJobAsync(
    projectId: string,
    jobId: string,
  ): Promise<{
    readonly valid: boolean;
    readonly diagnostics: VerificationReport['diagnostics'];
    readonly metrics: VerificationReport['metrics'];
    readonly checkedAt: string;
  }> {
    const metadata = this.#owners.metadata(jobId);
    if (metadata === null || metadata.projectId !== projectId)
      throw new Error('Job not found');
    const cached = this.#jobVerifications.get(jobId);
    if (cached !== undefined)
      return { ...cached.report, checkedAt: cached.checkedAt };
    if (!metadata.verify)
      throw new RangeError('Verification is only available for export jobs');
    const job = this.#jobs.get(jobId);
    if (job.status !== 'succeeded') throw new Error('Job has not succeeded');
    return await this.#runStudioVerification(jobId, job, metadata);
  }

  async #runStudioVerification(
    jobId: string,
    job: RenderJob,
    metadata: JobMetadata,
  ): Promise<{
    readonly valid: boolean;
    readonly diagnostics: VerificationReport['diagnostics'];
    readonly metrics: VerificationReport['metrics'];
    readonly checkedAt: string;
  }> {
    const report = await verifyOutput(job.outputPath, {
      durationFrames: metadata.durationFrames,
      fps: metadata.fps,
      ...(metadata.width === undefined ? {} : { width: metadata.width }),
      ...(metadata.height === undefined ? {} : { height: metadata.height }),
      requireAudio: true,
      requireVideo: true,
    });
    const summary = {
      valid: report.valid,
      diagnostics: report.diagnostics,
      metrics: report.metrics,
    };
    const checkedAt = new Date().toISOString();
    this.#jobVerifications.set(jobId, { checkedAt, report: summary });
    return { ...summary, checkedAt };
  }

  async studioJobArtifact(
    projectId: string,
    jobId: string,
  ): Promise<{
    readonly path: string;
    readonly name: string;
    readonly size: number;
    readonly contentType: string;
  }> {
    const metadata = this.#owners.metadata(jobId);
    if (metadata === null || metadata.projectId !== projectId)
      throw new Error('Job not found');
    const job = this.#jobs.get(jobId);
    if (job.status !== 'succeeded') throw new Error('Artifact is not ready');
    const details = await stat(job.outputPath);
    const name = basename(job.outputPath);
    const extension = name.toLowerCase().split('.').pop() ?? '';
    const contentType =
      extension === 'mp4'
        ? 'video/mp4'
        : extension === 'webm'
          ? 'video/webm'
          : extension === 'mov'
            ? 'video/quicktime'
            : extension === 'mkv'
              ? 'video/x-matroska'
              : extension === 'wav'
                ? 'audio/wav'
                : extension === 'png'
                  ? 'image/png'
                  : 'application/octet-stream';
    return { path: job.outputPath, name, size: details.size, contentType };
  }

  #assetMediaPath(
    handle: ProjectHandle,
    project: Project,
    assetId: string,
  ): Promise<string> {
    const asset = project.assets.find((item) => item.id === assetId);
    if (asset === undefined)
      return Promise.reject(new RangeError(`Asset not found: ${assetId}`));
    const path =
      asset.location.kind === 'managed'
        ? resolve(handle.root, asset.location.path)
        : asset.location.path;
    return this.#containedMediaPath(path);
  }

  async #withMediaSlot<T>(run: () => Promise<T>): Promise<T> {
    const previous = this.#mediaQueue;
    let release: () => void = () => undefined;
    this.#mediaQueue = new Promise<void>((resolvePromise) => {
      release = resolvePromise;
    });
    await previous;
    try {
      return await run();
    } finally {
      release();
    }
  }

  async #pruneMediaCache(keep: string): Promise<void> {
    try {
      const entries = await readdir(this.#mediaCacheDir);
      const files: {
        readonly path: string;
        readonly size: number;
        readonly mtimeMs: number;
      }[] = [];
      for (const entry of entries) {
        if (entry.includes('.tmp')) continue;
        const path = join(this.#mediaCacheDir, entry);
        try {
          const info = await stat(path);
          if (info.isFile())
            files.push({ path, size: info.size, mtimeMs: info.mtimeMs });
        } catch {
          // Skip entries removed by a concurrent request.
        }
      }
      let total = files.reduce((sum, file) => sum + file.size, 0);
      const sorted = [...files].sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const file of sorted) {
        if (total <= MEDIA_CACHE_MAX_BYTES) break;
        if (file.path === keep) continue;
        await rm(file.path, { force: true });
        total -= file.size;
      }
    } catch {
      // Cache eviction is best effort; the analysis already succeeded.
    }
  }

  async #containedMediaPath(path: string): Promise<string> {
    const real = await realpath(resolve(path));
    const roots = await Promise.all(
      this.allowedRoots.map(async (root) => await realpath(root)),
    );
    if (!roots.some((root) => contains(root, real)))
      throw new Error(`Path is outside configured roots: ${path}`);
    return real;
  }

  async studioAssetThumbnail(input: {
    readonly projectId: string;
    readonly assetId: string;
    readonly width?: number;
    readonly revision?: number;
    readonly checkpoint?: string;
  }): Promise<{ readonly bytes: Buffer; readonly contentType: 'image/png' }> {
    const { handle, project } = this.#studioProject(input.projectId, {
      ...(input.revision === undefined ? {} : { revision: input.revision }),
      ...(input.checkpoint === undefined
        ? {}
        : { checkpoint: input.checkpoint }),
    });
    const asset = project.assets.find((item) => item.id === input.assetId);
    if (asset === undefined)
      throw new RangeError(`Asset not found: ${input.assetId}`);
    if (asset.kind === 'audio')
      throw new RangeError('Audio assets have no thumbnail');
    const width = Math.max(64, Math.min(640, Math.round(input.width ?? 160)));
    const mediaPath = await this.#assetMediaPath(
      handle,
      project,
      input.assetId,
    );
    await mkdir(this.#mediaCacheDir, { recursive: true });
    const cached = join(
      this.#mediaCacheDir,
      `${asset.sha256}-thumb-${String(width)}.png`,
    );
    const lockKey = `thumb:${asset.sha256}:${String(width)}`;
    const existing = this.#mediaJobs.get(lockKey);
    if (existing !== undefined) await existing.catch(() => undefined);
    if (!existsSync(cached)) {
      const work = (async (): Promise<void> => {
        const temporary = `${cached}.${randomUUID()}.tmp.png`;
        try {
          const result = await this.#withMediaSlot(
            async () =>
              await this.#mediaExecutor.run(this.#ffmpegPath, [
                '-v',
                'error',
                '-y',
                '-ss',
                '0',
                '-i',
                mediaPath,
                '-frames:v',
                '1',
                '-vf',
                `scale=${String(width)}:-2`,
                temporary,
              ]),
          );
          if (result.exitCode !== 0)
            throw new Error(
              `Thumbnail generation failed: ${result.stderr.slice(-400)}`,
            );
          await rename(temporary, cached);
        } finally {
          await rm(temporary, { force: true });
        }
      })();
      this.#mediaJobs.set(lockKey, work);
      try {
        await work;
      } finally {
        this.#mediaJobs.delete(lockKey);
      }
      await this.#pruneMediaCache(cached);
    }
    return {
      bytes: await readFile(cached),
      contentType: 'image/png',
    };
  }

  async studioAssetWaveform(input: {
    readonly projectId: string;
    readonly assetId: string;
    readonly points?: number;
    readonly revision?: number;
    readonly checkpoint?: string;
  }): Promise<{
    readonly assetId: string;
    readonly points: number;
    readonly peaks: readonly number[];
    readonly durationSeconds: number | null;
    readonly sampleRate: number;
  }> {
    const { handle, project } = this.#studioProject(input.projectId, {
      ...(input.revision === undefined ? {} : { revision: input.revision }),
      ...(input.checkpoint === undefined
        ? {}
        : { checkpoint: input.checkpoint }),
    });
    const asset = project.assets.find((item) => item.id === input.assetId);
    if (asset === undefined)
      throw new RangeError(`Asset not found: ${input.assetId}`);
    if (asset.kind === 'image') throw new RangeError('Asset has no audio');
    const points = Math.max(
      64,
      Math.min(2000, Math.round(input.points ?? 400)),
    );
    const mediaPath = await this.#assetMediaPath(
      handle,
      project,
      input.assetId,
    );
    await mkdir(this.#mediaCacheDir, { recursive: true });
    const cached = join(
      this.#mediaCacheDir,
      `${asset.sha256}-wave-${String(points)}.json`,
    );
    const lockKey = `wave:${asset.sha256}:${String(points)}`;
    const existing = this.#mediaJobs.get(lockKey);
    if (existing !== undefined) await existing.catch(() => undefined);
    if (!existsSync(cached)) {
      const work = (async (): Promise<void> => {
        const temporary = join(
          this.#mediaCacheDir,
          `${asset.sha256}-${randomUUID()}.pcm`,
        );
        try {
          const result = await this.#withMediaSlot(
            async () =>
              await this.#mediaExecutor.run(this.#ffmpegPath, [
                '-v',
                'error',
                '-y',
                '-i',
                mediaPath,
                '-vn',
                '-ac',
                '1',
                '-ar',
                '8000',
                '-f',
                's16le',
                temporary,
              ]),
          );
          if (result.exitCode !== 0)
            throw new Error(
              `Waveform analysis failed: ${result.stderr.slice(-400)}`,
            );
          const info = await stat(temporary);
          const sampleCount = Math.floor(info.size / 2);
          if (sampleCount === 0) throw new RangeError('Asset has no audio');
          const bucket = Math.max(1, Math.ceil(sampleCount / points));
          const maxima = new Array<number>(points).fill(0);
          let pending = Buffer.alloc(0);
          let sampleIndex = 0;
          for await (const chunk of createReadStream(temporary)) {
            const data = chunk as Buffer;
            const buffer =
              pending.length === 0 ? data : Buffer.concat([pending, data]);
            const usable = buffer.length - (buffer.length % 2);
            for (let offset = 0; offset < usable; offset += 2) {
              const value = Math.abs(buffer.readInt16LE(offset));
              const point = Math.min(
                points - 1,
                Math.floor(sampleIndex / bucket),
              );
              if (value > (maxima[point] ?? 0)) maxima[point] = value;
              sampleIndex += 1;
            }
            pending =
              usable === buffer.length
                ? Buffer.alloc(0)
                : Buffer.from(buffer.subarray(usable));
          }
          const peaks = maxima.map((max) => Number((max / 32768).toFixed(3)));
          const payload = {
            assetId: asset.id,
            points,
            peaks,
            durationSeconds: asset.probe.durationSeconds,
            sampleRate: 8000,
          };
          const temporaryJson = `${cached}.${randomUUID()}.tmp`;
          await writeFile(temporaryJson, JSON.stringify(payload), 'utf8');
          await rename(temporaryJson, cached);
        } finally {
          await rm(temporary, { force: true });
        }
      })();
      this.#mediaJobs.set(lockKey, work);
      try {
        await work;
      } finally {
        this.#mediaJobs.delete(lockKey);
      }
      await this.#pruneMediaCache(cached);
    }
    return JSON.parse(await readFile(cached, 'utf8')) as {
      readonly assetId: string;
      readonly points: number;
      readonly peaks: readonly number[];
      readonly durationSeconds: number | null;
      readonly sampleRate: number;
    };
  }

  async studioPreviewStill(input: {
    readonly projectId: string;
    readonly frame: number;
    readonly width?: number;
    readonly signal?: AbortSignal;
    readonly revision?: number;
    readonly checkpoint?: string;
  }): Promise<{
    readonly bytes: Buffer;
    readonly artifact: PreviewArtifact;
    readonly width: number;
    readonly height: number;
  }> {
    if (this.#jobs.hasActiveExports()) throw new MeltBusyError();
    if (!Number.isSafeInteger(input.frame) || input.frame < 0)
      throw new RangeError('Preview frame must be a nonnegative integer');
    const { handle, project } = this.#studioProject(input.projectId, {
      ...(input.revision === undefined ? {} : { revision: input.revision }),
      ...(input.checkpoint === undefined
        ? {}
        : { checkpoint: input.checkpoint }),
    });
    const targetWidth = Math.max(
      160,
      Math.min(1920, Math.round(input.width ?? 960)),
    );
    const targetHeight = Math.max(
      2,
      Math.round(
        (targetWidth * project.settings.height) / project.settings.width / 2,
      ) * 2,
    );
    const { bytes, artifact } = await this.#renderAndReadPreview(
      async () =>
        await this.#previews.renderFrame(
          project,
          input.frame,
          { projectRoot: handle.root },
          {
            width: targetWidth,
            height: targetHeight,
            ...(input.signal === undefined ? {} : { signal: input.signal }),
          },
        ),
      32 * 1024 * 1024,
    );
    return { bytes, artifact, width: targetWidth, height: targetHeight };
  }

  async studioPreviewRange(input: {
    readonly projectId: string;
    readonly start: number;
    readonly end: number;
    readonly quality?: '480p' | '720p';
    readonly signal?: AbortSignal;
    readonly revision?: number;
    readonly checkpoint?: string;
  }): Promise<{
    readonly bytes: Buffer;
    readonly artifact: PreviewArtifact;
    readonly width: number;
    readonly height: number;
  }> {
    if (this.#jobs.hasActiveExports()) throw new MeltBusyError();
    if (
      !Number.isSafeInteger(input.start) ||
      !Number.isSafeInteger(input.end) ||
      input.start < 0 ||
      input.end <= input.start
    )
      throw new RangeError('Preview range is invalid');
    if (input.end - input.start > 1_800)
      throw new RangeError('Preview range cannot exceed 1800 frames');
    const { handle, project } = this.#studioProject(input.projectId, {
      ...(input.revision === undefined ? {} : { revision: input.revision }),
      ...(input.checkpoint === undefined
        ? {}
        : { checkpoint: input.checkpoint }),
    });
    const requestedHeight = input.quality === '720p' ? 720 : 480;
    const height = Math.max(
      2,
      Math.min(project.settings.height, requestedHeight),
    );
    const width = Math.max(
      2,
      Math.round(
        (height * project.settings.width) / project.settings.height / 2,
      ) * 2,
    );
    const { bytes, artifact } = await this.#renderAndReadPreview(
      async () =>
        await this.#previews.renderRange(
          project,
          { start: input.start, end: input.end, width, height },
          { projectRoot: handle.root },
          input.signal === undefined ? {} : { signal: input.signal },
        ),
      64 * 1024 * 1024,
    );
    return { bytes, artifact, width, height };
  }

  async #renderAndReadPreview(
    render: () => Promise<PreviewArtifact>,
    limit: number,
  ): Promise<{ readonly bytes: Buffer; readonly artifact: PreviewArtifact }> {
    for (let attempt = 0; ; attempt += 1) {
      const artifact = await render();
      try {
        const details = await stat(artifact.path);
        if (details.size > limit)
          throw new Error('Preview artifact exceeds resource limit');
        return { bytes: await readFile(artifact.path), artifact };
      } catch (error) {
        const missing =
          error instanceof Error &&
          'code' in error &&
          (error as NodeJS.ErrnoException).code === 'ENOENT';
        if (attempt > 0 || !missing) throw error;
      }
    }
  }

  #publishJob(job: RenderJob): void {
    const metadata = this.#owners.metadata(job.id);
    const view: StudioJobView = {
      id: job.id,
      projectId: this.#jobProjects.get(job.id) ?? metadata?.projectId ?? null,
      kind: job.kind,
      status: job.status,
      progress: job.progress,
      error: job.error,
      outputName: basename(job.outputPath),
      verify: metadata?.verify ?? false,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    };
    this.events.publishJob(view);
  }

  #trackJob(job: RenderJob, projectId: string): void {
    this.#jobProjects.set(job.id, projectId);
    this.#publishJob(job);
  }

  #handle(projectId: string): ProjectHandle {
    const handle = this.#projects.get(projectId);
    if (handle === undefined)
      throw new Error(`Project is not open: ${projectId}`);
    return handle;
  }

  #artifactPath(
    handle: ProjectHandle,
    name: string,
    extension: string,
  ): string {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(name)) {
      throw new Error('Artifact name contains unsupported characters');
    }
    const fileName = name.toLowerCase().endsWith(extension.toLowerCase())
      ? name
      : `${name}${extension}`;
    return resolve(handle.root, 'artifacts', fileName);
  }

  #scheduleJobs(): void {
    if (this.#runner !== null) return;
    this.#runner = this.#jobs
      .runUntilIdle()
      .catch(() => undefined)
      .finally(() => {
        this.#runner = null;
        if (this.#jobs.hasPendingWork()) {
          const retry = setTimeout(() => this.#scheduleJobs(), 500);
          retry.unref();
        }
      });
  }
}
