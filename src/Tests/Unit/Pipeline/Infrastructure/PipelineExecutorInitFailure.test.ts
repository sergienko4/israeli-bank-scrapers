/**
 * A failure before phase reduction starts can happen after the run's logger
 * has already opened `pipeline.log`: a synchronous context build error (for
 * example, a TLS profile warning before an incomplete mTLS override throws), or
 * a credential enrichment that logs and then fails. `runWithCleanup` never
 * starts in either case, so the executor must retire the run-owned logger
 * itself or the file lease and worker leak.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { jest } from '@jest/globals';

import { CompanyTypes } from '../../../../Definitions.js';
import { ScraperErrorTypes } from '../../../../Scrapers/Base/ErrorTypes.js';
import type { ScraperCredentials, ScraperOptions } from '../../../../Scrapers/Base/Interface.js';
import ScraperError from '../../../../Scrapers/Base/ScraperError.js';
import type { IPipelineDescriptor } from '../../../../Scrapers/Pipeline/Core/PipelineDescriptor.js';
import { getRootLogger } from '../../../../Scrapers/Pipeline/Logging/RootLogger.js';
import { readEnvironment } from '../../../../Scrapers/Pipeline/Types/Environment.js';
import { fail, type Procedure } from '../../../../Scrapers/Pipeline/Types/Procedure.js';
import { getLogFile } from '../../../../Scrapers/Pipeline/Types/TraceConfig.js';
import { type IPinoStream, readPinoStream } from '../../../Helpers/PinoStream.js';
import { awaitCondition } from './LogDrain.js';

/** Platform temp root, read once. */
const TEMP_ROOT = os.tmpdir();

/** Isolated run root; removed after each case. */
const RUNS_ROOT = path.join(TEMP_ROOT, 'test-runs-executor-init-failure');

/** Message of the context build that fails after opening the logger. */
const INIT_TEXT = 'init failed after opening the run logger';

/** Message of the enrichment that fails after opening the logger. */
const ENRICH_TEXT = 'enrichment failed after opening the run logger';

/** Folder the failing step opened before failing. */
let openedFolder = '';

/** Stream behind the logger the failing step opened before failing. */
let openedStream: IPinoStream | false = false;

/** Close deadline for the retired logger's worker. */
const CLOSE_DEADLINE_MS = 5_000;

/**
 * Open the run's file logger and keep its folder and stream for the case.
 * @returns True once opened.
 */
function openRunLogger(): true {
  const logFile = getLogFile();
  openedFolder = path.dirname(logFile);
  const logger = getRootLogger();
  openedStream = readPinoStream(logger);
  return true;
}

jest.unstable_mockModule('../../../../Scrapers/Pipeline/Core/PipelineContextFactory.js', () => ({
  /**
   * Open the run's file logger, then fail the way a synchronous wiring error
   * does: the scope is open, but `runWithCleanup` is never reached.
   * @returns Never; always throws.
   */
  default: (): never => {
    openRunLogger();
    throw new ScraperError(INIT_TEXT);
  },
}));

const { default: EXECUTE_PIPELINE } =
  await import('../../../../Scrapers/Pipeline/Core/Executor/PipelineExecutor.js');

/** Minimal options for the mocked context factory. */
const OPTIONS = {
  companyId: CompanyTypes.OneZero,
  startDate: new Date('2024-01-01'),
} as unknown as ScraperOptions;

/**
 * Open the run's file logger, then fail enrichment: the run ends before the
 * context is built, so `runWithCleanup` is never reached.
 * @returns The enrichment failure.
 */
function openLoggerThenFailEnrichment(): Promise<Procedure<ScraperCredentials>> {
  openRunLogger();
  const failure = fail(ScraperErrorTypes.Generic, ENRICH_TEXT);
  return Promise.resolve(failure);
}

describe('PipelineExecutor — failure cleanup before reduction', () => {
  afterEach(() => {
    fs.rmSync(RUNS_ROOT, { recursive: true, force: true });
    openedFolder = '';
    openedStream = false;
  });

  it.each([
    ['context construction fails', {}, INIT_TEXT],
    [
      'credential enrichment fails',
      { enrichCredentials: openLoggerThenFailEnrichment },
      ENRICH_TEXT,
    ],
  ] as const)('retires the run logger when %s', async (_label, step, message) => {
    const env = readEnvironment({ FORENSIC_TRACE: 'true', RUNS_ROOT });
    const descriptor: IPipelineDescriptor = { options: OPTIONS, phases: [], ...step };
    const credentials = { username: 'user', password: 'pass' };
    const result = await EXECUTE_PIPELINE(descriptor, credentials, env);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
    });
    expect(result.errorMessage).toContain(message);
    expect(openedFolder).not.toBe('');
    expect(openedStream).not.toBe(false);
    if (openedStream === false) throw new ScraperError('the failing step did not open the logger');
    const stream = openedStream;
    const didClose = await awaitCondition(
      (): boolean => stream.closed === true,
      Date.now() + CLOSE_DEADLINE_MS,
    );
    expect(didClose).toBe(true);
  });
});
