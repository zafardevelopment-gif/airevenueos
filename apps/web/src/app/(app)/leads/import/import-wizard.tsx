'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { groupForImport, mergeImportRows, type ImportRow } from '@arvo/core';
import { Card, CardHeader, Button, Field, SelectField, Alert, Badge } from '@arvo/ui';
import { commitLeadImport } from '../actions';

type Step = 'upload' | 'map' | 'review' | 'done';

const TARGET_FIELDS = [
  { value: '', label: 'Don’t import' },
  { value: 'fullName', label: 'Full name' },
  { value: 'phone', label: 'Phone' },
  { value: 'email', label: 'Email' },
  { value: 'company', label: 'Company' },
] as const;

const CONSENT_BASIS_OPTIONS = [
  { value: 'imported_declared', label: 'Consent already recorded in the source system' },
  { value: 'explicit_optin', label: 'Everyone on this list opted in directly' },
  { value: 'contract', label: 'Existing customers or contract holders' },
  { value: 'legitimate_interest', label: 'Legitimate business interest' },
] as const;

export function ImportWizard() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('upload');
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [filename, setFilename] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [consentBasis, setConsentBasis] = useState('imported_declared');
  const [consentSource, setConsentSource] = useState('');

  const [outcome, setOutcome] = useState<{
    imported: number;
    duplicatesSkipped: number;
    invalidSkipped: number;
    total: number;
  } | null>(null);

  function onFileSelected(file: File) {
    setError(null);
    setFilename(file.name);

    const reader = new FileReader();
    reader.onload = () => {
      // readAsText always yields a string result (or null); FileReader's
      // typing is generic across all its read modes.
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseCsv(text);
      if (parsed.length === 0) {
        setError('That file has no rows.');
        return;
      }
      setHeaders(parsed[0]!);
      setRawRows(parsed.slice(1));
      setMapping(guessMapping(parsed[0]!));
      setStep('map');
    };
    reader.onerror = () => setError('We could not read that file.');
    reader.readAsText(file);
  }

  const mappedRows: ImportRow[] = rawRows.map((row, i) => {
    const byField: Record<string, string> = {};
    headers.forEach((header, colIndex) => {
      const target = mapping[header];
      if (target && row[colIndex]?.trim()) byField[target] = row[colIndex].trim();
    });
    return {
      rowIndex: i,
      ...(byField.fullName && { fullName: byField.fullName }),
      ...(byField.phone && { phone: byField.phone }),
      ...(byField.email && { email: byField.email }),
      ...(byField.company && { company: byField.company }),
    };
  });

  const dedupeResult = groupForImport(mappedRows);
  const resolvedRows = [
    ...dedupeResult.unique,
    ...dedupeResult.duplicateGroups.map((g) => mergeImportRows(g.rows)),
  ];

  function onCommit() {
    setError(null);

    const formData = new FormData();
    formData.set('filename', filename);
    formData.set('consentBasis', consentBasis);
    formData.set('consentSource', consentSource);
    formData.set('rows', JSON.stringify(resolvedRows.map(({ rowIndex: _rowIndex, ...rest }) => rest)));

    startTransition(async () => {
      const result = await commitLeadImport(formData);
      if (result.ok) {
        setOutcome(result.value);
        setStep('done');
      } else {
        setError(result.error.message);
      }
    });
  }

  if (step === 'upload') {
    return (
      <Card>
        <CardHeader title="1. Upload your file" />
        {error && (
          <div className="mb-3">
            <Alert tone="coral" title="Could not read file">
              {error}
            </Alert>
          </div>
        )}
        <label
          className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFileSelected(file);
            }}
          />
          <span className="text-[14px] text-[var(--text-secondary)]">
            Click to choose a CSV file
          </span>
          <span className="text-[12px] text-[var(--text-tertiary)]">
            Needs at least a phone or email column
          </span>
        </label>
      </Card>
    );
  }

  if (step === 'map') {
    return (
      <Card>
        <CardHeader title="2. Match your columns" />
        <p className="m-0 mb-4 text-[13px] text-[var(--text-secondary)]">
          {rawRows.length} rows found in {filename}.
        </p>
        <div className="flex flex-col gap-3">
          {headers.map((header) => (
            <div key={header} className="grid grid-cols-[1fr_1fr] items-center gap-3">
              <span className="truncate font-[family-name:var(--font-plex-mono)] text-[13px] text-[var(--text-primary)]">
                {header}
              </span>
              <SelectField
                label={`Map "${header}" to`}
                name={`map-${header}`}
                value={mapping[header] ?? ''}
                onChange={(e) => setMapping((prev) => ({ ...prev, [header]: e.target.value }))}
                options={TARGET_FIELDS as unknown as { value: string; label: string }[]}
              />
            </div>
          ))}
        </div>
        <div className="mt-5 flex gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => setStep('review')}
            disabled={!Object.values(mapping).includes('phone') && !Object.values(mapping).includes('email')}
          >
            Continue
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setStep('upload')}>
            Back
          </Button>
        </div>
      </Card>
    );
  }

  if (step === 'review') {
    return (
      <Card>
        <CardHeader title="3. Review and confirm consent" />

        {error && (
          <div className="mb-4">
            <Alert tone="coral" title="Could not import">
              {error}
            </Alert>
          </div>
        )}

        <div className="mb-4 grid grid-cols-3 gap-3">
          <Stat label="Ready to import" value={dedupeResult.unique.length + dedupeResult.duplicateGroups.length} />
          <Stat label="Duplicates merged" value={dedupeResult.duplicateGroups.length} tone="amber" />
          <Stat label="Skipped — no contact info" value={dedupeResult.unmatchable.length} tone="coral" />
        </div>

        {dedupeResult.duplicateGroups.length > 0 && (
          <div className="mb-4 rounded-md border p-3" style={{ borderColor: 'var(--border-hairline)' }}>
            <p className="m-0 mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
              Merged as duplicates
            </p>
            <ul className="m-0 flex flex-col gap-1 list-none p-0 text-[13px]">
              {dedupeResult.duplicateGroups.slice(0, 10).map((group) => (
                <li key={group.dedupeKey} className="text-[var(--text-secondary)]">
                  {group.rows.length} rows → {group.rows.map((r) => r.fullName ?? group.dedupeKey).join(', ')}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-3">
          <SelectField
            label="Where did consent for this list come from?"
            name="consentBasis"
            value={consentBasis}
            onChange={(e) => setConsentBasis(e.target.value)}
            options={CONSENT_BASIS_OPTIONS}
          />
          <Field
            label="Describe the source"
            name="consentSource"
            required
            value={consentSource}
            onChange={(e) => setConsentSource(e.target.value)}
            placeholder="e.g. Q3 event signups, CRM export from HubSpot"
            hint="Every imported lead needs a recorded consent source — this is what the AI checks before reaching out."
          />
        </div>

        <div className="mt-5 flex gap-2">
          <Button
            variant="primary"
            size="sm"
            loading={pending}
            disabled={!consentSource.trim() || resolvedRows.length === 0}
            onClick={onCommit}
          >
            Import {resolvedRows.length} lead{resolvedRows.length === 1 ? '' : 's'}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setStep('map')}>
            Back
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader title="Done" />
      <div className="flex flex-col gap-2 text-[14px]">
        <p className="m-0 text-[var(--text-primary)]">
          Added {outcome?.imported ?? 0} of {outcome?.total ?? 0} rows.
        </p>
        {outcome && outcome.duplicatesSkipped > 0 && (
          <p className="m-0 text-[var(--text-secondary)]">
            {outcome.duplicatesSkipped} were already in your leads.
          </p>
        )}
        {outcome && outcome.invalidSkipped > 0 && (
          <p className="m-0 text-[var(--text-secondary)]">
            {outcome.invalidSkipped} could not be added.
          </p>
        )}
      </div>
      <div className="mt-4">
        <Button variant="primary" size="sm" onClick={() => router.push('/leads')}>
          View leads
        </Button>
      </div>
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'amber' | 'coral' }) {
  return (
    <div>
      <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
        {label}
      </p>
      <p className="tabular m-0 mt-1 font-[family-name:var(--font-space-grotesk)] text-[22px] font-semibold text-[var(--text-primary)]">
        {tone ? <Badge tone={tone}>{value}</Badge> : value}
      </p>
    </div>
  );
}

/** Minimal RFC 4180 CSV parser, matching the one in the worker's extraction module. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (field || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim()));
}

function guessMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  for (const header of headers) {
    const normalized = header.trim().toLowerCase();
    if (/name/.test(normalized)) mapping[header] = 'fullName';
    else if (/phone|mobile|contact/.test(normalized)) mapping[header] = 'phone';
    else if (/email/.test(normalized)) mapping[header] = 'email';
    else if (/company|organi[sz]ation/.test(normalized)) mapping[header] = 'company';
  }
  return mapping;
}
