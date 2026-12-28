import React from 'react';

export default function DiffViewer({ diff = '' }) {
  if (!diff) return null;
  const lines = String(diff).replace(/\r\n/g, '\n').split('\n');
  return (
    <div className="diff-view" role="region" aria-label="Unified code diff">
      {lines.map((line, idx) => {
        let cls = 'diff-line';
        if (line.startsWith('+++') || line.startsWith('---')) cls += ' meta';
        else if (line.startsWith('@@')) cls += ' hunk';
        else if (line.startsWith('+')) cls += ' add';
        else if (line.startsWith('-')) cls += ' del';
        return (
          <div key={idx} className={cls}>
            {line || ' '}
          </div>
        );
      })}
    </div>
  );
}
