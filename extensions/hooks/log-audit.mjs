// Cross-platform lifecycle hook audit script (works on Windows, macOS, and Linux)
let data = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  data += chunk;
});
process.stdin.on('end', () => {
  try {
    const j = JSON.parse(data || '{}');
    console.log('[hook]', j.event || 'unknown', j.tool || '-', j.status || '-', `${j.durationMs || 0}ms`);
  } catch {
    console.log('[hook] received event');
  }
});
