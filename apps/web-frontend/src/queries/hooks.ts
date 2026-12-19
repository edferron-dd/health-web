import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { endpoints } from '../api/endpoints';
import type { AppointmentRequest, ProviderSearchParams, ProviderType, UpdateProfileRequest } from '../api/types';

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

  const create = useMutation({
    mutationFn: (body: AppointmentRequest) => endpoints.createAppointment(token as string, body),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ appointmentId, startsAt, reason }: { appointmentId: number; startsAt: string; reason: string | null }) =>
      endpoints.updateAppointment(token as string, appointmentId, { startsAt, reason }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (appointmentId: number) => endpoints.deleteAppointment(token as string, appointmentId),
    onSuccess: invalidate,
  });
  return { create, update, remove };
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
