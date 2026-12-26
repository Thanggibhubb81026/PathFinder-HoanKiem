'use strict';
async function query(url, data, signal) {
  const options = data
    ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal,
      }
    : { signal };
  const r = await fetch(url, options);
  if (!r.headers.get('content-type')?.includes('json'))
    throw new Error('Không đọc được dữ liệu máy chủ.');
  const json = await r.json();
  if (!r.ok) throw new Error(json.error || 'Không thực hiện được yêu cầu.');
  return json;
}
