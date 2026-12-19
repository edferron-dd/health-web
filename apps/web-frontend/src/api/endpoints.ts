import { apiFetch } from './http';
import { memberRequest } from './memberSocket';
import type {
  Appointment,
  AppointmentRequest,
  Claim,
  ClaimRequest,
  ChatSession,
  Enrollment,
  IdCard,
  LoginResponse,
  Member,
  ProviderSearchParams,
  ProviderSearchResult,
  ZipSuggestion,
  ProviderType,
  RegisterRequest,
  RegisterResponse,
  Provider,
  UpdateProfileRequest,
  WellnessProgram,
} from './types';

export const endpoints = {
  register: (body: RegisterRequest) =>
    apiFetch<RegisterResponse>('/api/v1/auth/register', { method: 'POST', body }),

  login: (email: string, password: string) =>
    apiFetch<LoginResponse>('/api/v1/auth/login', { method: 'POST', body: { email, password } }),

  // Member API (profile, ID card, wellness) goes over the WebSocket; everything else uses fetch.
  me: (token: string) => memberRequest<Member>('GET', '/api/v1/members/me', { token }),

  updateProfile: (token: string, body: UpdateProfileRequest) =>
    memberRequest<Member>('PUT', '/api/v1/members/me', { token, body }),

  appointments: (token: string) =>
    memberRequest<Appointment[]>('GET', '/api/v1/members/me/appointments', { token }),

  appointment: (token: string, appointmentId: number) =>
    memberRequest<Appointment>('GET', `/api/v1/members/me/appointments/${appointmentId}`, { token }),

  claims: (token: string) => memberRequest<Claim[]>('GET', '/api/v1/members/me/claims', { token }),
  claim: (token: string, claimId: number) =>
    memberRequest<Claim>('GET', `/api/v1/members/me/claims/${claimId}`, { token }),
  createClaim: (token: string, body: ClaimRequest) =>
    memberRequest<Claim>('POST', '/api/v1/members/me/claims', { token, body }),
  createAppointment: (token: string, body: AppointmentRequest) =>
    memberRequest<Appointment>('POST', '/api/v1/members/me/appointments', { token, body }),

  updateAppointment: (token: string, appointmentId: number, body: { startsAt: string; reason: string | null }) =>
    memberRequest<Appointment>('PUT', `/api/v1/members/me/appointments/${appointmentId}`, { token, body }),

  deleteAppointment: (token: string, appointmentId: number) =>
    memberRequest<void>('DELETE', `/api/v1/members/me/appointments/${appointmentId}`, { token }),

  // Auth API, over fetch like login.
  changePassword: (token: string, currentPassword: string, newPassword: string) =>
    apiFetch<void>('/api/v1/auth/password', { method: 'POST', token, body: { currentPassword, newPassword } }),

  idCard: (token: string) => memberRequest<IdCard>('GET', '/api/v1/members/me/id-card', { token }),

  programs: (token: string, category?: string) => {
    const query = category ? `?category=${encodeURIComponent(category)}` : '';
    return memberRequest<WellnessProgram[]>('GET', `/api/v1/wellness/programs${query}`, { token });
  },

  enrollments: (token: string) => memberRequest<Enrollment[]>('GET', '/api/v1/wellness/enrollments', { token }),

  enroll: (token: string, programId: number) =>
    memberRequest<Enrollment>('POST', `/api/v1/wellness/programs/${programId}/enroll`, { token }),

  unenroll: (token: string, programId: number) =>
    memberRequest<void>('DELETE', `/api/v1/wellness/programs/${programId}/enroll`, { token }),

  searchProviders: (params: ProviderSearchParams) =>
    apiFetch<ProviderSearchResult>(`/api/v1/providers?${toQuery(params)}`),

  nearestZips: (zip: string, limit = 3) =>
    apiFetch<ZipSuggestion[]>(`/api/v1/providers/nearest-zips?zip=${encodeURIComponent(zip)}&limit=${limit}`),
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
