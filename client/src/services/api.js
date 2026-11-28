import axios from 'axios';

const TOKEN_KEY = 'erp.token';

export const tokenStore = {
  get: () => sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY),
  set: (t, remember) => {
    (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, t);
  },
  clear: () => { sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY); },
};

export const api = axios.create({ baseURL: '/api/v1', timeout: 120000 });

api.interceptors.request.use((cfg) => {
  const t = tokenStore.get();
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

let onUnauthorized = null;
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401 && !String(err.config?.url).includes('/auth/login')) onUnauthorized?.();
    return Promise.reject(err);
  },
);

/** Human-readable error message from an API error. */
export function errorMessage(err) {
  const e = err?.response?.data?.error;
  if (e?.message) return e.message;
  if (err?.code === 'ECONNABORTED') return 'The server took too long to respond';
  if (!err?.response) return 'Cannot reach the server — check that the API is running';
  return err.message || 'Something went wrong';
}
export const errorDetails = (err) => err?.response?.data?.error?.details;

export const get = (url, params) => api.get(url, { params }).then((r) => r.data);
export const post = (url, body) => api.post(url, body).then((r) => r.data);
export const patch = (url, body) => api.patch(url, body).then((r) => r.data);
export const put = (url, body) => api.put(url, body).then((r) => r.data);
export const del = (url, body) => api.delete(url, { data: body }).then((r) => r.data);

/** Download an export (?export=xlsx|csv) honouring auth; triggers a browser save. */
export async function download(url, params = {}, fallbackName = 'export') {
  const res = await api.get(url, { params, responseType: 'blob' });
  const cd = res.headers['content-disposition'] || '';
  const m = /filename="?([^"]+)"?/.exec(cd);
  const name = m ? decodeURIComponent(m[1]) : `${fallbackName}.${params.export || 'xlsx'}`;
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}

export async function upload(url, file, fields = {}) {
  const fd = new FormData();
  fd.append('file', file);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return api.post(url, fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 600000 }).then((r) => r.data);
}
