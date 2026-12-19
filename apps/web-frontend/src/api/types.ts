export interface Plan {
  planId: number;
  name: string;
  type: string;
}

export interface Member {
  memberId: number;
  memberNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  dob: string;
  zip: string;
  phone: string | null;
  plan: Plan;
}

export interface UpdateProfileRequest {
  firstName: string;
  lastName: string;
  email: string;
  zip: string;
  phone: string | null;
}

export interface AppointmentProvider {
  providerId: number;
  type: ProviderType;
  name: string;
  practiceName: string;
  specialty: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
}

export interface Appointment {
  appointmentId: number;
  /** UTC ISO-8601 timestamp. */
  startsAt: string;
  durationMinutes: number;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
  provider: AppointmentProvider;
}

export type ClaimType = 'medical' | 'dental' | 'vision' | 'pharmacy';
export type ClaimStatus = 'submitted' | 'in_review' | 'approved' | 'denied' | 'paid';

export interface ClaimProvider {
  providerId: number | null;
  type: ProviderType | null;
  name: string;
  practiceName: string | null;
  city: string | null;
  state: string | null;
  inNetwork: boolean;
}

export interface Claim {
  claimId: number;
  claimNumber: string;
  claimType: ClaimType;
  /** Calendar date, yyyy-MM-dd. */
  serviceDate: string;
  description: string;
  billedAmount: number;
  allowedAmount: number | null;
  memberOwes: number | null;
  status: ClaimStatus;
  statusReason: string | null;
  submittedAt: string;
  updatedAt: string;
  provider: ClaimProvider;
}

/** An in-network claim names providerId; an out-of-network one names providerName. */
export interface ClaimRequest {
  claimType: ClaimType;
  serviceDate: string;
  providerId?: number;
  providerName?: string;
  description: string;
  billedAmount: number;
}

export interface AppointmentRequest {
  providerId: number;
  startsAt: string;
  reason?: string | null;
}

export interface IdCard {
  memberId: number;
  memberNumber: string;
  memberName: string;
  groupNumber: string;
  planName: string;
  planType: string;
  effectiveDate: string;
  rxBin: string;
  rxPcn: string;
  rxGroup: string;
  copays: { primaryCare: number; specialist: number; urgentCare: number; emergencyRoom: number };
  payerId: string;
  memberServicesPhone: string;
  providerServicesPhone: string;
}

export interface WellnessProgram {
  programId: number;
  name: string;
  category: string;
  description: string;
  durationWeeks: number;
  reward: string;
  enrolled: boolean;
}

export interface Enrollment {
  enrollmentId: number;
  programId: number;
  programName: string;
  enrolledAt: string;
  status: string;
}

export type ProviderType = 'medical' | 'dentist' | 'vision' | 'pharmacy';

export interface Provider {
  providerId: number;
  type: ProviderType;
  name: string;
  practiceName: string;
  specialty: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
  latitude: number;
  longitude: number;
  distanceMiles: number | null;
  acceptingNewPatients: boolean;
  networkTier: string;
  hours: string;
  open24Hours: boolean;
}

export interface ZipSuggestion {
  zip: string;
  city: string;
  state: string;
}

export interface ProviderSearchResult {
  total: number;
  page: number;
  pageSize: number;
  items: Provider[];
}

export interface ProviderSearchParams {
  type: ProviderType;
  zip?: string;
  radius?: number;
  specialty?: string;
  name?: string;
  acceptingNew?: boolean;
  page?: number;
  pageSize?: number;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  member: { memberId: number; firstName: string; lastName: string };
}

export interface RegisterRequest {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  dob: string;
  zip: string;
  planId?: number;
}

export interface RegisterResponse {
  memberId: number;
  memberNumber: string;
  email: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; traceId?: string };
}

export interface ChatMessage {
  role: string;
  content: string;
  createdAt: string;
}

export interface ChatSession {
  sessionId: string;
  messages: ChatMessage[];
}
