export const API = '/api';

export async function apiFetch(url, options = {}) {
  const response = await window.fetch(url, {
    ...options,
    credentials: 'same-origin',
    headers: { ...options.headers, 'X-Refuel-Request': '1' }
  });
  if (response.status === 401 && !url.endsWith('/auth/login')) {
    window.dispatchEvent(new Event('session-expired'));
    throw new Error('Session expired. Sign in again.');
  }
  return response;
}

export function mapText(value) {
  const span = document.createElement('span');
  span.textContent = value ?? '';
  return span.innerHTML;
}
