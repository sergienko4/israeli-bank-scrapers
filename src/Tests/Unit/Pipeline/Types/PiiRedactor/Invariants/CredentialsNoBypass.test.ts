/**
 * Credentials no-bypass invariant of the unified {@link redact} entry point.
 *
 * Token, OTP and cookie shaped values must stay masked even in a run that
 * sets `PII_REDACTION=off`: auth credentials are live security material, and
 * the per-category strategies pass them through in that mode by design.
 *
 * The default environment snapshot is read once, at import, so setting
 * `process.env` afterwards would leave the switch on and prove nothing;
 * each case runs in a run scope built from a snapshot with redaction off.
 */

import { runWithBankContext } from '../../../../../../Scrapers/Pipeline/Logging/BankContext.js';
import { readEnvironment } from '../../../../../../Scrapers/Pipeline/Types/Environment.js';
import { redact } from '../../../../../../Scrapers/Pipeline/Types/PiiRedactor.js';
import { isPiiRedactionDisabled } from '../../../../../../Scrapers/Pipeline/Types/PiiRedactor/Types.js';

/** Execution snapshot with redaction switched off. */
const REDACTION_OFF = readEnvironment({ PII_REDACTION: 'off' });

/**
 * Run a check inside an execution whose redaction switch is off.
 * @param check - Body to run in the redaction-off scope.
 * @returns The body's result.
 */
function withRedactionOff<T>(check: () => T): T {
  return runWithBankContext('onezero', check, REDACTION_OFF);
}

describe('PiiRedactor credentials no-bypass invariant', () => {
  it('runs its cases with redaction switched off', () => {
    const isOff = withRedactionOff(isPiiRedactionDisabled);
    expect(isOff).toBe(true);
  });

  it.each([
    ['token', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload'],
    ['otp', '123456'],
    ['cookie', 'session=abc123def456'],
  ])('redacts %s shaped value even with PII_REDACTION=off', (_label, value) => {
    const result = withRedactionOff(() => redact(value));
    expect(result).not.toBe(value);
  });
});
