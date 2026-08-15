'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, Button, Alert } from '@arvo/ui';
import { uploadDocument } from './actions';

/**
 * Document upload.
 *
 * Supports drag-and-drop and a normal file input. The input is a real
 * `<input type="file">` rather than a styled div, so keyboard and screen
 * reader users get the browser's native picker — drop zones built from divs
 * are routinely unreachable without a mouse.
 */
export function UploadPanel() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<string | null>(null);

  function upload(file: File) {
    setError(null);
    setUploaded(null);

    const formData = new FormData();
    formData.set('file', file);

    startTransition(async () => {
      const result = await uploadDocument(formData);
      if (result.ok) {
        setUploaded(file.name);
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  return (
    <Card>
      <CardHeader title="Upload documents" />

      {error && (
        <div className="mb-3">
          <Alert tone="coral" title="Could not upload">
            {error}
          </Alert>
        </div>
      )}

      {uploaded && !error && (
        <div className="mb-3">
          <Alert tone="teal" title="Added">
            {uploaded} is being read now. It will be ready in a minute or two.
          </Alert>
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) upload(file);
        }}
        className="rounded-lg border border-dashed p-6 text-center transition-colors duration-[--transition-fast]"
        style={{
          borderColor: dragging ? 'var(--signal-amber)' : 'var(--border-hairline)',
          background: dragging ? 'var(--amber-tint)' : 'transparent',
        }}
      >
        <p className="m-0 text-[14px] text-[var(--text-secondary)]">
          Drop a file here, or
        </p>

        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.docx,.pptx,.xlsx,.doc,.xls,.ppt,.txt,.csv,.md"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload(file);
            e.target.value = '';
          }}
        />

        <div className="mt-3">
          <Button
            variant="secondary"
            size="sm"
            loading={pending}
            onClick={() => inputRef.current?.click()}
          >
            Choose a file
          </Button>
        </div>

        <p className="m-0 mt-3 text-[12px] text-[var(--text-tertiary)]">
          PDF, Word, PowerPoint, Excel, CSV or text. Up to 50 MB.
        </p>
      </div>

      <p className="m-0 mt-3 text-[12px] leading-[17px] text-[var(--text-tertiary)]">
        Scanned PDFs will not work — we need documents with real text in them, not
        pictures of text.
      </p>
    </Card>
  );
}
