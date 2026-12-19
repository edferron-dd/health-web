import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { endpoints } from '../api/endpoints';
import { ApiError } from '../api/http';
import type {
  Appointment,
  AppointmentRequest,
  ClaimRequest,
  ProviderSearchParams,
  ProviderType,
  UpdateProfileRequest,
} from '../api/types';
import { logEvent } from '../observability';

export function useMember(token: string | null) {
  return useQuery({
    queryKey: ['member'],
    queryFn: () => endpoints.me(token as string),
    enabled: Boolean(token),
  });
}

export function useIdCard(token: string | null) {
  return useQuery({
    queryKey: ['id-card'],
    queryFn: () => endpoints.idCard(token as string),
    enabled: Boolean(token),
  });
}

export function usePrograms(token: string | null, category?: string) {
  return useQuery({
    queryKey: ['wellness', 'programs', category ?? 'all'],
    queryFn: () => endpoints.programs(token as string, category),
    enabled: Boolean(token),
  });
}

export function useEnrollments(token: string | null) {
  return useQuery({
    queryKey: ['wellness', 'enrollments'],
    queryFn: () => endpoints.enrollments(token as string),
    enabled: Boolean(token),
  });
}

export function useSpecialties(type: ProviderType) {
  return useQuery({
    queryKey: ['providers', 'specialties', type],
    queryFn: () => endpoints.specialties(type),
    staleTime: 10 * 60_000,
  });
}

export function useProviderSearch(params: ProviderSearchParams | null) {
  return useQuery({
    queryKey: ['providers', 'search', params],
    queryFn: () => endpoints.searchProviders(params as ProviderSearchParams),
    enabled: params !== null,
    placeholderData: keepPreviousData,
  });
}

/** Up to three known ZIPs closest to a ZIP the provider search did not recognise. */
export function useNearestZips(zip: string | null) {
  return useQuery({
    queryKey: ['providers', 'nearest-zips', zip],
    queryFn: () => endpoints.nearestZips(zip as string),
    enabled: zip !== null,
    staleTime: 10 * 60_000,
  });
}

export function useProvider(providerId: number | null) {
  return useQuery({
    queryKey: ['providers', 'detail', providerId],
    queryFn: () => endpoints.provider(providerId as number),
    enabled: providerId !== null,
    staleTime: 10 * 60_000,
  });
}

export function useAppointments(token: string | null) {
  return useQuery({
    queryKey: ['appointments'],
    queryFn: () => endpoints.appointments(token as string),
    enabled: Boolean(token),
  });
}

export function useAppointment(token: string | null, appointmentId: number | null) {
  return useQuery({
    queryKey: ['appointments', appointmentId],
    queryFn: () => endpoints.appointment(token as string, appointmentId as number),
    enabled: Boolean(token) && appointmentId !== null,
  });
}

export function useAppointmentMutations(token: string | null) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['appointments'] });
  const failed = (message: string, context: object) => (error: unknown) =>
    logEvent(
      message,
      {
        ...context,
        http: { status_code: error instanceof ApiError ? error.status : null },
        error: {
          message: error instanceof Error ? error.message : String(error),
        },
      },
      'warn',
    );
  const details = (a: Appointment) => ({
    appointment: {
      id: a.appointmentId,
      starts_at: a.startsAt,
      duration_minutes: a.durationMinutes,
    },
    provider: { id: a.provider.providerId, type: a.provider.type },
  });

  const create = useMutation({
    mutationFn: (body: AppointmentRequest) => {
      logEvent('appointment.schedule.attempt', {
        provider: { id: body.providerId },
        appointment: { starts_at: body.startsAt },
      });
      return endpoints.createAppointment(token as string, body);
    },
    onSuccess: (created) => {
      logEvent('appointment.scheduled', details(created));
      return invalidate();
    },
    onError: (error, body) =>
      failed('appointment.schedule.failure', {
        provider: { id: body.providerId },
        appointment: { starts_at: body.startsAt },
      })(error),
  });
  const update = useMutation({
    mutationFn: ({ appointmentId, startsAt, reason }: { appointmentId: number; startsAt: string; reason: string | null }) => {
      logEvent('appointment.reschedule.attempt', {
        appointment: { id: appointmentId, starts_at: startsAt },
      });
      return endpoints.updateAppointment(token as string, appointmentId, {
        startsAt,
        reason,
      });
    },
    onSuccess: (updated) => {
      logEvent('appointment.rescheduled', details(updated));
      return invalidate();
    },
    onError: (error, vars) =>
      failed('appointment.reschedule.failure', {
        appointment: { id: vars.appointmentId, starts_at: vars.startsAt },
      })(error),
  });
  const remove = useMutation({
    mutationFn: (appointmentId: number) => {
      logEvent('appointment.cancel.attempt', {
        appointment: { id: appointmentId },
      });
      return endpoints.deleteAppointment(token as string, appointmentId);
    },
    onSuccess: (_result, appointmentId) => {
      logEvent('appointment.cancelled', { appointment: { id: appointmentId } });
      return invalidate();
    },
    onError: (error, appointmentId) =>
      failed('appointment.cancel.failure', {
        appointment: { id: appointmentId },
      })(error),
  });
  return { create, update, remove };
}

export function useClaims(token: string | null, enabled = true) {
  return useQuery({
    queryKey: ['claims'],
    queryFn: () => endpoints.claims(token as string),
    enabled: Boolean(token) && enabled,
  });
}

export function useClaim(token: string | null, claimId: number) {
  return useQuery({
    queryKey: ['claims', claimId],
    queryFn: () => endpoints.claim(token as string, claimId),
    enabled: Boolean(token) && Number.isInteger(claimId) && claimId > 0,
  });
}

export function useCreateClaim(token: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ClaimRequest) => {
      logEvent('claim.submit.attempt', { claim: { type: body.claimType, in_network: body.providerId !== undefined } });
      return endpoints.createClaim(token as string, body);
    },
    onSuccess: (claim) => {
      logEvent('claim.submit.success', {
        claim: { id: claim.claimId, number: claim.claimNumber, type: claim.claimType, in_network: claim.provider.inNetwork },
      });
      queryClient.setQueryData(['claims', claim.claimId], claim);
      return queryClient.invalidateQueries({ queryKey: ['claims'] });
    },
    onError: (error, body) =>
      logEvent(
        'claim.submit.failure',
        {
          claim: { type: body.claimType },
          http: { status_code: error instanceof ApiError ? error.status : null },
          error: { message: error instanceof Error ? error.message : String(error) },
        },
        'warn',
      ),
  });
}

export function useUpdateProfile(token: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateProfileRequest) => endpoints.updateProfile(token as string, body),
    onSuccess: (member) => {
      queryClient.setQueryData(['member'], member);
      // The ID card shows the member name.
      void queryClient.invalidateQueries({ queryKey: ['id-card'] });
    },
  });
}

export function useChangePassword(token: string | null) {
  return useMutation({
    mutationFn: ({ currentPassword, newPassword }: { currentPassword: string; newPassword: string }) =>
      endpoints.changePassword(token as string, currentPassword, newPassword),
  });
}

export function useEnrollmentMutations(token: string | null) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['wellness'] });

  const enroll = useMutation({
    mutationFn: (programId: number) => endpoints.enroll(token as string, programId),
    onSuccess: invalidate,
  });
  const unenroll = useMutation({
    mutationFn: (programId: number) => endpoints.unenroll(token as string, programId),
    onSuccess: invalidate,
  });
  return { enroll, unenroll };
}
