import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { endpoints } from '../api/endpoints';
import type { ProviderSearchParams, ProviderType } from '../api/types';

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
