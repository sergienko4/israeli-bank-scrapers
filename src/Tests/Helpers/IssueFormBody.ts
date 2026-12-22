/** Issue bodies shaped like the ones GitHub renders from the issue forms. */

import { formFields, type IssueKind } from '../../../scripts/issue-intake.mjs';

/**
 * Renders a complete form-shaped body for one issue kind.
 * @param kind - Issue form kind.
 * @param overrides - Optional section replacements.
 * @returns Markdown body with rendered `###` sections.
 */
export default function bodyOf(
  kind: IssueKind,
  overrides: Readonly<Record<string, string>> = {},
): string {
  const sections = formFields(kind).map(field => {
    const fallback =
      field.checkbox === true ? '- [X] I removed sensitive data.' : 'synthetic-value';
    const value = overrides[field.heading] ?? fallback;
    return `### ${field.heading}\n\n${value}`;
  });
  return sections.join('\n\n');
}
