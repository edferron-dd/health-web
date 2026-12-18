import { apiFetch } from './http';
import type {
  ChatSession,
  Enrollment,
  IdCard,
  LoginResponse,
  Member,
  ProviderSearchParams,
  ProviderSearchResult,
  ProviderType,
  RegisterRequest,
  RegisterResponse,
  Provider,
  WellnessProgram,
} from './types';

export const endpoints = {
  register: (body: RegisterRequest) =>
    apiFetch<RegisterResponse>('/api/v1/auth/register', { method: 'POST', body }),

  login: (email: string, password: string) =>
    apiFetch<LoginResponse>('/api/v1/auth/login', { method: 'POST', body: { email, password } }),

  me: (token: string) => apiFetch<Member>('/api/v1/members/me', { token }),

  idCard: (token: string) => apiFetch<IdCard>('/api/v1/members/me/id-card', { token }),

  programs: (token: string, category?: string) => {
    const query = category ? `?category=${encodeURIComponent(category)}` : '';
    return apiFetch<WellnessProgram[]>(`/api/v1/wellness/programs${query}`, { token });
  },

  enrollments: (token: string) => apiFetch<Enrollment[]>('/api/v1/wellness/enrollments', { token }),

  enroll: (token: string, programId: number) =>
    apiFetch<Enrollment>(`/api/v1/wellness/programs/${programId}/enroll`, { method: 'POST', token }),

  unenroll: (token: string, programId: number) =>
    apiFetch<void>(`/api/v1/wellness/programs/${programId}/enroll`, { method: 'DELETE', token }),

  searchProviders: (params: ProviderSearchParams) =>
    apiFetch<ProviderSearchResult>(`/api/v1/providers?${toQuery(params)}`),

  provider: (id: number) => apiFetch<Provider>(`/api/v1/providers/${id}`),

  specialties: (type: ProviderType) =>
    apiFetch<string[]>(`/api/v1/providers/specialties?type=${type}`),

  chatSession: (token: string, sessionId: string, signal?: AbortSignal) =>
    apiFetch<ChatSession>(`/api/v1/chat/sessions/${encodeURIComponent(sessionId)}`, { token, signal }),

  deleteChatSession: (token: string, sessionId: string) =>
    apiFetch<void>(`/api/v1/chat/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE', token }),
};

function toQuery(params: ProviderSearchParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '' || value === null) continue;
    search.set(key, String(value));
  }
  return search.toString();
}
