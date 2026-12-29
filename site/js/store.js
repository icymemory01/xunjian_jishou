import { apiFetch } from './api.js';

export const state = {
  bootstrap: null,
  user: null
};

export async function loadBootstrap() {
  const data = await apiFetch('/bootstrap');
  state.bootstrap = data;
  state.user = data.user || null;
  return data;
}

export function isLoggedIn() {
  return Boolean(state.user);
}
