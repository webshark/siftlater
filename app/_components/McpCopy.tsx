'use client';
import { useState } from 'react';
export function McpCopy({
  value,
  label,
  done,
  manual,
}: {
  value: string;
  label: string;
  done: string;
  manual: string;
}) {
  const [status, setStatus] = useState('');
  return (
    <div className="mcp-command">
      <code dir="ltr">{value}</code>
      <button
        type="button"
        className="btn btn--soft"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setStatus(done);
          } catch {
            setStatus(manual);
          }
        }}
      >
        {label}
      </button>
      <span role="status">{status}</span>
    </div>
  );
}
