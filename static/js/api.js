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
  let response;
  try {
    response = await fetch(url, options);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Không kết nối được tới ' + url + '. Kiểm tra cửa sổ chạy Flask.');
  }

  // Một số máy trả tệp GeoJSON hợp lệ với kiểu application/octet-stream.
  // Đọc nội dung thực tế thay vì loại tệp chỉ dựa vào Content-Type.
  let json;
  try {
    json = await response.json();
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    const type = response.headers.get('content-type') || 'chưa rõ kiểu dữ liệu';
    throw new Error(url + ' (HTTP ' + response.status + ', ' + type + ') không trả về JSON hợp lệ.');
  }
  if (!response.ok) {
    const message = json?.error || 'Không thực hiện được yêu cầu.';
    throw new Error(url + ' (HTTP ' + response.status + ') — ' + message);
  }
  return json;
}
